import { createPinia, setActivePinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import { VideoTrack } from '@/class/VideoTrack';
import { useTrackState } from '@/stores/trackState';
import { canDetachAudio } from '@/utils/detachAudio';
import { speedCurves } from '@/render/speed';
import { applyDocument, toDocument } from '@/timeline/document';

vi.mock('@/utils/webcodecs', () => ({}));

const source = { id: 'b'.repeat(64), name: 'video.mp4', url: '', format: 'mp4', duration: 4, width: 640, height: 360 };

describe('reverse, freeze frame and curve speed', () => {
  it('splits a reversed clip so the head plays the end of the source', () => {
    const video = new VideoTrack(source, 0);
    video.reversed = true;
    const tail = video.split(30);
    expect(video).toMatchObject({ start: 0, end: 30, offsetL: 90, offsetR: 0 });
    expect(tail).toMatchObject({ start: 30, end: 120, offsetL: 0, offsetR: 30, reversed: true });
    expect(video.sourceTime(0)).toBeCloseTo(119 / 30);
    expect(tail.sourceTime(119)).toBeCloseTo(0);
  });

  it('applies a curve preset, keeps the source range and slices it on split', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const video = new VideoTrack(source, 0);
    store.addTrack(video);
    store.selectTrackById(video.id);
    store.setSpeedCurve('bullet');
    const length = video.end - video.start;
    expect(length).toBe(Math.round(120 / 0.92));
    expect(video.sourceTime(video.end) * 30).toBeCloseTo(120, 0);
    const cut = Math.round(length / 2);
    store.splitSelected(cut);
    const tail = store.trackList[0].list[1] as VideoTrack;
    expect(tail.offsetL).toBeCloseTo(video.frameCount - video.offsetR);
    expect(video.speedCurve?.at(-1)?.x).toBe(1);
    expect(tail.speedCurve?.[0].x).toBe(0);
    expect(canDetachAudio(video)).toBe(false);
    store.selectTrackById(tail.id);
    store.setSpeedCurve('none');
    expect(tail.speedCurve).toBeUndefined();
  });

  it('freezes the frame under the playhead and pushes later clips back', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const video = new VideoTrack(source, 0);
    store.addTrack(video);
    store.selectTrackById(video.id);
    const freeze = store.freezeFrame(45, 60);
    const clips = store.trackList[0].list as VideoTrack[];
    expect(clips.map(({ start, end }) => [start, end])).toEqual([[0, 45], [45, 105], [105, 180]]);
    expect(freeze).toMatchObject({ offsetL: 45, silent: true });
    expect(freeze?.offsetR).toBeCloseTo(74.999);
    expect(freeze?.sourceTime(45)).toBeCloseTo(1.5);
    expect((freeze?.sourceTime(104) ?? 0) - 1.5).toBeLessThan(1e-4);
    expect(clips[2].offsetL).toBe(45);
    store.undo();
    expect(store.trackList[0].list).toHaveLength(1);
  });

  it('moves the source trim by whole timeline frames', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const video = new VideoTrack(source, 0);
    store.addTrack(video);
    const doc = toDocument(store.trackList);
    const [clip] = doc.tracks[0].clips;
    clip.startMs += 320;
    if (clip.trim) clip.trim.startMs += 320;
    applyDocument(store.trackList, doc);
    expect(video.offsetL).toBe(video.start);
  });

  it('removes the whole trim when dragged to the media limit', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const video = new VideoTrack(source, 30);
    video.offsetL = 30;
    video.end -= 30;
    store.addTrack(video);
    store.selectTrackById(video.id);
    store.setSpeed(4);
    const doc = toDocument(store.trackList);
    const [clip] = doc.tracks[0].clips;
    if (clip.trim) {
      clip.startMs -= clip.trim.startMs;
      clip.trim.startMs = 0;
    }
    applyDocument(store.trackList, doc);
    expect(video.offsetL).toBe(0);
  });

  it('keeps the frozen picture when the freeze is trimmed', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const video = new VideoTrack(source, 0);
    store.addTrack(video);
    store.selectTrackById(video.id);
    store.setSpeed(1.5);
    const freeze = store.freezeFrame(45, 60)!;
    expect(freeze.offsetL).toBeCloseTo(67.5);
    const doc = toDocument(store.trackList);
    const clip = doc.tracks[0].clips.find(({ id }) => id === freeze.id)!;
    clip.startMs += 500;
    if (clip.trim) clip.trim.startMs += 500;
    applyDocument(store.trackList, doc);
    expect(freeze.start).toBe(60);
    expect(freeze.offsetL).toBeCloseTo(67.5, 2);
  });

  it('keeps curve speed and reverse through the project format', async() => {
    const { captureTimeline, encodeDraft, parseDraft } = await import('@/utils/editorDraft');
    const video = new VideoTrack(source, 0);
    video.speedCurve = speedCurves.hero.map(point => ({ ...point }));
    video.reversed = true;
    const json = encodeDraft(captureTimeline([{ type: 'video', list: [video] }]), 60, 0);
    const [clip] = JSON.parse(json).lines[0].c;
    expect(clip.rv).toBe(1);
    expect(clip.sc[0]).toEqual([0, 2]);
    const { trim } = parseDraft(json).lines[0].tracks[0] as unknown as { trim: { speedCurve: unknown, reversed: boolean }};
    expect(trim).toMatchObject({ speedCurve: speedCurves.hero, reversed: true });
  });
});
