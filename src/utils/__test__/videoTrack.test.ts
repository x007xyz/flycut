import { createPinia, setActivePinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import { AudioTrack } from '@/class/AudioTrack';
import { VideoTrack } from '@/class/VideoTrack';
import { useTrackState } from '@/stores/trackState';
import { applyDocument, toDocument } from '@/timeline/document';

vi.mock('@/utils/webcodecs', () => ({}));

const source = {
  id: 'video',
  name: 'video.mp4',
  url: '',
  format: 'mp4',
  duration: 8,
  width: 640,
  height: 360
};

describe('VideoTrack.split', () => {
  it.each([
    { start: 0, offsetL: 0, offsetR: 0 },
    { start: 30, offsetL: 30, offsetR: 60 }
  ])('preserves timeline duration and source trims ($offsetL, $offsetR)', ({ start, offsetL, offsetR }) => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const left = new VideoTrack(source, start);
    left.offsetL = offsetL;
    left.offsetR = offsetR;
    left.end -= offsetL + offsetR;
    store.addTrack(left);
    store.flushHistory();

    const originalEnd = store.frameCount;
    const cutFrame = start + 120;
    const right = left.split(cutFrame);
    store.addTrack(right, false);

    expect(store.frameCount).toBe(originalEnd);
    expect(left).toMatchObject({ start, end: cutFrame, offsetL, offsetR: offsetR + originalEnd - cutFrame });
    expect(right).toMatchObject({ start: cutFrame, end: originalEnd, offsetL: offsetL + cutFrame - start, offsetR });
    store.undo();
    expect(store.trackList[0].list).toHaveLength(1);
    expect(store.trackList[0].list[0]).toMatchObject({ start, end: originalEnd, offsetL, offsetR });
    expect(store.frameCount).toBe(originalEnd);
    store.redo();
    expect(store.trackList[0].list).toHaveLength(2);
    expect(store.frameCount).toBe(originalEnd);
  });
});

describe('clip speed', () => {
  function speedClip(speed: number) {
    setActivePinia(createPinia());
    const store = useTrackState();
    const track = new VideoTrack(source, 30);
    track.offsetL = 30;
    track.end -= 30;
    store.addTrack(track);
    store.setSpeed(speed);
    return { store, track: store.trackList[0].list[0] as VideoTrack };
  }

  it('shortens the clip and maps timeline frames to faster source time', () => {
    const { track } = speedClip(2);
    // 8s 素材去掉开头 1s，2 倍速占时间轴 3.5s
    expect(track).toMatchObject({ start: 30, end: 135, offsetL: 30, offsetR: 0, speed: 2 });
    expect(track.sourceTime(30)).toBe(1);
    expect(track.sourceTime(60)).toBe(3);
  });

  it('moves a slowed clip to another line instead of overlapping', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const first = new VideoTrack(source, 0);
    const second = new VideoTrack(source, 240);
    store.addTrack(first);
    store.addTrack(second);
    store.selectTrackById(first.id);
    store.setSpeed(0.5);
    expect(store.trackList).toHaveLength(2);
    expect(store.selectResource).toMatchObject({ id: first.id, start: 0, end: 480, speed: 0.5 });
  });

  it('splits in source frames', () => {
    const { track } = speedClip(2);
    const tail = track.split(90);
    expect(track).toMatchObject({ end: 90, offsetL: 30, offsetR: 90 });
    expect(tail).toMatchObject({ start: 90, end: 135, offsetL: 150, offsetR: 0, speed: 2 });
    expect(tail.sourceTime(90)).toBe(track.sourceTime(90));
  });

  it('splits without a source gap when the clip length was rounded', () => {
    // 210 帧素材 4 倍速是 52.5 帧，时间轴上取整为 53 帧
    const { track } = speedClip(4);
    const tail = track.split(60);
    expect(track.frameCount - track.offsetR).toBe(tail.offsetL);
    expect(tail).toMatchObject({ offsetL: 150, offsetR: 0 });
  });

  it('keeps the untouched trim when a rounded clip is trimmed on one side', () => {
    const { store, track } = speedClip(4);
    const doc = toDocument(store.trackList);
    const [clip] = doc.tracks[0].clips;
    clip.startMs += 500;
    if (clip.trim) clip.trim.startMs += 500;
    applyDocument(store.trackList, doc);
    expect(track).toMatchObject({ offsetL: 90, offsetR: 0 });
  });

  it('keeps source trims through the timeline document when moved or trimmed', () => {
    const { store, track } = speedClip(3);
    const original = { offsetL: track.offsetL, offsetR: track.offsetR };
    const moved = toDocument(store.trackList);
    const clip = moved.tracks[0].clips[0];
    clip.startMs += 1000;
    clip.endMs += 1000;
    applyDocument(store.trackList, moved);
    expect(track).toMatchObject({ start: 60, ...original });

    const trimmed = toDocument(store.trackList);
    const [trimmedClip] = trimmed.tracks[0].clips;
    trimmedClip.startMs += 1000;
    if (trimmedClip.trim) trimmedClip.trim.startMs += 1000;
    applyDocument(store.trackList, trimmed);
    // 时间轴上裁掉 1s，对应 3 倍速下 3s 素材
    expect(track).toMatchObject({ start: 90, offsetL: 120, offsetR: original.offsetR });
  });
});

