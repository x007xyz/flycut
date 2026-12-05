import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { uniqueId } from 'lodash-es';

export interface TimelineMarker {
  id: string;
  frame: number;
  label?: string;
}

/** 时间轴标记，按帧排序；同一帧只有一个标记 */
export const useMarkerState = defineStore('markerState', () => {
  const list = ref<TimelineMarker[]>([]);
  const markers = computed(() => [...list.value].sort((a, b) => a.frame - b.frame));

  function at(frame: number) {
    return list.value.find(marker => marker.frame === frame);
  }
  function add(frame: number, label?: string) {
    const existing = at(frame);
    if (existing) {
      if (label !== undefined) existing.label = label || undefined;
      return existing;
    }
    const marker: TimelineMarker = { id: uniqueId('marker'), frame: Math.max(0, Math.round(frame)), ...(label ? { label } : {}) };
    list.value.push(marker);
    return marker;
  }
  function remove(id: string) {
    const index = list.value.findIndex(marker => marker.id === id);
    if (index !== -1) list.value.splice(index, 1);
    return index !== -1;
  }
  /** 播放头处有标记时删除，没有时添加 */
  function toggle(frame: number) {
    const existing = at(frame);
    if (existing) remove(existing.id);
    else add(frame);
  }
  function update(id: string, { frame, label }: { frame?: number, label?: string }) {
    const marker = list.value.find(item => item.id === id);
    if (!marker) return undefined;
    if (frame !== undefined) {
      const next = Math.max(0, Math.round(frame));
      // 移到另一个标记上时合并成一个
      const other = at(next);
      if (other && other !== marker) remove(other.id);
      marker.frame = next;
    }
    if (label !== undefined) marker.label = label || undefined;
    return marker;
  }
  function reset(next: readonly { frame: number, label?: string }[] = []) {
    list.value = [];
    next.forEach(({ frame, label }) => add(frame, label));
  }
  /** 播放头前后最近的标记 */
  function neighbor(frame: number, direction: -1 | 1) {
    const sorted = markers.value;
    return direction > 0 ? sorted.find(marker => marker.frame > frame) : [...sorted].reverse().find(marker => marker.frame < frame);
  }
  return { list, markers, add, remove, toggle, update, reset, neighbor };
});
