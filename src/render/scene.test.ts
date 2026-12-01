import { describe, expect, it, vi } from 'vitest';
import { TextTrack } from '@/class/TextTrack';
import { VideoTrack } from '@/class/VideoTrack';
import { adjustFilter, buildScene, croppedRect, frameKey, noAdjust } from './scene';

vi.mock('@/utils/common', () => ({ getTextRect: () => ({ width: 40, height: 20 }) }));

const size = { width: 180, height: 320 };
const video = () => new VideoTrack({ id: 'v', url: '', name: 'v.mp4', format: 'video/mp4', duration: 2, width: 180, height: 320 }, 0);
const text = () => new TextTrack({ content: 'hi', fill: '#fff', fontSize: 24, fontFamily: 'Arial', name: 'Text' }, 0);

describe('buildScene', () => {
  it('stacks earlier timeline lines on top', () => {
    const scene = buildScene([text(), video()], 10, size);
    expect(scene.layers.map(layer => layer.kind)).toEqual(['video', 'text']);
  });

  it('maps the frame to trimmed source time', () => {
    const track = video();
    track.start = 30;
    track.offsetL = 15;
    track.end = 60;
    const [layer] = buildScene([track], 45, size).layers;
    expect(layer).toMatchObject({ kind: 'video', time: 1 });
  });

  it('only keeps the end frame for preview', () => {
    const track = video();
    expect(buildScene([track], track.end, size).layers).toHaveLength(0);
    expect(buildScene([track], track.end, size, { includeEnd: true }).layers).toHaveLength(1);
  });

  it('keeps the uncropped part of the picture in place', () => {
    const track = video();
    expect(buildScene([track], 0, size).layers[0]).not.toHaveProperty('crop');
    track.crop = { left: 50, top: 10, right: 0, bottom: 30 };
    const [layer] = buildScene([track], 0, size).layers;
    if (layer.kind !== 'video' || !layer.crop) throw new Error('expected a cropped video layer');
    expect(croppedRect(layer.rect, layer.crop)).toEqual({ x: 90, y: 32, width: 90, height: 192 });
    expect(croppedRect(layer.rect, { left: 60, top: 0, right: 60, bottom: 0 }).width).toBe(0);
  });

  it('turns the filter into a canvas filter string', () => {
    expect(adjustFilter(noAdjust())).toBe('');
    expect(adjustFilter({ brightness: 120, contrast: 100, saturation: 0, hue: -30 })).toBe('brightness(120%) saturate(0%) hue-rotate(-30deg)');
    const track = video();
    expect(buildScene([track], 0, size).layers[0]).not.toHaveProperty('filter');
    track.adjust = { ...noAdjust(), contrast: 150 };
    expect(buildScene([track], 0, size).layers[0]).toMatchObject({ filter: 'contrast(150%)' });
  });

  it('changes the frame key only when the picture changes', () => {
    const track = text();
    expect(frameKey(buildScene([track], 1, size))).toBe(frameKey(buildScene([track], 2, size)));
    expect(frameKey(buildScene([video()], 1, size))).not.toBe(frameKey(buildScene([video()], 2, size)));
  });
});
