<template>
  <div
    v-if="current"
    class="mobile-sheet fixed inset-x-0 bottom-14 z-40 flex h-[55vh] flex-col border-t border-border bg-background shadow-lg"
  >
    <div class="flex h-10 shrink-0 items-center justify-between pl-4 pr-1 text-sm">
      <span>{{ t(current.title) }}</span>
      <Button variant="ghost" size="icon" class="mobile-sheet-close" :aria-label="t('关闭')" @click="active = ''"><X /></Button>
    </div>
    <div class="relative flex min-h-0 flex-1 flex-col overflow-y-auto">
      <MediaPanel v-if="current.key === 'media'" />
      <TextPanel v-else-if="current.key === 'text'" />
      <SubtitlePanel v-else-if="current.key === 'subtitle'" />
      <StickerPanel v-else-if="current.key === 'sticker'" />
      <AttributeContainer v-else embedded />
    </div>
  </div>
  <nav class="mobile-tabs flex h-14 shrink-0 border-t border-border bg-background">
    <button
      v-for="tab in tabs"
      :key="tab.key"
      class="flex flex-1 flex-col items-center justify-center gap-1 text-xs"
      :class="active === tab.key ? 'text-foreground' : 'text-muted-foreground'"
      @click="active = active === tab.key ? '' : tab.key"
    >
      <i v-if="tab.icon" class="iconfont" :class="tab.icon" />
      <SlidersHorizontal v-else class="size-4" />
      {{ t(tab.title) }}
    </button>
  </nav>
</template>

<script setup lang="ts">
  import { computed, ref } from 'vue';
  import { SlidersHorizontal, X } from '@lucide/vue';
  import { t } from '@/lib/i18n';
  import { menuData } from '@/data/baseMenu';
  import { Button } from '@/components/ui/button';
  import MediaPanel from '@/components/MediaPanel/index.vue';
  import TextPanel from '@/components/TextPanel/index.vue';
  import StickerPanel from '@/components/StickerPanel/index.vue';
  import SubtitlePanel from '@/components/SubtitlePanel/index.vue';
  import AttributeContainer from '@/components/container/AttributeContainer.vue';

  // 窄屏下左侧素材面板和右侧属性面板收进底部标签，点开后以抽屉形式盖在时间轴上
  const tabs = [...menuData, { title: '属性', key: 'attributes', icon: '' }];
  const active = ref('');
  const current = computed(() => tabs.find(tab => tab.key === active.value));
</script>