describe('crop drafts', () => {
  it('stores crop compactly and keeps it through split', async() => {
    const { captureTimeline, encodeDraft, validateDraft } = await import('@/utils/editorDraft');
    const track = new VideoTrack({ ...source, id: 'a'.repeat(64) }, 0);
    const plain = JSON.parse(encodeDraft(captureTimeline([{ type: 'video', main: true, list: [track] }]), 60, 0));
    expect(plain.lines[0].c[0]).not.toHaveProperty('cp');
    track.crop = { left: 10, top: 0, right: 25.5, bottom: 5 };
    const tail = track.split(60);
    expect(tail.crop).toEqual(track.crop);
    expect(tail.crop).not.toBe(track.crop);
    const json = encodeDraft(captureTimeline([{ type: 'video', main: true, list: [track, tail] }]), 60, 0);
    expect(JSON.parse(json).lines[0].c.map((clip: { cp: number[] }) => clip.cp)).toEqual([[10, 0, 25.5, 5], [10, 0, 25.5, 5]]);
    expect(() => validateDraft(json)).not.toThrow();
    expect(() => validateDraft(json.replace('[10,0,25.5,5]', '[100,0,0,0]'))).toThrow();
  });
});

describe('filter drafts', () => {
  it('stores the filter compactly and keeps it through split', async() => {
    const { captureTimeline, encodeDraft, validateDraft } = await import('@/utils/editorDraft');
    const track = new VideoTrack({ ...source, id: 'a'.repeat(64) }, 0);
    const plain = JSON.parse(encodeDraft(captureTimeline([{ type: 'video', main: true, list: [track] }]), 60, 0));
    expect(plain.lines[0].c[0]).not.toHaveProperty('ad');
    track.adjust = { brightness: 110, contrast: 100, saturation: 0, hue: 30 };
    const tail = track.split(60);
    expect(tail.adjust).toEqual(track.adjust);
    expect(tail.adjust).not.toBe(track.adjust);
    const json = encodeDraft(captureTimeline([{ type: 'video', main: true, list: [track] }]), 60, 0);
    expect(JSON.parse(json).lines[0].c[0].ad).toEqual([110, 100, 0, 30]);
    expect(() => validateDraft(json)).not.toThrow();
    expect(() => validateDraft(json.replace('[110,100,0,30]', '[-1,100,0,30]'))).toThrow();
  });
});

describe('transition drafts', () => {
  it('stores the transition compactly and leaves it on the first half of a split', async() => {
    const { captureTimeline, encodeDraft, validateDraft } = await import('@/utils/editorDraft');
    const track = new VideoTrack({ ...source, id: 'a'.repeat(64) }, 0);
    const plain = JSON.parse(encodeDraft(captureTimeline([{ type: 'video', main: true, list: [track] }]), 60, 0));
    expect(plain.lines[0].c[0]).not.toHaveProperty('tr');
    track.transition = { kind: 'wipe', duration: 0.8 };
    expect(track.split(60).transition.kind).toBe('none');
    const json = encodeDraft(captureTimeline([{ type: 'video', main: true, list: [track] }]), 60, 0);
    expect(JSON.parse(json).lines[0].c[0].tr).toEqual(['wipe', 0.8]);
    expect(() => validateDraft(json)).not.toThrow();
    expect(() => validateDraft(json.replace('["wipe",0.8]', '["twirl",0.8]'))).toThrow();
    expect(() => validateDraft(json.replace('["wipe",0.8]', '["wipe",0]'))).toThrow();
  });
});

