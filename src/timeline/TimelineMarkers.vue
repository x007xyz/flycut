<template>
  <Teleport :to="layer">
    <div class="flycut-markers" @wheel.passive="forwardWheel">
      <div
        v-for="marker in markerStore.markers"
        :key="marker.id"
        class="flycut-marker"
        :class="{ 'is-dragging': dragging?.id === marker.id }"
        :data-frame="marker.frame"
        :style="{ left: `${leftOf(dragging?.id === marker.id ? dragging.frame : marker.frame)}px` }"
        :title="marker.label ? `${marker.label}\n${hint}` : hint"
        @pointerdown.stop.prevent="startDrag($event, marker)"
        @dblclick.stop="rename(marker)"
        @contextmenu.stop.prevent="markerStore.remove(marker.id)"
      >
        <span class="flycut-marker-flag" />
        <span v-if="marker.label" class="flycut-marker-label">{{ marker.label }}</span>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
  import { computed, onBeforeUnmount, ref, watch } from 'vue';
  import { getPixelsPerSecond } from '@flycut/timeline-kit';
  import { baseFps } from '@/data/trackConfig';
  import { t } from '@/lib/i18n';
  import { promptDialog } from '@/lib/feedback';
  import { useMarkerState, type TimelineMarker } from '@/stores/markerState';
  import { usePlayerState } from '@/stores/playerState';
  import { useTrackState } from '@/stores/trackState';

  const props = defineProps<{ layer: HTMLElement, scroller: HTMLElement }>();
  // 与 timeline-kit 的轨道左内边距一致
  const trackPaddingLeft = 10;
  const markerStore = useMarkerState();
  const player = usePlayerState();
  const tracks = useTrackState();
  const hint = computed(() => t('点击跳转，拖动移动，双击命名，右键删除'));
  const scrollLeft = ref(props.scroller.scrollLeft);
  const framePixel = computed(() => getPixelsPerSecond(tracks.trackScale, baseFps) / baseFps);
  const leftOf = (frame: number) => trackPaddingLeft + frame * framePixel.value - scrollLeft.value;

  const onScroll = () => { scrollLeft.value = props.scroller.scrollLeft; };
  watch(() => props.scroller, (next, prev) => {
    prev?.removeEventListener('scroll', onScroll);
    next.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }, { immediate: true });
  onBeforeUnmount(() => props.scroller.removeEventListener('scroll', onScroll));

  // 标记层不在滚动区里，原生滚动到不了滚动区，这里转交；Ctrl/⌘ 缩放和 Shift 横向滚动 timeline-kit 自己处理
  function forwardWheel(event: WheelEvent) {
    if (event.ctrlKey || event.metaKey) return;
    if (event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX)) return;
    // 按住 Shift 只横向滚动
    props.scroller.scrollBy({ left: event.deltaX, top: event.shiftKey ? 0 : event.deltaY });
  }

  const dragging = ref<{ id: string, frame: number }>();
  function startDrag(event: PointerEvent, marker: TimelineMarker) {
    if (event.button !== 0) return;
    const startX = event.clientX;
    let moved = false;
    const move = (next: PointerEvent) => {
      const delta = Math.round((next.clientX - startX) / framePixel.value);
      moved ||= Math.abs(next.clientX - startX) > 3;
      if (moved) dragging.value = { id: marker.id, frame: Math.max(0, marker.frame + delta) };
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      const target = dragging.value;
      dragging.value = undefined;
      if (target) markerStore.update(target.id, { frame: target.frame });
      player.isPause = true;
      player.playStartFrame = target?.frame ?? marker.frame;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  async function rename(marker: TimelineMarker) {
    const label = await promptDialog(t('编辑标记'), { inputValue: marker.label ?? '', inputPlaceholder: t('标记名称') });
    if (typeof label === 'string') markerStore.update(marker.id, { label: label.trim() });
  }
</script>

<style>
  /* 盖在标尺上，并高于 timeline-kit 的播放头（z-index: 30），播放头停在标记上时仍能点到标记 */
  .flycut-markers {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 20px;
    z-index: 31;
    overflow: hidden;
    pointer-events: none;
  }
  .flycut-marker {
    position: absolute;
    top: 0;
    bottom: 0;
    display: flex;
    align-items: flex-start;
    gap: 2px;
    transform: translateX(-4px);
    pointer-events: auto;
    cursor: grab;
    touch-action: none;
  }
  .flycut-marker.is-dragging {
    cursor: grabbing;
  }
  .flycut-marker-flag {
    width: 8px;
    height: 12px;
    background: #3b9eff;
    clip-path: polygon(0 0, 100% 0, 100% 70%, 50% 100%, 0 70%);
  }
  .flycut-marker-label {
    max-width: 96px;
    overflow: hidden;
    color: #3b9eff;
    font-size: 10px;
    line-height: 12px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
</style>
