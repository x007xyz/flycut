import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useMarkerState } from './markerState';

describe('timeline markers', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('toggles, sorts, renames and merges markers by frame', () => {
    const markers = useMarkerState();
    markers.toggle(60);
    markers.add(30, 'intro');
    expect(markers.markers.map(({ frame, label }) => [frame, label])).toEqual([[30, 'intro'], [60, undefined]]);
    expect(markers.add(30, 'start').label).toBe('start');
    expect(markers.list).toHaveLength(2);
    markers.toggle(60);
    expect(markers.markers.map(({ frame }) => frame)).toEqual([30]);
    const later = markers.add(90);
    markers.update(later.id, { frame: 30 });
    expect(markers.list).toEqual([expect.objectContaining({ id: later.id, frame: 30 })]);
    expect(markers.neighbor(0, 1)?.frame).toBe(30);
    expect(markers.neighbor(30, -1)).toBeUndefined();
  });
});
