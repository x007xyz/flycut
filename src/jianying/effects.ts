/* eslint-disable camelcase -- 剪映草稿的字段名 */
import type { Mask, MaskShape, TransitionKind } from '@/render/scene';

// 元数据取自 pyJianYingDraft（Apache-2.0）

/** [剪映转场名称, resource_id, effect_id, is_overlap]；flycut 的擦除和推出是前一个片段向左离开 */
export const jianyingTransitions: Partial<Record<TransitionKind, [string, string, string, boolean]>> = {
  fade: ['叠化', '6724845717472416269', '322577', true],
  wipe: ['向左擦除', '6724849999336706573', '2917283', true],
  slide: ['向左', '6724227717195108867', '359529', false],
  zoom: ['推近', '6724226861666144779', '359359', false]
};

/** [剪映蒙版名称, resource_type, resource_id, 默认宽高比] */
const jianyingMasks: Partial<Record<MaskShape, [string, string, string, number]>> = {
  linear: ['线性', 'line', '6791652175668843016', 1],
  mirror: ['镜面', 'mirror', '6791699060140020232', 1],
  ellipse: ['圆形', 'circle', '6791700663249146381', 1],
  rect: ['矩形', 'rectangle', '6791700809454195207', 1],
  heart: ['爱心', 'geometric_shape', '6794051276482023949', 1.115],
  star: ['星形', 'geometric_shape', '6794051169434997255', 1.05]
};

const round = (value: number) => Math.round(value * 1e4) / 1e4;

/**
 * 剪映蒙版的宽高以素材宽高为单位、中心以半个素材为单位（向上为正）；flycut 的蒙版在片段中心，size 是占片段的百分比，
 * 圆形、爱心和星形以较短边为准，线性蒙版保留上方 size% 的画面
 */
export function maskConfig({ shape, size, invert }: Mask, width: number, height: number, id: string) {
  const meta = jianyingMasks[shape];
  if (!meta) return undefined;
  const [name, resourceType, resourceId, aspectRatio] = meta;
  const s = size / 100;
  const short = Math.min(width, height) * s / height;
  let w = s;
  let h = s;
  let centerY = 0;
  if (shape === 'linear') centerY = 1 - 2 * s;
  if (shape === 'ellipse' || shape === 'heart' || shape === 'star') {
    h = short;
    w = h * height * aspectRatio / width;
  }
  const mask = {
    config: { aspectRatio, centerX: 0, centerY: round(centerY), feather: 0, height: round(h), invert, rotation: 0, roundCorner: 0, width: round(w) },
    id, name, platform: 'all', position_info: '', resource_type: resourceType, resource_id: resourceId, type: 'mask'
  };
  // 新版剪映读取 common_mask，旧版读取 masks，两边 id 相同
  const common = {
    ...mask,
    category: 'video', category_id: 'jichu', category_name: '基础', is_old_version: false, loader_work_space: '', panel: '',
    source_platform: 0, track_segment: '',
    text_config: {
      align_type: 15, bold_width: 0, char_spacing: 0, content: '', font_name: '', font_path: '', font_resource_id: '',
      font_size: 15, has_underline: false, italic_degree: 0, line_gap: 0, scale: 1
    },
    config: { ...mask.config, expansion: 0 }
  };
  return { mask, common };
}

export function keyframeList(propertyType: string, points: [number, number][]) {
  return {
    id: crypto.randomUUID().replace(/-/g, ''),
    material_id: '',
    property_type: propertyType,
    keyframe_list: points.map(([time_offset, value]) => ({
      curveType: 'Line', graphID: '', left_control: { x: 0, y: 0 }, right_control: { x: 0, y: 0 },
      id: crypto.randomUUID().replace(/-/g, ''), time_offset, values: [round(value)]
    }))
  };
}
