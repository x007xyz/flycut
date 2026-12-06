import { isSpeedCurve, type SpeedPoint } from '@/render/speed';
import { maskShapes, textAligns, transitionKinds, type TextAlign, type Adjust, type Crop, type Mask, type MaskShape, type Transition, type TransitionKind } from '@/render/scene';
import { keyframeEases, type Keyframe, type KeyframeEase } from '@/render/keyframes';
import { isTextEffect } from '@/render/textEffect';
import { cloneDeep } from 'lodash-es';
import { AudioTrack, type AudioSource } from '@/class/AudioTrack';
import { activeAnimations, packAnimations, unpackAnimations, validAnimations, withDefaults, type ClipAnimations } from '@/render/animation';
import { ImageTrack, type ImageSource } from '@/class/ImageTrack';
import { TextTrack, type TextSource } from '@/class/TextTrack';
import { VideoTrack, type VideoSource } from '@/class/VideoTrack';
import type { Track, TrackLineItem } from '@/class/Track';
import { audioDecoder, imageDecoder, videoDecoder } from '@/utils/webcodecs';
import { assetStore, assetUrl, type AssetRecord } from '@/storage/assets';
import { useResourceState } from '@/stores/resourceStore';
import { baseFps } from '@/data/trackConfig';
import { defaultBackground, defaultCanvasRatio, isCanvasBackground, isCanvasRatio, type BackgroundImage, type CanvasBackground, type CanvasRatio } from '@/data/canvas';

export const draftKey = 'flycut.editorDraft';

type Timing = { start: number; end: number; frameCount: number };
type Placement = { centerX: number; centerY: number; scale: number; rotation?: number; flipX?: boolean; flipY?: boolean };
type Visual = { adjust?: Adjust; transition?: Transition; mask?: Mask; opacity?: number; keyframes?: Keyframe[] };
type Size = { width: number; height: number; crop?: Crop } & Visual;
type Animations = { animations?: Partial<ClipAnimations> };
// 音频片段的音量关键帧放在 trim 里，视频片段的关键帧（含音量）放在 placement 里
type Trim = { offsetL: number; offsetR: number; silent?: boolean; denoise?: boolean; volume?: number; fadeIn?: number; fadeOut?: number; speed?: number; keyframes?: Keyframe[]; speedCurve?: SpeedPoint[]; reversed?: boolean };
type MediaSource = AudioSource | ImageSource | VideoSource;

type DraftTrack = Timing & (
    { type: 'audio'; source: Omit<AudioSource, 'url'>; trim: Trim }
  | ({ type: 'video'; source: Omit<VideoSource, 'url'>; trim: Trim; placement: Placement & Size } & Animations)
  | ({ type: 'image'; source: Omit<ImageSource, 'url'>; playOffset?: number; placement: Placement & Size } & Animations)
  | ({ type: 'text'; source: TextSource; placement: Placement & Visual } & Animations)
);

type DraftMarker = { frame: number, label?: string };

interface Draft {
  version: 1;
  trackScale: number;
  playhead: number;
  canvas?: CanvasRatio;
  background?: CanvasBackground;
  markers?: DraftMarker[];
  lines: { type: DraftTrack['type']; main?: boolean; locked?: boolean; visible?: boolean; muted?: boolean; tracks: DraftTrack[] }[];
}

function mediaReference<T extends MediaSource>({ url, ...source }: T) {
  return source;
}

function placementOf({ centerX, centerY, scale, rotation, flipX, flipY }: Placement): Placement {
  return { centerX, centerY, scale, ...(rotation ? { rotation } : {}), ...(flipX ? { flipX } : {}), ...(flipY ? { flipY } : {}) };
}

