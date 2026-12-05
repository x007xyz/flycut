import { createPinia, setActivePinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import { AudioTrack } from '@/class/AudioTrack';
import { ImageTrack } from '@/class/ImageTrack';
import { TextTrack } from '@/class/TextTrack';
import { useTrackState } from '@/stores/trackState';

vi.mock('@/utils/webcodecs', () => ({}));
vi.mock('@/utils/common', () => ({ getTextRect: ({ text, fontSize }: { text: string, fontSize: number }) => ({ width: text.length * fontSize, height: fontSize }) }));

const audioSource = { id: 'audio', name: 'a.mp3', url: '', format: 'mp3', duration: 8 };
const imageSource = { id: 'image', name: 'i.png', url: '', format: 'png', width: 640, height: 360 };
const textSource = { name: 'text', content: 'hello', fill: '#fff', fontSize: 24, fontFamily: 'Arial' };

describe('split clips other than video', () => {
  it('splits audio in source frames and moves the fade out to the tail', () => {
    const track = new AudioTrack(audioSource, 30);
    track.offsetL = 30;
    track.end -= 30;
    track.speed = 2;
    track.end = 30 + 105;
    track.fadeIn = 1;
    track.fadeOut = 0.5;
    const tail = track.split(90);
    expect(track).toMatchObject({ start: 30, end: 90, offsetL: 30, offsetR: 90, fadeIn: 1, fadeOut: 0 });
    expect(tail).toMatchObject({ start: 90, end: 135, offsetL: 150, offsetR: 0, speed: 2, fadeIn: 0, fadeOut: 0.5 });
  });

  it('splits images keeping placement and shifting clip-relative keyframes', () => {
    const track = new ImageTrack(imageSource, 30);
    Object.assign(track, { centerX: 10, opacity: 50, mask: { shape: 'circle', size: 60, invert: false }});
    track.keyframes = [{ frame: 0, centerX: 0, centerY: 0, scale: 100, opacity: 100 }, { frame: 90, centerX: 90, centerY: 0, scale: 100, opacity: 100 }];
    track.transition = { kind: 'wipe', duration: 0.5 };
    track.animations.in.preset = 'fade';
    track.animations.out.preset = 'fade';
    const tail = track.split(90);
    expect(track).toMatchObject({ start: 30, end: 90 });
    expect(tail).toMatchObject({ start: 90, end: 30 + 1800, centerX: 10, opacity: 50, mask: { shape: 'circle' }, transition: { kind: 'none' }});
    expect(tail.mask).not.toBe(track.mask);
    expect(tail.playOffset).toBe(60);
    expect(tail.keyframes.map(({ frame }) => frame)).toEqual([-60, 30]);
    expect(track.keyframes.map(({ frame }) => frame)).toEqual([0, 90]);
    expect([track.animations.in.preset, track.animations.out.preset]).toEqual(['fade', 'none']);
    expect([tail.animations.in.preset, tail.animations.out.preset]).toEqual(['none', 'fade']);
  });

  it('splits text keeping edited content and style', () => {
    const track = new TextTrack(textSource, 0);
    Object.assign(track, { content: 'edited', fontSize: 40, fill: '#f00', centerY: 50 });
    const tail = track.split(60);
    expect(track).toMatchObject({ start: 0, end: 60 });
    expect(tail).toMatchObject({ start: 60, end: 1800, content: 'edited', fontSize: 40, fill: '#f00', centerY: 50, width: track.width, height: track.height });
  });

  it.each(['audio', 'image', 'text'] as const)('splitSelected splits %s clips with one undo step', type => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const track = type === 'audio' ? new AudioTrack(audioSource, 0) : type === 'image' ? new ImageTrack(imageSource, 0) : new TextTrack(textSource, 0);
    const clipEnd = track.end;
    store.addTrack(track);
    store.selectTrackById(track.id);
    store.splitSelected(60);
    const clips = store.trackList.flatMap(({ list }) => list);
    expect(clips.map(({ start, end }) => [start, end])).toEqual([[0, 60], [60, clipEnd]]);
    store.undo();
    expect(store.trackList.flatMap(({ list }) => list).map(({ start, end }) => [start, end])).toEqual([[0, clipEnd]]);
  });
});

