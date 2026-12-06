<template>
  <header class="h-14 w-full flex flex-nowrap flex-row items-center justify-between gap-2 overflow-x-auto overflow-y-hidden border-b border-border bg-background text-foreground">
    <div class="flex shrink-0 lg:w-1/3 pl-2 items-center gap-1">
      <Button variant="ghost" size="icon" aria-label="GitHub" class="max-sm:hidden" @click="openGithub">
        <svg viewBox="0 0 16 16" aria-hidden="true" class="github-icon size-5">
          <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
        </svg>
      </Button>
      <div class="brand ml-2 mr-4 max-sm:mr-1">
        <svg width="28" height="28" viewBox="0 0 40 40" aria-hidden="true">
          <rect width="40" height="40" rx="8" fill="#111215" />
          <path fill="#ff5538" d="M8 9h25l-5 7H8zm0 9 13 5v4h-8v7H8z" />
        </svg>
        <span class="max-sm:hidden">Flycut</span>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <Button variant="ghost" size="sm" class="project-menu">
            <span class="project-name max-w-48 truncate">{{ project.current?.name ?? '' }}</span>
            <ChevronDown class="opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="w-56">
          <DropdownMenuItem @select="onProjectCommand('rename')"><Pencil />{{ t('重命名') }}</DropdownMenuItem>
          <DropdownMenuItem @select="onProjectCommand('create')"><FilePlus2 />{{ t('新建工程') }}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem @select="onProjectCommand('import')"><FolderOpen />{{ t('导入工程（.flycut）') }}</DropdownMenuItem>
          <DropdownMenuItem @select="onProjectCommand('export')"><Package />{{ t('导出工程（.flycut）') }}</DropdownMenuItem>
          <DropdownMenuItem @select="onProjectCommand('jianying')"><Clapperboard />{{ t('导出剪映草稿') }}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" @select="onProjectCommand('remove')"><Trash2 />{{ t('删除当前工程') }}</DropdownMenuItem>
          <template v-if="otherProjects.length">
            <DropdownMenuSeparator />
            <DropdownMenuItem v-for="item in otherProjects" :key="item.id" @select="onProjectCommand(`open:${item.id}`)">
              <FolderClosed />{{ t('打开：{name}', { name: item.name }) }}
            </DropdownMenuItem>
          </template>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <Button variant="ghost" size="sm" class="canvas-ratio">
            <RectangleHorizontal v-if="isLandscape" class="opacity-70" />
            <RectangleVertical v-else class="opacity-70" />
            {{ t('画布') }} {{ playerState.canvasRatio }}
            <ChevronDown class="opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="w-40">
          <DropdownMenuRadioGroup :model-value="playerState.canvasRatio" @update:model-value="onCanvasRatio">
            <DropdownMenuRadioItem v-for="(item, ratio) in canvasRatios" :key="ratio" :value="ratio">
              {{ t(item.label) }}
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuRadioGroup :model-value="playerState.canvasBackground.kind" @update:model-value="onBackgroundKind">
            <DropdownMenuRadioItem value="color" class="canvas-background-color" @select="openColorPicker">
              {{ t('背景颜色') }}
              <input
                  ref="colorInput"
                  type="color"
                  class="ml-auto h-5 w-7 cursor-pointer border-0 bg-transparent p-0"
                  :aria-label="t('背景颜色')"
                  :value="lastColor"
                  @click.stop="onBackgroundKind('color')"
                  @input="onBackgroundColor"
              >
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="blur" class="canvas-background-blur">{{ t('模糊背景') }}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger class="canvas-background-image pl-8 relative">
              <Check v-if="playerState.canvasBackground.kind === 'image'" class="absolute left-2 size-4" />
              {{ t('背景图片') }}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent class="max-h-80 w-56 overflow-y-auto">
              <DropdownMenuItem class="canvas-background-import" @select="importBackgroundImage">
                <ImagePlus class="opacity-70" />{{ t('导入图片…') }}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem v-if="!imageAssets.length" disabled>{{ t('素材库中没有图片') }}</DropdownMenuItem>
              <DropdownMenuRadioGroup :model-value="backgroundImageId" @update:model-value="onBackgroundImage">
                <DropdownMenuRadioItem v-for="asset in imageAssets" :key="asset.id" :value="asset.id" :data-asset-id="asset.id">
                  <img v-if="resources.posters[asset.id]" :src="resources.posters[asset.id]" alt="" class="h-6 w-8 shrink-0 rounded-sm object-cover">
                  <span class="truncate">{{ asset.name }}</span>
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <div class="flex shrink-0 lg:w-1/3 flex-row-reverse pr-6 items-center gap-4">
      <Button size="sm" :disabled="exporting" @click="onGenerate">
        <LoaderCircle v-if="exporting" class="animate-spin" />
        <Download v-else />
        {{ t('合成视频') }}
      </Button>
      <Popover>
        <PopoverTrigger as-child>
          <Button variant="ghost" size="icon" class="export-settings" :aria-label="t('导出设置')" :disabled="exporting">
            <Settings2 />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" class="grid w-64 gap-3 text-sm">
          <div class="font-medium">{{ t('导出设置') }}</div>
          <div class="grid gap-1">
            <span class="text-xs text-muted-foreground">{{ t('格式') }}</span>
            <Select v-model="exportFormat">
              <SelectTrigger class="export-format w-full" :aria-label="t('格式')"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="value in exportFormats" :key="value" :value="value">{{ formatLabel(value) }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div v-if="isVideoFormat(exportFormat)" class="grid gap-1">
            <span class="text-xs text-muted-foreground">{{ t('分辨率') }}</span>
            <Select v-model="exportSettings.resolution">
              <SelectTrigger class="export-resolution w-full" :aria-label="t('分辨率')"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="value in resolutionOptions" :key="value" :value="value">{{ value }}p</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div v-if="isVideoFormat(exportFormat)" class="grid gap-1">
            <span class="text-xs text-muted-foreground">{{ t('帧率') }}</span>
            <Select v-model="exportSettings.fps">
              <SelectTrigger class="export-fps w-full" :aria-label="t('帧率')"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="value in fpsOptions" :key="value" :value="value">{{ value }} fps</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div v-if="isVideoFormat(exportFormat)" class="grid gap-1">
            <span class="text-xs text-muted-foreground">{{ t('码率') }}</span>
            <Select v-model="exportSettings.bitrate">
              <SelectTrigger class="export-bitrate w-full" :aria-label="t('码率')"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="value in bitrateOptions" :key="value" :value="value">{{ value ? `${value} Mbps` : t('自动') }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p class="export-summary text-xs text-muted-foreground">
            {{ exportSummary }}
          </p>
          <div class="grid gap-1 border-t pt-3">
            <span class="text-xs text-muted-foreground">{{ t('导出播放头处的画面') }}</span>
            <div class="flex gap-2">
              <Button
                v-for="value in frameFormats"
                :key="value"
                variant="outline"
                size="sm"
                class="export-frame flex-1"
                :disabled="exporting"
                @click="onExportFrame(value)"
              >
                {{ value.toUpperCase() }}
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>
      <AiConnect />
      <Button variant="ghost" size="sm" class="locale-switch" :aria-label="t('界面语言')" @click="locale = locale === 'en' ? 'zh-CN' : 'en'">
        <Languages />{{ locale === 'en' ? '中文' : 'EN' }}
      </Button>
      <label class="flex items-center gap-2 text-muted-foreground">
        <Sun class="size-4" aria-hidden="true" />
        <Switch v-model="store.isDark" class="theme-switch" :aria-label="t('深色模式')" />
        <Moon class="size-4" aria-hidden="true" />
      </label>
    </div>
  </header>
</template>

<script setup lang="ts">
  import { locale, t } from '@/lib/i18n';
  /* eslint-disable camelcase */
  import { ref, computed, reactive, toRaw, watch } from 'vue';
  import {
    ChevronDown, Clapperboard, Download, FilePlus2, FolderClosed, FolderOpen, Languages, LoaderCircle, Moon, Package, Pencil,
    RectangleHorizontal, RectangleVertical, Settings2, Sun, Trash2, Check, ImagePlus
  } from '@lucide/vue';
  import type { AcceptableValue } from 'reka-ui';
  import { Button } from '@/components/ui/button';
  import { Switch } from '@/components/ui/switch';
  import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
  import {
    bitrateOptions, encoderConfig, fpsOptions, loadExportSettings, resolutionOptions, saveExportSettings
  } from '@/utils/exportSettings';
  import {
    exportFormats, frameFile, frameFormats, gifOptions, gifSize, isAudioFormat, isVideoFormat, loadExportFormat, saveExportFormat,
    type ExportFormat, type FrameFormat
  } from '@/utils/exportFormats';
  import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem,
    DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger
  } from '@/components/ui/dropdown-menu';
  import { usePageState } from '@/stores/pageState';
  import { useTrackState } from '@/stores/trackState';
  import { usePlayerState } from '@/stores/playerState';
  import { baseFps } from '@/data/trackConfig';
  import { buildCurrentJianyingDraft, jianyingRootKey } from '@/utils/jianyingExport';
  import { useMarkerState } from '@/stores/markerState';
  import { backgroundColor, backgroundImageOf, canvasRatios, isCanvasRatio, outputSize } from '@/data/canvas';
  import { importMedia } from '@/utils/importMedia';
  import { exportFile, isExportSupported, lastFrameAt, renderFrameImage, renderTimeline, type Track } from '@/utils/renderTimeline';
  import { hiddenClips, mutedClips, previousClips } from '@/render/scene';
  import { createFileWriter } from '@/utils/common';
  import { saveRenderedVideo } from '@/utils/videoExport';
  import { alertDialog, confirmDialog, message, promptDialog, renderProgress, showLoading } from '@/lib/feedback';
  import AiConnect from '@/components/AiConnect.vue';
  import { useProjectState } from '@/stores/projectState';
  import { useResourceState } from '@/stores/resourceStore';
  import { assetIdsOf, captureTimeline, encodeDraft } from '@/utils/editorDraft';
  import { selectFile } from '@/utils/file';

  const trackState = useTrackState();

  const playerState = usePlayerState();

  const project = useProjectState();
  const resources = useResourceState();
  const otherProjects = computed(() => project.projects.filter(({ id }) => id !== project.current?.id));

  const isLandscape = computed(() => {
    const { width, height } = canvasRatios[playerState.canvasRatio];
    return width > height;
  });

  function onCanvasRatio(ratio: AcceptableValue) {
    if (typeof ratio === 'string' && isCanvasRatio(ratio)) playerState.setCanvasRatio(ratio);
  }

  // 切回纯色时沿用上次选的颜色
  // 切到模糊背景后仍记住上次的颜色，取色器也从这个颜色开始
  const lastColor = ref(backgroundColor(playerState.canvasBackground));
  watch(() => playerState.canvasBackground, background => {
    if (background.kind === 'color') lastColor.value = background.color;
  });
  function onBackgroundKind(kind: AcceptableValue) {
    if (kind === 'blur') playerState.canvasBackground = { kind: 'blur' };
    if (kind === 'color') playerState.canvasBackground = { kind: 'color', color: lastColor.value };
  }
  // 键盘选中「背景颜色」时菜单不关闭，直接打开取色器
  const colorInput = ref<HTMLInputElement>();
  function openColorPicker(event: Event) {
    event.preventDefault();
    const input = colorInput.value;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      input.click();
    }
  }
  const imageAssets = computed(() => resources.assets.filter(({ kind }) => kind === 'image'));
  const backgroundImageId = computed(() => (playerState.canvasBackground.kind === 'image' ? playerState.canvasBackground.image.id : ''));
  function onBackgroundImage(id: AcceptableValue) {
    const asset = imageAssets.value.find(item => item.id === id);
    if (asset) playerState.canvasBackground = { kind: 'image', image: backgroundImageOf(asset) };
  }
  async function importBackgroundImage() {
    const files = await selectFile({ accept: 'image/*', multiple: false });
    const [record] = await importMedia(files);
    if (record?.kind === 'image') onBackgroundImage(record.id);
  }
  function onBackgroundColor(event: Event) {
    lastColor.value = (event.target as HTMLInputElement).value;
    playerState.canvasBackground = { kind: 'color', color: lastColor.value };
  }

  function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function exportProject() {
    const lines = captureTimeline(trackState.trackList);
    const background = playerState.canvasBackground;
    const json = encodeDraft(lines, trackState.trackScale, playerState.playStartFrame, playerState.canvasRatio, background, useMarkerState().list);
    const name = project.current?.name ?? t('工程');
    const { packProject } = await import('@/storage/projectPackage');
    download(await packProject(name, json, assetIdsOf(lines, background)), `${name}.flycut`);
  }

  async function exportJianying() {
    const value = await promptDialog(t('导出剪映草稿'), {
      message: t('填写剪映的草稿位置（剪映“全局设置 → 草稿位置”），解压到这个目录后素材会自动链接。留空则导入剪映后需要手动重新链接素材。'),
      inputValue: localStorage.getItem(jianyingRootKey) ?? '',
      inputPlaceholder: t('C:/Users/用户名/AppData/Local/JianyingPro/User Data/Projects/com.lveditor.draft'),
      confirmText: t('导出')
    });
    if (value === null) return;
    const draftRoot = value.trim();
    localStorage.setItem(jianyingRootKey, draftRoot);
    const { blob, skipped, animated, fileName } = await buildCurrentJianyingDraft(draftRoot);
    download(blob, fileName);
    if (skipped.length) {
      alertDialog(t('剪映没有以下动画或效果的对应项，草稿中已省略，请在剪映中手动添加：{list}。其余动画已换成剪映内置的相近动画，缓动曲线不会保留。', { list: skipped.join('、') }), t('部分效果未导出'));
    } else if (animated) {
      message.info(t('动画已换成剪映内置的相近动画，缓动曲线不会保留'));
    }
  }

  async function importProject() {
    const [file] = await selectFile({ accept: '.flycut', multiple: false }).catch(() => []);
    if (!file) return;
    const { unpackProject } = await import('@/storage/projectPackage');
    const { meta, assets } = await unpackProject(file);
    assets.forEach(record => resources.add(record));
    await project.switchTo(meta.id);
  }

  async function prompt(title: string, value: string) {
    const name = await promptDialog(title, { inputValue: value });
    return name?.trim() ?? '';
  }

  async function onProjectCommand(command: string) {
    try {
      if (command === 'rename') {
        const name = await prompt(t('重命名工程'), project.current?.name ?? '');
        if (name) await project.rename(name);
      } else if (command === 'create') await project.create();
      else if (command === 'import') await importProject();
      else if (command === 'export') await exportProject();
      else if (command === 'jianying') await exportJianying();
      else if (command === 'remove') {
        if (await confirmDialog(t('删除工程“{name}”？素材会保留在素材库中。', { name: project.current?.name ?? '' }), t('删除工程'), { confirmText: t('删除') })) await project.removeCurrent();
      } else if (command.startsWith('open:')) await project.switchTo(command.slice(5));
    } catch (error) {
      if (error === 'cancel' || error === 'close') return;
      console.error(error);
      message.error(t('工程操作失败'));
    }
  }

  const store = usePageState();
  const exporting = ref(false);

  const exportSettings = reactive(loadExportSettings());
  watch(exportSettings, saveExportSettings);
  const exportFormat = ref<ExportFormat>(loadExportFormat());
  watch(exportFormat, saveExportFormat);
  const formatLabel = (format: ExportFormat) => ({ mp4: 'MP4', webm: 'WebM', gif: 'GIF', wav: t('WAV 音频'), audio: t('压缩音频（M4A/Ogg）') })[format];
  const exportSummary = computed(() => {
    const playerSize = { width: playerState.playerWidth, height: playerState.playerHeight };
    if (exportFormat.value === 'gif') return t('输出 {width}×{height}，{fps} fps，无声音，最长 {seconds} 秒', { ...gifSize(playerSize), fps: gifOptions.fps, seconds: gifOptions.maxSeconds });
    if (isAudioFormat(exportFormat.value)) return t('只导出声音');
    const { width, height, fps, bitrate } = encoderConfig(playerSize, exportSettings);
    return t('输出 {width}×{height}，{fps} fps，{bitrate} Mbps', { width, height, fps, bitrate: Math.round(bitrate / 1e5) / 10 });
  });

  async function chooseDestination(format: ExportFormat, extension: string) {
    // The save picker needs a fresh user gesture after rendering.
    const confirmed = format === 'mp4'
      ? await confirmDialog(t('视频已合成，是否保存 MP4？'), t('合成完成'), { confirmText: t('保存 MP4'), dismissible: false })
      : await confirmDialog(t('文件已合成，是否保存 {format}？', { format: extension.toUpperCase() }), t('合成完成'), { confirmText: t('保存 {format}', { format: extension.toUpperCase() }), dismissible: false });
    if (!confirmed) return undefined;
    try {
      return await createFileWriter(extension);
    } catch (error) {
      if ((error instanceof DOMException && error.name === 'AbortError')) {
        return undefined;
      }
      throw error;
    }
  }

  async function generateVideo() {
    if (!trackState.frameCount) {
      message.warning(t('请先添加素材'));
      return;
    }
    if (typeof window.showSaveFilePicker !== 'function') {
      message.error(t('当前浏览器不支持保存视频，请使用 Chrome 或 Edge'));
      return;
    }

    const controller = new AbortController();
    const loading = showLoading(t('正在合成视频'), { onCancel: () => controller.abort() });
    try {
      const settings = { ...exportSettings };
      const format = exportFormat.value;
      if (!await isExportSupported({ width: playerState.playerWidth, height: playerState.playerHeight }, settings, format)) {
        message.error(format === 'mp4' ? t('当前浏览器不支持 MP4 所需的 H.264 或 AAC/Opus 编码，请更换浏览器后重试') : t('当前浏览器不支持导出 {format}，请更换浏览器或格式后重试', { format: formatLabel(format) }));
        return;
      }
      const { extension } = await exportFile(format);
      if (format === 'gif' && trackState.frameCount / baseFps > gifOptions.maxSeconds) message.warning(t('GIF 只导出前 {seconds} 秒', { seconds: gifOptions.maxSeconds }));

      const tracks = toRaw(trackState.trackList).flatMap(({ list }) => list.map(track => toRaw(track) as Track));
      const playerSize = { width: playerState.playerWidth, height: playerState.playerHeight };
      const lines = toRaw(trackState.trackList) as { list: Track[] }[];
      const options = { onProgress: renderProgress(loading), signal: controller.signal, settings, previous: previousClips(lines), hidden: hiddenClips(lines), muted: mutedClips(lines), background: toRaw(playerState.canvasBackground), format };
      const saved = await saveRenderedVideo(target => renderTimeline(tracks, playerSize, target, options), () => {
        // 合成收尾时点了取消，不再弹出保存确认
        controller.signal.throwIfAborted();
        loading.close();
        return chooseDestination(format, extension);
      });
      if (saved) message.success(t('合成视频成功'));
    } catch (error) {
      if (controller.signal.aborted) {
        message.info(t('已取消合成'));
        return;
      }
      console.error(error);
      message.error(t('导出视频失败，请重试'));
    } finally {
      loading.close();
    }
  }

  async function onGenerate() {
    if (exporting.value) return;
    exporting.value = true;
    await generateVideo().finally(() => {
      exporting.value = false;
    });
  }

  async function exportFrame(format: FrameFormat) {
    if (!trackState.frameCount) {
      message.warning(t('请先添加素材'));
      return;
    }
    if (typeof window.showSaveFilePicker !== 'function') {
      message.error(t('当前浏览器不支持保存视频，请使用 Chrome 或 Edge'));
      return;
    }
    const { extension } = frameFile(format);
    const lines = toRaw(trackState.trackList) as { list: Track[] }[];
    const tracks = lines.flatMap(({ list }) => list.map(track => toRaw(track) as Track));
    const playerSize = { width: playerState.playerWidth, height: playerState.playerHeight };
    let image: Blob;
    try {
      image = await renderFrameImage(tracks, playerSize, lastFrameAt(playerState.playStartFrame, trackState.frameCount), format, { previous: previousClips(lines), hidden: hiddenClips(lines), background: toRaw(playerState.canvasBackground) });
    } catch (error) {
      console.error(error);
      message.error(t('导出画面失败，请重试'));
      return;
    }
    let writer: FileSystemWritableFileStream;
    try {
      writer = await createFileWriter(extension);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      throw error;
    }
    await image.stream().pipeTo(writer);
    message.success(t('画面已导出'));
  }

  async function onExportFrame(format: FrameFormat) {
    if (exporting.value) return;
    exporting.value = true;
    await exportFrame(format).finally(() => {
      exporting.value = false;
    });
  }

  function openGithub() {
    window.open('https://github.com/x007xyz/fly-cut.git');
  }
</script>

<style>
.github-icon {
  fill: currentColor;
}
.brand {
  display: inline-flex;
  align-items: center;
  gap: .5rem;
  font: 800 1.4rem/1 var(--heading);
  letter-spacing: -.045em;
}
</style>
