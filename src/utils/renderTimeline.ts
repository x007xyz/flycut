/* eslint-disable no-await-in-loop, no-continue -- frames are rendered and encoded in order */
import {
  AudioBufferSource,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  type StreamTargetChunk,
  type VideoSample
} from 'mediabunny';
import { AudioTrack } from '@/class/AudioTrack';
import { VideoTrack } from '@/class/VideoTrack';
import { baseFps } from '@/data/trackConfig';
import { buildScene, type Size, type Track } from '@/render/scene';
import { drawFrame, loadFrameSources, type FrameLoader } from '@/render/drawFrame';
import { gainEnvelope, scheduleGain, type GainEnvelope } from './audioGain';
import { encoderConfig, loadExportSettings, type ExportSettings } from './exportSettings';
import { audioDecoder, imageDecoder, videoDecoder, type MediaAsset } from './webcodecs';

export type { Track };

export const exportOptions = {
  audioBitrate: 128e3,
  sampleRate: 48000,
  numberOfChannels: 2
};

export async function isExportSupported(playerSize: Size, settings: ExportSettings = loadExportSettings()) {
  const { VideoEncoder, AudioEncoder } = window;
  if (!VideoEncoder || !AudioEncoder) return false;
  const { width, height, fps, bitrate, videoCodec } = encoderConfig(playerSize, settings);
  const { audioBitrate, sampleRate, numberOfChannels } = exportOptions;
  const video = await VideoEncoder.isConfigSupported({ codec: videoCodec, width, height, bitrate, framerate: fps });
  if (!video.supported) return false;
  const audio = await AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate, numberOfChannels, bitrate: audioBitrate });
  return Boolean(audio.supported);
}

// 片段在素材中的可见区间与在时间轴上的起点，单位为秒
export function sourceWindow({ start, end, offsetL, speed = 1 }: { start: number, end: number, offsetL: number, speed?: number }) {
  const from = offsetL / baseFps;
  return { from, to: from + (end - start) * speed / baseFps, offset: start / baseFps, speed };
}

type AudioBuffers = { buffers(from: number, to: number): AsyncIterable<{ buffer: AudioBuffer, timestamp: number }> };
export type AudioClip = ReturnType<typeof sourceWindow> & { sink: AudioBuffers, envelope: GainEnvelope };

export async function audioClips(tracks: Track[]) {
  const clips: AudioClip[] = [];
  for (const track of tracks) {
    if (!(track instanceof AudioTrack || track instanceof VideoTrack) || (track as { silent?: boolean }).silent) continue;
    const asset = track instanceof AudioTrack
      ? await audioDecoder.decode({ id: track.source.id })
      : await videoDecoder.decode({ id: track.source.id });
    if (asset.audioSink) clips.push({ ...sourceWindow(track), sink: asset.audioSink, envelope: gainEnvelope(track) });
  }
  return clips;
}

// 按时间窗口混音，避免长时间轴一次性分配整段未压缩音频
const audioWindow = 10;

export async function mixAudio(clips: AudioClip[], start: number, end: number, { numberOfChannels, sampleRate }: { numberOfChannels: number, sampleRate: number } = exportOptions) {
  const context = new OfflineAudioContext(numberOfChannels, Math.max(1, Math.round((end - start) * sampleRate)), sampleRate);
  for (const { sink, from, to, offset, speed, envelope } of clips) {
    const clipStart = Math.max(start, offset);
    const clipEnd = Math.min(end, offset + (to - from) / speed);
    if (clipEnd <= clipStart) continue;
    const gain = context.createGain();
    scheduleGain(gain.gain, envelope, clipStart, clipEnd, start);
    gain.connect(context.destination);
    const sourceFrom = from + (clipStart - offset) * speed;
    const sourceTo = from + (clipEnd - offset) * speed;
    for await (const { buffer, timestamp } of sink.buffers(sourceFrom, sourceTo)) {
      const skip = Math.max(0, sourceFrom - timestamp);
      const length = Math.min(buffer.duration - skip, sourceTo - Math.max(timestamp, sourceFrom));
      if (length <= 0) continue;
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.playbackRate.value = speed;
      node.connect(gain);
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
}

export async function renderTimeline(tracks: Track[], playerSize: Size, writable: WritableStream<StreamTargetChunk>, { onProgress, signal, settings = loadExportSettings(), previous }: RenderOptions = {}) {
  const { audioBitrate } = exportOptions;
  const { width, height, fps, bitrate, videoCodec } = encoderConfig(playerSize, settings);
  const frameCount = Math.ceil(Math.max(0, ...tracks.map(track => track.end)) * fps / baseFps);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ctx is null');

  const output = new Output({ format: new Mp4OutputFormat(), target: new StreamTarget(writable) });
  const videoSource = new CanvasSource(canvas, { codec: 'avc', fullCodecString: videoCodec, bitrate });
  const audioSource = new AudioBufferSource({ codec: 'opus', bitrate: audioBitrate });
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
    const audioSources = await audioClips(tracks);
    await output.start();

    const ratio = width / playerSize.width;
    const framesPerWindow = audioWindow * fps;
    for (let frame = 0; frame < frameCount; frame++) {
      signal?.throwIfAborted();
      if (frame % framesPerWindow === 0) {
        await audioSource.add(await mixAudio(audioSources, frame / fps, Math.min(frame + framesPerWindow, frameCount) / fps));
      }
      const scene = buildScene(tracks, timelineFrame(frame, fps), playerSize, { previous });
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
