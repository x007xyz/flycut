import { describe, expect, it, vi } from 'vitest';
import { TextTrack } from '@/class/TextTrack';
import { VideoTrack } from '@/class/VideoTrack';
import { adjustFilter, buildScene, croppedRect, frameKey, hiddenClips, mutedClips, noAdjust, previousClips, type TransitionKind } from './scene';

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

describe('masks', () => {
  it('only puts a mask on the layer when a shape is chosen', () => {
    const track = video();
    expect(buildScene([track], 0, size).layers[0]).not.toHaveProperty('mask');
    track.mask = { shape: 'heart', size: 80, invert: true };
    expect(buildScene([track], 0, size).layers[0]).toMatchObject({ mask: { shape: 'heart', size: 80, invert: true }});
  });
});

describe('transitions', () => {
  // 两段相邻片段：a 在 0–30 帧，b 在 30–90 帧，b 开头带 1 秒转场
  const pair = (kind: TransitionKind) => {
    const a = video();
    a.id = 'a';
    a.end = 30;
    a.offsetR = 30;
    const b = video();
    b.id = 'b';
    b.start = 30;
    b.end = 90;
    b.offsetL = 30;
    b.transition = { kind, duration: 1 };
    return [a, b];
  };
  const row = (tracks: VideoTrack[], frame: number) => buildScene(tracks, frame, size, { previous: previousClips([{ list: tracks }]) });

  it('fades the previous clip out above the next one', () => {
    const { layers } = row(pair('fade'), 45);
    expect(layers.map(layer => layer.clipId)).toEqual(['b', 'a']);
    expect(layers[1]).toMatchObject({ ghost: true, time: 1.5, motion: { opacity: 0.5 }});
  });

  it('moves, spins and blurs the previous clip out', () => {
    expect(row(pair('slideRight'), 45).layers[1]).toMatchObject({ motion: { x: size.width / 2 }});
    expect(row(pair('slideUp'), 45).layers[1]).toMatchObject({ motion: { y: -size.height / 2 }});
    expect(row(pair('slideDown'), 45).layers[1]).toMatchObject({ motion: { y: size.height / 2 }});
    expect(row(pair('spin'), 45).layers[1]).toMatchObject({ motion: { rotate: 90, scale: 0.5, opacity: 0.5 }});
    expect(row(pair('blur'), 45).layers[1]).toMatchObject({ motion: { blur: 10, opacity: 0.5 }});
  });

  it('skips clips on hidden tracks', () => {
    const tracks = pair('fade');
    const lines = [{ list: tracks, visible: false }];
    expect(hiddenClips(lines)).toEqual(new Set(['a', 'b']));
    expect(buildScene(tracks, 45, size, { previous: previousClips(lines), hidden: new Set(['a']) }).layers.map(layer => layer.clipId)).toEqual(['b']);
    expect(mutedClips([{ list: tracks, muted: true }, { list: [] }])).toEqual(new Set(['a', 'b']));
  });

  it('keeps the rotation of the previous clip while it transitions out', () => {
    const tracks = pair('fade');
    tracks[0].rotation = 45;
    tracks[0].flipX = true;
    expect(row(tracks, 45).layers[1]).toMatchObject({ ghost: true, rotate: 45, flipX: true });
  });

  it('ends after the transition duration', () => {
    expect(row(pair('fade'), 60).layers.map(layer => layer.clipId)).toEqual(['b']);
  });

  it('wipes the previous clip with a growing crop', () => {
    const [, ghost] = row(pair('wipe'), 45).layers;
    expect(ghost).toMatchObject({ ghost: true, crop: { left: 0, right: 50 }});
    const flipped = pair('wipe');
    flipped[0].flipX = true;
    expect(row(flipped, 45).layers[1]).toMatchObject({ crop: { left: 50, right: 0 }});
  });

  it('keeps playing the previous clip past its end and pushes it out', () => {
    const [, ghost] = row(pair('slide'), 45).layers;
    expect(ghost).toMatchObject({ time: 1.5, motion: { x: -90 }});
  });

  it('needs the previous clip to end where the next one starts', () => {
    const tracks = pair('fade');
    tracks[0].end = 20;
    expect(row(tracks, 45).layers).toHaveLength(1);
  });

  it('needs the previous clip to be on the same line', () => {
    const [a, b] = pair('fade');
    const lines = [{ list: [a] }, { list: [b] }];
    expect(buildScene([a, b], 45, size, { previous: previousClips(lines) }).layers).toHaveLength(1);
  });

  it('shows no transition by default', () => {
    const tracks = pair('none');
    expect(row(tracks, 45).layers).toHaveLength(1);
  });

  it('moves, scales and fades the clip along its keyframes', () => {
    const track = video();
    track.end = 60;
    track.keyframes = [
      { frame: 0, centerX: 0, centerY: 0, scale: 100, opacity: 100 },
      { frame: 30, centerX: 30, centerY: 0, scale: 50, opacity: 50 }
    ];
    const [layer] = buildScene([track], 15, size).layers;
    expect(layer).toMatchObject({ rect: { x: 15 + 180 * 0.125, y: 320 * 0.125, width: 180 * 0.75, height: 320 * 0.75 }, motion: { opacity: 0.75 }});
  });

  it('rotates the clip along its keyframes and leaves unrotated clips alone', () => {
    const track = video();
    track.end = 60;
    expect(buildScene([track], 0, size).layers[0].rotate).toBeUndefined();
    track.rotation = 30;
    expect(buildScene([track], 0, size).layers[0]).toMatchObject({ rotate: 30 });
    track.keyframes = [
      { frame: 0, centerX: 0, centerY: 0, scale: 100, opacity: 100, rotation: 0 },
      { frame: 30, centerX: 0, centerY: 0, scale: 100, opacity: 100, rotation: 60 }
    ];
    expect(buildScene([track], 15, size).layers[0]).toMatchObject({ rotate: 30 });
  });

  it('flips the clip only on the chosen axes', () => {
    const track = video();
    expect(buildScene([track], 0, size).layers[0].flipX).toBeUndefined();
    track.flipX = true;
    expect(buildScene([track], 0, size).layers[0]).toMatchObject({ flipX: true });
    expect(buildScene([track], 0, size).layers[0].flipY).toBeUndefined();
  });
});

describe('canvas background', () => {
  it('fills the canvas with the bottom clip, enlarged and blurred', () => {
    const bottom = video();
    bottom.id = 'bottom';
    const top = video();
    top.id = 'top';
    const scene = buildScene([top, bottom], 0, size, { background: { kind: 'blur' }});
    expect(scene.backdrop?.clipId).toBe('bottom');
    const rect = scene.backdrop!.rect;
    expect(rect.width).toBeGreaterThanOrEqual(size.width);
    expect(rect.height).toBeGreaterThanOrEqual(size.height);
    expect(rect.x + rect.width / 2).toBeCloseTo(size.width / 2);
    expect(buildScene([top], 0, size, { background: { kind: 'color', color: '#336699' }})).toMatchObject({ background: '#336699' });
    expect(buildScene([top], 0, size).backdrop).toBeUndefined();
  });
});
