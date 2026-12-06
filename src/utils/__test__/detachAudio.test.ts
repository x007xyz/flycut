import { createPinia, setActivePinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import { AudioTrack } from '@/class/AudioTrack';
import { VideoTrack } from '@/class/VideoTrack';
import { useTrackState } from '@/stores/trackState';
import { canDetachAudio, detachAudio } from '@/utils/detachAudio';

const decoded = { audioSink: {} as object | null };
vi.mock('@/utils/webcodecs', () => ({
  audioDecoder: { decode: async() => decoded },
  videoDecoder: { decode: async() => ({ ...decoded, hasAudio: Boolean(decoded.audioSink) }) }
}));

const source = { id: 'video', name: 'video.mp4', url: '', format: 'mp4', duration: 4, width: 640, height: 360 };

describe('detach audio', () => {
  it('moves the sound of a video clip to an aligned audio clip and mutes the video', async() => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const video = new VideoTrack(source, 30);
    Object.assign(video, { speed: 2, offsetL: 20, offsetR: 10, end: 75, volume: 80, fadeIn: 1, keyframes: [{ frame: 20, centerX: 0, centerY: 0, scale: 100, opacity: 100, rotation: 0, volume: 0, ease: 'outQuad' }, { frame: 80, centerX: 10, centerY: 0, scale: 100, opacity: 100, rotation: 0, volume: 100 }] });
    store.addTrack(video);
    expect(canDetachAudio(video)).toBe(true);
    const audio = await detachAudio(video);
    expect(video.silent).toBe(true);
    expect(canDetachAudio(video)).toBe(false);
    expect(audio).toBeInstanceOf(AudioTrack);
    expect(audio).toMatchObject({ start: 30, end: 75, speed: 2, offsetL: 20, offsetR: 10, frameCount: video.frameCount, volume: 80, fadeIn: 1 });
    expect(audio.keyframes).toEqual([{ frame: 20, volume: 0, ease: 'outQuad' }, { frame: 80, volume: 100 }]);
    expect(store.trackList.map(({ type }) => type)).toEqual(['video', 'audio']);
    expect(store.selectResource?.id).toBe(audio.id);
    store.undo();
    expect(store.trackList).toHaveLength(1);
  });
  it('rejects videos without sound', async() => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const video = new VideoTrack(source, 0);
    store.addTrack(video);
    decoded.audioSink = null;
    await expect(detachAudio(video)).rejects.toThrow();
    decoded.audioSink = {};
    expect(video.silent).toBe(false);
    expect(store.trackList).toHaveLength(1);
  });
  it('keeps what is audible when tracks are muted', async() => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const video = new VideoTrack(source, 0);
    store.addTrack(video);
    store.trackList[0].muted = true;
    const audio = await detachAudio(video);
    expect(audio.silent).toBe(true);
    const other = new VideoTrack(source, 200);
    store.addTrack(other);
    const otherLine = store.trackList.findIndex(({ list }) => list.includes(other));
    store.trackList[otherLine].muted = false;
    store.trackList[store.trackList.findIndex(({ list }) => list.includes(audio))].muted = true;
    const detached = await detachAudio(store.trackList[otherLine].list.find(({ id }) => id === other.id) as VideoTrack);
    expect(detached.silent).toBe(false);
    expect(store.trackList.find(({ list }) => list.some(({ id }) => id === detached.id))?.muted).toBeFalsy();
  });
});
