// 画布比例对应的导出分辨率；预览画布按 1/outputScale 缩小
export const canvasRatios = {
  '9:16': { width: 1080, height: 1920, label: '9:16 竖屏' },
  '16:9': { width: 1920, height: 1080, label: '16:9 横屏' },
  '1:1': { width: 1080, height: 1080, label: '1:1 方形' },
  '3:4': { width: 1080, height: 1440, label: '3:4 竖屏' },
  '4:3': { width: 1440, height: 1080, label: '4:3 横屏' }
} as const;

export type CanvasRatio = keyof typeof canvasRatios;

export const defaultCanvasRatio: CanvasRatio = '9:16';

export const outputScale = 6;

/** 画布背景：纯色，或用最底层的视频、图片放大模糊后铺满画布 */
/** 背景图片引用素材库中的图片，id 为素材 id */
export interface BackgroundImage { id: string, name: string, format: string, width: number, height: number }
export type CanvasBackground = { kind: 'color', color: string } | { kind: 'blur' } | { kind: 'image', image: BackgroundImage };
export const defaultBackground = (): CanvasBackground => ({ kind: 'color', color: '#000000' });
const hexColor = /^#[0-9a-f]{6}$/i;

function isBackgroundImage(value: unknown): value is BackgroundImage {
  if (typeof value !== 'object' || value === null) return false;
  const { id, name, format, width, height } = value as Record<string, unknown>;
  return typeof id === 'string' && id.length > 0 && typeof name === 'string' && typeof format === 'string'
    && [width, height].every(size => typeof size === 'number' && Number.isFinite(size) && size > 0);
}

export const backgroundImageOf = ({ id, name, format, width, height }: BackgroundImage): BackgroundImage => ({ id, name, format, width, height });

export function isCanvasBackground(value: unknown): value is CanvasBackground {
  if (typeof value !== 'object' || value === null) return false;
  const { kind, color, image } = value as Record<string, unknown>;
  return kind === 'blur' || (kind === 'color' && typeof color === 'string' && hexColor.test(color)) || (kind === 'image' && isBackgroundImage(image));
}

export const backgroundColor = (background: CanvasBackground) => (background.kind === 'color' ? background.color : '#000000');

/** 背景图片按比例放大到盖满画布，居中裁掉多出的部分 */
export function coverRect(image: { width: number, height: number }, { width, height }: { width: number, height: number }) {
  const fit = Math.max(width / image.width, height / image.height);
  const w = image.width * fit;
  const h = image.height * fit;
  return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h };
}

export function isCanvasRatio(value: unknown): value is CanvasRatio {
  return typeof value === 'string' && Object.hasOwn(canvasRatios, value);
}

export function outputSize({ width, height }: { width: number, height: number }) {
  return { width: Math.round(width * outputScale), height: Math.round(height * outputScale) };
}
