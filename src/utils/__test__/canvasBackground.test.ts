import { describe, expect, it, vi } from 'vitest';
import { coverRect, isCanvasBackground, type CanvasBackground } from '@/data/canvas';
import { buildScene } from '@/render/scene';
import { assetIdsOf, encodeDraft, parseDraft } from '@/utils/editorDraft';

vi.mock('@/utils/webcodecs', () => ({}));

const image = { id: 'bg-asset', name: 'sky.png', format: 'image/png', width: 400, height: 200 };
const background: CanvasBackground = { kind: 'image', image };
const size = { width: 180, height: 320 };

describe('image canvas background', () => {
  it('validates image backgrounds', () => {
    expect(isCanvasBackground(background)).toBe(true);
    expect(isCanvasBackground({ kind: 'image', image: { ...image, width: 0 }})).toBe(false);
    expect(isCanvasBackground({ kind: 'image' })).toBe(false);
  });

  it('scales the image to cover the canvas, centred', () => {
    expect(coverRect(image, size)).toEqual({ x: -230, y: 0, width: 640, height: 320 });
    const scene = buildScene([], 0, size, { background });
    expect(scene.backgroundImage).toEqual({ sourceId: 'bg-asset', format: 'image/png', rect: coverRect(image, size) });
    expect(scene.background).toBe('#000000');
    expect(buildScene([], 0, size, { background: { kind: 'blur' }}).backgroundImage).toBeUndefined();
  });

  it('saves the image with the draft and keeps its asset', () => {
    expect(parseDraft(encodeDraft([], 0, 0, '9:16', background)).background).toEqual(background);
    expect(parseDraft(encodeDraft([], 0, 0, '9:16', { kind: 'blur' })).background).toEqual({ kind: 'blur' });
    expect(assetIdsOf([], background)).toEqual(['bg-asset']);
    expect(assetIdsOf([])).toEqual([]);
  });
});
