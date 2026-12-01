<template>
  <div
    class="overflow-hidden select-none relative pt-2 flex flex-col"
    :style="trackHeight"
  >
    <SplitLine
      v-if="!compact"
      class="top-0 left-0 right-0"
      direction="horizontal"
      :limitSize="limitSize"
      v-model:newHeight="page.trackHeight"
    />
    <TrackContro
      v-model="store.trackScale"
    />
    <TimelinePanel />
  </div>
</template>

<script setup lang="ts">
  import SplitLine from '@/components/SplitLine.vue';
  import TrackContro from '@/components/item/trackItem/TrackContro.vue';
  import TimelinePanel from '@/timeline/TimelinePanel.vue';
  import { useTrackState } from '@/stores/trackState';
  import { usePageState } from '@/stores/pageState';
  import { computed, reactive } from 'vue';
  const props = defineProps<{ compact?: boolean }>();
  const page = usePageState();
  const store = useTrackState();
  const trackHeight = computed(() => ({
    height: props.compact ? '40%' : `${page.trackHeight}px`
  }));
  const limitSize = reactive({
    minHeight: 200,
    maxHeight: document.body.getBoundingClientRect().height - 200
  });
</script>