import { backgroundColor, coverRect, defaultBackground, type CanvasBackground } from '@/data/canvas';
import type { AudioTrack } from '@/class/AudioTrack';
import { ImageTrack } from '@/class/ImageTrack';
import type { TextTrack } from '@/class/TextTrack';
import { VideoTrack } from '@/class/VideoTrack';
import { baseFps } from '@/data/trackConfig';
import { motionAt, type Motion } from './animation';
import { poseAt } from './keyframes';
import type { TextEffect } from './textEffect';

export type Track = AudioTrack | ImageTrack | TextTrack | VideoTrack;
export type Size = { width: number, height: number };
export type Rect = { x: number, y: number, width: number, height: number };
// 四边各裁掉的百分比
export type Crop = { left: number, top: number, right: number, bottom: number };
// 蒙版只保留形状内的画面，size 为形状相对片段画面的百分比，invert 时保留形状外的画面
export const maskShapes = ['none', 'linear', 'mirror', 'ellipse', 'rect', 'heart', 'star'] as const;
export type MaskShape = typeof maskShapes[number];
export type Mask = { shape: MaskShape, size: number, invert: boolean };
export const noMask = (): Mask => ({ shape: 'none', size: 60, invert: false });
export const maskOptions: { value: MaskShape, label: string }[] = [
  { value: 'none', label: '无' },
  { value: 'linear', label: '线性' },
  { value: 'mirror', label: '镜面' },
  { value: 'ellipse', label: '圆形' },
  { value: 'rect', label: '矩形' },
  { value: 'heart', label: '爱心' },
  { value: 'star', label: '星形' }
];
// 片段开头与同一行前一个片段之间的转场
export const transitionKinds = ['none', 'fade', 'wipe', 'slide', 'zoom', 'slideRight', 'slideUp', 'slideDown', 'spin', 'blur'] as const;
export type TransitionKind = typeof transitionKinds[number];
export type Transition = { kind: TransitionKind, duration: number };
export const noTransition = (): Transition => ({ kind: 'none', duration: 0.5 });
export const transitionOptions: { value: TransitionKind, label: string }[] = [
  { value: 'none', label: '无' },
  { value: 'fade', label: '叠化' },
  { value: 'wipe', label: '擦除' },
  { value: 'slide', label: '推出' },
  { value: 'zoom', label: '放大' },
  { value: 'slideRight', label: '右推' },
  { value: 'slideUp', label: '上推' },
  { value: 'slideDown', label: '下推' },
  { value: 'spin', label: '旋转' },
  { value: 'blur', label: '模糊' }
];
export const noCrop = (): Crop => ({ left: 0, top: 0, right: 0, bottom: 0 });
// 滤镜调色：亮度、对比度、饱和度为百分比（100 为原样），色相为旋转角度
export type Adjust = { brightness: number, contrast: number, saturation: number, hue: number };
export const noAdjust = (): Adjust => ({ brightness: 100, contrast: 100, saturation: 100, hue: 0 });

/** 转成 canvas / CSS 的 filter 字符串，原样时返回空字符串 */
export function adjustFilter({ brightness, contrast, saturation, hue }: Adjust) {
  return [
    brightness !== 100 && `brightness(${brightness}%)`,
    contrast !== 100 && `contrast(${contrast}%)`,
    saturation !== 100 && `saturate(${saturation}%)`,
    hue && `hue-rotate(${hue}deg)`
  ].filter(Boolean).join(' ');
}

export const textAligns = ['left', 'center', 'right'] as const;
export type TextAlign = typeof textAligns[number];
export const alignOptions: { value: TextAlign, label: string }[] = [
  { value: 'left', label: '左对齐' },
  { value: 'center', label: '居中' },
  { value: 'right', label: '右对齐' }
];

export interface TextStyle {
  content: string,
  fontSize: number,
  fontFamily: string,
  effect: TextEffect,
  bold?: boolean,
  italic?: boolean,
  align?: TextAlign
}

// rotate 为片段自身的顺时针旋转角度，flipX、flipY 为左右、上下翻转；motion 为动画叠加在基础位置上的变换：x、y 为像素偏移，围绕图层中心缩放和旋转
export type Layer = (
  | { kind: 'video', clipId: string, sourceId: string, time: number, rect: Rect, crop?: Crop, filter?: string, mask?: Mask }
  | { kind: 'image', clipId: string, sourceId: string, format: string, time: number, rect: Rect, crop?: Crop, filter?: string, mask?: Mask }
  // full 为打字机动画只显示部分文字时的完整文字，旋转、翻转仍以整段文字的框为中心
  | { kind: 'text', clipId: string, x: number, y: number, style: TextStyle, full?: string, crop?: Crop, filter?: string, mask?: Mask }
) & { rotate?: number, flipX?: true, flipY?: true, motion?: Omit<Motion, 'reveal'>, ghost?: true };

