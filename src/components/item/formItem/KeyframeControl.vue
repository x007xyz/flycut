<template>
  <div class="flex items-center gap-1">
    <Button variant="outline" size="icon-sm" :disabled="previous === undefined" :aria-label="t('上一个关键帧')" @click="seek(previous)">
      <ChevronLeft />
    </Button>
    <Button variant="outline" size="sm" :disabled="!inClip" @click="toggle">
      <Diamond :class="onKeyframe ? 'fill-current' : ''" />{{ t(onKeyframe ? '删除关键帧' : '添加关键帧') }}
    </Button>
    <Button variant="outline" size="icon-sm" :disabled="next === undefined" :aria-label="t('下一个关键帧')" @click="seek(next)">
      <ChevronRight />
    </Button>
    <span class="ml-1 text-sm text-muted-foreground" data-testid="keyframe-count">{{ track?.keyframes.length ?? 0 }}</span>
  </div>
</template>

<script setup lang="ts">
  import { computed } from 'vue';
  import { ChevronLeft, ChevronRight, Diamond } from '@lucide/vue';
  import { Button } from '@/components/ui/button';
  import { t } from '@/lib/i18n';
  import { keyframeIndexAt, neighborKeyframe, toggleKeyframe, type Keyed } from '@/render/keyframes';
  import { usePlayerState } from '@/stores/playerState';
  import { useTrackState } from '@/stores/trackState';
  const player = usePlayerState();
  const trackStore = useTrackState();
  const track = computed(() => {
    const active = trackStore.selectResource;
    return active && 'keyframes' in active ? active as Keyed : undefined;
  });
  // 播放头不在片段内时不能添加或删除关键帧
  const inClip = computed(() => Boolean(track.value && player.playStartFrame >= track.value.start && player.playStartFrame < track.value.end));
  const onKeyframe = computed(() => inClip.value && keyframeIndexAt(track.value!, player.playStartFrame) !== -1);
  const previous = computed(() => track.value && neighborKeyframe(track.value, player.playStartFrame, -1));
  const next = computed(() => track.value && neighborKeyframe(track.value, player.playStartFrame, 1));
  function toggle() {
    if (!track.value || !inClip.value) return;
    trackStore.flushHistory();
    toggleKeyframe(track.value, player.playStartFrame);
  }
  function seek(frame: number | undefined) {
    if (frame === undefined) return;
    player.isPause = true;
    player.playStartFrame = frame;
  }
</script>
