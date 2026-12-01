<template>
  <div class="subtitle-panel p-4 flex-1 overflow-y-auto flex flex-col gap-3 text-sm">
    <p class="text-xs text-gray-500 select-none">{{ t('在浏览器本地识别时间轴上的语音，每句生成一个文字片段。首次使用需要下载模型，之后会缓存。') }}</p>
    <Select v-model="model" :disabled="busy">
      <SelectTrigger class="subtitle-model w-full"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem v-for="item in asrModels" :key="item.id" :value="item.id">{{ t(item.label) }}</SelectItem>
      </SelectContent>
    </Select>
    <Select v-model="language" :disabled="busy">
      <SelectTrigger class="subtitle-language w-full"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem v-for="item in asrLanguages" :key="item.id" :value="item.id">{{ t(item.label) }}</SelectItem>
      </SelectContent>
    </Select>
    <Button class="subtitle-generate" :disabled="busy" @click="onGenerate">
      <LoaderCircle v-if="busy" class="animate-spin" />{{ t('识别字幕') }}
    </Button>
    <p v-if="busy" class="subtitle-progress text-xs text-gray-500">{{ progressText }}</p>
    <div class="flex gap-2">
      <Button variant="outline" class="flex-1 subtitle-import" :disabled="busy" @click="srtInput?.click()">{{ t('导入 SRT') }}</Button>
      <Button variant="outline" class="flex-1 subtitle-export" :disabled="busy" @click="onExport">{{ t('导出 SRT') }}</Button>
    </div>
    <input ref="srtInput" type="file" accept=".srt,.vtt,text/plain" class="hidden" @change="onImport">
  </div>
</template>

<script setup lang="ts">
  import { t } from '@/lib/i18n';
  import { ref } from 'vue';
  import { message } from '@/lib/feedback';
  import { Button } from '@/components/ui/button';
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
  import { LoaderCircle } from '@lucide/vue';
  import { addSubtitles, asrLanguages, asrModels, defaultAsrLanguage, textSegments, transcribeTimeline } from '@/subtitles';
  import { formatSrt, parseSrt } from '@/subtitles/srt';

  const model = ref(asrModels[0].id);
  const language = ref(defaultAsrLanguage());
  const busy = ref(false);
  const progressText = ref('');
  const srtInput = ref<HTMLInputElement>();
  const stages = { audio: '正在提取音频', download: '正在下载模型', transcribe: '正在识别语音' };

  async function onGenerate() {
    busy.value = true;
    try {
      const segments = await transcribeTimeline({
        model: model.value,
        language: language.value,
        onProgress(stage, progress) {
          progressText.value = stage === 'download' ? `${t(stages[stage])} ${progress}%` : t(stages[stage]);
        }
      });
      if (!segments.length) message.warning(t('没有识别到语音'));
      else message.success(t('已添加 {count} 条字幕', { count: addSubtitles(segments).length }));
    } catch (error) {
      console.error(error);
      message.error(error instanceof Error ? error.message : t('识别字幕失败'));
    } finally {
      busy.value = false;
      progressText.value = '';
    }
  }

  async function onImport(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const segments = parseSrt(await file.text());
    if (!segments.length) {
      message.warning(t('文件中没有有效的字幕'));
      return;
    }
    message.success(t('已导入 {count} 条字幕', { count: addSubtitles(segments).length }));
  }

  function onExport() {
    const segments = textSegments();
    if (!segments.length) {
      message.warning(t('时间轴上没有文字片段'));
      return;
    }
    const url = URL.createObjectURL(new Blob([formatSrt(segments)], { type: 'application/x-subrip' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'subtitles.srt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60e3);
  }
</script>
