import { describe, expect, it } from 'vitest';
import { keyframeIndexAt, keyframeSamples, neighborKeyframe, poseAt, setKeyframeEase, setPose, toggleKeyframe, valueAt, type KeyframeEase, type Keyed } from './keyframes';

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

describe('keyframe easing and volume', () => {
  it('eases from a keyframe to the next', () => {
    const eased = (ease: KeyframeEase) => clip({ keyframes: [{ frame: 0, opacity: 0, ease }, { frame: 20, opacity: 100 }] });
    expect(valueAt(eased('inQuad'), 10, 'opacity')).toBe(25);
    expect(valueAt(eased('outQuad'), 10, 'opacity')).toBe(75);
    expect(valueAt(eased('inOutQuad'), 5, 'opacity')).toBe(12.5);
  });

  it('samples eased segments and drops them when set back to linear', () => {
    const track = clip({ keyframes: [{ frame: 0, opacity: 0 }, { frame: 20, opacity: 100 }] });
    setKeyframeEase(track, 0, 'outQuad');
    expect(keyframeSamples(track, 0, 60)).toEqual([2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20]);
    setKeyframeEase(track, 0, 'linear');
    expect(track.keyframes[0]).not.toHaveProperty('ease');
    expect(keyframeSamples(track, 0, 60)).toEqual([20]);
  });

  it('keys volume in source frames on audio clips', () => {
    const audio: Keyed = { volume: 70, keyframes: [], start: 0, end: 60, offsetL: 0, speed: 2 };
    toggleKeyframe(audio, 5);
    expect(audio.keyframes).toEqual([{ frame: 10, volume: 70 }]);
    audio.keyframes.push({ frame: 30, volume: 100 });
    audio.keyframes[0].volume = 0;
    expect(valueAt(audio, 10, 'volume')).toBe(50);
    setPose(audio, 15, { volume: 20 });
    expect(audio.keyframes[1]).toEqual({ frame: 30, volume: 20 });
  });

  it('leaves volume out of video keyframes until volume itself is keyed', () => {
    const video = clip({ volume: 80 });
    toggleKeyframe(video, 0);
    expect(video.keyframes[0]).not.toHaveProperty('volume');
    video.volume = 50;
    expect(valueAt(video, 0, 'volume')).toBe(50);
    setPose(video, 20, { volume: 10 });
    toggleKeyframe(video, 40);
    expect(video.keyframes.map(keyframe => keyframe.volume)).toEqual([undefined, 10, 10]);
  });
});
