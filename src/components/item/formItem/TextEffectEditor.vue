<template>
  <div v-if="effect" class="effectEditor">
    <div class="formItem">
      <span class="formTitle">{{ t('填充') }}</span>
      <div class="formContent">
        <ToggleGroup :model-value="effect.fill.type" type="single" variant="outline" size="sm" @update:model-value="value => value && setFillType(value as Paint['type'])">
          <ToggleGroupItem v-for="[type, name] in fillTypes" :key="type" :value="type">{{ t(name) }}</ToggleGroupItem>
        </ToggleGroup>
      </div>
    </div>
    <template v-if="effect.fill.type === 'solid'">
      <div class="formItem">
        <span class="formTitle">{{ t('颜色') }}</span>
        <div class="formContent"><ColorPicker :model-value="effect.fill.color" @update:model-value="color => color && effect && (effect.fill = { type: 'solid', color })" /></div>
      </div>
    </template>
    <template v-else-if="effect.fill.type === 'linear'">
      <div v-for="(stop, index) in effect.fill.stops" :key="index" class="formItem">
        <span class="formTitle">{{ t('颜色 {index}', { index: index + 1 }) }}</span>
        <div class="formContent"><ColorPicker :model-value="stop.color" @update:model-value="color => color && (stop.color = color)" /></div>
      </div>
      <div class="formItem">
        <span class="formTitle">{{ t('角度') }}</span>
        <div class="formContent"><Slider :model-value="[effect.fill.angle]" :min="0" :max="360" :step="1" @update:model-value="value => value && effect?.fill.type === 'linear' && (effect.fill.angle = value[0])" /></div>
        <span class="formValue">{{ effect.fill.angle }}°</span>
      </div>
    </template>
    <div v-else class="textures">
      <button
          v-for="url in textureChoices"
          :key="url"
          type="button"
          :class="{ active: effect.fill.url === url }"
          :style="{ backgroundImage: `url(${textureSrc(url)})` }"
          :aria-label="t('纹理')"
          @click="effect && (effect.fill = { type: 'image', url })"
      />
      <label class="upload" :title="t('上传纹理')">
        <i class="iconfont icon-tianjia_line" />
        <input type="file" accept="image/png,image/jpeg,image/webp" class="hidden" @change="uploadTexture">
      </label>
    </div>

    <div class="sectionHead">
      <span>{{ t('描边') }}</span>
      <Button variant="ghost" size="xs" :disabled="effect.strokes.length >= maxLayers" @click="addStroke">{{ t('添加') }}</Button>
    </div>
    <div v-for="(stroke, index) in effect.strokes" :key="index" class="layer">
      <div class="formItem">
        <span class="formTitle">{{ t('颜色') }}</span>
        <div class="formContent"><ColorPicker :model-value="stroke.color" @update:model-value="color => color && (stroke.color = color)" /></div>
        <Button variant="ghost" size="xs" @click="effect.strokes.splice(index, 1)">{{ t('删除') }}</Button>
      </div>
      <div class="formItem">
        <span class="formTitle">{{ t('宽度') }}</span>
        <div class="formContent"><Slider :model-value="[stroke.width]" :min="0" :max="60" :step="1" @update:model-value="value => value && (stroke.width = value[0])" /></div>
        <span class="formValue">{{ stroke.width }}%</span>
      </div>
    </div>

    <div class="sectionHead">
      <span>{{ t('阴影/发光') }}</span>
      <Button variant="ghost" size="xs" :disabled="effect.shadows.length >= maxLayers" @click="addShadow">{{ t('添加') }}</Button>
    </div>
    <div v-for="(shadow, index) in effect.shadows" :key="index" class="layer">
      <div class="formItem">
        <span class="formTitle">{{ t('颜色') }}</span>
        <div class="formContent"><ColorPicker :model-value="shadow.color" @update:model-value="color => color && (shadow.color = color)" /></div>
        <Button variant="ghost" size="xs" @click="effect.shadows.splice(index, 1)">{{ t('删除') }}</Button>
      </div>
      <div v-for="[key, name, min, max] in shadowFields" :key="key" class="formItem">
        <span class="formTitle">{{ t(name) }}</span>
        <div class="formContent"><Slider :model-value="[shadow[key]]" :min="min" :max="max" :step="1" @update:model-value="value => value && (shadow[key] = value[0])" /></div>
        <span class="formValue">{{ shadow[key] }}%</span>
      </div>
    </div>

    <div class="sectionHead">
      <span>{{ t('背景') }}</span>
      <Switch :model-value="Boolean(effect.background)" @update:model-value="toggleBackground" />
    </div>
    <template v-if="effect.background">
      <div class="formItem">
        <span class="formTitle">{{ t('颜色') }}</span>
        <div class="formContent"><ColorPicker :model-value="effect.background.color" @update:model-value="color => color && effect?.background && (effect.background.color = color)" /></div>
      </div>
      <div v-for="[key, name, max] in backgroundFields" :key="key" class="formItem">
        <span class="formTitle">{{ t(name) }}</span>
        <div class="formContent"><Slider :model-value="[effect.background[key]]" :min="0" :max="max" :step="1" @update:model-value="value => value && effect?.background && (effect.background[key] = value[0])" /></div>
        <span class="formValue">{{ effect.background[key] }}%</span>
      </div>
    </template>

    <div class="sectionHead"><span>{{ t('间距') }}</span></div>
    <div class="formItem">
      <span class="formTitle">{{ t('字距') }}</span>
      <div class="formContent"><Slider :model-value="[effect.letterSpacing]" :min="-20" :max="100" :step="1" @update:model-value="value => value && effect && (effect.letterSpacing = value[0])" /></div>
      <span class="formValue">{{ effect.letterSpacing }}%</span>
    </div>
    <div class="formItem">
      <span class="formTitle">{{ t('行距') }}</span>
      <div class="formContent"><Slider :model-value="[effect.lineHeight]" :min="0.8" :max="3" :step="0.1" @update:model-value="value => value && effect && (effect.lineHeight = value[0])" /></div>
      <span class="formValue">{{ effect.lineHeight.toFixed(1) }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { storeToRefs } from 'pinia';
  import { t } from '@/lib/i18n';
  import { message } from '@/lib/feedback';
  import { Button } from '@/components/ui/button';
  import { Slider } from '@/components/ui/slider';
  import { Switch } from '@/components/ui/switch';
  import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
  import ColorPicker from '@/components/item/formItem/color/ColorPicker.vue';
  import { isTextureUrl, paintColor, type Paint, type TextEffect, type TextShadow } from '@/render/textEffect';
  import { builtinTextures, textureSrc } from '@/render/textures';
  import { useTrackState } from '@/stores/trackState';

  // 长度都是字号的百分比
  const maxLayers = 8;
  const maxTextureSize = 1024 * 1024;
  const textureTypes = ['image/png', 'image/jpeg', 'image/webp'];
  const fillTypes = [['solid', '纯色'], ['linear', '渐变'], ['image', '纹理']] as const;
  const shadowFields = [['blur', '模糊', 0, 100], ['x', '水平偏移', -50, 50], ['y', '垂直偏移', -50, 50]] as const satisfies readonly (readonly [keyof Omit<TextShadow, 'color'>, string, number, number])[];
  const backgroundFields = [['opacity', '透明度', 100], ['radius', '圆角', 100], ['padding', '内边距', 100]] as const;

  const { selectResource } = storeToRefs(useTrackState());
  const effect = computed(() => (selectResource.value?.type === 'text' ? selectResource.value.effect as TextEffect : undefined));
  const textureChoices = computed(() => {
    const fill = effect.value?.fill;
    return fill?.type === 'image' && !builtinTextures.includes(fill.url) ? [...builtinTextures, fill.url] : builtinTextures;
  });

  function setFillType(type: Paint['type']) {
    if (!effect.value || effect.value.fill.type === type) return;
    // 旧草稿的颜色可能被清空，画布不接受空颜色
    const color = paintColor(effect.value.fill) || '#FFFFFF';
    effect.value.fill = type === 'solid'
      ? { type, color }
      : type === 'linear'
        ? { type, angle: 90, stops: [{ offset: 0, color }, { offset: 1, color: '#FFDE02' }] }
        : { type, url: builtinTextures[0] };
  }
  function addStroke() {
    // 新描边比现有最宽的再宽一圈，画在最外面
    const width = Math.max(0, ...effect.value?.strokes.map(stroke => stroke.width) ?? []) + 12;
    effect.value?.strokes.push({ color: '#000000', width });
  }
  function addShadow() {
    effect.value?.shadows.push({ color: '#000000', blur: 20, x: 0, y: 0 });
  }
  function toggleBackground(on: boolean) {
    if (!effect.value) return;
    if (on) effect.value.background = { color: '#000000', opacity: 100, radius: 16, padding: 16 };
    else delete effect.value.background;
  }
  // 上传的纹理以 data URL 存进草稿，限制大小以免草稿过大
  async function uploadTexture(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    // 读取期间可能切换了选中的片段，只改上传时选中的那段
    const target = effect.value;
    if (!file || !target) return;
    if (!textureTypes.includes(file.type) || file.size > maxTextureSize) {
      message.error(t('纹理需为 1MB 以内的 PNG、JPEG 或 WebP 图片'));
      return;
    }
    try {
      (await createImageBitmap(file)).close();
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Unreadable texture')));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      if (!isTextureUrl(url)) throw new Error('Invalid texture');
      target.fill = { type: 'image', url };
    } catch {
      message.error(t('纹理图片无法读取'));
    }
  }
</script>

<style scoped>
@reference "../../../assets/main.css";
  .formItem {
    @apply w-full leading-8 flex flex-row mb-2 items-center;
  }
  .formTitle {
    @apply w-20 text-sm block pl-2 pr-3 text-left dark:text-gray-200 text-gray-600 shrink-0;
  }
  .formContent {
    @apply min-h-8 flex-1 flex flex-row items-center;
  }
  .formValue {
    @apply ml-2 w-12 text-center text-sm;
  }
  .sectionHead {
    @apply flex items-center justify-between pl-2 mt-3 mb-1 text-sm font-medium dark:text-gray-100 text-gray-800;
  }
  .layer {
    @apply border-l-2 border-gray-300 dark:border-gray-600 ml-2 mb-2;
  }
  .textures {
    @apply grid grid-cols-6 gap-2 pl-2 mb-2;
  }
  .textures button, .upload {
    @apply aspect-square rounded border border-gray-300 dark:border-gray-600 bg-cover bg-center cursor-pointer flex items-center justify-center;
  }
  .textures button.active {
    @apply ring-2 ring-primary;
  }
</style>
