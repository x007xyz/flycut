<template>
  <div
      id="player"
      ref="moveContainer"
      class="absolute left-0 right-0 top-0 bottom-0 m-auto"
      :style="{ background: scene.background }"
  >
    <!-- 只裁剪画面，Moveable 控制框在裁剪层之外，元素超出画布时仍可缩放 -->
    <div class="absolute inset-0 overflow-hidden">
    <canvas v-show="scene.backdrop || scene.backgroundImage" ref="backdropCanvas" class="absolute inset-0 h-full w-full pointer-events-none" data-testid="canvas-backdrop" />
    <div
        v-for="(item, index) in targetList"
        :key="item.id"
        :data-eleId="item.id"
        :data-lineIndex="item.lineIndex"
        :data-itemIndex="item.itemIndex"
        :data-kind="item.kind"
        :style="{
          zIndex: index,
          top: `${item.top}px`,
          left: `${item.left}px`,
          width: `${item.w}px`,
          height: `${item.h}px`,
          transform: `translate(${item.x}px, ${item.y}px) rotate(${item.rotate}deg) scale(${item.scale})`,
          pointerEvents: item.crop || item.mask || item.ghost || item.locked ? 'none' : undefined
        }"
        class="move-target absolute"
        @click.stop="selectItem(item.id)"
        @mousedown="mousedown($event, item.id)"
        @touchstart.passive="mousedown($event, item.id)"
    >
      <canvas
          :ref="el => setCanvas(item.id, el)"
          class="absolute pointer-events-none"
          :style="{
            left: `${-item.pad}px`,
            top: `${-item.pad}px`,
            width: `${item.w + item.pad * 2}px`,
            height: `${item.h + item.pad * 2}px`,
            ...motionStyle(item)
          }"
      />
      <!-- 裁剪、蒙版后只有留下的画面响应点击，下面露出的片段可以被选中 -->
      <div v-if="(item.crop || item.mask) && !item.ghost && !item.locked" class="absolute pointer-events-auto" :style="hitArea(item)" />
    </div>
    </div>
    <Moveable
        ref="moveable"
        v-bind="draggableOptions"
        @dragStart="startTransform"
        @drag="onDrag"
        @dragEnd="endTransform"
        @scaleStart="startTransform"
        @scale="onScale"
        @scaleEnd="endTransform"
        @rotateStart="startRotate"
        @rotate="onRotate"
        @rotateEnd="endTransform"
    />
  </div>
</template>

