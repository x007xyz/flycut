import type { CanvasBackground } from '@/data/canvas';
/* eslint-disable no-await-in-loop, no-continue -- frames are rendered and encoded in order */
import {
  AudioBufferSource,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  type StreamTargetChunk,
  canEncodeAudio,
  type VideoSample
} from 'mediabunny';
import { AudioTrack } from '@/class/AudioTrack';
import { VideoTrack } from '@/class/VideoTrack';
import { baseFps } from '@/data/trackConfig';
import { buildScene, type Size, type Track } from '@/render/scene';
import { drawFrame, loadFrameSources, type FrameLoader } from '@/render/drawFrame';
import { gainEnvelope, scheduleGain, type GainEnvelope } from './audioGain';
import { encoderConfig, loadExportSettings, type ExportSettings } from './exportSettings';
import { stretchChannels } from './timeStretch';
import { effectiveSpeed, sourceFrameAt, type SpeedPoint, type Timed } from '@/render/speed';
import { audioDecoder, imageDecoder, videoDecoder, type MediaAsset } from './webcodecs';
import { denoiseChain, loadDenoise } from './denoise';
import { loadTextAssets } from './fonts';

export type { Track };

export const exportOptions = {
  audioBitrate: 128e3,
  sampleRate: 48000,
  numberOfChannels: 2
};

/** 优先 AAC，QuickTime 等播放器不支持 MP4 里的 Opus；没有 AAC 编码器（如部分 Linux 版 Chrome）时用 Opus */
export async function exportAudioCodec() {
  const { audioBitrate: bitrate, sampleRate, numberOfChannels } = exportOptions;
  for (const codec of ['aac', 'opus'] as const) {
    if (await canEncodeAudio(codec, { numberOfChannels, sampleRate, bitrate })) return codec;
  }
  return null;
}

export async function isExportSupported(playerSize: Size, settings: ExportSettings = loadExportSettings()) {
  const { VideoEncoder, AudioEncoder } = window;
  if (!VideoEncoder || !AudioEncoder) return false;
  const { width, height, fps, bitrate, videoCodec } = encoderConfig(playerSize, settings);
  const video = await VideoEncoder.isConfigSupported({ codec: videoCodec, width, height, bitrate, framerate: fps });
  return Boolean(video.supported) && await exportAudioCodec() !== null;
}

// 片段在素材中的可见区间与在时间轴上的起点，单位为秒
export function sourceWindow(track: { start: number, end: number, offsetL: number, speed?: number, speedCurve?: readonly SpeedPoint[] }) {
  const { start, end, offsetL } = track;
  const speed = effectiveSpeed(track);
  const from = offsetL / baseFps;
  return { from, to: from + (end - start) * speed / baseFps, offset: start / baseFps, speed };
}

type AudioBuffers = { buffers(from: number, to: number): AsyncIterable<{ buffer: AudioBuffer, timestamp: number }> };
// curve 为曲线变速片段的时间映射，按映射重采样（音调随速度变化）
export type AudioClip = ReturnType<typeof sourceWindow> & { sink: AudioBuffers, envelope: GainEnvelope, curve?: Timed, denoise?: boolean };

export async function audioClips(tracks: Track[], muted?: ReadonlySet<string>) {
  const clips: AudioClip[] = [];
  for (const track of tracks) {
    if (!(track instanceof AudioTrack || track instanceof VideoTrack) || (track as { silent?: boolean }).silent || muted?.has(track.id)) continue;
    // 倒放片段不出声
    if (track instanceof VideoTrack && track.reversed) continue;
    const asset = track instanceof AudioTrack
      ? await audioDecoder.decode({ id: track.source.id })
      : await videoDecoder.decode({ id: track.source.id });
    if (!asset.audioSink) continue;
    const curve = track instanceof VideoTrack && track.speedCurve ? { start: track.start, end: track.end, offsetL: track.offsetL, speed: track.speed, speedCurve: track.speedCurve } : undefined;
    clips.push({ ...sourceWindow(track), sink: asset.audioSink, envelope: gainEnvelope(track), curve, denoise: track.denoise });
  }
  return clips;
}

// 各变速片段的帧偏移，按窗口分段混音时接着上一段算
const stretchOffsets = new WeakMap<AudioClip, number[]>();

/**
 * 变速片段先把素材区间拼成一段再做变速不变调，按原采样率交给混音器重采样。
 * 前后在片段素材范围内多取一点，供首尾帧和相似位置搜索使用。
 */
