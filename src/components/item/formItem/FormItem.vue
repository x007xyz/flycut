<template>
  <Tabs
      v-if="componentData.dataType === 'Tabs'"
      v-model="activeTab"
      class="attr-tabs h-full gap-0"
  >
    <TabsList class="w-full rounded-none">
      <TabsTrigger v-for="(pane, paneIndex) in componentData.children" :key="paneIndex" :value="paneIndex">{{ t(pane.name) }}</TabsTrigger>
    </TabsList>
    <TabsContent v-for="(pane, paneIndex) in componentData.children" :key="paneIndex" :value="paneIndex" class="min-h-0 overflow-y-auto pt-2 pb-4">
      <AttrContainer :attrData="pane.children" />
    </TabsContent>
  </Tabs>
  <Accordion
      v-else-if="componentData.dataType === 'Collapse'"
      v-model="activePanes"
      type="multiple"
      class="attr-collapse"
  >
    <AccordionItem v-for="(pane, paneIndex) in componentData.children" :key="paneIndex" :value="String(paneIndex)" class="attr-collapse-item">
      <AccordionTrigger class="attr-collapse-header">{{ t(pane.name) }}</AccordionTrigger>
      <AccordionContent class="attr-collapse-content">
        <AttrContainer :attrData="pane.children" />
      </AccordionContent>
    </AccordionItem>
  </Accordion>
  <div class="formItem" v-else-if="componentData.dataType === 'Slider'">
    <span class="formTitle" v-show="componentData.name">{{ t(componentData.name) }}</span>
    <div class="formContent">
      <Slider :model-value="[sliderValue]" v-bind="componentData.attr" @update:model-value="value => value && (formValue = value[0])" />
    </div>
    <span class="ml-2 w-12 text-center text-sm leading-8">{{ formValue }}{{ componentData.label }}</span>
  </div>
  <div class="formItem" v-else-if="componentData.dataType === 'String' || componentData.dataType === 'TextArea'">
    <span class="formTitle" v-show="componentData.name">{{ t(componentData.name) }}</span>
    <div class="formContent">
      <Textarea v-model="formValue" v-bind="componentData.attr" :placeholder="componentData.attr?.placeholder && t(componentData.attr.placeholder)" class="min-h-16" />
    </div>
  </div>
  <div class="formItem" v-else-if="componentData.dataType === 'Number'">
    <span class="formTitle" v-show="componentData.name">{{ t(componentData.name) }}</span>
    <div class="formContent">
      <NumberField
          :model-value="formValue"
          :format-options="{ useGrouping: false, maximumFractionDigits: 3 }"
          :step-snapping="false"
          disable-wheel-change
          v-bind="numberAttr"
          @update:model-value="value => formValue = Number.isFinite(value) ? value : componentData.defaultValue ?? 0"
      >
        <NumberFieldContent>
          <NumberFieldDecrement />
          <NumberFieldInput :placeholder="componentData.attr?.placeholder && t(componentData.attr.placeholder)" />
          <NumberFieldIncrement />
        </NumberFieldContent>
      </NumberField>
    </div>
  </div>
  <div class="formItem" v-else-if="componentData.dataType === 'Radio'">
    <span class="formTitle" v-show="componentData.name">{{ t(componentData.name) }}</span>
    <div class="formContent">
      <RadioGroup v-model="formValue" class="flex flex-row flex-wrap gap-4">
        <label v-for="option in componentData.children" :key="option.value" class="flex items-center gap-2 text-sm">
          <RadioGroupItem :value="option.value" />{{ t(option.name) }}
        </label>
      </RadioGroup>
    </div>
  </div>
  <div class="formItem" v-else-if="componentData.dataType === 'RadioButton'">
    <span class="formTitle" v-show="componentData.name">{{ t(componentData.name) }}</span>
    <div class="formContent">
      <ToggleGroup :model-value="formValue" type="single" variant="outline" size="sm" @update:model-value="value => value !== undefined && (formValue = value)">
        <ToggleGroupItem v-for="option in componentData.children" :key="option.value" :value="option.value">{{ t(option.name) }}</ToggleGroupItem>
      </ToggleGroup>
    </div>
  </div>
  <div class="formItem" v-else-if="componentData.dataType === 'Keyframe'">
    <span class="formTitle">{{ t(componentData.name) }}</span>
    <div class="formContent">
      <KeyframeControl />
    </div>
  </div>
  <div class="formItem" v-else-if="componentData.dataType === 'Select'">
    <span class="formTitle" v-show="componentData.name">{{ t(componentData.name) }}</span>
    <div class="formContent">
      <Select v-model="selectValue">
        <SelectTrigger size="sm" class="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem
            v-for="option in componentData.options"
            :key="option.value"
            :value="option.value || emptyOption"
            :class="option.preview && 'flex-col items-start gap-1'"
          >
            {{ t(option.label) }}
            <template v-if="option.preview" #extra>
              <img :src="option.preview" :alt="option.label" loading="lazy" class="h-7 w-auto max-w-full dark:invert">
            </template>
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  </div>
  <div class="formItem" v-else-if="componentData.dataType === 'Boolean'">
    <span class="formTitle" v-show="componentData.name">{{ t(componentData.name) }}</span>
    <div class="formContent">
      <Switch v-model="formValue" v-bind="componentData.attr" />
    </div>
  </div>
  <div class="formItem" v-else-if="componentData.dataType === 'Color'">
    <span class="formTitle" v-show="componentData.name">{{ t(componentData.name) }}</span>
    <div class="formContent">
      <ColorPicker v-model="formValue" v-bind="componentData.attr" />
    </div>
  </div>
  <TextEffectEditor v-else-if="componentData.dataType === 'TextEffect'" />
  <div class="formItem" v-else-if="componentData.dataType === 'Flex'">
    <span class="formTitle" v-show="componentData.name">{{ t(componentData.name) }}</span>
    <div class="formContentFlex">
        <AttrContainer :attrData="componentData.children" :style="{ width: `${96 / componentData.attr.col}%` }" />
    </div>
  </div>
