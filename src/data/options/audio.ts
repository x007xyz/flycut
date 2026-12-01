import { mappingFormItem } from '@/utils/formItemUtils';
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
                                        mappingFormItem('Slider', { attr: { min: 0, max: 200, step: 1 }, name: '音量', mappingKey: 'volume', defaultValue: 100, label: '%' }),
                                        mappingFormItem('Number', { attr: { min: 0, max: 10, step: 0.1 }, name: '淡入（秒）', mappingKey: 'fadeIn', defaultValue: 0 }),
                                        mappingFormItem('Number', { attr: { min: 0, max: 10, step: 0.1 }, name: '淡出（秒）', mappingKey: 'fadeOut', defaultValue: 0 })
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