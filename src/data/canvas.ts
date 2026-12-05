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
export type CanvasBackground = { kind: 'color', color: string } | { kind: 'blur' };
export const defaultBackground = (): CanvasBackground => ({ kind: 'color', color: '#000000' });
const hexColor = /^#[0-9a-f]{6}$/i;

export function isCanvasBackground(value: unknown): value is CanvasBackground {
  if (typeof value !== 'object' || value === null) return false;
  const { kind, color } = value as Record<string, unknown>;
  return kind === 'blur' || (kind === 'color' && typeof color === 'string' && hexColor.test(color));
}

export const backgroundColor = (background: CanvasBackground) => (background.kind === 'color' ? background.color : '#000000');

export function isCanvasRatio(value: unknown): value is CanvasRatio {
  return typeof value === 'string' && Object.hasOwn(canvasRatios, value);
}

export function outputSize({ width, height }: { width: number, height: number }) {
  return { width: Math.round(width * outputScale), height: Math.round(height * outputScale) };
}
