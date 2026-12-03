import { createPinia, setActivePinia } from 'pinia';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VideoTrack } from '@/class/VideoTrack';
import { useTrackState } from '@/stores/trackState';
import { initHotKey } from '@/utils/initHotKey';

vi.mock('@/utils/webcodecs', () => ({}));

const source = { id: 'video', name: 'video.mp4', url: '', format: 'mp4', duration: 2, width: 640, height: 360 };

function selectedClip() {
  setActivePinia(createPinia());
  const store = useTrackState();
  const clip = new VideoTrack(source, 0);
  store.addTrack(clip);
  store.setSelection([clip.id]);
  initHotKey();
  return store;
}

const pressEscape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

describe('Esc 快捷键', () => {
  afterEach(() => document.body.replaceChildren());

  it('取消选中片段', () => {
    const store = selectedClip();
    pressEscape();
    expect(store.selectedIds).toEqual([]);
  });

  it('弹出层打开时只关闭弹出层，不取消选中', () => {
    const store = selectedClip();
    const layer = document.createElement('div');
    layer.setAttribute('data-dismissable-layer', '');
    document.body.append(layer);
    pressEscape();
    expect(store.selectedIds).toHaveLength(1);
  });
});
