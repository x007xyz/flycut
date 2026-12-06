import type { VideoSample } from 'mediabunny';
import { imageDecoder, videoDecoder } from '@/utils/webcodecs';
import { croppedRect, type Crop, type Layer, type Mask, type Rect, type Scene } from './scene';
import { drawText, layoutText, textBleed } from './text';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type MediaLayer = Exclude<Layer, { kind: 'text' }>;
export type Drawable = ImageBitmap | HTMLCanvasElement | OffscreenCanvas | VideoSample;
export type FrameLoader = (layer: MediaLayer) => Promise<Drawable | null>;

export interface FrameSources {
  images: (Drawable | null)[],
  /** 背景图片，见 Scene.backgroundImage */
  background?: Drawable | null,
  release(): void
}

function isSample(source: Drawable): source is VideoSample {
  return typeof (source as VideoSample).draw === 'function' && typeof (source as VideoSample).close === 'function';
}

export const loadPreviewFrame: FrameLoader = layer => (layer.kind === 'video'
  ? videoDecoder.getFrame(layer.sourceId, layer.time)
  : imageDecoder.getFrame(layer.sourceId, layer.time, layer.format));

// 先异步取齐每个图层的素材帧，再同步绘制，避免绘制过程中出现半帧
export async function loadFrameSources(scene: Scene, load: FrameLoader = loadPreviewFrame): Promise<FrameSources> {
  const { backgroundImage } = scene;
  const [background, ...images] = await Promise.all([
    backgroundImage ? imageDecoder.getFrame(backgroundImage.sourceId, 0, backgroundImage.format).catch(() => null) : null,
    ...scene.layers.map(layer => (layer.kind === 'text' ? null : load(layer)))
  ]);
  return {
    images,
    background,
    release() {
      [background, ...images].forEach(image => {
        if (image && isSample(image)) image.close();
      });
    }
  };
}

function drawMedia(ctx: Context, source: Drawable, { x, y, width, height }: Rect) {
  if (isSample(source)) source.draw(ctx, x, y, width, height);
  else ctx.drawImage(source, x, y, width, height);
}

// 只取素材中未裁掉的部分，模糊等滤镜不会采样到裁掉的像素，与预览一致
function drawCropped(ctx: Context, source: Drawable, rect: Rect, crop: Crop) {
  const size = isSample(source) ? { width: source.displayWidth, height: source.displayHeight } : source;
  const from = croppedRect({ x: 0, y: 0, width: size.width, height: size.height }, crop);
  const to = croppedRect(rect, crop);
  if (!from.width || !from.height || !to.width || !to.height) return;
  if (isSample(source)) source.draw(ctx, from.x, from.y, from.width, from.height, to.x, to.y, to.width, to.height);
  else ctx.drawImage(source, from.x, from.y, from.width, from.height, to.x, to.y, to.width, to.height);
}

type PathSink = Pick<Context, 'rect' | 'ellipse' | 'moveTo' | 'lineTo' | 'bezierCurveTo' | 'closePath'>;

