<template>
  <div class="p-4 flex-1 overflow-hidden flex flex-col">
    <div class="bg-zinc-200 h-10 flex items-center justify-center rounded-sm text-sm text-gray-900 cursor-pointer" @click="onUpload">
      <i class="iconfont icon-shangchuan_line mr-2" />
      {{ t('导入资源') }}
    </div>
    <p class="mt-3 text-xs text-gray-500 select-none">{{ t('支持视频、图片和音频，导入时会自动压缩并转成 MP4、WebP、M4A 等格式。导入后在列表中点 + 、双击或拖到时间轴使用') }}</p>
    <div class="mt-3 flex-1 overflow-y-auto grid grid-cols-2 gap-2 content-start">
      <div
        v-for="item in resources.pending"
        :key="`pending-${item.key}`"
        class="media-loading relative rounded-sm overflow-hidden dark:bg-zinc-700 bg-zinc-100"
        :title="item.name"
      >
        <div class="h-20 flex flex-col items-center justify-center bg-black/40 text-xs text-gray-300">
          <LoaderCircle class="size-5 mb-1 animate-spin" />
          <span class="media-stage">{{ item.stage }}</span>
        </div>
        <div class="px-2 py-1 text-xs truncate">{{ item.name }}</div>
      </div>
      <div
        v-for="asset in resources.assets"
        :key="asset.id"
        class="media-card group relative rounded-sm overflow-hidden cursor-pointer dark:bg-zinc-700 bg-zinc-100"
        :data-kind="asset.kind"
        :title="asset.name"
        draggable="true"
        @dragstart="onDragStart($event, asset.id)"
        @dblclick="insertAsset(asset)"
      >
        <div class="h-20 flex items-center justify-center bg-black/40">
          <img v-if="resources.posters[asset.id]" :src="resources.posters[asset.id]" class="h-full w-full object-cover" alt="">
          <i v-else class="iconfont text-2xl text-gray-400" :class="icons[asset.kind]" />
        </div>
        <span v-if="asset.duration" class="absolute right-1 top-14 text-xs px-1 rounded-sm bg-black/60 text-white">{{ formatDuration(asset.duration) }}</span>
        <div class="px-2 py-1 text-xs truncate">{{ asset.name }}</div>
        <div class="absolute top-1 right-1 hidden group-hover:flex [@media(hover:none)]:flex gap-1">
          <button class="media-add w-6 h-6 rounded-sm bg-black/60 text-white" :title="t('添加到时间轴')" @click.stop="insertAsset(asset)">+</button>
          <button class="media-remove w-6 h-6 rounded-sm bg-black/60 text-white" :title="t('删除素材')" @click.stop="onRemove(asset)">×</button>
        </div>
      </div>
    </div>
    <div class="pt-3 flex items-center justify-between text-xs text-gray-500">
      <span class="storage-usage">{{ t('已用 {size}', { size: formatSize(resources.usage.usage) }) }}</span>
      <span class="cursor-pointer hover:text-gray-300" @click="onCleanup">{{ t('清理未使用素材') }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { t } from '@/lib/i18n';
  import { confirmDialog, message } from '@/lib/feedback';
  import { LoaderCircle } from '@lucide/vue';
  import { selectFile } from '@/utils/file';
  import { assetDragType, ensurePoster, importMedia, insertAsset, mediaAccept } from '@/utils/importMedia';
  import { useResourceState } from '@/stores/resourceStore';
  import { useProjectState } from '@/stores/projectState';
  import { usePlayerState } from '@/stores/playerState';
  import { useTrackState } from '@/stores/trackState';
  import type { AssetKind, AssetRecord } from '@/storage/assets';

  const resources = useResourceState();
  const project = useProjectState();
  const tracks = useTrackState();
  const posterTried = new Set<string>();
  watch(() => resources.assets, assets => assets.forEach(asset => {
    if (asset.kind === 'audio' || resources.posters[asset.id] || posterTried.has(asset.id)) return;
    posterTried.add(asset.id);
    ensurePoster(asset).catch(error => console.warn(error));
  }), { immediate: true });
  const icons: Record<AssetKind, string> = { video: 'icon-shipin_line', image: 'icon-tupian_line', audio: 'icon-yinle_line' };

  function formatDuration(seconds: number) {
    const total = Math.round(seconds);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }

  function formatSize(bytes: number) {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  async function onUpload() {
    const files = await selectFile({ accept: mediaAccept, multiple: true }).catch(() => []);
    if (files.length) await importMedia(files);
  }

  function onDragStart(event: DragEvent, id: string) {
    event.dataTransfer?.setData(assetDragType, id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
  }

  // 所有工程 meta.json 记录的素材（含其他标签页保存的当前工程），加上当前时间轴、撤销记录和剪贴板引用的素材
  async function usedAssets() {
    await project.refresh();
    const used = new Set(project.projects.flatMap(({ assets }) => assets));
    const clipboard = tracks.clipboard.map(track => ({ type: track.type, list: [track] }));
    [tracks.trackList, ...tracks.historyLines(), clipboard].forEach(lines => lines.forEach(({ list }) => list.forEach(track => {
      if (track.type !== 'text') used.add((track as { source: { id: string }}).source.id);
    })));
    // 刚选的背景图片可能还没自动保存进工程
    const background = usePlayerState().canvasBackground;
    if (background.kind === 'image') used.add(background.image.id);
    return used;
  }

  function confirm(text: string) {
    return confirmDialog(text, t('提示'), { confirmText: t('删除') });
  }

  async function onRemove(asset: AssetRecord) {
    if ((await usedAssets()).has(asset.id)) {
      message.warning(t('素材正在被工程使用，无法删除'));
      return;
    }
    if (await confirm(t('删除素材“{name}”？', { name: asset.name }))) await resources.remove([asset.id]);
  }

  async function onCleanup() {
    const used = await usedAssets();
    const unused = resources.assets.filter(({ id }) => !used.has(id)).map(({ id }) => id);
    if (!unused.length) {
      message.info(t('没有未使用的素材'));
      return;
    }
    if (await confirm(t('删除 {count} 个没有被任何工程使用的素材？', { count: unused.length }))) {
      await resources.remove(unused);
      message.success(t('已清理未使用素材'));
    }
  }
</script>
