import { baseFps } from '@/data/trackConfig';
import { keyframeSamples, valueAt, type Keyframe } from '@/render/keyframes';
import { denoiseChain, loadDenoise } from './denoise';

export interface GainSettings {
  start: number;
  end: number;
  /** 音量百分比，100 为原音量 */
  volume?: number;
  /** 淡入、淡出时长，单位秒 */
  fadeIn?: number;
  fadeOut?: number;
  /** 音量关键帧，帧按素材计（需要 offsetL、speed 换算） */
  keyframes?: Keyframe[];
  offsetL?: number;
  speed?: number;
}

/** 片段的增益包络：按时间轴秒数排列的折线顶点 [时间, 增益] */
export type GainEnvelope = [number, number][];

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

function fadesOf({ start, end, fadeIn = 0, fadeOut = 0 }: GainSettings) {
  const from = start / baseFps;
  const to = end / baseFps;
  // 淡入淡出之和超过片段长度时按比例缩短
  const fit = Math.min(1, (to - from) / ((fadeIn + fadeOut) || 1));
  const fadeInEnd = from + fadeIn * fit;
  const fadeOutStart = to - fadeOut * fit;
  const fades: GainEnvelope = [[from, fadeIn ? 0 : 1], [fadeInEnd, 1], [fadeOutStart, 1], [to, fadeOut ? 0 : 1]];
  return { from, to, fadeInEnd, fadeOutStart, fades };
}

function volumeKeyed(settings: GainSettings): settings is GainSettings & { keyframes: Keyframe[] } {
  return Boolean(settings.keyframes?.some(keyframe => keyframe.volume !== undefined));
}

/** 某一时刻（时间轴秒数）的增益，预览每帧调用，不生成整段包络 */
export function clipGainAt(settings: GainSettings, time: number) {
  const level = volumeKeyed(settings) ? valueAt(settings, time * baseFps, 'volume') : settings.volume ?? 100;
  return level / 100 * gainAt(fadesOf(settings).fades, time);
}

export function gainEnvelope(settings: GainSettings): GainEnvelope {
  const { start, end, volume = 100 } = settings;
  const { from, to, fadeInEnd, fadeOutStart, fades } = fadesOf(settings);
  if (!volumeKeyed(settings)) return fades.map(([time, gain]) => [time, gain * volume / 100]);
  // 有音量关键帧时，关键帧音量乘以淡入淡出；两者叠加或有缓动时不是直线，每段内多取几个点近似
  const track = settings;
  const levelAt = (time: number) => clipGainAt(track, time);
  const marks = [...new Set([from, fadeInEnd, fadeOutStart, to, ...keyframeSamples(track, start, end).map(frame => frame / baseFps)])]
    .filter(time => time >= from && time <= to).sort((a, b) => a - b);
  const steps = 4;
  return marks.flatMap((time, index): GainEnvelope => {
    const following = marks[index + 1];
    if (following === undefined) return [[time, levelAt(time)]];
    return Array.from({ length: steps }, (_, step) => time + (following - time) * step / steps).map(at => [at, levelAt(at)]);
  });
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
const denoiseReady = new WeakSet<BaseAudioContext>();
interface ElementRoute { source: MediaElementAudioSourceNode, gain: GainNode, connected: boolean, denoise?: AudioNode[] }
const elementRoutes = new WeakMap<HTMLMediaElement, ElementRoute>();

function disconnect(route: ElementRoute) {
  route.source.disconnect();
  route.gain.disconnect();
  // 断开后通知噪声门结束，否则处理器一直保持运行，下次播放又新建一个
  route.denoise?.forEach(node => {
    node.disconnect();
    if ('port' in node) (node as AudioWorkletNode).port.postMessage('stop');
  });
  route.denoise = undefined;
  route.connected = false;
}

/** 预览播放时设置媒体元素的增益，通过 Web Audio 支持超过 100% 的音量 */
export function setElementGain(element: HTMLMediaElement, gain: number, denoise = false) {
  context ??= new AudioContext();
  let route = elementRoutes.get(element);
  if (!route) {
    route = { source: context.createMediaElementSource(element), gain: context.createGain(), connected: false };
    elementRoutes.set(element, route);
  }
  // 噪声门模块加载完成前先直连，加载后下一帧切到降噪链
  const ready = denoise && denoiseReady.has(context);
  if (denoise && !ready) {
    const target = context;
    loadDenoise(target)
      .then(() => denoiseReady.add(target))
      .catch(() => {});
  }
  if (route.connected && ready !== Boolean(route.denoise)) disconnect(route);
  if (!route.connected) {
    route.denoise = ready ? denoiseChain(context, route.gain).nodes : undefined;
    route.source.connect(route.denoise?.[0] ?? route.gain);
    route.gain.connect(context.destination);
    route.connected = true;
  }
  if (context.state === 'suspended') context.resume().catch(() => {});
  route.gain.gain.value = gain;
}

/** 暂停时断开：撤销会丢弃旧片段的媒体元素，仍连在音频图上的节点不会被回收 */
export function releaseElementGain(element: HTMLMediaElement | null) {
  const route = element && elementRoutes.get(element);
  if (!route?.connected) return;
  disconnect(route);
}

/** 预览按片段速度播放并保持音高；导出用 timeStretch 做同样的变速不变调 */
export function playAtSpeed(element: HTMLMediaElement, speed: number) {
  element.preservesPitch = true;
  element.playbackRate = speed;
  element.play();
}
