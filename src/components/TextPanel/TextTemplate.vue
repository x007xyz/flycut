<template>
  <ul class="textList">
    <li v-for="(item, index) in templateList" :key="index" @click="$emit('addText', item)">
      <!-- <img :src="item" crossorigin="anonymous" alt=""> -->
      <span class="text" :style="{ color: item.fill, backgroundColor: item.textBackgroundColor }">
        <span v-if="item.stroke" class="stroke" :style="{ WebkitTextStroke: `4px ${item.stroke}` }" aria-hidden="true">{{ t('花字') }}</span>{{ t('花字') }}
      </span>
    </li>
  </ul>
</template>

<script lang="ts" setup>
  import { t } from '@/lib/i18n';
  import { templateList } from './templateList';
  const emit = defineEmits({
    addText: (item: any) => true
  });
</script>

<style lang="scss" scoped>
  .text {
    position: relative;
    z-index: 0;
    display: inline-block;
    font-size: 32px;
    border-radius: 8px;
    padding: 8px;
    line-height: 1;
    font-weight: 800;
  }
  // 与画布 drawText 一致：描边居中绘制，填充叠在描边之上
  .stroke {
    position: absolute;
    inset: 8px;
    z-index: -1;
  }
  .textList {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 8px;

    li {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      aspect-ratio: 1;
      background: #f4f4f7;
      border-radius: 4px;
      text-align: center;
      // line-height: 105px;
      font-weight: 500;
      font-size: 16px;
      cursor: pointer;

      img {
        width: 74px;
        height: 44px;
        object-fit: contain;
        transition: 0.5s;
      }

      &:hover::after {
        content: '';
        position: absolute;
        top: 0;
        left: 0;
        z-index: 999;
        border-radius: 4px;
        display: block;
        width: 100%;
        height: 100%;
        border: 1.5px solid #683cfd;
      }
    }
  }
</style>
