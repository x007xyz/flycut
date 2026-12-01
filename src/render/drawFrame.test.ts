import { describe, expect, it, vi } from 'vitest';
import { drawLayer } from './drawFrame';

vi.mock('@/utils/webcodecs', () => ({ imageDecoder: {}, videoDecoder: {}}));

describe('drawLayer', () => {
  it('draws only the uncropped part of the source', () => {
    const ctx = { drawImage: vi.fn() } as unknown as CanvasRenderingContext2D;
    const image = { width: 200, height: 100 } as ImageBitmap;
    const rect = { x: 10, y: 20, width: 400, height: 200 };
    drawLayer(ctx, { kind: 'image', clipId: 'c', sourceId: 's', format: 'image/png', time: 0, rect, crop: { left: 50, top: 10, right: 0, bottom: 40 }}, image);
    expect(ctx.drawImage).toHaveBeenCalledWith(image, 100, 10, 100, 50, 210, 40, 200, 100);
  });

  it('applies the filter on top of the animation blur while drawing', () => {
    const filters: string[] = [];
    const ctx = {
      filter: 'blur(2px)',
      save: vi.fn(),
      restore: vi.fn(),
      drawImage: vi.fn(() => filters.push(ctx.filter))
    } as unknown as CanvasRenderingContext2D;
    const rect = { x: 0, y: 0, width: 10, height: 10 };
    drawLayer(ctx, { kind: 'image', clipId: 'c', sourceId: 's', format: 'image/png', time: 0, rect, filter: 'saturate(0%)' }, {} as ImageBitmap);
    expect(filters).toEqual(['blur(2px) saturate(0%)']);
    expect(ctx.restore).toHaveBeenCalled();
  });
});