/** 滤镜、转场、蒙版、不透明度和关键帧，默认值不写入 */
function visualOf({ adjust, transition, mask, opacity = 100, keyframes }: Visual): Visual {
  const adjusted = adjust && (adjust.brightness !== 100 || adjust.contrast !== 100 || adjust.saturation !== 100 || adjust.hue);
  return {
    ...(adjusted ? { adjust: { ...adjust }} : {}),
    ...(transition && transition.kind !== 'none' ? { transition: { ...transition }} : {}),
    ...(mask && mask.shape !== 'none' ? { mask: { ...mask }} : {}),
    ...(opacity !== 100 ? { opacity } : {}),
    ...(keyframes?.length ? { keyframes: keyframes.map(keyframe => ({ ...keyframe })) } : {})
  };
}

function geometryOf(placement: Placement & Size): Placement & Size {
  const { crop } = placement;
  const cropped = crop && (crop.left || crop.top || crop.right || crop.bottom);
  return {
    ...placementOf(placement), width: placement.width, height: placement.height,
    ...(cropped ? { crop: { ...crop }} : {}), ...visualOf(placement)
  };
}

function audioOf({ offsetL, offsetR, silent = false, denoise = false, volume = 100, fadeIn = 0, fadeOut = 0, speed = 1, keyframes }: Trim) {
  return { offsetL, offsetR, silent, denoise, volume, fadeIn, fadeOut, speed, ...(keyframes?.length ? { keyframes: keyframes.map(keyframe => ({ ...keyframe })) } : {}) };
}

function captureBase(track: Track): DraftTrack {
  const { start, end, frameCount } = track;
  const timing = { start, end, frameCount };
  if (track instanceof AudioTrack || track instanceof VideoTrack) {
    const { offsetL, offsetR, silent, denoise, volume, fadeIn, fadeOut, speed } = track;
    const trim = { offsetL, offsetR, silent, volume, fadeIn, fadeOut, speed, ...(denoise ? { denoise } : {}) };
    if (track instanceof AudioTrack) {
      return { ...timing, type: 'audio', source: mediaReference(track.source), trim: audioOf({ ...trim, keyframes: track.keyframes }) };
    }
    const speedEffects = { ...(track.speedCurve ? { speedCurve: track.speedCurve.map(point => ({ ...point })) } : {}), ...(track.reversed ? { reversed: true } : {}) };
    return { ...timing, type: 'video', source: mediaReference(track.source), trim: { ...trim, ...speedEffects }, placement: geometryOf(track) };
  }
  if (track instanceof ImageTrack) {
    return { ...timing, type: 'image', source: mediaReference(track.source), ...(track.playOffset ? { playOffset: track.playOffset } : {}), placement: geometryOf(track) };
  }
  const { name, content, fontSize, fontFamily, fill, effect, bold, italic, align } = track;
  return {
    ...timing, type: 'text',
    source: { name, content, fontSize, fontFamily, fill, effect: cloneDeep(effect), bold: bold || undefined, italic: italic || undefined, align: align !== 'left' ? align : undefined },
    placement: { ...placementOf(track), ...visualOf(track) }
  };
}

function captureTrack(track: Track): DraftTrack {
  const captured = captureBase(track);
  if (track instanceof AudioTrack) return captured;
  const animations = activeAnimations(track.animations);
  return animations ? { ...captured, animations } as DraftTrack : captured;
}

