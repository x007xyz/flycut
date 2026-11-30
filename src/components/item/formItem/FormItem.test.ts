import { describe, it, expect, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { ElSlider } from 'element-plus';
import FormItem from './FormItem.vue';
import { useTrackState } from '@/stores/trackState';
import type { TextTrack } from '@/class/TextTrack';

vi.mock('./color/ColorPicker.vue', () => ({ default: { template: '<div />' }}));
vi.mock('element-plus/es/components/tabs/style/css', () => ({}));
vi.mock('element-plus/es/components/tab-pane/style/css', () => ({}));
vi.mock('element-plus/es/components/collapse/style/css', () => ({}));
vi.mock('element-plus/es/components/collapse-item/style/css', () => ({}));
vi.mock('element-plus/es/components/radio/style/css', () => ({}));
vi.mock('element-plus/es/components/radio-button/style/css', () => ({}));
vi.mock('element-plus/es/components/radio-group/style/css', () => ({}));
vi.mock('element-plus/es/components/slider/style/css', () => ({}));
vi.mock('element-plus/es/components/input/style/css', () => ({}));
vi.mock('element-plus/es/components/input-number/style/css', () => ({}));
vi.mock('element-plus/es/components/switch/style/css', () => ({}));
vi.mock('element-plus/es/components/select/style/css', () => ({}));
vi.mock('element-plus/es/components/option/style/css', () => ({}));

describe('selected track attribute values', () => {
  it('displays out-of-range scale without writing it back, but accepts user input', async() => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const store = useTrackState();
    store.addTrack({ id: 'text', type: 'text', start: 0, end: 90, scale: 100, source: {}} as any);
    store.flushHistory();
    const wrapper = mount(FormItem, {
      props: { componentData: { dataType: 'Slider', mappingKey: 'scale', attr: { min: 1, max: 200 }}},
      global: { plugins: [pinia], components: { ElSlider }}
    });
    (store.selectResource as TextTrack).scale = 350;
    await nextTick();
    await nextTick();
    expect((store.selectResource as TextTrack).scale).toBe(350);
    expect(wrapper.findComponent(ElSlider).props('modelValue')).toBe(200);
    expect(wrapper.text()).toContain('350');
    await wrapper.get('[role="slider"]').trigger('keydown', { key: 'ArrowLeft' });
    await nextTick();
    expect((store.selectResource as TextTrack).scale).toBe(199);
    (store.selectResource as TextTrack).scale = -10;
    await nextTick();
    expect((store.selectResource as TextTrack).scale).toBe(-10);
    expect(wrapper.findComponent(ElSlider).props('modelValue')).toBe(1);
    wrapper.unmount();
    (pinia as unknown as { _s: Map<string, { $dispose(): void }> })._s.forEach(item => item.$dispose());
  });
  it('refreshes edited values after undo and redo replace a track at the same selection', async() => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const store = useTrackState();
    store.addTrack({ id: 'text', type: 'text', start: 0, end: 90, fontSize: 24, source: {}} as any);
    store.flushHistory();
    const wrapper = mount(FormItem, {
      props: { componentData: { dataType: 'Number', mappingKey: 'fontSize' }},
      global: {
        plugins: [pinia],
        stubs: {
          ElInputNumber: {
            props: ['modelValue'],
            emits: ['update:modelValue'],
            template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', Number($event.target.value))" />'
          }
        }
      }
    });
    expect(wrapper.get('input').element.value).toBe('24');
    await wrapper.get('input').setValue('48');
    expect((store.selectResource as any).fontSize).toBe(48);
    store.flushHistory();
    const edited = store.selectResource;
    store.undo();
    await nextTick();
    expect(store.selectResource).not.toBe(edited);
    expect(store.selectTrackItem).toEqual({ line: 0, index: 0 });
    expect(wrapper.get('input').element.value).toBe('24');
    store.redo();
    await nextTick();
    expect(wrapper.get('input').element.value).toBe('48');
    store.removeTrack(0, 0);
    await nextTick();
    expect(wrapper.get('input').element.value).toBe('');
    wrapper.unmount();
    (pinia as unknown as { _s: Map<string, { $dispose(): void }> })._s.forEach(item => item.$dispose());
  });
});
