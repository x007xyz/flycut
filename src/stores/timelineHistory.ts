import { computed, onScopeDispose, ref, shallowReactive, watch } from 'vue';
import type { TrackLineItem } from '@/class/Track';
import { cloneDeepWith, isEqual } from 'lodash-es';

export function cloneTimeline(lines: TrackLineItem[]): TrackLineItem[] {
  return cloneDeepWith(lines, (value, key) => {
    if (key === 'source') return value;
    if (key === 'audio') return null;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && !('type' in value && 'start' in value)) return value;
    }
    return undefined;
  });
}

// 未变化的片段和轨道沿用上一快照中的对象，每一步只为改动的片段分配内存
export function shareUnchanged(next: TrackLineItem[], prev: TrackLineItem[]): TrackLineItem[] {
  const previous = new Map(prev.flatMap(line => line.list).map(track => [track.id, track]));
  return next.map((line, index) => {
    const list = line.list.map(track => {
      const old = previous.get(track.id);
      return old && isEqual(old, track) ? old : track;
    });
    const old = prev[index];
    const same = old && old.type === line.type && old.main === line.main
      && old.locked === line.locked && old.visible === line.visible && old.muted === line.muted
      && old.list.length === list.length && list.every((track, i) => track === old.list[i]);
    return same ? old : { ...line, list };
  });
}

export function useTimelineHistory(
  lines: TrackLineItem[],
  selection: { line: number, index: number },
  isDragging: () => boolean,
  beforeApply: () => void = () => {},
  limit = 50
) {
  type Snapshot = { lines: TrackLineItem[], selection: { line: number, index: number }};
  // 侦听器每次变化都会克隆一次时间轴，提交时直接复用这份克隆
  let latest: TrackLineItem[] | undefined;
  // 批量修改期间不逐次复制时间轴，结束后只记录一次
  const batching = ref(false);
  const capture = (base?: Snapshot): Snapshot => {
    const next = latest ?? cloneTimeline(lines);
    latest = undefined;
    return { lines: base ? shareUnchanged(next, base.lines) : next, selection: { ...selection }};
  };
  const undoStack = shallowReactive<Snapshot[]>([]);
  const redoStack = shallowReactive<Snapshot[]>([]);
  const pending = ref(false);
  let current = capture();
  let applying = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => { clearTimeout(timer); timer = undefined; };
  function flush() {
    cancel();
    if (!pending.value || isDragging()) return;
    const next = capture(current);
    if (next.lines.length !== current.lines.length || next.lines.some((line, i) => line !== current.lines[i])) {
      undoStack.push(current);
      if (undoStack.length > limit) undoStack.shift();
      current = next;
      redoStack.length = 0;
    }
    pending.value = false;
  }
  watch(() => (batching.value ? undefined : (latest = cloneTimeline(lines))), () => {
    if (applying || batching.value) return;
    pending.value = true;
    cancel();
    if (!isDragging()) timer = setTimeout(flush, 300);
  }, { flush: 'sync' });
  watch(isDragging, dragging => {
    if (dragging) flush();
    else if (pending.value) flush();
  }, { flush: 'sync' });
  watch(selection, () => {
    if (!pending.value && !applying && !isDragging()) current.selection = { ...selection };
  }, { flush: 'sync' });
  function apply(snapshot: Snapshot) {
    beforeApply();
    applying = true;
    lines.splice(0, lines.length, ...cloneTimeline(snapshot.lines));
    const line = Math.min(snapshot.selection.line, lines.length - 1);
    const index = Math.min(snapshot.selection.index, (lines[line]?.list.length ?? 0) - 1);
    Object.assign(selection, line < 0 || index < 0 ? { line: -1, index: -1 } : { line, index });
    current = { lines: snapshot.lines, selection: { ...selection }};
    latest = undefined;
    pending.value = false;
    applying = false;
  }
  function undo() {
    if (isDragging()) return;
    flush();
    const snapshot = undoStack.pop();
    if (!snapshot) return;
    redoStack.push(current);
    apply(snapshot);
  }
  function redo() {
    if (isDragging()) return;
    flush();
    const snapshot = redoStack.pop();
    if (!snapshot) return;
    undoStack.push(current);
    apply(snapshot);
  }
  function resetHistory() {
    cancel();
    undoStack.length = 0;
    redoStack.length = 0;
    current = capture();
    pending.value = false;
  }
  // 撤销/重做记录中的时间轴，清理素材时这些片段引用的素材也要保留
  function historyLines() {
    return [...undoStack, ...redoStack].map(snapshot => snapshot.lines);
  }
  function batch(change: () => void) {
    // 先标记为有改动，批量期间改了选中也不会覆盖修改前的撤销记录
    pending.value = true;
    batching.value = true;
    try {
      change();
    } finally {
      batching.value = false;
    }
  }
  onScopeDispose(cancel);
  return {
    undo, redo, flushHistory: flush, resetHistory, historyLines, batch,
    canUndo: computed(() => pending.value || undoStack.length > 0),
    canRedo: computed(() => !pending.value && redoStack.length > 0)
  };
}
