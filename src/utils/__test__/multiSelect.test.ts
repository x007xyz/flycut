import { createPinia, setActivePinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import { AudioTrack, type AudioSource } from '@/class/AudioTrack';
import { ImageTrack, type ImageSource } from '@/class/ImageTrack';
import { VideoTrack } from '@/class/VideoTrack';
import { useTrackState } from '@/stores/trackState';

vi.mock('@/utils/webcodecs', () => ({}));

const source = {
  id: 'video',
  name: 'video.mp4',
  url: '',
  format: 'mp4',
  duration: 2,
  width: 640,
  height: 360
};

// 一行上 0–60、100–160、200–260 三个片段
function threeClips() {
  setActivePinia(createPinia());
  const store = useTrackState();
  const clips = [0, 100, 200].map(start => {
    const clip = new VideoTrack(source, start);
    store.addTrack(clip);
    return clip;
  });
  return { store, ids: clips.map(({ id }) => id) };
}
function starts(store: ReturnType<typeof useTrackState>) {
  return store.trackList.map(({ list }) => list.map(({ start }) => start));
}

describe('multi-select', () => {
  it('ripple deletes selected clips and pulls later clips on the same row left', () => {
    const { store, ids } = threeClips();
    const other = new VideoTrack(source, 0);
    store.addTrack(other);
    store.setSelection([ids[0], ids[1]]);
    store.rippleRemoveSelected();
    expect(starts(store)).toEqual([[0], [80]]);
    expect(store.selectedTracks).toEqual([]);
  });
  it('removes the gaps on the selected row', () => {
    const { store, ids } = threeClips();
    store.setSelection([ids[2]]);
    expect(store.selectedLineHasGaps).toBe(true);
    store.removeGaps();
    expect(starts(store)).toEqual([[0, 60, 120]]);
    expect(store.selectedLineHasGaps).toBe(false);
    store.trackList[0].list[0].start = 10;
    store.trackList[0].locked = true;
    expect(store.selectedLineHasGaps).toBe(false);
  });
  it('does not select clips on a locked track or add new clips to it', () => {
    const { store, ids } = threeClips();
    store.setSelection([ids[1]]);
    store.trackList[0].locked = true;
    store.setSelection([ids[0], ids[2]], ids[0]);
    expect(store.selectedTracks).toEqual([]);
    store.setSelection([ids[1]]);
    store.selectTrackById(ids[0]);
    expect(store.selectResource).toBeNull();
    expect(store.selectedTracks).toEqual([]);
    const clip = new VideoTrack(source, 400);
    store.addTrack(clip);
    expect(store.trackList[0].list.map(({ id }) => id)).toEqual([clip.id]);
    expect(store.trackList[1].list).toHaveLength(3);
  });
  it('drops clips from the selection when their track is locked', () => {
    const { store, ids } = threeClips();
    store.setSelection(ids, ids[0]);
    const lockedLine = store.trackList.findIndex(({ list }) => list.some(({ id }) => id === ids[0]));
    store.trackList[lockedLine].locked = true;
    const locked = new Set(store.trackList[lockedLine].list.map(({ id }) => id));
    expect(store.selectedTracks.map(({ id }) => id)).toEqual(ids.filter(id => !locked.has(id)));
  });
  it('ripple deletes using the positions before removal when clips are out of order', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const clips = [60, 0, 30, 90].map(start => Object.assign(new VideoTrack(source, start), { end: start + 30 }));
    store.trackList.push({ type: 'video', main: true, list: [...clips] });
    store.setSelection([clips[0].id, clips[1].id], clips[0].id);
    store.rippleRemoveSelected();
    expect(store.trackList[0].list.map(({ start, end }) => [start, end])).toEqual([[0, 30], [30, 60]]);
    store.flushHistory();
    store.undo();
    expect(store.trackList[0].list.map(({ start }) => start)).toEqual([60, 0, 30, 90]);
    expect(store.selectResource?.id).toBe(clips[0].id);
  });
  it('selects the newly added clip when it opens a new row', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const clips = [0, 0, 0].map(start => new VideoTrack(source, start));
    clips.forEach(clip => {
      store.addTrack(clip);
      expect(store.selectResource?.id).toBe(clip.id);
    });
  });
  it('falls back to the single selected clip when another clip is selected directly', () => {
    const { store, ids } = threeClips();
    store.setSelection([ids[0], ids[1]], ids[1]);
    expect(store.selectedTracks.map(({ id }) => id)).toEqual([ids[0], ids[1]]);
    store.selectTrackById(ids[2]);
    expect(store.selectedTracks.map(({ id }) => id)).toEqual([ids[2]]);
    store.clearSelection();
    expect(store.selectedTracks).toEqual([]);
  });

  it('deletes all selected clips', () => {
    const { store, ids } = threeClips();
    store.setSelection([ids[0], ids[2]]);
    store.removeSelected();
    expect(starts(store)).toEqual([[100]]);
    expect(store.selectResource).toBeNull();
  });

  it('keeps the primary clip selected when the group jumps past another clip', () => {
    const { store, ids } = threeClips();
    store.setSelection([ids[0], ids[2]], ids[0]);
    expect(store.moveSelected(300)).toBe(true);
    expect(starts(store)).toEqual([[100, 300, 500]]);
    expect(store.selectResource?.id).toBe(ids[0]);
    expect(store.selectedTracks.map(({ id }) => id)).toEqual([ids[0], ids[2]]);
  });

  it('moves selected clips together and refuses moves that overlap other clips', () => {
    const { store, ids } = threeClips();
    store.setSelection([ids[0], ids[1]], ids[0]);
    expect(store.moveSelected(20)).toBe(true);
    expect(starts(store)).toEqual([[20, 120, 200]]);
    expect(store.moveSelected(30)).toBe(false);
    expect(starts(store)).toEqual([[20, 120, 200]]);
    // 不能移到 0 之前
    expect(store.moveSelected(-50)).toBe(true);
    expect(starts(store)).toEqual([[0, 100, 200]]);
    expect(store.selectResource?.id).toBe(ids[0]);
  });

  it('copies, pastes and duplicates a selection keeping relative positions', () => {
    const { store, ids } = threeClips();
    store.setSelection([ids[0], ids[1]]);
    store.copySelected();
    store.pasteAt(300);
    expect(starts(store)).toEqual([[0, 100, 200, 300, 400]]);
    expect(store.selectedTracks.map(({ start }) => start)).toEqual([300, 400]);
    store.duplicateSelected();
    expect(starts(store)).toEqual([[0, 100, 200, 300, 400, 460, 560]]);
  });

  it('puts pasted clips from one row into the highest free row', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const [a, b] = [0, 100].map(start => {
      const clip = new VideoTrack(source, start);
      store.addTrack(clip);
      return clip;
    });
    [0, 200].forEach(start => store.addTrack(new VideoTrack(source, start)));
    expect(starts(store)).toEqual([[0, 200], [0, 100]]);
    store.setSelection([a.id, b.id], b.id);
    store.copySelected();
    store.pasteAt(200);
    expect(starts(store)).toEqual([[0, 200, 300], [0, 100, 200]]);
  });

  it('keeps the main row free for clips from lower rows when pasting', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const [a, b] = [0, 0].map(start => {
      const clip = new VideoTrack(source, start);
      store.addTrack(clip);
      return clip;
    });
    store.trackList[1].main = true;
    store.addTrack(new VideoTrack(source, 200));
    expect(starts(store)).toEqual([[0, 200], [0]]);
    store.setSelection([b.id, a.id], a.id);
    store.copySelected();
    store.pasteAt(200);
    expect(starts(store)).toEqual([[200], [0, 200], [0, 200]]);
    expect(store.trackList[2].main).toBe(true);
  });

  it('keeps a pasted image below the video it was under', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    store.addTrack(new VideoTrack(source, 0));
    store.trackList[0].main = true;
    const image = new ImageTrack({ id: 'image', name: 'a.png', url: '', format: 'png', width: 640, height: 360 } as ImageSource, 0);
    store.addTrack(image);
    const video = new VideoTrack(source, 0);
    store.addTrack(video);
    store.addTrack(new VideoTrack(source, 200));
    expect(store.trackList.map(({ type }) => type)).toEqual(['video', 'image', 'video']);
    store.setSelection([video.id, image.id], image.id);
    store.copySelected();
    store.pasteAt(200);
    const rowOf = (id: string) => store.trackList.findIndex(({ list }) => list.some(track => track.id === id));
    const [videoCopy, imageCopy] = store.selectedTracks;
    expect(videoCopy.type).toBe('video');
    expect(rowOf(videoCopy.id)).toBeLessThan(rowOf(imageCopy.id));
  });

  it('pastes a video onto the main row when only audio comes below it', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const video = new VideoTrack(source, 0);
    store.addTrack(video);
    store.trackList[0].main = true;
    const audio = new AudioTrack({ id: 'audio', name: 'a.mp3', url: '', format: 'mp3', duration: 2 } as AudioSource, 0);
    store.addTrack(audio);
    store.setSelection([video.id, audio.id], audio.id);
    store.copySelected();
    store.pasteAt(200);
    expect(starts(store)).toEqual([[0, 200], [0, 200]]);
    expect(store.trackList.map(({ type }) => type)).toEqual(['video', 'audio']);
  });

  it('keeps the layer order of overlapping clips pasted onto new rows', () => {
    setActivePinia(createPinia());
    const store = useTrackState();
    const bottom = new VideoTrack(source, 0);
    store.addTrack(bottom);
    const top = new VideoTrack(source, 0);
    top.scale = 50;
    store.addTrack(top);
    expect(store.trackList.map(({ list }) => list[0].id)).toEqual([top.id, bottom.id]);
    store.setSelection([top.id, bottom.id], top.id);
    store.copySelected();
    store.pasteAt(0);
    expect(store.trackList.map(({ list }) => (list[0] as VideoTrack).scale)).toEqual([50, 100, 50, 100]);
  });
});
