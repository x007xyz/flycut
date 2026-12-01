<template>
  <template v-for="(attrItem, attrIndex) in attrData" :key="`${props.trackId}-${attrIndex}`">
    <component :is="attrItem.component" :index="attrIndex" :componentData="attrItem" v-bind="$attrs" />
  </template>
</template>

<script setup lang="ts">
  import type { PropType } from 'vue';
  /**
   * 遍历递归FormItem
   * */
  const props = defineProps({
    attrData: {
      type: Array as PropType<any[]>,
      default() {
        return [];
      }
    },
    trackId: {
      type: String,
      default: ''
    }
  });
</script>

<script lang="ts">
  export default {
    inheritAttrs: false
  };
</script>