<template>
  <div class="p-4 flex-1 overflow-y-auto scrollbar-width-none sticker-panel">
    <div class="text-sm mb-2">{{ t('贴纸') }}</div>
    <ul class="stickerList">
      <li
        v-for="sticker in stickers"
        :key="sticker.name"
        :class="`sticker-${sticker.name}`"
        :title="t(sticker.label)"
        @click="add(sticker.name)"
      >
        <img :src="svgUrl(stickerSvg(sticker.name))" :alt="t(sticker.label)" draggable="false">
      </li>
    </ul>
    <div class="text-sm mt-6 mb-2 flex items-center justify-between">
      <span>{{ t('形状') }}</span>
      <span class="flex items-center gap-2 text-xs">
        <ColorPicker v-model="color" class="shape-color" />
        <label class="flex items-center gap-1">
          <Switch v-model="outline" class="shape-outline" />
          {{ t('描边') }}
        </label>
      </span>
    </div>
    <ul class="stickerList">
      <li
        v-for="shape in shapes"
        :key="shape.name"
        :class="`shape-${shape.name}`"
        :title="t(shape.label)"
        @click="add(shape.name)"
      >
        <img :src="svgUrl(shapeSvg(shape.name, style))" :alt="t(shape.label)" draggable="false">
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
  import { t } from '@/lib/i18n';
  import { computed, ref } from 'vue';
  import { shapes, shapeSvg, stickers, stickerSvg, type ShapeStyle } from '@/data/stickers';
  import { insertSticker } from '@/utils/insertSticker';
  import ColorPicker from '@/components/item/formItem/color/ColorPicker.vue';
  import { Switch } from '@/components/ui/switch';

  const color = ref('#FFFFFF');
  const outline = ref(false);
  const style = computed<ShapeStyle>(() => ({ color: color.value || '#FFFFFF', outline: outline.value }));
  const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  async function add(name: string) {
    try {
      await insertSticker(name, style.value);
    } catch (error) {
      console.error(error);
    }
  }
</script>

<style scoped>
  .stickerList {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
  }
  .stickerList li {
    aspect-ratio: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 10px;
    border-radius: 4px;
    cursor: pointer;
    background: repeating-conic-gradient(rgb(127 127 127 / 20%) 0 25%, transparent 0 50%) 50% / 12px 12px;
  }
  .stickerList li:hover {
    outline: 2px solid #3b82f6;
  }
  .stickerList img {
    max-width: 100%;
    max-height: 100%;
  }
</style>