<script setup lang="ts">
  import { defaultMoveOptions } from '@/data/constant';
  import Moveable from 'vue3-moveable';
  import { ref, nextTick, reactive, computed, watch, onBeforeUnmount, toRaw } from 'vue';
  import { usePlayerState } from '@/stores/playerState';
  import { useTrackState } from '@/stores/trackState';
  import { buildScene, croppedRect, frameKey, hasTransition, hiddenClips, lockedClips, previousClips, type Crop, type Layer, type Mask, type Scene, type Track } from '@/render/scene';
  import { drawBackdrop, drawLayer, loadFrameSources, maskClipPath, type FrameSources } from '@/render/drawFrame';
  import { textBleed } from '@/render/text';
  import { textureVersion } from '@/render/textures';
  import { fontVersion } from '@/utils/fonts';
  import { poseAt, setPose } from '@/render/keyframes';
  import type { VideoTrack } from '@/class/VideoTrack';
  import type { TextTrack } from '@/class/TextTrack';
  import type { ImageTrack } from '@/class/ImageTrack';
  import { serialTask } from '@/utils/serialTask';
  const props = defineProps({
    zoom: {
      type: Number,
      default: 1
    }
  });
  const store = usePlayerState();
  const trackStore = useTrackState();
  const moveContainer = ref();
  const moveable = ref();
  const moveTarget = ref();
  // 文字描边、背景和超出行高的字形（如越南语声调符号）可能超出文字框
  function bleedOf(layer: Layer) {
    return layer.kind === 'text' ? textBleed(layer.style) : 0;
  }
  interface TargetItem {
    id: string;
    kind: Layer['kind'];
    lineIndex: number,
    itemIndex: number,
    y: number;
    x: number;
    w: number;
    h: number;
    pad: number;
    scale: number;
    rotate: number;
    flip: string;
    left: number;
    top: number;
    motion?: Layer['motion'];
    crop?: Crop;
    mask?: Mask;
    ghost?: boolean;
    locked?: boolean;
  }
  function hitArea({ crop, mask, flip, w, h }: TargetItem) {
    const full = { x: 0, y: 0, width: w, height: h };
    const { x, y, width, height } = crop ? croppedRect(full, crop) : full;
    const clipPath = mask ? maskClipPath({ x: -x, y: -y, width: w, height: h }, mask) : undefined;
    const flipped = flip ? { transformOrigin: `${w / 2 - x}px ${h / 2 - y}px`, transform: flip } : {};
    return { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px`, clipPath, ...flipped };
  }
  // 动画只作用在画面上，Moveable 拖拽的元素保持片段的基础位置；与导出的 drawFrame 变换一致
  // 元素已带片段的旋转，动画位移先转回画布方向，和导出一样不随片段旋转
  function motionStyle({ motion, scale, rotate, flip, pad, w, h }: TargetItem) {
    const transformOrigin = `${pad + w / 2}px ${pad + h / 2}px`;
    if (!motion) return flip ? { transformOrigin, transform: flip } : {};
    const unrotate = rotate ? `rotate(${-rotate}deg) ` : '';
    const rerotate = rotate ? ` rotate(${rotate}deg)` : '';
    return {
      opacity: motion.opacity,
      filter: motion.blur > 0 ? `blur(${motion.blur / scale}px)` : undefined,
      transformOrigin,
      transform: `${unrotate}translate(${motion.x / scale}px, ${motion.y / scale}px)${rerotate} rotate(${motion.rotate}deg) scale(${motion.scale})${flip}`
    };
  }
  // 预览即 DOM：每个可见图层是一个元素，画面绘制在元素内的 canvas 上，Moveable 直接拖拽该元素
  const scene = computed(() => {
    const frame = store.playStartFrame;
    // 同一行的剪切点处只显示后一个片段，与导出一致；后一个片段带转场时前一个片段仍在上方
    const tracks = trackStore.trackList.flatMap(({ list }) => (list as Track[])
      .filter(track => track.end !== frame || !list.some(other => other.start === frame && !hasTransition(other))));
    return buildScene(tracks, frame, { width: store.playerWidth, height: store.playerHeight }, { includeEnd: true, previous: previousClips(trackStore.trackList as { list: Track[] }[]), hidden: hiddenClips(trackStore.trackList as { list: Track[] }[]), background: store.canvasBackground });
  });
  const trackIndex = computed(() => {
    const index = new Map<string, { lineIndex: number, itemIndex: number, track: VideoTrack | ImageTrack | TextTrack }>();
    trackStore.trackList.forEach(({ list }, lineIndex) => list.forEach((track, itemIndex) => {
      index.set(track.id, { lineIndex, itemIndex, track: track as VideoTrack | ImageTrack | TextTrack });
    }));
    return index;
  });
  const locked = computed(() => lockedClips(trackStore.trackList as { list: Track[] }[]));
  const targetList = computed(() => {
    if (store.playerHeight === 0 && store.playerWidth === 0) {
      return [];
    }
    return scene.value.layers.flatMap((layer): TargetItem[] => {
      const entry = trackIndex.value.get(layer.clipId);
      if (!entry) return [];
      const { lineIndex, itemIndex, track } = entry;
      // 有关键帧时元素停在当前帧的位置，拖动和缩放改的是播放头处的关键帧
      const pose = poseAt(track, store.playStartFrame);
      const scale = pose.scale / 100;
      return [{
        lineIndex,
        itemIndex,
        id: track.id,
        kind: layer.kind,
        scale,
        rotate: pose.rotation,
        flip: track.flipX || track.flipY ? ` scale(${track.flipX ? -1 : 1}, ${track.flipY ? -1 : 1})` : '',
        x: pose.centerX,
        y: pose.centerY,
        w: track.width,
        h: track.height,
        pad: bleedOf(layer) / scale,
        left: store.playerWidth / 2 - track.width / 2,
        top: store.playerHeight / 2 - track.height / 2,
        motion: layer.motion,
        crop: layer.crop,
        mask: layer.mask,
        ghost: layer.ghost,
        locked: locked.value.has(track.id)
      }];
    });
  });
  const canvases = new Map<string, HTMLCanvasElement>();
  function setCanvas(id: string, el: unknown) {
    if (el) canvases.set(id, el as HTMLCanvasElement);
    else canvases.delete(id);
  }
  const painted = { key: '' };
  const backdropCanvas = ref<HTMLCanvasElement>();
  function paintBackdrop(current: Scene, sources: FrameSources, ratio: number) {
    const canvas = backdropCanvas.value;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || (!current.backdrop && !current.backgroundImage)) return;
    const width = Math.max(1, Math.round(current.width * ratio));
    const height = Math.max(1, Math.round(current.height * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawBackdrop(ctx, current, sources, ratio);
  }
  async function paintLatest() {
    if (store.ingLoadingCount !== 0) return;
    const current = toRaw(scene.value);
    const ratio = (window.devicePixelRatio || 1) * props.zoom;
    // 动画变换由 CSS 完成，不需要重绘画面
    const key = `${ratio}:${fontVersion.value}:${textureVersion.value}:${frameKey({ ...current, layers: current.layers.map(({ motion, rotate, flipX, flipY, ...layer }) => layer as Layer) })}`;
    if (key === painted.key) return;
    const sources = await loadFrameSources(current);
    try {
      current.layers.forEach((layer, index) => {
        const canvas = canvases.get(layer.clipId);
        const track = trackIndex.value.get(layer.clipId)?.track;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !track || !ctx) return;
        const bleed = bleedOf(layer);
        const x = (layer.kind === 'text' ? layer.x : layer.rect.x) - bleed;
        const y = (layer.kind === 'text' ? layer.y : layer.rect.y) - bleed;
        // 文字按当前帧的缩放（可能来自关键帧）绘制
        const textScale = layer.kind === 'text' && track.type === 'text' ? layer.style.fontSize / track.fontSize : 1;
        const drawWidth = layer.kind === 'text' ? track.width * textScale : layer.rect.width;
        const drawHeight = layer.kind === 'text' ? track.height * textScale : layer.rect.height;
        const width = Math.max(1, Math.round((drawWidth + bleed * 2) * ratio));
        const height = Math.max(1, Math.round((drawHeight + bleed * 2) * ratio));
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        const scaleX = width / (drawWidth + bleed * 2);
        const scaleY = height / (drawHeight + bleed * 2);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, width, height);
        ctx.setTransform(scaleX, 0, 0, scaleY, -x * scaleX, -y * scaleY);
        drawLayer(ctx, layer, sources.images[index]);
      });
      paintBackdrop(current, sources, ratio);
      // eslint-disable-next-line require-atomic-updates -- 同一时间只有一次绘制
      painted.key = key;
    } finally {
      sources.release();
    }
  }
  // 同一时间只解码绘制一帧，期间的变化在完成后按最新画面再画一次，见 serialTask
  const paint = serialTask(paintLatest);
  watch([scene, () => props.zoom, () => store.ingLoadingCount, fontVersion, textureVersion], paint, { deep: true, flush: 'post', immediate: true });
  const draggableOptions = reactive({
    target: moveTarget,
    className: 'cc-move',
    container: moveContainer.value,
    ...defaultMoveOptions
  });
  function visualTrack(line: number, index: number) {
    return trackStore.trackList[line].list[index] as VideoTrack | TextTrack | ImageTrack;
  }
  function selectItem(eleid: string) {
    console.log('🚀 ~ selectItem ~ eleid:', eleid);
    store.isPause = true;
    trackStore.selectTrackById(eleid);
  }
  function onDrag(params: Record<string, any>) {
    let { target, transform, translate } = params;
    const { lineindex, itemindex } = target.dataset;
    const [x, y] = translate;
    setPose(visualTrack(lineindex, itemindex), store.playStartFrame, { centerX: x, centerY: y });
    target.style.transform = transform;
  }
  let transforming = false;
  function endTransform() {
    if (!transforming) return;
    transforming = false;
    trackStore.historyDragging = false;
    document.removeEventListener('mouseup', endTransform);
    document.removeEventListener('pointerup', endTransform);
    document.removeEventListener('pointercancel', endTransform);
    document.removeEventListener('touchend', endTransform);
    window.removeEventListener('blur', endTransform);
  }
  function startTransform() {
    trackStore.flushHistory();
    transforming = true;
    trackStore.historyDragging = true;
    document.addEventListener('mouseup', endTransform);
    document.addEventListener('pointerup', endTransform);
    document.addEventListener('pointercancel', endTransform);
    document.addEventListener('touchend', endTransform);
    window.addEventListener('blur', endTransform);
  }
  onBeforeUnmount(endTransform);
  function onScale(params: Record<string, any>) {
    let { target, scale, transform } = params;
    const { lineindex, itemindex } = target.dataset;
    const newScale = Math.max(Math.round(scale[0] * 100), 1);
    setPose(visualTrack(lineindex, itemindex), store.playStartFrame, { scale: newScale });
    target.style.transform = transform;
  }
  // Moveable 的旋转从 0 开始累计，需要加上片段拖动前的角度
  let rotateFrom = 0;
  function startRotate({ target }: Record<string, any>) {
    const { lineindex, itemindex } = target.dataset;
    rotateFrom = poseAt(visualTrack(lineindex, itemindex), store.playStartFrame).rotation;
    startTransform();
  }
  function onRotate(params: Record<string, any>) {
    const { target, dist, transform } = params;
    const { lineindex, itemindex } = target.dataset;
    // 不折回 ±180°，关键帧之间按拖动的方向转
    const rotation = rotateFrom + dist;
    setPose(visualTrack(lineindex, itemindex), store.playStartFrame, { rotation: Math.round(rotation * 10) / 10 });
    target.style.transform = transform;
  }
  function mousedown(event: MouseEvent | TouchEvent, eleid: string) {
    event.stopPropagation();
    store.isPause = true;
    trackStore.selectTrackById(eleid);
    moveTarget.value = event.currentTarget;
    nextTick(() => {
      moveable.value.dragStart(event);
    });
  }
  watch(moveTarget, endTransform);
  watch([trackStore.selectTrackItem, targetList], async() => {
    if (moveContainer.value && trackStore.selectTrackItem.line !== -1 && trackStore.selectTrackItem.index !== -1) {
      const targetTrack = trackStore.trackList[trackStore.selectTrackItem.line].list[trackStore.selectTrackItem.index];
      if (targetTrack && targetList.value.find(item => item.id === targetTrack.id)) {
        moveTarget.value = moveContainer.value.querySelector(`.move-target[data-eleid='${targetTrack.id}']`);
      } else {
        moveTarget.value = null;
      }
    } else {
      moveTarget.value = null;
    }
    if (!moveTarget.value) endTransform();
    await nextTick();
    moveable.value?.updateRect();
  }, { immediate: true, flush: 'post' });
</script>

<style>
@reference "../../../assets/main.css";
  body .cc-move .moveable-control{
    @apply border w-3 h-3 bg-gray-50 -ml-1.5 -mt-1.5;
    border-color: #ff735c;
  }
  body .cc-move .moveable-line{
    @apply w-px;
    background: #ff735c;
  }
</style>