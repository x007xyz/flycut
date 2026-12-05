import { describe, expect, it } from 'vitest';
import { keyframeIndexAt, neighborKeyframe, poseAt, setPose, toggleKeyframe, type Keyed } from './keyframes';

const clip = (patch: Partial<Keyed> = {}): Keyed => ({ centerX: 0, centerY: 0, scale: 100, opacity: 100, keyframes: [], start: 0, end: 60, ...patch });

describe('keyframes', () => {
  it('interpolates linearly between keyframes and holds before the first and after the last', () => {
    const track = clip({ keyframes: [
      { frame: 10, centerX: 0, centerY: 0, scale: 100, opacity: 100 },
      { frame: 30, centerX: 200, centerY: -100, scale: 50, opacity: 0 }
    ] });
    expect(poseAt(track, 20)).toEqual({ centerX: 100, centerY: -50, scale: 75, opacity: 50, rotation: 0 });
    expect(poseAt(track, 5)).toEqual({ centerX: 0, centerY: 0, scale: 100, opacity: 100, rotation: 0 });
    expect(poseAt(track, 60)).toEqual({ centerX: 200, centerY: -100, scale: 50, opacity: 0, rotation: 0 });
  });

  it('interpolates rotation and treats keyframes saved without it as 0', () => {
    const track = clip({ keyframes: [
      { frame: 0, centerX: 0, centerY: 0, scale: 100, opacity: 100 },
      { frame: 20, centerX: 0, centerY: 0, scale: 100, opacity: 100, rotation: 90 }
    ] });
    expect(poseAt(track, 10).rotation).toBe(45);
    expect(poseAt(clip(), 0).rotation).toBe(0);
  });

  it('maps video keyframes to source frames so trims and speed keep them on the same picture', () => {
    const track = clip({ start: 10, end: 70, offsetL: 100, speed: 2, keyframes: [
      { frame: 100, centerX: 0, centerY: 0, scale: 100, opacity: 100 },
      { frame: 140, centerX: 40, centerY: 0, scale: 100, opacity: 100 }
    ] });
    expect(poseAt(track, 20).centerX).toBe(20);
    expect(neighborKeyframe(track, 10, 1)).toBe(30);
    expect(neighborKeyframe(track, 30, -1)).toBe(10);
  });

  it('finds a keyframe that a speed change put between two timeline frames', () => {
    const track = clip({ speed: 2, keyframes: [{ frame: 1, centerX: 0, centerY: 0, scale: 100, opacity: 100 }] });
    const at = neighborKeyframe(track, 0, 1)!;
    expect(keyframeIndexAt(track, at)).toBe(0);
    toggleKeyframe(track, at);
    expect(track.keyframes).toEqual([]);
  });

  it('edits the clip directly without keyframes, and the keyframe at the playhead with them', () => {
    const track = clip();
    setPose(track, 20, { scale: 150 });
    expect(track.scale).toBe(150);
    toggleKeyframe(track, 10);
    setPose(track, 40, { centerX: 90 });
    expect(track.keyframes).toEqual([
      { frame: 10, centerX: 0, centerY: 0, scale: 150, opacity: 100, rotation: 0 },
      { frame: 40, centerX: 90, centerY: 0, scale: 150, opacity: 100, rotation: 0 }
    ]);
    setPose(track, 40, { opacity: 30 });
    expect(track.keyframes[1].opacity).toBe(30);
    expect(keyframeIndexAt(track, 40)).toBe(1);
  });

  it('removes the keyframe at the playhead and keeps the current pose when the last one goes', () => {
    const track = clip({ keyframes: [{ frame: 20, centerX: 50, centerY: 0, scale: 100, opacity: 40 }] });
    toggleKeyframe(track, 20);
    expect(track.keyframes).toEqual([]);
    expect(track).toMatchObject({ centerX: 50, opacity: 40 });
  });
});