// 一帧画面的纯数据描述：坐标为播放器尺寸下的逻辑像素，图层自下而上排列
export interface Scene {
  width: number,
  height: number,
  background: string,
  /** 模糊背景：铺满画布的 clipId 片段画面，和该片段的图层共用同一帧素材 */
  backdrop?: { clipId: string, rect: Rect, blur: number, filter?: string },
  /** 背景图片：素材库中的静态图片（动图取第一帧），盖满画布 */
  backgroundImage?: { sourceId: string, format: string, rect: Rect },
  layers: Layer[]
}

function rectOf(track: ImageTrack | VideoTrack, { width, height }: Size, frame: number): Rect {
  const { centerX, centerY, scale } = poseAt(track, frame);
  const w = track.width * scale / 100;
  const h = track.height * scale / 100;
  return { x: width / 2 - w / 2 + centerX, y: height / 2 - h / 2 + centerY, width: w, height: h };
}

function cropOf({ crop, adjust, mask }: { crop?: Crop, adjust?: Adjust, mask?: Mask }) {
  const filter = adjust ? adjustFilter(adjust) : '';
  return {
    ...(mask && mask.shape !== 'none' ? { mask: { ...mask }} : {}),
    ...(crop && (crop.left || crop.top || crop.right || crop.bottom) ? { crop: { ...crop }} : {}),
    ...(filter ? { filter } : {})
  };
}

/** 裁剪后留下的区域，素材留在原位置，不重新居中 */
export function croppedRect({ x, y, width, height }: Rect, { left, top, right, bottom }: Crop): Rect {
  return {
    x: x + width * left / 100,
    y: y + height * top / 100,
    width: width * Math.max(0, 100 - left - right) / 100,
    height: height * Math.max(0, 100 - top - bottom) / 100
  };
}

function withMotion(layer: Layer, track: Exclude<Track, AudioTrack>, frame: number, size: Size): Layer {
  const pose = poseAt(track, frame);
  const opacity = pose.opacity / 100;
  if (pose.rotation) layer.rotate = pose.rotation;
  if (track.flipX) layer.flipX = true;
  if (track.flipY) layer.flipY = true;
  const motion = motionAt(track.animations, (frame - track.start) / baseFps, (track.end - track.start) / baseFps)
    ?? (opacity < 1 ? { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1, blur: 0, reveal: 1 } : null);
  if (!motion) return layer;
  const { reveal, ...rest } = motion;
  rest.opacity *= opacity;
  if (layer.kind === 'text' && reveal < 1) {
    const chars = Array.from(layer.style.content);
    layer.full = layer.style.content;
    layer.style.content = chars.slice(0, Math.round(chars.length * reveal)).join('');
  }
  layer.motion = { ...rest, x: rest.x * size.width, y: rest.y * size.height };
  return layer;
}

function layerOf(track: Exclude<Track, AudioTrack>, frame: number, size: Size): Layer {
  if (track instanceof VideoTrack) {
    return { kind: 'video', clipId: track.id, sourceId: track.source.id, time: track.sourceTime(frame), rect: rectOf(track, size, frame), ...cropOf(track) };
  }
  if (track instanceof ImageTrack) {
    const time = (track.playOffset + Math.max(frame - track.start, 0)) / baseFps;
    return { kind: 'image', clipId: track.id, sourceId: track.source.id, format: track.source.format, time, rect: rectOf(track, size, frame), ...cropOf(track) };
  }
  const { centerX, centerY, scale } = poseAt(track, frame);
  return {
    kind: 'text',
    clipId: track.id,
    x: size.width / 2 - track.width * scale / 200 + centerX,
    y: size.height / 2 - track.height * scale / 200 + centerY,
    style: {
      content: track.content,
      fontSize: track.fontSize * scale / 100,
      fontFamily: track.fontFamily,
      effect: track.effect,
      ...(track.bold ? { bold: true } : {}),
      ...(track.italic ? { italic: true } : {}),
      ...(track.align !== 'left' ? { align: track.align } : {})
    },
    ...cropOf({ adjust: track.adjust, mask: track.mask })
  };
}

export const hasTransition = (track: Track) => 'transition' in track && track.transition.kind !== 'none';

export function transitionFrames(track: Exclude<Track, AudioTrack>) {
  return Math.min(Math.round(track.transition.duration * baseFps), track.end - track.start);
}