export function captureTimeline(lines: TrackLineItem[]): Draft['lines'] {
  return lines.map(({ type, main, locked, visible, muted, list }) => ({
    type: type as DraftTrack['type'], main, ...(locked ? { locked } : {}), ...(visible === false ? { visible } : {}), ...(muted ? { muted } : {}), tracks: list.map(captureTrack)
  }));
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function numbers(value: unknown, ...keys: string[]) {
  return record(value) && keys.every(key => Number.isFinite(value[key]));
}

type Style = Pick<TextSource, 'fontSize' | 'fontFamily' | 'fill' | 'stroke' | 'textBackgroundColor' | 'effect' | 'bold' | 'italic' | 'align'>;
interface PackedAsset { id: string; n: string; f: string; d?: number; w?: number; h?: number }
interface PackedClip {
  // 素材序号（媒体片段）或文字内容与样式序号（文字片段）
  a?: number; t?: string; n?: string; st?: number;
  s: number; e: number; fc?: number;
  // 曲线变速 [x, y] 点列、倒放
  sc?: number[][]; rv?: number; dn?: number;
  l?: number; r?: number; m?: 1;
  // 音量百分比、淡入淡出秒数
  vo?: number; fi?: number; fo?: number;
  // 播放速度倍数
  sp?: number;
  // 动图从第几帧开始播放
  po?: number;
  x?: number; y?: number; z?: number; w?: number; h?: number;
  // 裁剪百分比 [左, 上, 右, 下]
  cp?: [number, number, number, number];
  // 滤镜 [亮度, 对比度, 饱和度, 色相]
  ad?: [number, number, number, number];
  // 转场 [类型, 时长秒]
  tr?: [string, number];
  // 蒙版 [形状, 大小, 反转 0/1]
  mk?: [string, number, number];
  // 旋转角度；不透明度百分比；关键帧 [[帧, x, y, 缩放, 不透明度, 旋转]]（没有旋转时省略最后一项），视频的帧按素材计
  ro?: number;
  // 翻转：1 左右，2 上下，3 都翻
  fl?: number;
  op?: number;
  // 有音量时在旋转后加一项音量；音频片段为 [[帧, 音量]]
  kf?: number[][];
  // 关键帧缓动，和 kf 一一对应，0 为匀速
  ke?: (KeyframeEase | 0)[];
  // 动画：{ i: 入场, o: 出场, l: 循环 }，见 packAnimations
  an?: ReturnType<typeof packAnimations>;
}
/**
 * v2 工程格式：素材和文字样式各存一份，片段只存序号；默认值（居中、100% 缩放、无裁剪、未静音、
 * 由素材时长推出的帧数）不写入，坐标保留两位小数。
 */
interface PackedDraft {
  v: 2;
  scale: number;
  at: number;
  // 画布比例，默认 9:16 不写入
  cr?: CanvasRatio;
  // 画布背景：颜色、'blur' 或背景图片，默认黑色不写入
  bg?: string | BackgroundImage;
  // 时间轴标记 [帧, 名称?]
  mk?: [number, string?][];
  assets: PackedAsset[];
  styles: Style[];
  // 轨道 m 主轨、lk 锁定、hd 隐藏、mu 静音，都是 1 表示开
  lines: { t: DraftTrack['type']; m?: 1; lk?: 1; hd?: 1; mu?: 1; c: PackedClip[] }[];
}

const round = (value: number) => Math.round(value * 100) / 100;

function defaultFrameCount(item: DraftTrack) {
  if (item.type === 'video') return Math.max(1, Math.round(item.source.duration * baseFps));
  if (item.type === 'audio') return item.source.duration * baseFps;
  return baseFps * 60;
}

function compact<T extends object>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}

function packEases(clip: PackedClip, keyframes: Keyframe[]) {
  if (keyframes.some(keyframe => keyframe.ease)) clip.ke = keyframes.map(keyframe => keyframe.ease ?? 0);
}

function unpackEase(clip: Record<string, unknown>, keyframe: Keyframe, index: number) {
  const ease = Array.isArray(clip.ke) ? clip.ke[index] : undefined;
  return ease ? { ...keyframe, ease } : keyframe;
}

function packBackground(background?: CanvasBackground): Pick<PackedDraft, 'bg'> {
  if (!background) return {};
  if (background.kind === 'blur') return { bg: 'blur' };
  if (background.kind === 'image') return { bg: { ...background.image }};
  return background.color.toLowerCase() === '#000000' ? {} : { bg: background.color };
}

function unpackBackground(bg: unknown): Pick<Draft, 'background'> | Record<string, unknown> {
  if (typeof bg === 'string') return { background: bg === 'blur' ? { kind: 'blur' } : { kind: 'color', color: bg }};
  return record(bg) ? { background: { kind: 'image', image: bg }} : {};
}

