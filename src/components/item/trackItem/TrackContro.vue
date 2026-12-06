<template>
  <div class="pl-4 pb-1 pr-10 w-full h-10 border-b dark:border-darker border-gray-300">
    <div
      class="float-left h-9 w-60 flex flex-row flex-nowrap items-center justify-around"
    >
      <TooltipProvider :delay-duration="300">
        <Tooltip v-for="item of icons" :key="item.label" :disabled="item.disable">
          <TooltipTrigger as-child>
            <div :data-action="item.icon" @click="handlerIcon(item)">
              <component
                :is="item.icon"
                class="focus:outline-0"
                :class="item.disable ? 'cursor-not-allowed text-gray-400' : ''"
              />
            </div>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="start">{{ item.title }}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
    <div class="float-right flex w-52 h-9 justify-center items-center">
      <SubIcon :style="svgStyle" class="cursor-pointer mr-4" @click="changeScale(-10)" />
      <Slider class="timeline-zoom" :model-value="[modelValue]" v-bind="sliderProps" @update:model-value="value => value && (modelValue = value[0])" />
      <AddIcon :style="svgStyle" class="cursor-pointer ml-4" @click="changeScale(10)" />
    </div>
  </div>
</template>

<script setup lang="ts">
  import { t } from '@/lib/i18n';
  import { usePageState } from '@/stores/pageState';
  import { useTrackState } from '@/stores/trackState';
  import { canDetachAudio, detachAudio } from '@/utils/detachAudio';
  import { canDetectBeats, detectClipBeats } from '@/utils/clipBeats';
  import { message } from '@/lib/feedback';
  import { usePlayerState } from '@/stores/playerState';
  import { VideoTrack } from '@/class/VideoTrack';
  import { ref, reactive, computed } from 'vue';
  import { Slider } from '@/components/ui/slider';
  import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
  const props = defineProps({
    modelValue: {
      type: Number,
      default: 30
    }
  });
  const emit = defineEmits({
    'update:modelValue': val => {
      return val !== null;
    }
  });
  const modelValue = computed({
    get() {
      return props.modelValue;
    },
    set(value) {
      emit('update:modelValue', value);
    }
  });
  const store = usePageState();
  const trackStore = useTrackState();
  const playerStore = usePlayerState();
  const svgStyle = ref({
    fontSize: '1.75rem',
    padding: '0.25rem',
    boxSizing: 'content-box'
  });
  const sliderProps = reactive({
    step: 10,
    max: 100,
    min: 0
  });
  function changeScale(val: number) {
    let newVal = modelValue.value + val;
    if (newVal > sliderProps.max) newVal = sliderProps.max;
    if (newVal < sliderProps.min) newVal = sliderProps.min;
    modelValue.value = newVal;
  }
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
  const canFreeze = computed(() => {
    const active = trackStore.selectResource;
    return active instanceof VideoTrack && playerStore.playStartFrame >= active.start && playerStore.playStartFrame < active.end;
  });
  const detecting = ref(false);
  const icons = computed(() => [
    {
      label: '撤销',
      title: `${t('撤销')} (${mod}Z)`,
      disable: !trackStore.canUndo,
      icon: 'UndoIcon'
    },
    {
      label: '重做',
      title: `${t('重做')} (${mod}Shift+Z)`,
      disable: !trackStore.canRedo,
      icon: 'RedoIcon'
    },
    {
      label: '分割',
      title: `${t('分割')} (${mod}B)`,
      disable: trackStore.selectTrackItem.line === -1 && trackStore.selectTrackItem.index === -1,
      icon: 'SplitIcon'
    },
    {
      label: '复制片段',
      title: `${t('复制片段')} (${mod}D)`,
      disable: trackStore.selectTrackItem.line === -1 && trackStore.selectTrackItem.index === -1,
      icon: 'DuplicateIcon'
    },
    {
      label: '删除',
      title: `${t('删除')} (Delete)`,
      disable: trackStore.selectTrackItem.line === -1 && trackStore.selectTrackItem.index === -1,
      icon: 'DeleteIcon'
    },
    {
      label: '波纹删除',
      title: `${t('波纹删除')} (Shift+Delete)`,
      disable: trackStore.selectTrackItem.line === -1 && trackStore.selectTrackItem.index === -1,
      icon: 'RippleDeleteIcon'
    },
    {
      label: '删除空隙',
      title: t('删除空隙'),
      disable: !trackStore.selectedLineHasGaps,
      icon: 'RemoveGapsIcon'
    },
    {
      label: '分离音频',
      title: t('分离音频'),
      disable: !canDetachAudio(trackStore.selectResource),
      icon: 'DetachAudioIcon'
    },
    {
      label: '定格',
      title: t('定格'),
      disable: !canFreeze.value,
      icon: 'FreezeFrameIcon'
    },
    {
      label: '节拍检测',
      title: t('节拍检测'),
      disable: !canDetectBeats(trackStore.selectResource) || detecting.value,
      icon: 'BeatIcon'
    }
  ]);
  function detectBeats() {
    const active = trackStore.selectResource;
    if (!canDetectBeats(active)) return;
    detecting.value = true;
    detectClipBeats(active)
      .then(frames => (frames.length ? message.success(t('已添加 {count} 个节拍标记', { count: frames.length })) : message.info(t('没有检测到节拍'))))
      .catch((error: Error) => message.error(error.message))
      .finally(() => {
        detecting.value = false;
      });
  }

  function handlerIcon(item: Record<string, any>) {
    const { icon: type, disable } = item;
    if (disable) {
      return;
    }
    if (type === 'DeleteIcon') {
      trackStore.removeSelected();
    } else if (type === 'RippleDeleteIcon') {
      trackStore.rippleRemoveSelected();
    } else if (type === 'RemoveGapsIcon') {
      trackStore.removeGaps();
    } else if (type === 'DetachAudioIcon' && canDetachAudio(trackStore.selectResource)) {
      detachAudio(trackStore.selectResource).catch((error: Error) => message.error(error.message));
    } else if (type === 'BeatIcon') {
      detectBeats();
    } else if (type === 'FreezeFrameIcon') {
      trackStore.freezeFrame(playerStore.playStartFrame);
    } else if (type === 'UndoIcon') {
      trackStore.undo();
    } else if (type === 'RedoIcon') {
      trackStore.redo();
    } else if (type === 'SplitIcon') {
      trackStore.splitSelected(playerStore.playStartFrame);
    } else if (type === 'DuplicateIcon') {
      trackStore.duplicateSelected();
    }
  }
</script>