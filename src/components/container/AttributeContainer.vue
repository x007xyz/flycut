<template>
  <div class="select-none pl-2" :class="embedded ? 'absolute inset-0' : 'relative'" :style="embedded ? undefined : attrWidth">
    <SplitLine
      v-if="!embedded"
class="top-0 left-0 bottom-0" direction="vertical" :limitSize="limitSize" disabled
      v-model:newWidth="pageStore.attrWidth"
/>
    <div v-show="selectTrackOptionsConfig.length === 0" class="w-full h-full flex flex-col justify-center items-center">
      <AttrEmptyIcon />
      <span class="text-sm">{{ t('点击轨道进行编辑') }}</span>
    </div>
    <div class="absolute top-0 left-3 right-2 bottom-0 overflow-hidden">
      <AttrContainer :attrData="selectTrackOptionsConfig" :trackId="trackStore.selectResource?.id" />
    </div>
  </div>
</template>

<script setup lang="ts">
  import { t } from '@/lib/i18n';
  import AttrContainer from '@/components/item/formItem/AttrContainer.vue';
  import { useTrackState } from '@/stores/trackState';
  import SplitLine from '@/components/SplitLine.vue';
  import { usePageState } from '@/stores/pageState';
  import { computed, reactive, ref } from 'vue';
  defineProps<{ embedded?: boolean }>();
  const pageStore = usePageState();
  const trackStore = useTrackState();

  const TrackOptionsConfig: Record<string, any> = {};
  // 将data下的配置导入
  const attributeFiles = import.meta.glob('@/data/options/*.ts', { eager: true });
  for (const path in attributeFiles) {
    const [name] = path.match(/(?<=\/)(\w+)(?=\.ts)/) ?? [''];
    TrackOptionsConfig[name] = (attributeFiles[path] as { Options: Record<string, any> }).Options;
  }

  const selectTrackOptionsConfig = computed(() => {
    const optionsConfig = trackStore.selectResource && TrackOptionsConfig[trackStore.selectResource.type];
    return optionsConfig ? optionsConfig.attributes : [];
  });
  const attrWidth = computed(() => ({
    width: `${pageStore.attrWidth}px`
  }));
  const limitSize = reactive({
    minWidth: 300,
    maxWidth: 600
  });
</script>
