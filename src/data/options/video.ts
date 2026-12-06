import { curveNameOf, speedCurveLabels, type SpeedCurveName } from '@/render/speed';
import type { VideoTrack } from '@/class/VideoTrack';
import { mappingFormItem } from '@/utils/formItemUtils';
import { keyframeField, poseItems } from '@/data/keyframeItems';
import { maskOptions, transitionOptions } from '@/render/scene';
import { useTrackState } from '@/stores/trackState';
import { animationItems } from '@/data/animationItems';
// 元素属性配置
const speedCurveOptions = [
    { label: '无', value: 'none' },
    ...(Object.keys(speedCurveLabels) as SpeedCurveName[]).map(value => ({ label: speedCurveLabels[value], value })),
    { label: '自定义', value: 'custom', disabled: true }
];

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
                                        mappingFormItem('Boolean', { name: '降噪', mappingKey: 'denoise', defaultValue: false }),
                                        mappingFormItem('Slider', { attr: { min: 0, max: 200, step: 1 }, name: '音量', defaultValue: 100, label: '%', ...keyframeField('volume') }),
                                        mappingFormItem('Number', { attr: { min: 0, max: 10, step: 0.1 }, name: '淡入（秒）', mappingKey: 'fadeIn', defaultValue: 0 }),
                                        mappingFormItem('Number', { attr: { min: 0, max: 10, step: 0.1 }, name: '淡出（秒）', mappingKey: 'fadeOut', defaultValue: 0 }),
                                        mappingFormItem('Number', { attr: { min: 0.1, max: 10, step: 0.1 }, name: '速度（倍）', mappingKey: 'speed', defaultValue: 1, update: (value: number) => useTrackState().setSpeed(value) }),
                                        mappingFormItem('Select', {
                                            name: '曲线变速', mappingKey: 'speedCurve', defaultValue: 'none', options: speedCurveOptions,
                                            value: (track: VideoTrack) => curveNameOf(track.speedCurve), update: (value: string) => useTrackState().setSpeedCurve(value)
                                        }),
                                        mappingFormItem('Boolean', { name: '倒放', mappingKey: 'reversed', defaultValue: false, update: (value: boolean) => useTrackState().setReversed(value) })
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