import type { TextStyle } from './scene';
import type { Paint } from './textEffect';
import { textureOf, textureVersion } from './textures';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const textPadding = 4;

export function fontOf({ fontSize, fontFamily, bold, italic }: Pick<TextStyle, 'fontSize' | 'fontFamily' | 'bold' | 'italic'>) {
  // 名称含空格、数字或括号的字体要加引号，否则 ctx.font 会忽略整条设置
  const family = /["',]/.test(fontFamily) ? fontFamily : `"${fontFamily}"`;
  return `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${fontSize}px ${family}`;
}

const alignShift = { left: 0, center: 0.5, right: 1 } as const;
const lengthOf = (percent: number, fontSize: number) => percent * fontSize / 100;

function setLetterSpacing(ctx: Context, px: number) {
  if ('letterSpacing' in ctx) (ctx as { letterSpacing: string }).letterSpacing = `${px}px`;
}

// 只依赖 measureText，预览与导出排版一致
export function layoutText(ctx: Context, { content, fontSize, fontFamily, bold, italic, effect }: TextStyle) {
  ctx.font = fontOf({ fontSize, fontFamily, bold, italic });
  const spacing = lengthOf(effect.letterSpacing, fontSize);
  setLetterSpacing(ctx, spacing);
  const lines = content.split('\n');
  const lineHeight = fontSize * effect.lineHeight;
  // 字距会加在每个字后面，最后一个字后面的不算进宽度，居中和背景框才对称
  const widths = lines.map(line => (line ? Math.max(0, ctx.measureText(line).width - spacing) : 0));
  setLetterSpacing(ctx, 0);
  return { lines, widths, lineHeight, width: Math.max(...widths), height: lines.length * lineHeight };
}

// 描边、阴影、背景和超出行高的字形（如越南语声调符号）超出文字框的距离
export function textBleed({ fontSize, effect }: Pick<TextStyle, 'fontSize' | 'effect'>) {
  const length = (percent: number) => lengthOf(percent, fontSize);
  const stroke = Math.max(0, ...effect.strokes.map(({ width }) => length(width))) / 2;
  const shadow = Math.max(0, ...effect.shadows.map(({ x, y, blur }) => Math.max(Math.abs(length(x)), Math.abs(length(y))) + length(blur)));
  return Math.max(textPadding, effect.background ? length(effect.background.padding) : 0, stroke + shadow) + 2 + fontSize * 0.5;
}

function roundRect(ctx: Context, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function paintOf(ctx: Context, paint: Paint, width: number, height: number): string | CanvasGradient | CanvasPattern {
  if (paint.type === 'solid') return paint.color;
  if (paint.type === 'linear') {
    const angle = paint.angle * Math.PI / 180;
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
    const gradient = ctx.createLinearGradient(width / 2 - dx * half, height / 2 - dy * half, width / 2 + dx * half, height / 2 + dy * half);
    paint.stops.forEach(({ offset, color }) => gradient.addColorStop(offset, color));
    return gradient;
  }
  const texture = textureOf(paint.url);
  const pattern = texture && ctx.createPattern(texture, 'repeat');
  if (!texture || !pattern) return '#ffffff';
  const scale = Math.max(width / texture.width, height / texture.height);
  pattern.setTransform(new DOMMatrix([scale, 0, 0, scale, (width - texture.width * scale) / 2, (height - texture.height * scale) / 2]));
  return pattern;
}

// 以文字框左上角为原点绘制；scale 为画布像素与坐标的比例，阴影偏移和模糊不受变换影响，要手动换算
function paintText(ctx: Context, style: TextStyle, scale: number) {
  const { lines, widths, lineHeight, width, height } = layoutText(ctx, style);
  const { effect, fontSize } = style;
  const length = (percent: number) => lengthOf(percent, fontSize);
  if (effect.background) {
    const { color, opacity, radius, padding } = effect.background;
    const pad = length(padding);
    ctx.globalAlpha = opacity / 100;
    ctx.fillStyle = color;
    roundRect(ctx, -pad, -pad, width + pad * 2, height + pad * 2, length(radius));
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  setLetterSpacing(ctx, length(effect.letterSpacing));
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';
  // 每行在自己的行高内垂直居中
  const top = (lineHeight - fontSize) / 2;
  const shift = alignShift[style.align ?? 'left'];
  const each = (draw: (line: string, x: number, y: number) => void) => lines.forEach((line, index) => draw(line, (width - widths[index]) * shift, top + index * lineHeight));
  // 宽度为 0 时 canvas 会忽略 lineWidth，沿用上一次的宽度，要跳过
  const strokes = effect.strokes.filter(stroke => stroke.width > 0).sort((a, b) => b.width - a.width);
  // 阴影按文字和最外层描边的轮廓投射：轮廓画在画面外，只把阴影偏移回来
  const away = width + height + textBleed(style) * 4;
  effect.shadows.forEach(({ color, blur, x, y }) => {
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = length(blur) * scale;
    ctx.shadowOffsetX = (length(x) + away) * scale;
    ctx.shadowOffsetY = length(y) * scale;
    ctx.fillStyle = '#000';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = strokes[0] ? length(strokes[0].width) : 0;
    each((line, lineX, lineY) => {
      if (strokes[0]) ctx.strokeText(line, lineX - away, lineY);
      ctx.fillText(line, lineX - away, lineY);
    });
    ctx.restore();
  });
  strokes.forEach(stroke => {
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = length(stroke.width);
    each((line, lineX, lineY) => ctx.strokeText(line, lineX, lineY));
  });
  ctx.fillStyle = paintOf(ctx, effect.fill, width, height);
  each((line, lineX, lineY) => ctx.fillText(line, lineX, lineY));
  setLetterSpacing(ctx, 0);
}

// 同样的文字按画布像素比例画成位图缓存，每帧只贴图；字体或纹理加载后失效
const rendered = new Map<string, { image: OffscreenCanvas, bleed: number, scale: number }>();
let renderedFonts = 0;
const maxBitmapSide = 8192;
const maxBitmapArea = 4096 * 4096;
// 缓存按像素总量限制，放大动画中每帧尺寸不同的大标题不会占满内存
const maxCachedArea = maxBitmapArea * 4;
let cachedArea = 0;
export function clearTextCache() {
  renderedFonts++;
  rendered.clear();
  cachedArea = 0;
}

function renderText(style: TextStyle, pixels: number) {
  const key = JSON.stringify([style, pixels, renderedFonts, textureVersion.value]);
  let entry = rendered.get(key);
  if (entry) {
    rendered.delete(key);
  } else {
    const measure = new OffscreenCanvas(1, 1).getContext('2d');
    if (!measure) return null;
    const { width, height } = layoutText(measure, style);
    const bleed = textBleed(style);
    const [boxWidth, boxHeight] = [width + bleed * 2, height + bleed * 2];
    // 阴影偏移或模糊特别大时降低位图分辨率，避免占用过多内存
    const scale = Math.min(pixels, maxBitmapSide / boxWidth, maxBitmapSide / boxHeight, Math.sqrt(maxBitmapArea / (boxWidth * boxHeight)));
    const image = new OffscreenCanvas(Math.max(1, Math.ceil(boxWidth * scale)), Math.max(1, Math.ceil(boxHeight * scale)));
    const ctx = image.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(scale, 0, 0, scale, bleed * scale, bleed * scale);
    paintText(ctx, style, scale);
    entry = { image, bleed, scale };
    cachedArea += image.width * image.height;
    for (const [oldKey, { image: old }] of rendered) {
      if (rendered.size < 64 && cachedArea <= maxCachedArea) break;
      rendered.delete(oldKey);
      cachedArea -= old.width * old.height;
    }
  }
  rendered.set(key, entry);
  return entry;
}

function pixelScale(ctx: Context) {
  const transform = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  const scale = transform ? Math.hypot(transform.a, transform.b) : 1;
  // 按 1/4 取整，缩放动画中不必每帧都重画
  return Math.min(8, Math.max(0.25, Math.ceil(scale * 4) / 4));
}

export function drawText(ctx: Context, x: number, y: number, style: TextStyle) {
  // 字号不是正数时画不出字，位图尺寸也会算出 NaN
  if (!(style.fontSize > 0)) return;
  const scale = pixelScale(ctx);
  const entry = typeof OffscreenCanvas === 'undefined' ? null : renderText(style, scale);
  if (entry) {
    const { image, bleed, scale: imageScale } = entry;
    ctx.drawImage(image, x - bleed, y - bleed, image.width / imageScale, image.height / imageScale);
    return;
  }
  ctx.save();
  ctx.translate(x, y);
  paintText(ctx, style, scale);
  ctx.restore();
}

