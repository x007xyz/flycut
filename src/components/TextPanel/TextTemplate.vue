<template>
  <ul class="textList">
    <li v-for="(effect, index) in textPresets" :key="index" @click="$emit('apply', effect)">
      <canvas ref="thumbnails" />
    </li>
  </ul>
</template>

<script lang="ts" setup>
  import { t } from '@/lib/i18n';
  import { drawText, layoutText } from '@/render/text';
  import type { TextEffect } from '@/render/textEffect';
  import { effectTextures, loadTexture, textureVersion } from '@/render/textures';
  import { textPresets } from './textPresets';

  defineEmits({
    apply: (effect: TextEffect) => Boolean(effect)
  });

  const size = 72;
  const thumbnails = ref<HTMLCanvasElement[]>([]);

  // 缩略图和画面、导出走同一个绘制函数
  function draw() {
    const ratio = window.devicePixelRatio || 1;
    thumbnails.value.forEach((canvas, index) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      canvas.width = size * ratio;
      canvas.height = size * ratio;
      const style = { content: t('花字'), fontSize: 26, fontFamily: 'Arial', bold: true, italic: false, effect: textPresets[index] };
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const { width, height } = layoutText(ctx, style);
      drawText(ctx, (size - width) / 2, (size - height) / 2, style);
    });
  }

  onMounted(() => {
    draw();
    new Set(textPresets.flatMap(effectTextures)).forEach(url => loadTexture(url).catch(console.warn));
  });
  watch(textureVersion, draw);
</script>

<style lang="scss" scoped>
  .textList {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
    gap: 8px;

    li {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      aspect-ratio: 1;
      background: #f4f4f7;
      border-radius: 4px;
      cursor: pointer;

      canvas {
        width: 72px;
        height: 72px;
      }

      &:hover::after {
        content: '';
        position: absolute;
        inset: 0;
        border-radius: 4px;
        border: 1.5px solid #683cfd;
      }
    }
  }
</style>
