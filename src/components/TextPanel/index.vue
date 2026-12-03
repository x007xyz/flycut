<template>
  <div class="p-4 flex-1 overflow-hidden flex flex-col">
    <div class="bg-zinc-200 h-10 flex items-center justify-center rounded-sm text-sm text-gray-900 cursor-pointer" @click="addTrackItem(undefined)">
      <i class="iconfont icon-tianjia_line mr-2" />
      {{ t('添加文字') }}
    </div>
    <div class="flex-1 overflow-hidden">
      <div class="overflow-y-auto h-full pt-6 scrollbar-width-none">
        <TextTemplate @apply="applyPreset" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { t } from '@/lib/i18n';
  import { usePlayerState } from '@/stores/playerState';
  import { useTrackState } from '@/stores/trackState';
  import TextTemplate from './TextTemplate.vue';
  import { TextTrack } from '@/class/TextTrack';
  import { paintColor, type TextEffect } from '@/render/textEffect';
  import { cloneDeep } from 'lodash-es';

  const trackStore = useTrackState();
  const playStore = usePlayerState();
  function addTrackItem(effect?: TextEffect) {
    trackStore.addTrack(new TextTrack({
      content: t('文本内容'),
      fontSize: 24,
      fontFamily: 'Arial',
      name: t('文本'),
      fill: effect ? paintColor(effect.fill) : '#fff',
      ...(effect ? { effect } : {})
    }, playStore.playStartFrame));
  }
  // 选中文字时只替换样式，保留内容和字体
  function applyPreset(effect: TextEffect) {
    const selected = trackStore.selectResource;
    if (selected?.type === 'text') {
      selected.effect = cloneDeep(effect);
    } else {
      addTrackItem(effect);
    }
  }
</script>

<style scoped>

</style>