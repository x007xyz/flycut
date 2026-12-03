import { mappingFormItem } from '@/utils/formItemUtils';
import { animationItems } from '@/data/animationItems';
import { poseItems } from '@/data/keyframeItems';
import { alignOptions, maskOptions, transitionOptions } from '@/render/scene';
import { fontOptions } from '@/utils/fonts';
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
                                    name: '位置',
                                    children: [
                                        ...poseItems()
                                    ]
                                })
                            ]
                        }),
                        mappingFormItem('Collapse', {
                            children: [
                                mappingFormItem('CollapsePane', {
                                    name: '文字',
                                    children: [
                                        mappingFormItem('Number', { attr: {
                                                controlsPosition: 'right'
                                            }, name: '字号', mappingKey: 'fontSize', defaultValue: 24 }),
                                        mappingFormItem('Select', { name: '字体', mappingKey: 'fontFamily', defaultValue: 'Arial', options: fontOptions }),
                                        mappingFormItem('TextArea', { attr: {
                                                autosize: {
                                                    minRows: 1,
                                                    maxRows: 4
                                                },
                                                placeholder: '请输入内容'
                                            }, name: '内容', mappingKey: 'content', defaultValue: '默认文本' }),
                                        mappingFormItem('Color', { name: '颜色', mappingKey: 'fill', defaultValue: '#ffffff' }),
                                        mappingFormItem('Color', { name: '描边', mappingKey: 'stroke' }),
                                        mappingFormItem('Color', { name: '背景', mappingKey: 'textBackgroundColor' }),
                                        mappingFormItem('Boolean', { name: '粗体', mappingKey: 'bold', defaultValue: false }),
                                        mappingFormItem('Boolean', { name: '斜体', mappingKey: 'italic', defaultValue: false }),
                                        mappingFormItem('Select', { name: '对齐', mappingKey: 'align', defaultValue: 'left', options: alignOptions })
                                    ]
                                }),
                                mappingFormItem('CollapsePane', {
                                    name: '蒙版',
                                    children: [
                                        mappingFormItem('Select', { name: '形状', mappingKey: 'mask.shape', defaultValue: 'none', options: maskOptions }),
                                        mappingFormItem('Slider', { attr: { min: 10, max: 100, step: 1 }, name: '大小', mappingKey: 'mask.size', defaultValue: 60, label: '%' }),
                                        mappingFormItem('Boolean', { name: '反转', mappingKey: 'mask.invert', defaultValue: false })
                                    ]
                                }),
                                mappingFormItem('CollapsePane', {
                                    name: '转场',
                                    children: [
                                        mappingFormItem('Select', { name: '效果', mappingKey: 'transition.kind', defaultValue: 'none', options: transitionOptions }),
                                        mappingFormItem('Slider', { attr: { min: 0.1, max: 3, step: 0.1 }, name: '时长', mappingKey: 'transition.duration', defaultValue: 0.5, label: 's' })
                                    ]
                                }),
                                mappingFormItem('CollapsePane', {
                                    name: '滤镜',
                                    children: ([['亮度', 'brightness', 0, 200, 100, '%'], ['对比度', 'contrast', 0, 200, 100, '%'], ['饱和度', 'saturation', 0, 200, 100, '%'], ['色相', 'hue', -180, 180, 0, '°']] as const)
                                        .map(([name, key, min, max, defaultValue, label]) => mappingFormItem('Slider', {
                                            attr: { min, max, step: 1 }, name, mappingKey: `adjust.${key}`, defaultValue, label
                                        }))
                                })
                            ]
                        })
                    ]
                }),
                mappingFormItem('TabPane', {
                    name: '动画',
                    children: animationItems(true)
                })
            ]
        })
    ]
};