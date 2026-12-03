import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TextTrack } from '@/class/TextTrack';
import { poseItems } from '@/data/keyframeItems';
import { buildScene } from '@/render/scene';
import { usePlayerState } from '@/stores/playerState';
import { useTrackState } from '@/stores/trackState';
import { captureTimeline, encodeDraft, restoreDraft } from '@/utils/editorDraft';

vi.mock('@/utils/webcodecs', () => ({}));
vi.mock('@/utils/common', () => ({
  getTextRect: ({ text, fontSize, bold }: { text: string, fontSize: number, bold?: boolean }) => ({ width: text.length * fontSize * (bold ? 1.1 : 1), height: fontSize })
}));

const size = { width: 180, height: 320 };
const styled = () => {
  const track = new TextTrack({ name: 'text', content: 'hello', fill: '#fff', fontSize: 20, fontFamily: 'Arial' }, 0);
  track.end = 60;
  Object.assign(track, {
    bold: true, italic: true, align: 'center', opacity: 80,
    adjust: { brightness: 120, contrast: 100, saturation: 100, hue: 0 },
    mask: { shape: 'ellipse', size: 50, invert: false },
    transition: { kind: 'fade', duration: 0.5 },
    keyframes: [
      { frame: 0, centerX: 0, centerY: 0, scale: 100, opacity: 80 },
      { frame: 30, centerX: 30, centerY: 0, scale: 50, opacity: 40 }
    ]
  });
  return track;
};

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('text visuals', () => {
  it('measures bold text', () => {
    const track = styled();
    expect(track.width).toBeGreaterThan(5 * 20);
  });

  it('draws text with typography, filter, mask and keyframed pose', () => {
    const [layer] = buildScene([styled()], 15, size).layers;
    expect(layer).toMatchObject({
      kind: 'text', style: { bold: true, italic: true, align: 'center', fontSize: 15 },
      filter: 'brightness(120%)', mask: { shape: 'ellipse', size: 50 }, motion: { opacity: 0.6 }
    });
  });

  it('fades the previous text clip out during a transition', () => {
    const head = styled();
    const tail = head.split(30);
    tail.transition = { kind: 'fade', duration: 0.5 };
    const layers = buildScene([head, tail], 30, size, { previous: new Map([[tail.id, head]]) }).layers;
    expect(layers.some(layer => layer.ghost && layer.clipId === head.id)).toBe(true);
  });

  it('splits keeping visuals and shifting keyframes', () => {
    const track = styled();
    const tail = track.split(30);
    expect(tail).toMatchObject({ bold: true, italic: true, align: 'center', opacity: 80, mask: { shape: 'ellipse' }, adjust: { brightness: 120 }, transition: { kind: 'none' }});
    expect(tail.keyframes.map(({ frame }) => frame)).toEqual([-30, 0]);
    expect(tail.mask).not.toBe(track.mask);
  });

  it('round-trips through the project format', async() => {
    const json = encodeDraft(captureTimeline([{ type: 'text', list: [styled()] }]), 60, 0);
    const { lines } = await restoreDraft(json);
    expect(lines[0].list[0]).toMatchObject({
      bold: true, italic: true, align: 'center', opacity: 80,
      adjust: { brightness: 120 }, mask: { shape: 'ellipse', size: 50 }, transition: { kind: 'fade', duration: 0.5 },
      keyframes: [{ frame: 0 }, { frame: 30, centerX: 30, scale: 50, opacity: 40 }]
    });
  });

  it('round-trips layered effects and migrates legacy fill, stroke and background', async() => {
    const track = styled();
    track.effect = {
      fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#ff0' }, { offset: 1, color: '#f00' }] },
      strokes: [{ color: '#000', width: 20 }, { color: '#fff', width: 8 }],
      shadows: [{ color: '#f0f', blur: 30, x: 0, y: 0 }],
      background: { color: '#000', opacity: 60, radius: 20, padding: 15 },
      letterSpacing: 10, lineHeight: 1.5
    };
    const { lines } = await restoreDraft(encodeDraft(captureTimeline([{ type: 'text', list: [track] }]), 60, 0));
    expect((lines[0].list[0] as TextTrack).effect).toEqual(track.effect);

    const [legacy] = captureTimeline([{ type: 'text', list: [styled()] }])[0].tracks;
    Object.assign(legacy.source, { effect: undefined, fill: '#123456', stroke: '#000', textBackgroundColor: '#fff' });
    const restored = (await restoreDraft(encodeDraft([{ type: 'text', main: false, tracks: [legacy] }], 60, 0))).lines[0].list[0] as TextTrack;
    expect(restored.effect).toMatchObject({ fill: { type: 'solid', color: '#123456' }, strokes: [{ color: '#000', width: 20 }], background: { color: '#fff', padding: 20 }});
  });

  it('does not add a keyframe when a position field commits its unchanged value', () => {
    const track = styled();
    const store = useTrackState();
    store.addTrack(track);
    store.selectTrackById(track.id);
    usePlayerState().playStartFrame = 15;
    const [position] = poseItems();
    const [x] = position.children;
    x.update(15);
    expect(track.keyframes).toHaveLength(2);
    usePlayerState().playStartFrame = 1.0125;
    x.update(1.013);
    expect(track.keyframes).toHaveLength(2);
    usePlayerState().playStartFrame = 1.0625;
    x.update(1.062);
    expect(track.keyframes).toHaveLength(3);
  });
});