function pack({ trackScale, playhead, canvas, background, markers, lines }: Omit<Draft, 'version'>): PackedDraft {
  const assets: PackedAsset[] = [];
  const styles: Style[] = [];
  const indexes = new Map<string, number>();
  function indexOf<T>(list: T[], value: T, prefix: string) {
    const key = prefix + JSON.stringify(value);
    let index = indexes.get(key);
    if (index === undefined) {
      index = list.push(value) - 1;
      indexes.set(key, index);
    }
    return index;
  }

  function packTrack(item: DraftTrack): PackedClip {
    const clip: PackedClip = { s: item.start, e: item.end };
    if (item.frameCount !== defaultFrameCount(item)) clip.fc = item.frameCount;
    if (item.type === 'text') {
      const { name, content, fontSize, fontFamily, fill, stroke, textBackgroundColor, effect, bold, italic, align } = item.source;
      clip.t = content;
      if (name !== content) clip.n = name;
      clip.st = indexOf(styles, compact({ fontSize, fontFamily, fill, stroke, textBackgroundColor, effect, bold, italic, align }), 's');
    } else {
      const { id, name, format } = item.source;
      const source = item.source as Partial<VideoSource>;
      clip.a = indexOf(assets, compact({ id, n: name, f: format, d: source.duration, w: source.width, h: source.height }), 'a');
    }
    if ('trim' in item) {
      if (item.trim.offsetL) clip.l = item.trim.offsetL;
      if (item.trim.offsetR) clip.r = item.trim.offsetR;
      if (item.trim.silent) clip.m = 1;
      if (item.trim.denoise) clip.dn = 1;
      if (item.trim.volume !== undefined && item.trim.volume !== 100) clip.vo = item.trim.volume;
      if (item.trim.fadeIn) clip.fi = item.trim.fadeIn;
      if (item.trim.fadeOut) clip.fo = item.trim.fadeOut;
      if (item.trim.speed !== undefined && item.trim.speed !== 1) clip.sp = item.trim.speed;
      if (item.trim.speedCurve) clip.sc = item.trim.speedCurve.map(({ x, y }) => [round(x), y]);
      if (item.trim.reversed) clip.rv = 1;
      if (item.trim.keyframes?.length) {
        clip.kf = item.trim.keyframes.map(({ frame, volume = 100 }) => [frame, volume].map(round));
        packEases(clip, item.trim.keyframes);
      }
    }
    if (item.type === 'image' && item.playOffset) clip.po = item.playOffset;
    if ('placement' in item) {
      const placement = item.placement as Placement & Partial<Size>;
      if (placement.centerX) clip.x = round(placement.centerX);
      if (placement.centerY) clip.y = round(placement.centerY);
      if (placement.scale !== 100) clip.z = round(placement.scale);
      if (placement.rotation) clip.ro = round(placement.rotation);
      if (placement.flipX || placement.flipY) clip.fl = (placement.flipX ? 1 : 0) + (placement.flipY ? 2 : 0);
      if (placement.width !== undefined && placement.height !== undefined) {
        clip.w = round(placement.width);
        clip.h = round(placement.height);
      }
      if (placement.crop) {
        const { left, top, right, bottom } = placement.crop;
        clip.cp = [left, top, right, bottom].map(round) as PackedClip['cp'];
      }
      if (placement.adjust) {
        const { brightness, contrast, saturation, hue } = placement.adjust;
        clip.ad = [brightness, contrast, saturation, hue].map(round) as PackedClip['ad'];
      }
      if (placement.transition) clip.tr = [placement.transition.kind, placement.transition.duration];
      if (placement.mask) clip.mk = [placement.mask.shape, round(placement.mask.size), placement.mask.invert ? 1 : 0];
      if (placement.opacity !== undefined) clip.op = round(placement.opacity);
      if (placement.keyframes) {
        clip.kf = placement.keyframes.map(({ frame, centerX = 0, centerY = 0, scale = 100, opacity = 100, rotation = 0, volume }) => (volume !== undefined
          ? [frame, centerX, centerY, scale, opacity, rotation, volume]
          : rotation ? [frame, centerX, centerY, scale, opacity, rotation] : [frame, centerX, centerY, scale, opacity]).map(round));
        packEases(clip, placement.keyframes);
      }
    }
    const animations = 'animations' in item ? packAnimations(item.animations) : undefined;
    if (animations) clip.an = animations;
    return clip;
  }

  return {
    v: 2,
    scale: trackScale,
    at: playhead,
    ...(canvas && canvas !== defaultCanvasRatio ? { cr: canvas } : {}),
    ...(markers?.length ? { mk: markers.map(({ frame, label }): [number, string?] => (label ? [frame, label] : [frame])) } : {}),
    ...packBackground(background),
    assets,
    styles,
    lines: lines.map(({ type, main, locked, visible, muted, tracks }) => ({
      t: type, ...(main ? { m: 1 as const } : {}), ...(locked ? { lk: 1 as const } : {}), ...(visible === false ? { hd: 1 as const } : {}), ...(muted ? { mu: 1 as const } : {}),
      c: tracks.map(packTrack)
    }))
  };
}

