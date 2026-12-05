import { createPinia, setActivePinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import { AudioTrack } from '@/class/AudioTrack';
import { VideoTrack } from '@/class/VideoTrack';
import { useTrackState } from '@/stores/trackState';
import { canDetachAudio, detachAudio } from '@/utils/detachAudio';

vi.mock('@/utils/webcodecs', () => ({}));

const source = { id: 'video', name: 'video.mp4', url: '', format: 'mp4', duration: 4, width: 640, height: 360 };

describe('detach audio', () => {
  it('moves the sound of a video clip to an aligned audio clip and mutes the video', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const video = new VideoTrack(source, 30);
    Object.assign(video, { speed: 2, offsetL: 20, offsetR: 10, end: 75, volume: 80, fadeIn: 1 });
    store.addTrack(video);
    expect(canDetachAudio(video)).toBe(true);
    const audio = detachAudio(video);
    expect(video.silent).toBe(true);
    expect(canDetachAudio(video)).toBe(false);
    expect(audio).toBeInstanceOf(AudioTrack);
    expect(audio).toMatchObject({ start: 30, end: 75, speed: 2, offsetL: 20, offsetR: 10, frameCount: video.frameCount, volume: 80, fadeIn: 1 });
    expect(store.trackList.map(({ type }) => type)).toEqual(['video', 'audio']);
    expect(store.selectResource?.id).toBe(audio.id);
    store.undo();
    expect(store.trackList).toHaveLength(1);
  });
});
