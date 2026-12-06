import { AudioTrack } from '@/class/AudioTrack';
import { VideoTrack } from '@/class/VideoTrack';
import { baseFps } from '@/data/trackConfig';
import { timelineFrameAt } from '@/render/speed';
import { useMarkerState } from '@/stores/markerState';
import { detectBeats } from './beats';
import { audioDecoder, videoDecoder } from './webcodecs';

export const canDetectBeats = (track: unknown): track is AudioTrack | VideoTrack => track instanceof AudioTrack || (track instanceof VideoTrack && !track.reversed);

// 先降采样到约 11kHz 再检测，长音频也不会占用太多内存
const analysisRate = 11025;

/** 检测片段可见范围内的节拍，在时间轴上加标记，返回节拍所在的时间轴帧 */
export async function detectClipBeats(track: AudioTrack | VideoTrack) {
  const asset = track instanceof AudioTrack ? await audioDecoder.decode({ id: track.source.id }) : await videoDecoder.decode({ id: track.source.id });
  const sink = asset.audioSink;
  if (!sink) throw new Error('This clip has no audio');
  // 前后多分析 0.1 秒，片段开头或结尾正好是节拍时也能和前后比较
  const visibleFrom = track.offsetL / baseFps;
  const visibleTo = (track.frameCount - track.offsetR) / baseFps;
  const from = Math.max(0, visibleFrom - 0.1);
  const to = visibleTo + 0.1;
  let samples = new Float32Array(0);
  let rate = analysisRate;
  for await (const { buffer, timestamp } of sink.buffers(from, to)) {
    const step = Math.max(1, Math.floor(buffer.sampleRate / analysisRate));
    rate = buffer.sampleRate / step;
    if (!samples.length) samples = new Float32Array(Math.ceil((to - from) * rate) + 1);
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));
    for (let index = 0; index + step <= buffer.length; index += step) {
      const target = Math.round((timestamp + index / buffer.sampleRate - from) * rate);
      if (target >= 0 && target < samples.length) {
        let sum = 0;
        channels.forEach(data => {
          for (let offset = 0; offset < step; offset++) sum += data[index + offset];
        });
        samples[target] = sum / step / channels.length;
      }
    }
  }
  const markers = useMarkerState();
  const beats = detectBeats(samples, rate, 0.25, [visibleFrom - from, visibleTo - from])
    .map(time => Math.round(timelineFrameAt(track, (from + time) * baseFps)))
    .filter(frame => frame >= track.start && frame < track.end);
  const unique = [...new Set(beats)];
  unique.forEach(frame => markers.add(frame));
  return unique;
}
