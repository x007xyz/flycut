import { effectiveSpeed, sourceFrameAt, speedCurves, type SpeedCurveName } from '@/render/speed';
import { VideoTrack } from '@/class/VideoTrack';
import type { AudioTrack } from '@/class/AudioTrack';
import { baseFps } from '@/data/trackConfig';
import { ref, reactive, computed, shallowRef, watch } from 'vue';
import { uniqueId } from 'lodash-es';
import { defineStore } from 'pinia';
import { checkTrackListOverlap } from '@/utils/storeUtil';
import type { Track, TrackLineItem } from '@/class/Track';
import { cloneTimeline, useTimelineHistory } from './timelineHistory';
import { usePlayerState } from './playerState';
import { loadTextAssets } from '@/utils/fonts';
import { effectTextures } from '@/render/textures';

export const useTrackState = defineStore('trackState', () => {
  const moveTrackData = reactive({ // 行内移动
    lineIndex: -1,
    itemIndex: -1
  });
  // 轨道放大比例
  const trackScale = ref(parseInt(localStorage.trackS || '60'));
  const trackList = reactive([]) as TrackLineItem[];

  // 选中元素坐标
  const selectTrackItem = reactive({
    line: -1,
    index: -1
  });
  const historyDragging = ref(false);
  const player = usePlayerState();
  const history = useTimelineHistory(trackList, selectTrackItem,
    () => moveTrackData.lineIndex !== -1 || historyDragging.value,
    () => {
      player.isPause = true;
      trackList.forEach(({ list }) => list.forEach(track => {
        if ('pause' in track) track.pause();
      }));
      player.playTargetTrackMap.forEach(track => track.pause?.());
      player.playTargetTrackMap.clear();
    });
  // 新增、恢复或修改文字后加载用到的字体分包和纹理
  watch(() => trackList.flatMap(({ list }) => list.flatMap(track => (track.type === 'text' ? [track.fontFamily, track.bold, track.italic, track.content, ...effectTextures(track.effect)] : []))).join('\n'),
    () => loadTextAssets(trackList.flatMap(({ list }) => list)).catch(console.warn), { immediate: true });
  // 选中元素
  const selectResource = computed(() => {
    if (selectTrackItem.line === -1) {
      return null;
    }
    return trackList[selectTrackItem.line]?.list[selectTrackItem.index] || null;
  });
  // 多选时的全部片段 ID；只有包含当前选中片段时才生效，其他地方改了单选就自动回到单选
  const selectedIds = ref<string[]>([]);
  const selectedTracks = computed(() => {
    const active = selectResource.value;
    if (!active) return [];
    if (!selectedIds.value.includes(active.id)) return [active];
    const ids = new Set(selectedIds.value);
    return trackList.flatMap(({ list }) => list.filter(track => ids.has(track.id)));
  });
  // 删除元素
  function removeTrack(lineIndex: number, itemIndex: number) {
    trackList[lineIndex].list.splice(itemIndex, 1);
    if (trackList[lineIndex].list.length === 0 && !trackList[lineIndex].main) {
      trackList.splice(lineIndex, 1);
    }
    if (trackList.length === 1 && trackList[0].list.length === 0) {
      trackList.splice(0, 1);
    }
  }
  // 复用已有行
  // function insertExistingLine(item: TrackItem, insertLine: { line: number, index: number }) {
  //   trackList[insertLine.line].list.splice(insertLine.index, 0, item);
  //   selectTrackItem.line = insertLine.line;
  //   selectTrackItem.index = insertLine.index;
  // }
  // 插入新行
  // function insertNewLine(item: TrackItem) {
  //   const isVA = ['video', 'audio'].includes(item.type);
  //   trackList[isVA ? 'push' : 'unshift']({
  //     type: item.type,
  //     list: [item]
  //   });
  //   selectTrackItem.line = isVA ? trackList.length - 1 : 0;
  //   selectTrackItem.index = 0;
  // }
  // 移动目标行
  // function moveTargetLine(item: TrackItem, insertLine: { line: number, index: number }) {
  //   let { lineIndex: moveLineIndex = -1, itemIndex: moveIndex = -1 } = moveTrackData;
  //   // 将原本的数据设置为undefined，避免在插入时被删除
  //   trackList[moveLineIndex].list.splice(moveIndex, 1, undefined);
  //   // 在插入行设置数据
  //   trackList[insertLine.line].list.splice(insertLine.index, 0, item);
  //   // 遍历删除undefined
  //   trackList[moveLineIndex].list = trackList[moveLineIndex].list.filter(elem => elem);

  //   if (trackList[moveLineIndex].list.length === 0 && !trackList[moveLineIndex].main) {
  //     trackList.splice(moveLineIndex, 1);
  //   }
  // }
  // 目标行不可用，则移动到目标之后、之前
  // function moveLine(item: TrackItem, targetLineIndex: number) {
  //   let { lineIndex: moveLineIndex = -1, itemIndex: moveIndex = -1 } = moveTrackData;
  //   trackList.splice(targetLineIndex, 0, {
  //     type: item.type,
  //     list: [item]
  //   });
  //   if (moveLineIndex !== -1 && moveIndex !== -1) { // 移动到新行，删除老数据
  //     if (targetLineIndex <= moveLineIndex) {
  //       moveLineIndex++; // 如果在移除元素前面插入，则移除下标自增
  //     }
  //     if (trackList[moveLineIndex].list.length === 1 && targetLineIndex > moveLineIndex) {
  //       targetLineIndex--; // 如果在移除元素前面插入，选中元素列上移
  //     }
  //     removeTrack(moveLineIndex, moveIndex, false);
  //   }
  //   selectTrackItem.line = targetLineIndex;
  //   selectTrackItem.index = 0;
  // }
  // 锁定轨道上的片段不能选中，也就不能删除、移动、分割或修改属性
  function selectTrackById(id: string) {
    if (trackList.some(line => line.locked && line.list.some(track => track.id === id))) {
      selectTrackItem.line = -1;
      selectTrackItem.index = -1;
      selectedIds.value = [];
      return;
    }
    trackList.forEach((item, index) => {
        item.list.forEach((trackItem, trackIndex) => {
          if (trackItem.id === id) {
            selectTrackItem.line = index;
            selectTrackItem.index = trackIndex;
          }
        });
    });
  }
  function clearSelection() {
    selectTrackItem.line = -1;
    selectTrackItem.index = -1;
    selectedIds.value = [];
  }
  /** 设置多选，primary 是属性面板显示的片段 */
  function setSelection(selected: readonly string[], primary?: string) {
    const locked = new Set(trackList.filter(line => line.locked).flatMap(({ list }) => list.map(({ id }) => id)));
    const ids = selected.filter(id => !locked.has(id));
    primary = primary !== undefined && ids.includes(primary) ? primary : ids[ids.length - 1];
    if (!primary) {
      clearSelection();
      return;
    }
    selectedIds.value = [...ids];
    selectTrackById(primary);
  }
  // 锁定轨道后，已选中的该轨道片段取消选中
  watch(() => selectedTracks.value.some(track => trackList.some(line => line.locked && line.list.includes(track))), selectsLocked => {
    if (selectsLocked) setSelection(selectedTracks.value.map(({ id }) => id), selectResource.value?.id);
  }, { flush: 'sync' });
  /**
   * 添加片段逻辑：
   * 输入：新增片段
   * 查询是否存在同类型轨道，且无重叠部分，存在则插入，不存在则新建轨道
   * 没有轨道时，新增轨道插入
   */
  function addTrack(newItem: Track, flushPrevious = true, { skipMuted = false } = {}) {
    if (flushPrevious) history.flushHistory();
    const lines = trackList.filter(line => line.type === newItem.type && !line.locked && !(skipMuted && line.muted));

    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const { hasOverlap, insertIndex } = checkTrackListOverlap(line.list, newItem);
      if (!hasOverlap) {
        line.list.splice(insertIndex, 0, newItem);
        selectTrackItem.line = trackList.indexOf(line);
        selectTrackItem.index = insertIndex;
        return;
      }
    }

    if (['audio'].includes(newItem.type)) {
      trackList.push({
        type: newItem.type,
        list: [newItem]
      });
      selectTrackItem.line = trackList.length - 1;
      selectTrackItem.index = 0;
    } else {
      trackList.unshift({
        type: newItem.type,
        list: [newItem]
      });
      selectTrackItem.line = 0;
      selectTrackItem.index = 0;
    }
  }

  function removeTracks(ids: readonly string[]) {
    history.flushHistory();
    ids.forEach(id => {
      const line = trackList.findIndex(({ list }) => list.some(track => track.id === id));
      if (line !== -1) removeTrack(line, trackList[line].list.findIndex(track => track.id === id));
    });
    clearSelection();
  }
  function removeSelected() {
    if (selectedTracks.value.length) removeTracks(selectedTracks.value.map(({ id }) => id));
  }
  /** 波纹删除：删除选中片段，同一行后面的片段左移补上被删片段的时长 */
  function rippleRemoveSelected() {
    const ids = new Set(selectedTracks.value.map(({ id }) => id));
    if (!ids.size) return;
    history.flushHistory();
    history.batch(() => {
      trackList.forEach(({ list }) => {
        const removed = list.filter(track => ids.has(track.id)).map(({ start, end }) => ({ start, end }));
        const kept = list.filter(track => !ids.has(track.id));
        // 先按删除前的位置算好位移再移动
        const shifts = kept.map(track => removed.filter(gone => gone.end <= track.start).reduce((sum, gone) => sum + gone.end - gone.start, 0));
        kept.forEach((track, index) => {
          track.start -= shifts[index];
          track.end -= shifts[index];
        });
        list.splice(0, list.length, ...kept);
      });
      const lines = trackList.filter(({ list, main }) => list.length || main);
      trackList.splice(0, trackList.length, ...(lines.length === 1 && !lines[0].list.length ? [] : lines));
    });
    clearSelection();
  }
  /** 选中片段所在行的片段从 0 开始首尾相接 */
  function gapless(list: Track[]) {
    let frame = 0;
    return [...list].sort((a, b) => a.start - b.start).map(track => {
      const start = frame;
      frame += track.end - track.start;
      return { track, start };
    });
  }
  const selectedLineHasGaps = computed(() => {
    const line = trackList[selectTrackItem.line];
    return Boolean(line) && !line.locked && gapless(line.list).some(({ track, start }) => track.start !== start);
  });
  /** 删除选中片段所在行的所有空隙 */
  function removeGaps() {
    if (!selectedLineHasGaps.value) return;
    history.flushHistory();
    const moves = gapless(trackList[selectTrackItem.line].list);
    history.batch(() => moves.forEach(({ track, start }) => {
      track.end += start - track.start;
      track.start = start;
    }));
  }
  /** 选中的片段一起左右平移；会和其他片段重叠时不移动，返回是否移动了 */
  function moveSelected(frames: number) {
    const moving = selectedTracks.value;
    if (!moving.length) return false;
    const delta = Math.max(frames, -Math.min(...moving.map(({ start }) => start)));
    if (!delta) return false;
    const ids = new Set(moving.map(({ id }) => id));
    const overlaps = (track: Track, other: Track) => other.start < track.end + delta && track.start + delta < other.end;
    const lineBlocked = (list: Track[]) => list.some(track => ids.has(track.id) && list.some(other => !ids.has(other.id) && overlaps(track, other)));
    const blocked = trackList.some(({ list }) => lineBlocked(list));
    if (blocked) return false;
    history.flushHistory();
    // 排序前记下主选片段，排序后原序号可能指向别的片段
    const primary = selectResource.value?.id;
    moving.forEach(track => {
      track.start += delta;
      track.end += delta;
    });
    trackList.forEach(({ list }) => list.sort((a, b) => a.start - b.start));
    if (primary) selectTrackById(primary);
    return true;
  }
  function splitSelected(frame: number) {
    const active = selectResource.value;
    if (!active || frame <= active.start || frame >= active.end) return;
    history.flushHistory();
    const { line, index } = selectTrackItem;
    const tail = active.split(frame);
    // 后半段紧跟在前半段后面，留在同一行，层级不变
    trackList[line].list.splice(index + 1, 0, tail);
    selectTrackItem.index = index + 1;
  }

  /** 速度变化后按素材可见长度重新计算终点；与同轨片段重叠时挪到其他轨道 */
  function refitLength(active: VideoTrack | AudioTrack) {
    active.end = active.start + Math.max(1, Math.round((active.frameCount - active.offsetL - active.offsetR) / effectiveSpeed(active)));
    const { line, index } = selectTrackItem;
    if (trackList[line].list.some(other => other !== active && other.start < active.end && active.start < other.end)) {
      removeTrack(line, index);
      addTrack(active, false);
      selectTrackById(active.id);
    }
  }

  /** 改变选中音视频片段的速度：起点不动，按素材可见长度重新计算终点；与同轨片段重叠时挪到其他轨道 */
  function setSpeed(speed: number) {
    const active = selectResource.value;
    if (!active || (active.type !== 'video' && active.type !== 'audio') || !(speed > 0)) return;
    history.flushHistory();
    active.speed = speed;
    refitLength(active);
  }

  /** 选中视频片段换曲线变速预设，none 取消 */
  function setSpeedCurve(name: string) {
    const active = selectResource.value;
    if (!(active instanceof VideoTrack) || name === 'custom' || (name !== 'none' && !(name in speedCurves))) return;
    history.flushHistory();
    active.speedCurve = name === 'none' ? undefined : speedCurves[name as SpeedCurveName].map(point => ({ ...point }));
    refitLength(active);
  }

  function setReversed(reversed: boolean) {
    const active = selectResource.value;
    if (!(active instanceof VideoTrack)) return;
    history.flushHistory();
    active.reversed = reversed;
  }

  // 复制得到的片段快照和它们所在的行号，粘贴时再复制一份并分配新 ID
  const clipboard = shallowRef<Track[]>([]);
  let clipboardLines: number[] = [];
  function cloneTrack(track: Track) {
    const [{ list: [copy] }] = cloneTimeline([{ type: track.type, list: [track] }]);
    copy.id = uniqueId();
    return copy;
  }

  /** 在 frame 处把选中视频的当前画面定格 duration 帧：分割片段，插入只播一帧的静音片段，同轨后面的片段后移 */
  function freezeFrame(frame: number, duration = 3 * baseFps) {
    const active = selectResource.value;
    if (!(active instanceof VideoTrack) || frame < active.start || frame >= active.end || !(duration >= 1)) return null;
    history.flushHistory();
    const { line, index } = selectTrackItem;
    // 只播极短的一段素材，任何帧率下都停在同一张画面上
    const span = 1e-3;
    const sourceFrame = Math.min(Math.max(sourceFrameAt(active, frame), 0), active.frameCount - span);
    const freeze = cloneTrack(active) as VideoTrack;
    const tail = frame > active.start ? active.split(frame) : null;
    Object.assign(freeze, {
      start: frame, end: frame + duration, offsetL: sourceFrame, offsetR: active.frameCount - sourceFrame - span,
      speed: span / duration, speedCurve: undefined, reversed: false, silent: true
    });
    trackList[line].list.forEach(item => {
      if (item.start >= frame) {
        item.start += duration;
        item.end += duration;
      }
    });
    if (tail) {
      tail.start += duration;
      tail.end += duration;
      trackList[line].list.splice(index + 1, 0, freeze, tail);
    } else trackList[line].list.splice(index, 0, freeze);
    selectTrackById(freeze.id);
    return freeze;
  }
  function lineOf(track: Track) {
    return trackList.findIndex(({ list }) => list.includes(track));
  }
  /**
   * 从 from 行往下找能放下的同类型行，都放不下时在 from 处新建一行（音频放到最下面，其他不放到主轨下面）。
   * 主轨下面只能放音频，后面还有更低层的画面副本要放时不能占用主轨，否则它们只能放到主轨上面，层次会反过来
   */
  function placeFrom(copy: Track, from: number, allowMain: boolean) {
    for (let line = from; line < trackList.length; line++) {
      const { type, list, main } = trackList[line];
      const { hasOverlap, insertIndex } = type === copy.type && (allowMain || !main) && !trackList[line].locked
        ? checkTrackListOverlap(list, copy)
        : { hasOverlap: true, insertIndex: 0 };
      if (!hasOverlap) {
        list.splice(insertIndex, 0, copy);
        return;
      }
    }
    const line = { type: copy.type, list: [copy] };
    if (copy.type === 'audio') trackList.push(line);
    else trackList.splice(trackList[from - 1]?.main ? from - 1 : from, 0, line);
  }
  /** 把一组片段的副本放到 start 处，保持彼此的相对位置和上下层次；lines 是各片段原来的行号 */
  function insertCopies(sources: readonly Track[], lines: readonly number[], start: number) {
    if (!sources.length) return;
    history.flushHistory();
    const offset = Math.max(0, start) - Math.min(...sources.map(track => track.start));
    // 同一源行的副本从 floor 行往下找位置；换到下一个源行时，floor 移到上一个源行副本中最低一行的下面
    let floor = 0;
    let lowest = -1;
    const copies: Track[] = [];
    sources.forEach((source, index) => {
      if (index > 0 && lines[index] !== lines[index - 1]) floor = lowest + 1;
      const copy = cloneTrack(source);
      copy.start += offset;
      copy.end += offset;
      const lowerVisual = sources.some((other, i) => i > index && lines[i] !== lines[index] && other.type !== 'audio');
      placeFrom(copy, floor, !lowerVisual);
      copies.push(copy);
      lowest = Math.max(...copies.filter((_, i) => lines[i] === lines[index]).map(lineOf));
    });
    setSelection(copies.map(({ id }) => id), copies[copies.length - 1].id);
  }
  function copySelected() {
    if (!selectedTracks.value.length) return;
    clipboard.value = selectedTracks.value.map(cloneTrack);
    clipboardLines = selectedTracks.value.map(lineOf);
  }
  function pasteAt(frame: number) {
    insertCopies(clipboard.value, clipboardLines, frame);
  }
  function duplicateSelected() {
    const tracks = selectedTracks.value;
    if (tracks.length) insertCopies(tracks, tracks.map(lineOf), Math.max(...tracks.map(({ end }) => end)));
  }

  const frameCount = computed(() => {
    return trackList.reduce((res, { list }) => {
      return Math.max(list.reduce((max, track) => Math.max(max, track.end), 0), res);
    }, 0);
  });
  // 时间轴变短后，原本在时间轴内的播放头不能停在新的末尾之后；拖到末尾之外标记处的播放头保持不动
  watch(frameCount, (count, previous) => {
    if (player.playStartFrame > count && player.playStartFrame <= previous) player.playStartFrame = count;
  });

  // watchEffect(() => {
  //   localStorage.trackS = trackScale.value;
  // });
  // watchEffect(() => {
  //   localStorage.trackList = JSON.stringify(trackList);
  // });
  return {
    setSpeedCurve,
    setReversed,
    freezeFrame,
    ...history,
    historyDragging,
    moveTrackData,
    selectTrackItem,
    selectResource,
    selectedIds,
    selectedTracks,
    setSelection,
    clearSelection,
    moveSelected,
    trackScale,
    trackList,
    addTrack,
    selectTrackById,
    removeTrack,
    removeSelected,
    rippleRemoveSelected,
    selectedLineHasGaps,
    removeGaps,
    removeTracks,
    splitSelected,
    setSpeed,
    clipboard,
    copySelected,
    pasteAt,
    duplicateSelected,
    insertCopies,
    frameCount
  };
});
