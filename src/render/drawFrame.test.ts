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
    expect(filters).toEqual(['saturate(0%) blur(2px)']);
    expect(ctx.restore).toHaveBeenCalled();
  });

  it('clips to the mask shape, and to its outside when inverted', () => {
    const calls: string[] = [];
    const record = (name: string) => vi.fn((...args: unknown[]) => calls.push(`${name}(${args.join(',')})`));
    const ctx = {
      save: record('save'),
      restore: record('restore'),
      beginPath: record('beginPath'),
      rect: record('rect'),
      clip: record('clip'),
      drawImage: record('drawImage')
    } as unknown as CanvasRenderingContext2D;
    const rect = { x: 0, y: 0, width: 100, height: 50 };
    const layer = { kind: 'image', clipId: 'c', sourceId: 's', format: 'image/png', time: 0, rect } as const;
    drawLayer(ctx, { ...layer, mask: { shape: 'rect', size: 50, invert: false }}, {} as ImageBitmap);
    expect(calls.splice(0)).toEqual(['save()', 'beginPath()', 'rect(25,12.5,50,25)', 'clip(nonzero)', 'drawImage([object Object],0,0,100,50)', 'restore()']);
    drawLayer(ctx, { ...layer, mask: { shape: 'linear', size: 40, invert: true }}, {} as ImageBitmap);
    expect(calls.slice(1, 5)).toEqual(['beginPath()', 'rect(0,0,100,50)', 'rect(0,0,100,20)', 'clip(evenodd)']);
  });

  it('masks on a separate canvas first so the animation blur softens the mask edge', () => {
    const group = { setTransform: vi.fn(), save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), ellipse: vi.fn(), clip: vi.fn(), drawImage: vi.fn() };
    const global = window as { OffscreenCanvas?: unknown };
    global.OffscreenCanvas = class { getContext = () => group; };
    const filters: string[] = [];
    const ctx = {
      filter: 'blur(4px)',
      canvas: { width: 100, height: 50 },
      getTransform: () => 'transform',
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      drawImage: vi.fn(() => filters.push(ctx.filter))
    } as unknown as CanvasRenderingContext2D;
    const rect = { x: 0, y: 0, width: 100, height: 50 };
    drawLayer(ctx, { kind: 'image', clipId: 'c', sourceId: 's', format: 'image/png', time: 0, rect, filter: 'saturate(0%)', mask: { shape: 'ellipse', size: 60, invert: false }}, {} as ImageBitmap);
    delete global.OffscreenCanvas;
    expect(group.setTransform).toHaveBeenCalledWith('transform');
    expect(group.ellipse).toHaveBeenCalledWith(50, 25, 15, 15, 0, 0, Math.PI * 2);
    expect(group.clip).toHaveBeenCalledWith('nonzero');
    expect(filters).toEqual(['saturate(0%) blur(4px)']);
  });
});
