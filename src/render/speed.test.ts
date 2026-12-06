import { describe, expect, it } from 'vitest';
import { curveArea, curveMean, effectiveSpeed, isSpeedCurve, sliceCurve, sourceFrameAt, speedCurves, timelineFrameAt } from './speed';

describe('speed curves', () => {
  it('integrates the piecewise linear curve', () => {
    const curve = [{ x: 0, y: 1 }, { x: 1, y: 3 }];
    expect(curveMean(curve)).toBeCloseTo(2);
    expect(curveArea(curve, 0.5)).toBeCloseTo(0.75);
    Object.values(speedCurves).forEach(preset => expect(isSpeedCurve(preset)).toBe(true));
    expect(isSpeedCurve([{ x: 0, y: 1 }])).toBe(false);
  });

  it('maps timeline frames to source frames and back', () => {
    const track = { start: 10, end: 110, offsetL: 5, speed: 2, speedCurve: [{ x: 0, y: 1 }, { x: 1, y: 3 }] };
    expect(effectiveSpeed(track)).toBeCloseTo(4);
    expect(sourceFrameAt(track, 10)).toBeCloseTo(5);
    expect(sourceFrameAt(track, 110)).toBeCloseTo(405);
    expect(sourceFrameAt(track, 60)).toBeCloseTo(5 + 100 * 2 * 0.75);
    expect(timelineFrameAt(track, sourceFrameAt(track, 37))).toBeCloseTo(37);
  });

  it('plays reversed clips from the last visible frame', () => {
    const track = { start: 0, end: 30, offsetL: 10, speed: 1, reversed: true };
    expect(sourceFrameAt(track, 0)).toBe(39);
    expect(sourceFrameAt(track, 29)).toBe(10);
    expect(timelineFrameAt(track, sourceFrameAt(track, 12))).toBeCloseTo(12);
  });

  it('keeps reversed curve clips continuous when split', async() => {
    const { VideoTrack } = await import('@/class/VideoTrack');
    const video = new VideoTrack({ id: 'v', name: 'v.mp4', url: '', format: 'mp4', duration: 4, width: 16, height: 9 }, 0);
    Object.assign(video, { reversed: true, speedCurve: speedCurves.bullet.map(point => ({ ...point })), end: 130 });
    const before = [10, 40, 60, 100].map(frame => video.sourceTime(frame));
    const tail = video.split(50);
    const after = [video.sourceTime(10), video.sourceTime(40), tail.sourceTime(60), tail.sourceTime(100)];
    after.forEach((value, index) => expect(value).toBeCloseTo(before[index], 6));
  });

  it('never samples trimmed footage between timeline frames', async() => {
    const { VideoTrack } = await import('@/class/VideoTrack');
    const video = new VideoTrack({ id: 'v', name: 'v.mp4', url: '', format: 'mp4', duration: 4, width: 16, height: 9 }, 0);
    Object.assign(video, { reversed: true, speedCurve: speedCurves.bullet.map(point => ({ ...point })), offsetL: 20 });
    video.end = Math.round((video.frameCount - 20) / effectiveSpeed(video));
    expect(video.sourceTime(video.end - 0.5)).toBeGreaterThanOrEqual(20 / 30);
  });

  it('slices a curve for split clips', () => {
    const curve = [{ x: 0, y: 1 }, { x: 1, y: 3 }];
    expect(sliceCurve(curve, 0, 0.5)).toEqual([{ x: 0, y: 1 }, { x: 1, y: 2 }]);
    expect(sliceCurve(curve, 0.5, 1)).toEqual([{ x: 0, y: 2 }, { x: 1, y: 3 }]);
  });
});