function unpackVisual(clip: Record<string, unknown>, placement: Record<string, unknown>) {
  if (Array.isArray(clip.ad)) {
    const [brightness, contrast, saturation, hue] = clip.ad;
    placement.adjust = { brightness, contrast, saturation, hue };
  }
  if (Array.isArray(clip.tr)) {
    const [kind, duration] = clip.tr;
    placement.transition = { kind, duration };
  }
  if (Array.isArray(clip.mk)) {
    const [shape, size, invert] = clip.mk;
    placement.mask = { shape, size, invert: invert === 1 };
  }
  if (clip.op !== undefined) placement.opacity = clip.op;
  if (Array.isArray(clip.kf)) {
    placement.keyframes = clip.kf.map((keyframe, index) => unpackEase(clip, Array.isArray(keyframe)
      ? { frame: keyframe[0], centerX: keyframe[1], centerY: keyframe[2], scale: keyframe[3], opacity: keyframe[4], rotation: keyframe[5] ?? 0, ...(keyframe.length > 6 ? { volume: keyframe[6] } : {}) }
      : keyframe, index));
  }
  return placement;
}

function unpack(packed: Record<string, unknown>): Draft {
  const { assets, styles, lines } = packed;
  if (!numbers(packed, 'scale', 'at') || !Array.isArray(assets) || !Array.isArray(styles) || !Array.isArray(lines)) {
    throw new Error('Invalid FlyCut project');
  }
  function unpackClip(type: unknown, clip: unknown) {
    if (!record(clip)) throw new Error('Invalid clip');
    const timing = { start: clip.s, end: clip.e };
    const placement = { centerX: clip.x ?? 0, centerY: clip.y ?? 0, scale: clip.z ?? 100, ...(clip.ro ? { rotation: clip.ro } : {}), ...(typeof clip.fl === 'number' && clip.fl & 1 ? { flipX: true } : {}), ...(typeof clip.fl === 'number' && clip.fl & 2 ? { flipY: true } : {}) };
    if (type === 'text') {
      const style = (styles as unknown[])[clip.st as number];
      if (!record(style)) throw new Error('Invalid text style');
      return compact({
        ...timing, frameCount: clip.fc ?? baseFps * 60, type, source: { ...style, name: clip.n ?? clip.t, content: clip.t }, placement: unpackVisual(clip, placement),
        animations: unpackAnimations(clip.an)
      });
    }
    const asset = (assets as unknown[])[clip.a as number];
    if (!record(asset)) throw new Error('Invalid asset reference');
    const source = compact({ id: asset.id, name: asset.n, format: asset.f, duration: asset.d, width: asset.w, height: asset.h });
    const item: Record<string, unknown> = { ...timing, type, source };
    if (type === 'image' && clip.po) item.playOffset = clip.po;
    if (type !== 'image') item.trim = { offsetL: clip.l ?? 0, offsetR: clip.r ?? 0, silent: clip.m === 1, volume: clip.vo ?? 100, fadeIn: clip.fi ?? 0, fadeOut: clip.fo ?? 0, speed: clip.sp ?? 1 };
    if (type === 'video' && Array.isArray(clip.sc)) (item.trim as Trim).speedCurve = clip.sc.map(point => (Array.isArray(point) ? { x: point[0], y: point[1] } : point));
    if (type === 'video' && clip.rv === 1) (item.trim as Trim).reversed = true;
    if (type !== 'image' && clip.dn === 1) (item.trim as Trim).denoise = true;
    if (type === 'audio' && Array.isArray(clip.kf)) {
      (item.trim as Trim).keyframes = clip.kf.map((keyframe, index) => unpackEase(clip, Array.isArray(keyframe) ? { frame: keyframe[0], volume: keyframe[1] } : keyframe, index));
    }
    if (type !== 'audio') {
      item.placement = { ...placement, width: clip.w, height: clip.h };
      if (Array.isArray(clip.cp)) {
        const [left, top, right, bottom] = clip.cp;
        (item.placement as Record<string, unknown>).crop = { left, top, right, bottom };
      }
      unpackVisual(clip, item.placement as Record<string, unknown>);
      if (clip.an !== undefined) item.animations = unpackAnimations(clip.an);
    }
    item.frameCount = clip.fc ?? defaultFrameCount(item as unknown as DraftTrack);
    return item;
  }
  return {
    version: 1,
    trackScale: packed.scale as number,
    playhead: packed.at as number,
    canvas: packed.cr,
    ...(Array.isArray(packed.mk) ? { markers: packed.mk.map(item => (Array.isArray(item) ? { frame: item[0], ...(item[1] === undefined ? {} : { label: item[1] }) } : item)) } : {}),
    ...unpackBackground(packed.bg),
    lines: lines.map(line => {
      if (!record(line) || !Array.isArray(line.c)) throw new Error('Invalid line');
      return { type: line.t, main: line.m === 1 ? true : undefined, ...(line.lk === 1 ? { locked: true } : {}), ...(line.hd === 1 ? { visible: false } : {}), ...(line.mu === 1 ? { muted: true } : {}), tracks: line.c.map(clip => unpackClip(line.t, clip)) };
    })
  } as Draft;
}

