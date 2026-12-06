import { mappingFormItem } from '@/utils/formItemUtils';
import { useTrackState } from '@/stores/trackState';
import { keyframeField } from '@/data/keyframeItems';
// 元素属性配置
export const Options = {
    attributes: [
        mappingFormItem('Tabs', {
            children: [
                mappingFormItem('TabPane', {
                    name: '属性',
                    children: [
                        mappingFormItem('Collapse', {
                            children: [
                                mappingFormItem('CollapsePane', {
                                    name: '基础',
                                    children: [
                                        mappingFormItem('Boolean', { name: '静音', mappingKey: 'silent', defaultValue: false }),
                                        mappingFormItem('Boolean', { name: '降噪', mappingKey: 'denoise', defaultValue: false }),
                                        mappingFormItem('Slider', { attr: { min: 0, max: 200, step: 1 }, name: '音量', defaultValue: 100, label: '%', ...keyframeField('volume') }),
                                        mappingFormItem('Number', { attr: { min: 0, max: 10, step: 0.1 }, name: '淡入（秒）', mappingKey: 'fadeIn', defaultValue: 0 }),
                                        mappingFormItem('Number', { attr: { min: 0, max: 10, step: 0.1 }, name: '淡出（秒）', mappingKey: 'fadeOut', defaultValue: 0 }),
                                        mappingFormItem('Number', { attr: { min: 0.1, max: 10, step: 0.1 }, name: '速度（倍）', mappingKey: 'speed', defaultValue: 1, update: (value: number) => useTrackState().setSpeed(value) }),
                                        mappingFormItem('Keyframe', { name: '关键帧' })
                                    ]
                                })
                            ]
                        })
                    ]
                }),
                mappingFormItem('TabPane', {
                    name: '动画',
                    children: []
                })
            ]
        })
    ]
};