</template>

<script setup lang="ts">
  import { t } from '@/lib/i18n';
  import ColorPicker from '@/components/item/formItem/color/ColorPicker.vue';
  import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
  import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
  import { Slider } from '@/components/ui/slider';
  import { Textarea } from '@/components/ui/textarea';
  import { NumberField, NumberFieldContent, NumberFieldDecrement, NumberFieldIncrement, NumberFieldInput } from '@/components/ui/number-field';
  import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
  import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
  import { Switch } from '@/components/ui/switch';
  import AttrContainer from '@/components/item/formItem/AttrContainer.vue';
  import KeyframeControl from '@/components/item/formItem/KeyframeControl.vue';
  import TextEffectEditor from '@/components/item/formItem/TextEffectEditor.vue';
  import { ref, computed } from 'vue';
  import { useTrackState } from '@/stores/trackState';
  import { storeToRefs } from 'pinia';
  import { get, set } from 'lodash-es';
  const props = defineProps({
    componentData: {
      type: Object,
      default() {
        return {};
      }
    },
    index: {
      type: Number,
      default: 0
    }
  });
  const trackStore = useTrackState();
  const activeTab = ref(props.componentData.dataType === 'Tabs' ? props.componentData.defaultValue ?? 0 : 0);
  // 折叠面板 defaultValue 是默认展开的面板序号，可以是单个序号或数组
  const activePanes = ref<string[]>(props.componentData.dataType === 'Collapse'
    ? [props.componentData.defaultValue ?? []].flat().map(String)
    : []);
  const { selectResource } = storeToRefs(trackStore);
  const formValue = computed({
    get() {
      // value 用于显示值不直接存在片段上的字段（如有关键帧时的位置）
      if (selectResource.value && props.componentData.value) {
        return props.componentData.value(selectResource.value);
      } else if (selectResource.value) {
        return get(selectResource.value, props.componentData.mappingKey);
      } else {
        return null;
      }
    },
    set(value) {
      // update 用于需要联动其他属性的字段（如速度会改变片段长度）
      if (selectResource.value && props.componentData.update) {
        props.componentData.update(value);
      } else if (selectResource.value && props.componentData.mappingKey) {
        set(selectResource.value, props.componentData.mappingKey, value);
      }
    }
  });
  const numberAttr = computed(() => {
    const { min, max, step } = props.componentData.attr || {};
    return { min, max, step };
  });
  // 下拉选项不能用空字符串作为值，空值（如默认缓动）用占位值代替
  const emptyOption = '__empty__';
  const selectValue = computed({
    get: () => formValue.value || emptyOption,
    set: value => {
      formValue.value = value === emptyOption ? '' : value;
    }
  });
  const sliderValue = computed(() => {
    const { min = 0, max = 100 } = props.componentData.attr || {};
    return typeof formValue.value === 'number' ? Math.min(max, Math.max(min, formValue.value)) : formValue.value;
  });
</script>

<style scoped>
@reference "../../../assets/main.css";
  .formItem {
    @apply w-full leading-8 flex flex-row grow-0 shrink-0 mb-2 justify-start items-start;
  }
  .formTitle{
    @apply w-20 text-sm block leading-8 pl-2 pr-3 text-left dark:text-gray-200 text-gray-600 shrink-0;
  }
  .formContent{
    @apply min-h-8 leading-8 flex-1 flex flex-row items-center;
  }
  .formContentFlex{
    @apply flex flex-row flex-wrap flex-1 overflow-x-hidden shrink-0 justify-between
  }
  .formContentFlex .formTitle{
    @apply w-auto pl-0 pr-2;
  }
  .formContentFlex .formItem{
    @apply mb-0;
  }
</style>