export function encodeDraft(lines: Draft['lines'], trackScale: number, playhead: number, canvas: CanvasRatio = defaultCanvasRatio, background = defaultBackground(), markers: readonly DraftMarker[] = []) {
  return JSON.stringify(pack({ trackScale, playhead, canvas, background, markers: markers.map(({ frame, label }) => ({ frame, ...(label ? { label } : {}) })), lines }));
}

/** 工程引用的素材 id，包括背景图片 */
export function assetIdsOf(lines: Draft['lines'], background?: CanvasBackground) {
  const ids = lines.flatMap(({ tracks }) => tracks.flatMap(item => (item.type === 'text' ? [] : [item.source.id])));
  return [...new Set(background?.kind === 'image' ? [...ids, background.image.id] : ids)];
}

function strings(value: Record<string, unknown>, ...keys: string[]) {
  return keys.every(key => typeof value[key] === 'string');
}

function optionalString(value: unknown) {
  return value === undefined || typeof value === 'string';
}

function validKeyframes(keyframes: unknown, ...required: string[]) {
  return Array.isArray(keyframes) && keyframes.every(keyframe => numbers(keyframe, ...required)
    && (keyframe.volume === undefined || (Number.isFinite(keyframe.volume) && keyframe.volume >= 0))
    && (keyframe.ease === undefined || keyframeEases.some(({ value }) => value === keyframe.ease)));
}

