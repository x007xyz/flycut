import { mappingFormItem } from '@/utils/formItemUtils';
import { setPose, valueAt, type Keyed, type KeyframeKey } from '@/render/keyframes';
import { usePlayerState } from '@/stores/playerState';
import { useTrackState } from '@/stores/trackState';

// 和数字输入框（FormItem 的 format-options）相同的取整方式
const displayed = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 3 });

// 位置、缩放、旋转、不透明度和音量显示播放头处的值，修改时写到播放头处的关键帧（片段有关键帧时）
export function keyframeField(key: KeyframeKey) {
  return {
    mappingKey: key,
    value: (track: Keyed) => valueAt(track, usePlayerState().playStartFrame, key),
    update: (value: number) => {
      const track = useTrackState().selectResource as Keyed | undefined;
      const frame = usePlayerState().playStartFrame;
      // 输入框失焦时会把显示的值（保留 3 位小数）再提交一次，播放头已移到别处时值没变就不写，避免多出关键帧
      if (track && Number(displayed.format(valueAt(track, frame, key))) !== value) setPose(track, frame, { [key]: value });
    }
  };
}

export function poseItems() {
  return [
    mappingFormItem('Flex', {
      attr: { col: 2 }, name: '位置', children: [
        mappingFormItem('Number', { attr: { controlsPosition: 'right' }, name: 'x', defaultValue: 0, ...keyframeField('centerX') }),
        mappingFormItem('Number', { attr: { controlsPosition: 'right' }, name: 'y', defaultValue: 0, ...keyframeField('centerY') })
      ]
    }),
    mappingFormItem('Slider', { attr: { min: 1, max: 200, step: 1 }, name: '缩放', defaultValue: 100, label: '%', ...keyframeField('scale') }),
    mappingFormItem('Slider', { attr: { min: -360, max: 360, step: 1 }, name: '旋转', defaultValue: 0, label: '°', ...keyframeField('rotation') }),
    mappingFormItem('Slider', { attr: { min: 0, max: 100, step: 1 }, name: '不透明度', defaultValue: 100, label: '%', ...keyframeField('opacity') }),
    mappingFormItem('Flex', {
      attr: { col: 2 }, name: '翻转', children: [
        mappingFormItem('Boolean', { name: '水平', mappingKey: 'flipX', defaultValue: false }),
        mappingFormItem('Boolean', { name: '垂直', mappingKey: 'flipY', defaultValue: false })
      ]
    }),
    mappingFormItem('Keyframe', { name: '关键帧' })
  ];
}
