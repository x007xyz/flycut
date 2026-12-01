<template>
  <Toaster position="top-center" rich-colors :theme="page.isDark ? 'dark' : 'light'" />
  <Dialog :open="Boolean(request)" @update:open="open => !open && cancel()">
    <DialogContent
      v-if="request"
      class="feedback-dialog sm:max-w-md"
      :show-close-button="request.dismissible"
      @interact-outside="event => !request?.dismissible && event.preventDefault()"
    >
      <DialogHeader>
        <DialogTitle>{{ request.title }}</DialogTitle>
        <DialogDescription v-if="request.message" class="whitespace-pre-line">{{ request.message }}</DialogDescription>
      </DialogHeader>
      <Input
        v-if="request.kind === 'prompt'"
        v-model="input"
        :placeholder="request.inputPlaceholder"
        autofocus
        @keydown.enter.prevent="confirm"
      />
      <DialogFooter>
        <Button v-if="request.kind !== 'alert'" variant="outline" @click="cancel">{{ request.cancelText }}</Button>
        <Button @click="confirm">{{ request.confirmText }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
  <div
    v-if="task"
    class="app-loading fixed inset-0 z-[1000] flex flex-col items-center justify-center gap-3 bg-gray-800/80 text-sm text-gray-50"
    role="status"
  >
    <LoaderCircle class="size-10 animate-spin text-[var(--brand)]" />
    <span>{{ task.text }}</span>
    <template v-if="task.progress !== undefined">
      <div class="h-1.5 w-64 overflow-hidden rounded-full bg-gray-600">
        <div class="loading-progress h-full bg-[var(--brand)] transition-[width]" :style="{ width: `${Math.round(task.progress * 100)}%` }" />
      </div>
      <span class="loading-detail text-xs text-gray-300">{{ Math.round(task.progress * 100) }}%<template v-if="task.detail"> · {{ t('剩余 {time}', { time: task.detail }) }}</template></span>
    </template>
    <Button v-if="task.onCancel" variant="outline" size="sm" class="loading-cancel text-gray-900 dark:text-gray-50" @click="task.onCancel">{{ t('取消') }}</Button>
  </div>
</template>

<script setup lang="ts">
  import { t } from '@/lib/i18n';
  import { computed, ref, watch } from 'vue';
  import { LoaderCircle } from '@lucide/vue';
  import { Toaster } from '@/components/ui/sonner';
  import 'vue-sonner/style.css';
  import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
  import { Input } from '@/components/ui/input';
  import { Button } from '@/components/ui/button';
  import { dialogState, loadingState } from '@/lib/feedback';
  import { usePageState } from '@/stores/pageState';

  const page = usePageState();
  const request = computed(() => dialogState.current);
  const task = computed(() => loadingState.tasks[loadingState.tasks.length - 1]);
  const input = ref('');
  watch(request, value => {
    input.value = value?.inputValue ?? '';
  });
  function cancel() {
    request.value?.resolve(null);
  }
  function confirm() {
    request.value?.resolve(input.value);
  }
</script>
