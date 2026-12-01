import { mappingFormItem } from '@/utils/formItemUtils';
import { maskOptions, transitionOptions } from '@/render/scene';
import { useTrackState } from '@/stores/trackState';
import { animationItems } from '@/data/animationItems';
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
                                        mappingFormItem('Flex', {
                                            attr: { col: 2 }, name: '位置', children: [
                                                mappingFormItem('Number', {
                                                    attr: {
                                                        controlsPosition: 'right'
                                                    }, name: 'x', mappingKey: 'centerX', defaultValue: 0
                                                }),
                                                mappingFormItem('Number', {
                                                    attr: {
                                                        controlsPosition: 'right'
                                                    }, name: 'y', mappingKey: 'centerY', defaultValue: 0
                                                })
                                            ]
                                        }),
                                        mappingFormItem('Slider', {
                                            attr: {
                                                min: 1,
                                                max: 200,
                                                step: 1
                                            }, name: '缩放', mappingKey: 'scale', defaultValue: 100, label: '%'
                                        })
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
                                }),
                                mappingFormItem('CollapsePane', {
                                    name: '裁剪',
                                    children: (['左', '右', '上', '下'] as const).map(side => mappingFormItem('Slider', {
                                        attr: { min: 0, max: 90, step: 1 },
                                        name: side,
                                        mappingKey: `crop.${({ 左: 'left', 右: 'right', 上: 'top', 下: 'bottom' } as const)[side]}`,
                                        defaultValue: 0,
                                        label: '%'
                                    }))
                                })
                            ]
                        }),
                        mappingFormItem('Collapse', {
                            children: [
                                mappingFormItem('CollapsePane', {
                                    name: '基础',
                                    children: [
                                        mappingFormItem('Boolean', { name: '静音', mappingKey: 'silent', defaultValue: false }),
                                        mappingFormItem('Slider', { attr: { min: 0, max: 200, step: 1 }, name: '音量', mappingKey: 'volume', defaultValue: 100, label: '%' }),
                                        mappingFormItem('Number', { attr: { min: 0, max: 10, step: 0.1 }, name: '淡入（秒）', mappingKey: 'fadeIn', defaultValue: 0 }),
                                        mappingFormItem('Number', { attr: { min: 0, max: 10, step: 0.1 }, name: '淡出（秒）', mappingKey: 'fadeOut', defaultValue: 0 }),
                                        mappingFormItem('Number', { attr: { min: 0.1, max: 10, step: 0.1 }, name: '速度（倍）', mappingKey: 'speed', defaultValue: 1, update: (value: number) => useTrackState().setSpeed(value) })
                                    ]
                                })
                            ]
                        })
                    ]
                }),
                mappingFormItem('TabPane', {
                    name: '动画',
                    children: animationItems(false)
                })
            ]
        })
    ]
};