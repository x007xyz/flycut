import type { VideoSample } from 'mediabunny';
import { imageDecoder, videoDecoder } from '@/utils/webcodecs';
import { croppedRect, type Crop, type Layer, type Rect, type Scene } from './scene';
import { drawText, layoutText } from './text';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type MediaLayer = Exclude<Layer, { kind: 'text' }>;
export type Drawable = ImageBitmap | HTMLCanvasElement | OffscreenCanvas | VideoSample;
export type FrameLoader = (layer: MediaLayer) => Promise<Drawable | null>;

export interface FrameSources {
  images: (Drawable | null)[],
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
  const images = await Promise.all(scene.layers.map(layer => (layer.kind === 'text' ? null : load(layer))));
  return {
    images,
    release() {
      images.forEach(image => {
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

export function drawLayer(ctx: Context, layer: Layer, image: Drawable | null) {
  if (layer.kind === 'text') {
    drawText(ctx, layer.x, layer.y, layer.style);
    return;
  }
  if (!image) return;
  if (layer.filter) {
    ctx.save();
    // 先调色再做动画模糊，与预览中对调色后的画布做 CSS 模糊一致
    ctx.filter = ctx.filter && ctx.filter !== 'none' ? `${layer.filter} ${ctx.filter}` : layer.filter;
  }
  if (layer.crop) drawCropped(ctx, image, layer.rect, layer.crop);
  else drawMedia(ctx, image, layer.rect);
  if (layer.filter) ctx.restore();
}

function boxOf(ctx: Context, layer: Layer): Rect {
  if (layer.kind !== 'text') return layer.rect;
  const { width, height } = layoutText(ctx, layer.style);
  return { x: layer.x, y: layer.y, width, height };
}

// 动画变换围绕图层中心：先平移，再旋转、缩放
function drawAnimated(ctx: Context, layer: Layer, image: Drawable | null, scale: number) {
  const { motion } = layer;
  if (!motion) {
    drawLayer(ctx, layer, image);
    return;
  }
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
  const box = boxOf(ctx, layer);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  ctx.save();
  ctx.globalAlpha *= motion.opacity;
  if (motion.blur > 0) ctx.filter = `blur(${motion.blur * scale}px)`;
  ctx.translate(cx + motion.x, cy + motion.y);
  ctx.rotate(motion.rotate * Math.PI / 180);
  ctx.scale(motion.scale, motion.scale);
  ctx.translate(-cx, -cy);
  drawLayer(ctx, layer, image);
  ctx.restore();
}

export function drawFrame(ctx: Context, scene: Scene, { images }: Pick<FrameSources, 'images'>, { scale = 1 } = {}) {
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = scene.background;
  ctx.fillRect(0, 0, scene.width, scene.height);
  scene.layers.forEach((layer, index) => drawAnimated(ctx, layer, images[index], scale));
  ctx.restore();
}