describe('split placement', () => {
  it('keeps the tail on the same line and selects it', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const top = new ImageTrack(imageSource, 0);
    const bottom = new ImageTrack(imageSource, 0);
    bottom.end = 30;
    store.addTrack(bottom);
    store.addTrack(top);
    // 第二行在 30 帧后有空位，后半段仍应留在第一行
    const line = store.trackList.findIndex(({ list }) => list.includes(top));
    store.selectTrackById(top.id);
    store.splitSelected(60);
    expect(store.trackList[line].list.map(({ start }) => start)).toEqual([0, 60]);
    expect(store.selectResource).toBe(store.trackList[line].list[1]);
  });

  it('selects the audio tail even when visual lines come first', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    store.addTrack(new ImageTrack(imageSource, 0));
    const audio = new AudioTrack(audioSource, 0);
    store.addTrack(audio);
    store.selectTrackById(audio.id);
    store.splitSelected(60);
    expect(store.selectResource).toMatchObject({ type: 'audio', start: 60 });
  });

  it('keeps the animated image offset through the project format', async() => {
    const { captureTimeline, encodeDraft, validateDraft } = await import('@/utils/editorDraft');
    const track = new ImageTrack({ ...imageSource, id: 'a'.repeat(64) }, 0);
    const tail = track.split(45);
    const json = encodeDraft(captureTimeline([{ type: 'image', list: [track, tail] }]), 60, 0);
    expect(JSON.parse(json).lines[0].c.map((clip: { po?: number }) => clip.po)).toEqual([undefined, 45]);
    expect(() => validateDraft(json)).not.toThrow();
  });

  it('keeps rotation, flip and rotation keyframes through the project format', async() => {
    const { captureTimeline, encodeDraft, parseDraft } = await import('@/utils/editorDraft');
    const track = new ImageTrack({ ...imageSource, id: 'a'.repeat(64) }, 0);
    track.rotation = 45;
    track.flipY = true;
    track.keyframes = [{ frame: 0, centerX: 0, centerY: 0, scale: 100, opacity: 100 }, { frame: 30, centerX: 0, centerY: 0, scale: 100, opacity: 100, rotation: -90 }];
    const json = encodeDraft(captureTimeline([{ type: 'image', list: [track] }]), 60, 0);
    const [clip] = JSON.parse(json).lines[0].c;
    expect(clip.ro).toBe(45);
    expect(clip.fl).toBe(2);
    expect(clip.kf).toEqual([[0, 0, 0, 100, 100], [30, 0, 0, 100, 100, -90]]);
    const { placement } = parseDraft(json).lines[0].tracks[0] as unknown as { placement: { rotation?: number, flipY?: boolean, keyframes: { rotation: number }[] }};
    expect(placement).toMatchObject({ rotation: 45, flipY: true });
    expect(placement).not.toHaveProperty('flipX');
    expect(placement.keyframes.map(({ rotation }) => rotation)).toEqual([0, -90]);
  });

  it('keeps track lock, hide and mute through the project format', async() => {
    const { captureTimeline, encodeDraft, parseDraft } = await import('@/utils/editorDraft');
    const track = new ImageTrack({ ...imageSource, id: 'a'.repeat(64) }, 0);
    const json = encodeDraft(captureTimeline([{ type: 'image', locked: true, visible: false, muted: true, list: [track] }, { type: 'image', list: [] }]), 60, 0);
    const lines = JSON.parse(json).lines;
    expect(lines[0]).toMatchObject({ lk: 1, hd: 1, mu: 1 });
    expect(Object.keys(lines[1])).toEqual(['t', 'c']);
    expect(parseDraft(json).lines[0]).toMatchObject({ locked: true, visible: false, muted: true });
  });
});