async function readChannels(sink: AudioBuffers, readFrom: number, readTo: number) {
  const channels: Float32Array[] = [];
  let sampleRate = 0;
  let first = 0;
  for await (const { buffer, timestamp } of sink.buffers(readFrom, readTo)) {
    if (!channels.length) {
      sampleRate = buffer.sampleRate;
      first = Math.round(readFrom * sampleRate);
      const length = Math.round(readTo * sampleRate) - first;
      for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(new Float32Array(length));
    }
    const target = Math.round(timestamp * sampleRate) - first;
    const skip = Math.max(0, -target);
    for (let c = 0; c < channels.length; c++) {
      const data = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1));
      channels[c].set(data.subarray(skip, skip + channels[c].length - Math.max(0, target)), Math.max(0, target));
    }
  }
  return { channels, sampleRate, first };
}

async function stretchedBuffer(context: BaseAudioContext, clip: AudioClip, outputFrom: number, outputTo: number) {
  const { sink, from, to, speed } = clip;
  const margin = 0.02 * speed + 0.1;
  const readFrom = Math.max(from, from + outputFrom * speed - margin);
  const readTo = Math.min(to, from + outputTo * speed + margin);
  const { channels, sampleRate, first } = await readChannels(sink, readFrom, readTo);
  if (!channels.length || !channels[0].length) return null;
  if (!stretchOffsets.has(clip)) stretchOffsets.set(clip, []);
  const start = Math.round(outputFrom * sampleRate);
  const stretched = stretchChannels(channels, speed, sampleRate, {
    origin: Math.round(from * sampleRate) - first,
    outputFrom: start,
    length: Math.round(outputTo * sampleRate) - start,
    offsets: stretchOffsets.get(clip)
  });
  if (!stretched[0].length) return null;
  const buffer = context.createBuffer(stretched.length, stretched[0].length, sampleRate);
  stretched.forEach((channel, c) => buffer.copyToChannel(channel, c));
  return buffer;
}

/** 曲线变速：按时间映射逐个采样取素材位置，线性插值 */
async function curvedBuffer(context: BaseAudioContext, clip: AudioClip, curve: Timed, clipStart: number, clipEnd: number) {
  const sourceAt = (time: number) => Math.min(Math.max(sourceFrameAt(curve, time * baseFps) / baseFps, clip.from), clip.to);
  const readFrom = sourceAt(clipStart);
  const readTo = sourceAt(clipEnd);
  if (!(readTo > readFrom)) return null;
  const { channels, sampleRate, first } = await readChannels(clip.sink, readFrom, readTo);
  if (!channels.length || !channels[0].length) return null;
  const rate = context.sampleRate;
  const length = Math.max(1, Math.round((clipEnd - clipStart) * rate));
  const buffer = context.createBuffer(channels.length, length, rate);
  const positions = Float64Array.from({ length }, (_, index) => sourceAt(clipStart + index / rate) * sampleRate - first);
  channels.forEach((data, c) => {
    const output = new Float32Array(length);
    positions.forEach((position, index) => {
      const at = Math.min(Math.max(position, 0), data.length - 1);
      const low = Math.floor(at);
      const high = Math.min(low + 1, data.length - 1);
      output[index] = data[low] + (data[high] - data[low]) * (at - low);
    });
    buffer.copyToChannel(output, c);
  });
  return buffer;
}

// 按时间窗口混音，避免长时间轴一次性分配整段未压缩音频
const audioWindow = 10;

export async function mixAudio(clips: AudioClip[], start: number, end: number, { numberOfChannels, sampleRate }: { numberOfChannels: number, sampleRate: number } = exportOptions) {
  const context = new OfflineAudioContext(numberOfChannels, Math.max(1, Math.round((end - start) * sampleRate)), sampleRate);
  for (const clip of clips) {
    const { sink, from, to, offset, speed, envelope } = clip;
    const clipStart = Math.max(start, offset);
    const clipEnd = Math.min(end, offset + (to - from) / speed);
    if (clipEnd <= clipStart) continue;
    const gain = context.createGain();
    scheduleGain(gain.gain, envelope, clipStart, clipEnd, start);
    gain.connect(context.destination);
    if (clip.denoise) await loadDenoise(context);
    const input = clip.denoise ? denoiseChain(context, gain).input : gain;
    const sourceFrom = from + (clipStart - offset) * speed;
    const sourceTo = from + (clipEnd - offset) * speed;
    if (clip.curve) {
      const curved = await curvedBuffer(context, clip, clip.curve, clipStart, clipEnd);
      if (!curved) continue;
      const node = context.createBufferSource();
      node.buffer = curved;
      node.connect(input);
      node.start(clipStart - start);
      continue;
    }
    if (speed !== 1) {
      const stretched = await stretchedBuffer(context, clip, clipStart - offset, clipEnd - offset);
      if (!stretched) continue;
      const node = context.createBufferSource();
      node.buffer = stretched;
      node.connect(input);
      node.start(clipStart - start);
      continue;
    }
    for await (const { buffer, timestamp } of sink.buffers(sourceFrom, sourceTo)) {
      const skip = Math.max(0, sourceFrom - timestamp);
      const length = Math.min(buffer.duration - skip, sourceTo - Math.max(timestamp, sourceFrom));
      if (length <= 0) continue;
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.connect(input);
      // offset 与 duration 以素材秒计，开始时间以时间轴秒计
      node.start(clipStart - start + Math.max(0, timestamp - sourceFrom) / speed, skip, length);
    }
  }
  return context.startRendering();
}

