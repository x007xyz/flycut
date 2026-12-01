import { baseFps } from '@/data/trackConfig';

export interface GainSettings {
  start: number;
  end: number;
  /** 音量百分比，100 为原音量 */
  volume?: number;
  /** 淡入、淡出时长，单位秒 */
  fadeIn?: number;
  fadeOut?: number;
}

/** 片段的增益包络：按时间轴秒数排列的折线顶点 [时间, 增益] */
export type GainEnvelope = [number, number][];

export function gainEnvelope({ start, end, volume = 100, fadeIn = 0, fadeOut = 0 }: GainSettings): GainEnvelope {
  const from = start / baseFps;
  const to = end / baseFps;
  const level = volume / 100;
  // 淡入淡出之和超过片段长度时按比例缩短
  const fit = Math.min(1, (to - from) / ((fadeIn + fadeOut) || 1));
  const fadeInEnd = from + fadeIn * fit;
  const fadeOutStart = to - fadeOut * fit;
  return [[from, fadeIn ? 0 : level], [fadeInEnd, level], [fadeOutStart, level], [to, fadeOut ? 0 : level]];
}

export function gainAt(envelope: GainEnvelope, time: number) {
  if (time <= envelope[0][0]) return envelope[0][1];
  for (let i = 1; i < envelope.length; i++) {
    const [t1, v1] = envelope[i];
    if (time <= t1) {
      const [t0, v0] = envelope[i - 1];
      return t1 === t0 ? v1 : v0 + (v1 - v0) * (time - t0) / (t1 - t0);
    }
  }
  return envelope[envelope.length - 1][1];
}

/** 在 [from, to] 区间内按包络安排增益变化，时间以 origin 为 0 点 */
export function scheduleGain(param: AudioParam, envelope: GainEnvelope, from: number, to: number, origin: number) {
  param.setValueAtTime(gainAt(envelope, from), from - origin);
  for (const [time, value] of envelope) {
    if (time > from && time < to) param.linearRampToValueAtTime(value, time - origin);
  }
  param.linearRampToValueAtTime(gainAt(envelope, to), to - origin);
}

let context: AudioContext | undefined;
interface ElementRoute { source: MediaElementAudioSourceNode, gain: GainNode, connected: boolean }
const elementRoutes = new WeakMap<HTMLMediaElement, ElementRoute>();

/** 预览播放时设置媒体元素的增益，通过 Web Audio 支持超过 100% 的音量 */
export function setElementGain(element: HTMLMediaElement, gain: number) {
  context ??= new AudioContext();
  let route = elementRoutes.get(element);
  if (!route) {
    route = { source: context.createMediaElementSource(element), gain: context.createGain(), connected: false };
    elementRoutes.set(element, route);
  }
  if (!route.connected) {
    route.source.connect(route.gain).connect(context.destination);
    route.connected = true;
  }
  if (context.state === 'suspended') context.resume().catch(() => {});
  route.gain.gain.value = gain;
}

/** 暂停时断开：撤销会丢弃旧片段的媒体元素，仍连在音频图上的节点不会被回收 */
export function releaseElementGain(element: HTMLMediaElement | null) {
  const route = element && elementRoutes.get(element);
  if (!route?.connected) return;
  route.source.disconnect();
  route.gain.disconnect();
  route.connected = false;
}

/** 预览按片段速度播放；导出用 AudioBufferSourceNode.playbackRate 变速会同时变调，预览也不保持音高，两者听感一致 */
export function playAtSpeed(element: HTMLMediaElement, speed: number) {
  element.preservesPitch = false;
  element.playbackRate = speed;
  element.play();
}