function validVisual(placement: unknown) {
  const adjust = record(placement) ? placement.adjust : undefined;
  if (adjust !== undefined && !(numbers(adjust, 'hue') && ['brightness', 'contrast', 'saturation'].every(key => (adjust as Record<string, number>)[key] >= 0))) return false;
  const transition = record(placement) ? placement.transition : undefined;
  if (transition !== undefined && !(record(transition) && transitionKinds.includes(transition.kind as TransitionKind)
    && Number.isFinite(transition.duration) && (transition.duration as number) > 0)) return false;
  const mask = record(placement) ? placement.mask : undefined;
  if (mask !== undefined && !(record(mask) && maskShapes.includes(mask.shape as MaskShape) && typeof mask.invert === 'boolean'
    && Number.isFinite(mask.size) && (mask.size as number) > 0 && (mask.size as number) <= 100)) return false;
  const opacity = record(placement) ? placement.opacity : undefined;
  if (opacity !== undefined && !(Number.isFinite(opacity) && (opacity as number) >= 0 && (opacity as number) <= 100)) return false;
  const keyframes = record(placement) ? placement.keyframes : undefined;
  if (keyframes !== undefined && !validKeyframes(keyframes, 'frame', 'centerX', 'centerY', 'scale', 'opacity')) return false;
  return true;
}

function validTrack(track: unknown, type: string) {
  if (!record(track) || track.type !== type || !numbers(track, 'start', 'end', 'frameCount')) return false;
  const { source, placement, trim, animations } = track;
  if (!record(source) || !strings(source, 'name')) return false;
  if (animations !== undefined && (type === 'audio' || !validAnimations(animations))) return false;
  if (type === 'text') {
    return numbers(placement, 'centerX', 'centerY', 'scale') && numbers(source, 'fontSize')
      && strings(source, 'content', 'fill', 'fontFamily')
      && optionalString(source.stroke) && optionalString(source.textBackgroundColor)
      && (source.effect === undefined || isTextEffect(source.effect))
      && ['bold', 'italic'].every(key => source[key] === undefined || typeof source[key] === 'boolean')
      && (source.align === undefined || textAligns.includes(source.align as TextAlign))
      && validVisual(placement);
  }
  // Media references are content hashes from the importers, not filesystem paths.
  if (typeof source.id !== 'string' || !/^[a-f0-9]{64}$/.test(source.id) || !strings(source, 'format')) return false;
  if (type === 'image' && track.playOffset !== undefined && !(Number.isFinite(track.playOffset) && (track.playOffset as number) >= 0)) return false;
  if (type !== 'image' && (!numbers(source, 'duration') || !record(trim) || !numbers(trim, 'offsetL', 'offsetR')
    || (trim.silent !== undefined && typeof trim.silent !== 'boolean')
    || (trim.denoise !== undefined && typeof trim.denoise !== 'boolean')
    || ['volume', 'fadeIn', 'fadeOut'].some(key => trim[key] !== undefined && !(Number.isFinite(trim[key]) && (trim[key] as number) >= 0))
    || (trim.speed !== undefined && !(Number.isFinite(trim.speed) && (trim.speed as number) > 0))
    || (trim.keyframes !== undefined && !validKeyframes(trim.keyframes, 'frame', 'volume'))
    || (trim.speedCurve !== undefined && !isSpeedCurve(trim.speedCurve))
    || (trim.reversed !== undefined && typeof trim.reversed !== 'boolean'))) return false;
  const crop = record(placement) ? placement.crop : undefined;
  if (crop !== undefined && !(record(crop) && ['left', 'top', 'right', 'bottom'].every(key => Number.isFinite(crop[key]) && (crop[key] as number) >= 0 && (crop[key] as number) < 100))) return false;
  if (!validVisual(placement)) return false;
  return type === 'audio' || (numbers(source, 'width', 'height') && numbers(placement, 'centerX', 'centerY', 'scale', 'width', 'height'));
}

export function parseDraft(json: string): Draft {
  const parsed = JSON.parse(json) as unknown;
  const draft = record(parsed) && parsed.v === 2 ? unpack(parsed) : parsed;
  if (!record(draft) || draft.version !== 1 || !numbers(draft, 'trackScale', 'playhead') || !Array.isArray(draft.lines)
    || (draft.canvas !== undefined && !isCanvasRatio(draft.canvas))
    || (draft.background !== undefined && !isCanvasBackground(draft.background))
    || (draft.markers !== undefined && !(Array.isArray(draft.markers) && draft.markers.every(marker => record(marker) && typeof marker.frame === 'number'
      && Number.isFinite(marker.frame) && marker.frame >= 0 && (marker.label === undefined || typeof marker.label === 'string'))))
    || !draft.lines.every(line => record(line) && typeof line.type === 'string' && ['video', 'audio', 'image', 'text'].includes(line.type)
      && (line.main === undefined || typeof line.main === 'boolean')
      && Array.isArray(line.tracks) && line.tracks.every(track => validTrack(track, line.type as string)))) {
    throw new Error('Invalid or unsupported FlyCut draft');
  }
  return draft as unknown as Draft;
}

