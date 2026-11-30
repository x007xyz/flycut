<template>
  <div class="w-full h-full flex flex-col">
    <RouterView />
  </div>
  <FeedbackHost />
</template>

<script setup lang="ts">
  import FeedbackHost from '@/components/feedback/FeedbackHost.vue';
</script>