describe('mask drafts', () => {
  it('stores the mask compactly and keeps it through split', async() => {
    const { captureTimeline, encodeDraft, validateDraft } = await import('@/utils/editorDraft');
    const track = new VideoTrack({ ...source, id: 'a'.repeat(64) }, 0);
    const plain = JSON.parse(encodeDraft(captureTimeline([{ type: 'video', main: true, list: [track] }]), 60, 0));
    expect(plain.lines[0].c[0]).not.toHaveProperty('mk');
    track.mask = { shape: 'star', size: 70, invert: true };
    const tail = track.split(60);
    expect(tail.mask).toEqual(track.mask);
    expect(tail.mask).not.toBe(track.mask);
    const json = encodeDraft(captureTimeline([{ type: 'video', main: true, list: [track] }]), 60, 0);
    expect(JSON.parse(json).lines[0].c[0].mk).toEqual(['star', 70, 1]);
    expect(() => validateDraft(json)).not.toThrow();
    expect(() => validateDraft(json.replace('["star",70,1]', '["blob",70,1]'))).toThrow();
    expect(() => validateDraft(json.replace('["star",70,1]', '["star",0,1]'))).toThrow();
  });
});

describe('clip speed drafts', () => {
  it('stores non-default speed compactly', async() => {
    const { captureTimeline, encodeDraft, validateDraft } = await import('@/utils/editorDraft');
    const track = new VideoTrack({ ...source, id: 'a'.repeat(64) }, 0);
    track.speed = 2;
    const json = encodeDraft(captureTimeline([{ type: 'video', main: true, list: [track] }]), 60, 0);
    expect(JSON.parse(json).lines[0].c[0].sp).toBe(2);
    expect(() => validateDraft(json)).not.toThrow();
    expect(() => validateDraft(json.replace('"sp":2', '"sp":0'))).toThrow();
  });
});

describe('volume keyframe drafts', () => {
  it('stores audio and video volume keyframes with easing', async() => {
    const { captureTimeline, encodeDraft, parseDraft, validateDraft } = await import('@/utils/editorDraft');
    const audio = new AudioTrack({ id: 'b'.repeat(64), name: 'a.mp3', url: '', format: 'mp3', duration: 8 }, 0);
    audio.keyframes = [{ frame: 0, volume: 0, ease: 'inQuad' }, { frame: 60, volume: 120 }];
    const video = new VideoTrack({ ...source, id: 'a'.repeat(64) }, 0);
    video.keyframes = [{ frame: 0, centerX: 0, centerY: 0, scale: 100, opacity: 100, rotation: 0, volume: 50 }, { frame: 30, centerX: 10, centerY: 0, scale: 100, opacity: 100, rotation: 0, volume: 0, ease: 'outQuad' }];
    const json = encodeDraft(captureTimeline([{ type: 'video', main: true, list: [video] }, { type: 'audio', list: [audio] }]), 60, 0);
    const packed = JSON.parse(json);
    expect(packed.lines[1].c[0]).toMatchObject({ kf: [[0, 0], [60, 120]], ke: ['inQuad', 0] });
    expect(packed.lines[0].c[0]).toMatchObject({ kf: [[0, 0, 0, 100, 100, 0, 50], [30, 10, 0, 100, 100, 0, 0]], ke: [0, 'outQuad'] });
    const draft = parseDraft(json);
    expect(draft.lines[1].tracks[0]).toMatchObject({ trim: { keyframes: audio.keyframes }});
    expect(draft.lines[0].tracks[0]).toMatchObject({ placement: { keyframes: video.keyframes }});
    expect(() => validateDraft(json.replace('"inQuad"', '"bounce"'))).toThrow();
  });
});

describe('timeline marker drafts', () => {
  it('stores markers compactly and validates them', async() => {
    const { encodeDraft, parseDraft } = await import('@/utils/editorDraft');
    const json = encodeDraft([], 60, 0, '16:9', undefined, [{ frame: 90, label: 'beat' }, { frame: 30 }]);
    expect(JSON.parse(json).mk).toEqual([[90, 'beat'], [30]]);
    expect(parseDraft(json).markers).toEqual([{ frame: 90, label: 'beat' }, { frame: 30 }]);
    expect(JSON.parse(encodeDraft([], 60, 0)).mk).toBeUndefined();
    expect(() => parseDraft(json.replace('[30]', '[-1]'))).toThrow();
  });
});