/** 校验工程数据（v1 草稿或 v2 工程），失败时抛错 */
export function validateDraft(json: string) {
  parseDraft(json);
}

export async function restoreDraft(json: string) {
  const draft = parseDraft(json);
  const media = new Map<string, Promise<string>>();
  let missingMedia = false;

  async function restoreMedia(type: 'audio' | 'image' | 'video', source: Record<string, unknown> & { id: string, name: string, format: string }) {
    const { id, format } = source;
    const file = await assetStore.file(id);
    // 旧版本缓存的素材没有元信息，按草稿里的信息补上，使其出现在素材库中
    if (!await assetStore.meta(id)) {
      const num = (key: string) => (Number.isFinite(source[key]) ? source[key] as number : 0);
      const asset: AssetRecord = {
        id, kind: type, name: source.name, format, size: file.size,
        duration: num('duration'), width: num('width'), height: num('height'), createdAt: Date.now()
      };
      await assetStore.putMeta(asset);
      useResourceState().add(asset);
    }
    const decoder = { audio: audioDecoder, image: imageDecoder, video: videoDecoder }[type];
    await decoder.decode({ id, type: format });
    return type === 'image' ? id : assetUrl(id, format);
  }

  async function restoreTrack(item: DraftTrack): Promise<Track | null> {
    const { start, end, frameCount, type } = item;
    const timing = { start, end, frameCount };
    if (type === 'text') {
      return Object.assign(new TextTrack(item.source, start), timing, placementOf(item.placement), visualOf(item.placement), { animations: withDefaults(item.animations) });
    }

    const { id, format } = item.source;
    const key = `${type}:${id}`;
    let url: string;
    try {
      let asset = media.get(key);
      if (!asset) {
        asset = restoreMedia(type, item.source);
        media.set(key, asset);
      }
      url = await asset;
    } catch {
      missingMedia = true;
      return null;
    }

    // Constructors allocate fresh IDs, avoiding collisions with newly inserted clips.
    if (type === 'audio') {
      return Object.assign(new AudioTrack({ ...item.source, url }, start), timing, audioOf(item.trim));
    }
    if (type === 'image') {
      return Object.assign(new ImageTrack({ ...item.source, url }, start), timing, geometryOf(item.placement), { playOffset: item.playOffset ?? 0, animations: withDefaults(item.animations) });
    }
    return Object.assign(new VideoTrack({ ...item.source, url }, start), timing, geometryOf(item.placement), {
      ...audioOf(item.trim), animations: withDefaults(item.animations),
      speedCurve: item.trim.speedCurve?.map(point => ({ ...point })), reversed: item.trim.reversed ?? false
    });
  }

  let background = draft.background ?? defaultBackground();
  if (background.kind === 'image') {
    try {
      await restoreMedia('image', { ...background.image });
    } catch {
      missingMedia = true;
      background = defaultBackground();
    }
  }

  const lines: TrackLineItem[] = await Promise.all(draft.lines.map(async({ type, main, locked, visible, muted, tracks }) => ({
    type,
    main,
    ...(locked ? { locked } : {}),
    ...(visible === false ? { visible } : {}),
    ...(muted ? { muted } : {}),
    list: (await Promise.all(tracks.map(restoreTrack))).filter((track): track is Track => track !== null)
  })));

  return { trackScale: draft.trackScale, playhead: draft.playhead, canvas: draft.canvas ?? defaultCanvasRatio, background, markers: draft.markers ?? [], lines: lines.filter(({ list, main }) => list.length || main), missingMedia };
}