// 输出第 index 帧对应的时间轴帧位置，帧率不是 30 时为小数
const timelineFrame = (index: number, fps: number) => index * baseFps / fps;

async function *videoTimes(track: VideoTrack, asset: MediaAsset, fps: number) {
  for (let index = Math.ceil(track.start * fps / baseFps); timelineFrame(index, fps) < track.end; index++) {
    yield asset.sampleTime(track.sourceTime(timelineFrame(index, fps)));
  }
}

export interface RenderOptions {
  /** 每合成一帧调用一次，参数为已完成帧数和总帧数 */
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
  settings?: ExportSettings;
  /** 同一行的前一个片段，见 previousClips */
  previous?: ReadonlyMap<string, Track>;
  /** 隐藏、静音轨道上的片段，见 hiddenClips、mutedClips */
  hidden?: ReadonlySet<string>;
  muted?: ReadonlySet<string>;
  background?: CanvasBackground;
}

export async function renderTimeline(tracks: Track[], playerSize: Size, writable: WritableStream<StreamTargetChunk>, { onProgress, signal, settings = loadExportSettings(), previous, hidden, muted, background }: RenderOptions = {}) {
  const { audioBitrate } = exportOptions;
  const { width, height, fps, bitrate, videoCodec } = encoderConfig(playerSize, settings);
  const frameCount = Math.ceil(Math.max(0, ...tracks.map(track => track.end)) * fps / baseFps);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ctx is null');

  const output = new Output({ format: new Mp4OutputFormat(), target: new StreamTarget(writable) });
  const videoSource = new CanvasSource(canvas, { codec: 'avc', fullCodecString: videoCodec, bitrate });
  const audioCodec = await exportAudioCodec();
  if (!audioCodec) throw new Error('No AAC or Opus audio encoder');
  const audioSource = new AudioBufferSource({ codec: audioCodec, bitrate: audioBitrate });
  output.addVideoTrack(videoSource, { frameRate: fps });
  output.addAudioTrack(audioSource);

  const clips = new Map(tracks.map(track => [track.id, track]));
  const samples = new Map<string, AsyncGenerator<VideoSample | null>>();
  // 导出逐帧顺序推进，每个视频片段使用一个顺序解码器
  const load: FrameLoader = async layer => {
    if (layer.kind === 'image') return imageDecoder.getFrame(layer.sourceId, layer.time, layer.format);
    // 转场中退出的前一个片段已超出自身范围，单独按时间取帧
    if (layer.ghost) return videoDecoder.getFrame(layer.sourceId, layer.time);
    let iterator = samples.get(layer.clipId);
    if (!iterator) {
      const asset = await videoDecoder.decode({ id: layer.sourceId });
      iterator = asset.videoSink.samplesAtTimestamps(videoTimes(clips.get(layer.clipId) as VideoTrack, asset, fps));
      samples.set(layer.clipId, iterator);
    }
    return (await iterator.next()).value ?? null;
  };
  try {
    await loadTextAssets(tracks);
    const audioSources = await audioClips(tracks, muted);
    await output.start();

    const ratio = width / playerSize.width;
    const framesPerWindow = audioWindow * fps;
    for (let frame = 0; frame < frameCount; frame++) {
      signal?.throwIfAborted();
      if (frame % framesPerWindow === 0) {
        await audioSource.add(await mixAudio(audioSources, frame / fps, Math.min(frame + framesPerWindow, frameCount) / fps));
      }
      const scene = buildScene(tracks, timelineFrame(frame, fps), playerSize, { previous, hidden, background });
      const sources = await loadFrameSources(scene, load);
      try {
        drawFrame(ctx, scene, sources, { scale: ratio });
      } finally {
        sources.release();
      }
      await videoSource.add(frame / fps, 1 / fps);
      for (const [clipId, iterator] of samples) {
        if (timelineFrame(frame + 1, fps) >= (clips.get(clipId)?.end ?? 0)) {
          samples.delete(clipId);
          await iterator.return(undefined);
        }
      }
      onProgress?.(frame + 1, frameCount);
    }
    signal?.throwIfAborted();
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  } finally {
    await Promise.all([...samples.values()].map(iterator => iterator.return(undefined).catch(() => {})));
  }
}