// 前一个片段的素材在结尾之后还有画面时继续播放；超出素材时长的时间由解码器限制在最后一帧
function transitionLayer(track: Exclude<Track, AudioTrack>, previous: Track, frame: number, size: Size): Layer | undefined {
  if (track.transition.kind === 'none' || previous.type === 'audio' || previous.end !== track.start) return undefined;
  const length = transitionFrames(track);
  const progress = (frame - track.start) / length;
  if (!(length > 0 && progress >= 0 && progress < 1)) return undefined;
  const layer = layerOf(previous, frame, size);
  const pose = poseAt(previous, frame);
  if (pose.rotation) layer.rotate = pose.rotation;
  if (previous.flipX) layer.flipX = true;
  if (previous.flipY) layer.flipY = true;
  const motion = { x: 0, y: 0, scale: 1, rotate: 0, opacity: pose.opacity / 100, blur: 0 };
  const { kind } = track.transition;
  if (kind === 'fade' || kind === 'zoom' || kind === 'spin' || kind === 'blur') motion.opacity *= 1 - progress;
  if (kind === 'zoom') motion.scale = 1 + progress / 2;
  if (kind === 'slide') motion.x = -progress * size.width;
  if (kind === 'slideRight') motion.x = progress * size.width;
  if (kind === 'slideUp') motion.y = -progress * size.height;
  if (kind === 'slideDown') motion.y = progress * size.height;
  if (kind === 'spin') Object.assign(motion, { rotate: progress * 180, scale: 1 - progress });
  if (kind === 'blur') motion.blur = progress * 20;
  if (kind === 'wipe') {
    const { left = 0, top = 0, right = 0, bottom = 0 } = layer.crop ?? {};
    const wiped = Math.max(0, 100 - left - right) * progress;
    // 左右翻转的片段画面镜像，裁掉左边才是从画面右侧擦除
    layer.crop = previous.flipX ? { left: left + wiped, top, bottom, right } : { left, top, bottom, right: right + wiped };
  }
  return { ...layer, ...(kind === 'wipe' && motion.opacity === 1 ? {} : { motion }), ghost: true };
}

/**
 * tracks 按时间轴顺序传入，越靠前的轨道层级越高。
 * includeEnd 用于预览：播放头停在片段结束帧时仍显示最后一帧。
 * previous 来自 previousClips，给出同一行的前一个片段，用于转场。
 */
/** 每个片段在同一行里紧挨着的前一个片段，用于转场 */
export function previousClips(lines: { list: Track[] }[]) {
  const previous = new Map<string, Track>();
  for (const { list } of lines) list.forEach((track, index) => index && previous.set(track.id, list[index - 1]));
  return previous;
}

export interface SceneOptions {
  includeEnd?: boolean,
  previous?: ReadonlyMap<string, Track>,
  /** 隐藏轨道上的片段，见 hiddenClips */
  hidden?: ReadonlySet<string>,
  background?: CanvasBackground
}

type FlaggedLine = { list: Track[], locked?: boolean, visible?: boolean, muted?: boolean };
const clipsWhere = (lines: FlaggedLine[], flagged: (line: FlaggedLine) => boolean | undefined) => new Set(lines.filter(flagged).flatMap(({ list }) => list.map(({ id }) => id)));
/** 隐藏轨道上的片段：预览和导出都不画 */
export const hiddenClips = (lines: FlaggedLine[]) => clipsWhere(lines, line => line.visible === false);
/** 静音轨道上的片段：预览和导出都不出声 */
export const mutedClips = (lines: FlaggedLine[]) => clipsWhere(lines, line => line.muted);
/** 锁定轨道上的片段：画布上不能选中和拖动 */
export const lockedClips = (lines: FlaggedLine[]) => clipsWhere(lines, line => line.locked);

// 最底层的视频或图片按比例放大到盖满画布
function backdropOf(layers: Layer[], { width, height }: Size): Scene['backdrop'] {
  const bottom = layers.find(layer => layer.kind !== 'text' && !layer.ghost);
  if (!bottom || bottom.kind === 'text' || !bottom.rect.width || !bottom.rect.height) return undefined;
  const fit = Math.max(width / bottom.rect.width, height / bottom.rect.height) * 1.1;
  const w = bottom.rect.width * fit;
  const h = bottom.rect.height * fit;
  return {
    clipId: bottom.clipId,
    rect: { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h },
    blur: Math.max(width, height) / 40,
    ...(bottom.filter ? { filter: bottom.filter } : {})
  };
}

export function buildScene(tracks: Track[], frame: number, size: Size, { includeEnd = false, previous: before, hidden, background = defaultBackground() }: SceneOptions = {}): Scene {
  const layers: Layer[] = [];
  const shown = new Set<string>();
  for (const track of tracks) {
    const active = frame >= track.start && (frame < track.end || (includeEnd && frame === track.end));
    if (active && track.type !== 'audio' && !hidden?.has(track.id)) {
      const visual = track as Exclude<Track, AudioTrack>;
      layers.unshift(withMotion(layerOf(visual, frame, size), visual, frame, size));
      shown.add(track.id);
      const previous = before?.get(track.id);
      const ghost = previous && !shown.has(previous.id) && !hidden?.has(previous.id) ? transitionLayer(visual, previous, frame, size) : undefined;
      // 前一个片段在转场期间叠在当前片段上方逐渐退出
      if (ghost) layers.splice(1, 0, ghost);
    }
  }
  const backdrop = background.kind === 'blur' ? backdropOf(layers, size) : undefined;
  const backgroundImage = background.kind === 'image'
    ? { sourceId: background.image.id, format: background.image.format, rect: coverRect(background.image, size) }
    : undefined;
  return { ...size, background: backgroundColor(background), ...(backdrop ? { backdrop } : {}), ...(backgroundImage ? { backgroundImage } : {}), layers };
}

// 相同 key 的场景绘制结果相同，可跳过重绘
export function frameKey(scene: Scene) {
  return JSON.stringify(scene);
}