function polygon(ctx: PathSink, points: [number, number][]) {
  points.forEach(([x, y], index) => (index ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

// 形状以片段画面中心为中心，大小按 size 百分比缩放
export function maskPath(ctx: PathSink, { x, y, width, height }: Rect, { shape, size }: Mask) {
  const cx = x + width / 2;
  const cy = y + height / 2;
  const w = width * size / 100;
  const h = height * size / 100;
  const r = Math.min(width, height) * size / 200;
  if (shape === 'linear') ctx.rect(x, y, width, h);
  if (shape === 'mirror') ctx.rect(x, cy - h / 2, width, h);
  if (shape === 'rect') ctx.rect(cx - w / 2, cy - h / 2, w, h);
  if (shape === 'ellipse') ctx.ellipse(cx, cy, r, r, 0, 0, Math.PI * 2);
  if (shape === 'star') {
    polygon(ctx, Array.from({ length: 10 }, (_, i): [number, number] => {
      const angle = Math.PI * i / 5 - Math.PI / 2;
      const radius = i % 2 ? r * 0.4 : r;
      return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
    }));
  }
  if (shape === 'heart') {
    const top = cy - r * 0.55;
    ctx.moveTo(cx, cy + r);
    ctx.bezierCurveTo(cx - r * 1.3, cy + r * 0.1, cx - r * 0.9, top - r * 0.75, cx, top);
    ctx.bezierCurveTo(cx + r * 0.9, top - r * 0.75, cx + r * 1.3, cy + r * 0.1, cx, cy + r);
    ctx.closePath();
  }
}

// 把蒙版写成 SVG 路径，供预览里只让蒙版内的画面响应点击
class SvgPath implements PathSink {
  parts: string[] = [];
  rect(x: number, y: number, w: number, h: number) {
    this.parts.push(`M${x} ${y}h${w}v${h}h${-w}Z`);
  }
  ellipse(cx: number, cy: number, rx: number, ry: number) {
    this.parts.push(`M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`);
  }
  moveTo(x: number, y: number) {
    this.parts.push(`M${x} ${y}`);
  }
  lineTo(x: number, y: number) {
    this.parts.push(`L${x} ${y}`);
  }
  bezierCurveTo(...points: number[]) {
    this.parts.push(`C${points.join(' ')}`);
  }
  closePath() {
    this.parts.push('Z');
  }
}

/** CSS clip-path，坐标相对 rect 所在元素 */
export function maskClipPath(rect: Rect, mask: Mask) {
  const path = new SvgPath();
  if (mask.invert) path.rect(rect.x, rect.y, rect.width, rect.height);
  maskPath(path, rect, mask);
  return `path(${mask.invert ? 'evenodd' : 'nonzero'}, '${path.parts.join('')}')`;
}

// 带模糊等滤镜时，先在单独的画布上按蒙版裁好，再整体加滤镜，蒙版边缘和预览一样被模糊
function drawMaskedGroup(ctx: Context, layer: Layer, image: Drawable | null, draw: (ctx: Context, layer: Layer, image: Drawable | null) => void) {
  if (typeof OffscreenCanvas === 'undefined' || !ctx.filter || ctx.filter === 'none') return false;
  const group = new OffscreenCanvas(ctx.canvas.width, ctx.canvas.height);
  const groupCtx = group.getContext('2d');
  if (!groupCtx) return false;
  groupCtx.setTransform(ctx.getTransform());
  draw(groupCtx, { ...layer, filter: undefined }, image);
  ctx.save();
  if (layer.filter) ctx.filter = `${layer.filter} ${ctx.filter}`;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(group, 0, 0);
  ctx.restore();
  return true;
}

function boxOf(ctx: Context, layer: Layer): Rect {
  if (layer.kind !== 'text') return layer.rect;
  const { width, height } = layoutText(ctx, layer.style);
  return { x: layer.x, y: layer.y, width, height };
}

// 文字的转场擦除按文字框裁剪，框外留出背景、描边和超出行高的字形
function clipText(ctx: Context, rect: Rect, crop: Crop, bleed: number) {
  const box = croppedRect({ x: rect.x - bleed, y: rect.y - bleed, width: rect.width + bleed * 2, height: rect.height + bleed * 2 }, crop);
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.width, box.height);
  ctx.clip();
}

export function drawLayer(ctx: Context, layer: Layer, image: Drawable | null) {
  if (layer.kind !== 'text' && !image) return;
  const { filter, mask } = layer;
  const rect = boxOf(ctx, layer);
  if (mask && drawMaskedGroup(ctx, layer, image, drawLayer)) return;
  const textCrop = layer.kind === 'text' ? layer.crop : undefined;
  if (filter || mask || textCrop) ctx.save();
  // 先调色再做动画模糊，与预览中对调色后的画布做 CSS 模糊一致
  if (filter) ctx.filter = ctx.filter && ctx.filter !== 'none' ? `${filter} ${ctx.filter}` : filter;
  if (mask) {
    ctx.beginPath();
    // 反转时外框与形状按奇偶规则相减，只留下形状外的部分
    if (mask.invert) ctx.rect(rect.x, rect.y, rect.width, rect.height);
    maskPath(ctx, rect, mask);
    ctx.clip(mask.invert ? 'evenodd' : 'nonzero');
  }
  if (layer.kind === 'text') {
    if (textCrop) clipText(ctx, rect, textCrop, textBleed(layer.style));
    drawText(ctx, layer.x, layer.y, layer.style);
  } else if (image) {
    if (layer.crop) drawCropped(ctx, image, rect, layer.crop);
    else drawMedia(ctx, image, rect);
  }
  if (filter || mask || textCrop) ctx.restore();
}

// 动画变换围绕图层中心：先平移，再旋转、缩放
function drawAnimated(ctx: Context, layer: Layer, image: Drawable | null, scale: number) {
  const { rotate = 0, flipX, flipY } = layer;
  if (!layer.motion && !rotate && !flipX && !flipY) {
    drawLayer(ctx, layer, image);
    return;
  }
  const motion = layer.motion ?? { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1, blur: 0 };
  if (motion.opacity <= 0 || motion.scale <= 0) return;
  // 文字的背景、描边和文字先合成再整体淡化，与预览中整块画布的 opacity 一致
  if (layer.kind === 'text' && motion.opacity < 1 && typeof OffscreenCanvas !== 'undefined') {
    const group = new OffscreenCanvas(ctx.canvas.width, ctx.canvas.height);
    const groupCtx = group.getContext('2d');
    if (groupCtx) {
      groupCtx.setTransform(ctx.getTransform());
      drawAnimated(groupCtx, { ...layer, motion: { ...motion, opacity: 1 }}, image, scale);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha *= motion.opacity;
      ctx.drawImage(group, 0, 0);
      ctx.restore();
      return;
    }
  }
  const box = boxOf(ctx, layer.kind === 'text' && layer.full !== undefined ? { ...layer, style: { ...layer.style, content: layer.full }} : layer);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  ctx.save();
  ctx.globalAlpha *= motion.opacity;
  if (motion.blur > 0) ctx.filter = `blur(${motion.blur * scale}px)`;
  ctx.translate(cx + motion.x, cy + motion.y);
  ctx.rotate((rotate + motion.rotate) * Math.PI / 180);
  ctx.scale(motion.scale * (flipX ? -1 : 1), motion.scale * (flipY ? -1 : 1));
  ctx.translate(-cx, -cy);
  drawLayer(ctx, layer, image);
  ctx.restore();
}

/** 背景图片或模糊背景，模糊背景用 scene.backdrop 对应片段图层已取到的素材帧；scale 为逻辑像素到画布像素的倍数 */
export function drawBackdrop(ctx: Context, scene: Scene, { images, background }: Pick<FrameSources, 'images' | 'background'>, scale: number) {
  if (scene.backgroundImage && background) drawMedia(ctx, background, scene.backgroundImage.rect);
  const { backdrop } = scene;
  if (!backdrop) return;
  const image = images[scene.layers.findIndex(layer => layer.clipId === backdrop.clipId && !layer.ghost)];
  if (!image) return;
  ctx.save();
  ctx.filter = `${backdrop.filter ?? ''} blur(${backdrop.blur * scale}px)`.trim();
  drawMedia(ctx, image, backdrop.rect);
  ctx.restore();
}

export function drawFrame(ctx: Context, scene: Scene, { images, background }: Pick<FrameSources, 'images' | 'background'>, { scale = 1 } = {}) {
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = scene.background;
  ctx.fillRect(0, 0, scene.width, scene.height);
  drawBackdrop(ctx, scene, { images, background }, scale);
  scene.layers.forEach((layer, index) => drawAnimated(ctx, layer, images[index], scale));
  ctx.restore();
}
