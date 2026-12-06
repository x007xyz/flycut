import { curveMean, effectiveSpeed } from '@/render/speed';
import { defaultBackground, type CanvasBackground } from '@/data/canvas';
/* eslint-disable camelcase -- 剪映草稿的字段名 */
import { strToU8, zipSync, type Zippable } from 'fflate';
import { AudioTrack } from '@/class/AudioTrack';
import { ImageTrack } from '@/class/ImageTrack';
import { TextTrack } from '@/class/TextTrack';
import { VideoTrack } from '@/class/VideoTrack';
import { baseFps } from '@/data/trackConfig';
import { active, animationPresets, type AnimationKind } from '@/render/animation';
import { previousClips, transitionFrames, transitionOptions, type Crop, type Size, type Track } from '@/render/scene';
import { keyframeSamples, poseAt, valueAt, type Pose } from '@/render/keyframes';
import { defaultLineHeight } from '@/render/textEffect';
import { assetStore } from '@/storage/assets';
import { jianyingAnimations } from './animations';
import { jianyingTransitions, keyframeList, maskConfig } from './effects';
import contentTemplate from './draftContent.json';
import metaTemplate from './draftMeta.json';
import { t } from '@/lib/i18n';
import { fontOptions } from '@/utils/fonts';

// 剪映草稿结构参考 pyJianYingDraft（Apache-2.0）的模板，剪映 5.9 及新版均可读取明文草稿

type Json = Record<string, unknown>;

export interface JianyingOptions {
  name: string;
  /** 剪映草稿目录（本机绝对路径），素材路径据此写成绝对路径；不填时写相对路径，需要在剪映中重新链接 */
  draftRoot?: string;
  /** 预览画布尺寸，flycut 的位置和字号都以它为单位 */
  player: Size;
  /** 导出画布尺寸 */
  canvas: Size;
  background?: CanvasBackground;
}

const us = (frames: number) => Math.round(frames * 1e6 / baseFps);
const uuid = () => crypto.randomUUID().toUpperCase();
const round = (value: number) => Math.round(value * 1e4) / 1e4;
// flycut 默认 24px（180px 宽画布）对应剪映默认字号 8，按画布宽度等比换算，是近似值
const jianyingTextSize = (px: number, player: Size) => round(px / player.width * 60);

export function safeName(name: string) {
  return name.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^\.+/, '') || 'flycut';
}

let colorContext: OffscreenCanvasRenderingContext2D | undefined;

/** 借助 Canvas 把任意 CSS 颜色规范成 #rrggbb 或 rgba()，再转成剪映的 0-1 RGB */
function color(value: string | undefined, fallback: number[]) {
  if (!value) return fallback;
  colorContext ??= new OffscreenCanvas(1, 1).getContext('2d') as OffscreenCanvasRenderingContext2D;
  // 无效颜色不会改变 fillStyle：从两个不同的初值出发结果不一致时说明颜色无效
  colorContext.fillStyle = '#000000';
  colorContext.fillStyle = value;
  const normalized = String(colorContext.fillStyle);
  colorContext.fillStyle = '#ffffff';
  colorContext.fillStyle = value;
  if (String(colorContext.fillStyle) !== normalized) return fallback;
  const hex = normalized.match(/^#([\da-f]{6})$/i)?.[1];
  const channels = hex ? [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16)) : normalized.match(/[\d.]+/g)?.slice(0, 3)
.map(Number);
  return channels?.length === 3 ? channels.map(channel => round(channel / 255)) : fallback;
}

const speedOf = (track: Track) => ('speed' in track ? effectiveSpeed(track) : 1);

function baseSegment(materialId: string, track: Track, speedId: string, renderIndex: number): Json {
  return {
    enable_adjust: true,
    enable_color_correct_adjust: false,
    enable_color_curves: true,
    enable_color_match_adjust: false,
    enable_color_wheels: true,
    enable_lut: true,
    enable_smart_color_adjust: false,
    last_nonzero_volume: 1,
    reverse: false,
    track_attribute: 0,
    track_render_index: 0,
    render_index: renderIndex,
    visible: true,
    id: uuid(),
    material_id: materialId,
    target_timerange: { start: us(track.start), duration: us(track.end) - us(track.start) },
    common_keyframes: [] as Json[],
    keyframe_refs: [],
    speed: speedOf(track),
    volume: 1,
    extra_material_refs: [speedId],
    is_tone_modify: false
  };
}

/** 片段时长不超过素材剩余时长：帧数取整后可能比素材略长；变速片段的素材时长为时间轴时长乘以速度 */
function timing(track: Track, sourceStart: number, sourceDuration?: number) {
  const start = us(track.start);
  const speed = speedOf(track);
  let target = us(track.end) - start;
  let source = Math.round(target * speed);
  const remaining = sourceDuration === undefined ? Infinity : Math.max(0, Math.round(sourceDuration * 1e6) - us(sourceStart));
  // 只有素材不够长时才按素材时长缩短，避免定格这类极慢片段因取整改变时长
  if (source > remaining) {
    source = remaining;
    target = Math.round(source / speed);
  }
  return { target_timerange: { start, duration: target }, source_timerange: { start: us(sourceStart), duration: source }};
}

/** flycut 以画布中心为原点、向下为正；剪映以半个画布为单位、向上为正 */
function clip(track: VideoTrack | ImageTrack | TextTrack, scale: number, player: Size) {
  return {
    alpha: 1,
    flip: { horizontal: track.flipX, vertical: track.flipY },
    rotation: round(track.rotation),
    scale: { x: round(scale), y: round(scale) },
    transform: { x: round(track.centerX / (player.width / 2)), y: round(-track.centerY / (player.height / 2)) }
  };
}

/** 某一边裁满时 flycut 不画这个片段 */
const fullyCropped = ({ left, top, right, bottom }: Crop) => left + right >= 100 || top + bottom >= 100;

/**
 * 画面片段在某个姿态下的剪映位置和缩放。剪映缩放 1 表示（裁剪后的）素材完整放进画布，并把裁剪后的画面放在 transform 处；
 * flycut 裁剪后留下的画面不移动，所以把位置挪到留下部分的中心
 */
function placement(track: VideoTrack | ImageTrack, { centerX, centerY, scale, rotation }: Pose, player: Size) {
  const { left, top, right, bottom } = fullyCropped(track.crop) ? { left: 0, top: 0, right: 0, bottom: 0 } : track.crop;
  const keepX = 1 - (left + right) / 100;
  const keepY = 1 - (top + bottom) / 100;
  const width = track.width * scale / 100;
  const height = track.height * scale / 100;
  const sourceWidth = track.source.width * keepX;
  const sourceHeight = track.source.height * keepY;
  const fit = Math.min(player.width / sourceWidth, player.height / sourceHeight) * sourceWidth;
  // 剪映以裁剪后画面的中心定位，flycut 绕整个片段的中心翻转、旋转，偏移要跟着翻、跟着转
  const dx = (left - right) / 200 * width * (track.flipX ? -1 : 1);
  const dy = (top - bottom) / 200 * height * (track.flipY ? -1 : 1);
  const angle = rotation * Math.PI / 180;
  const x = centerX + dx * Math.cos(angle) - dy * Math.sin(angle);
  const y = centerY + dx * Math.sin(angle) + dy * Math.cos(angle);
  return { x: x / (player.width / 2), y: -y / (player.height / 2), scale: width * keepX / fit };
}

/** 生成剪映草稿文件夹的 zip：draft_content.json、draft_meta_info.json 和 materials/ 下的素材；skipped 是剪映没有对应效果、未导出的动画，animated 是已导出的动画数 */
export async function buildJianyingDraft(lines: { list: Track[], visible?: boolean, muted?: boolean }[], { name, draftRoot, player, canvas, background: canvasBackground = defaultBackground() }: JianyingOptions) {
  const folder = safeName(name);
  const root = draftRoot?.trim().replace(/[\\/]+$/, '');
  const files: Zippable = {};
  const materials = {
    videos: [] as Json[], audios: [] as Json[], texts: [] as Json[], speeds: [] as Json[], material_animations: [] as Json[],
    audio_fades: [] as Json[], masks: [] as Json[], common_mask: [] as Json[], transitions: [] as Json[], canvases: [] as Json[]
  };
  const previous = previousClips(lines);
  const segmentOf = new Map<string, Json>();
  const skipped = new Set<string>();
  let animated = 0;

  /** 把 flycut 动画换成剪映内置的相近动画；没有对应动画的记下来提示用户 */
  function animate(segment: Json, track: VideoTrack | ImageTrack | TextTrack) {
    const target = track instanceof TextTrack ? 'text' : 'video';
    const total = (segment.target_timerange as { duration: number }).duration;
    const specs = { in: active(track.animations?.in, 'in'), out: active(track.animations?.out, 'out'), loop: active(track.animations?.loop, 'loop') };
    // 与 motionAt 一致：入场和出场（无论剪映有没有对应动画）超出片段时长时按比例缩短，循环在两者之间
    const inDuration = Math.round((specs.in?.duration ?? 0) * 1e6);
    const outDuration = Math.round((specs.out?.duration ?? 0) * 1e6);
    const ratio = Math.min(1, total / (inDuration + outDuration || 1));
    const ranges = {
      in: { start: 0, duration: Math.round(inDuration * ratio) },
      out: { start: total - Math.round(outDuration * ratio), duration: Math.round(outDuration * ratio) },
      loop: { start: Math.round(inDuration * ratio), duration: total - Math.round(inDuration * ratio) - Math.round(outDuration * ratio) }
    };
    const animations: Json[] = [];
    for (const kind of ['in', 'out', 'loop'] as AnimationKind[]) {
      const spec = specs[kind];
      const meta = spec && jianyingAnimations[target][kind]?.[spec.preset];
      const range = ranges[kind];
      if (meta && range.duration > 0) {
        const [title, resourceId, effectId] = meta;
        animations.push({
          anim_adjust_params: null, platform: 'all',
          panel: target === 'video' ? 'video' : '', material_type: target === 'video' ? 'video' : 'sticker',
          name: title, id: effectId, type: kind, resource_id: resourceId, ...range
        });
      } else if (spec) {
        const label = animationPresets[kind].find(({ value }) => value === spec.preset)?.label ?? spec.preset;
        // 剪映的循环动画只在入场和出场之间播放，两者占满片段时无法保留
        const reason = meta ? '（入场和出场占满了片段）' : '';
        skipped.add(`${target === 'text' ? '文字' : '画面'}${kind === 'loop' ? '循环' : ''}「${label}」${reason}`);
      }
    }
    if (!animations.length) return segment;
    animated += animations.length;
    const id = uuid();
    materials.material_animations.push({ id, type: 'sticker_animation', multi_language_current: 'none', animations });
    (segment.extra_material_refs as string[]).push(id);
    return segment;
  }
  const media = new Map<string, string>();
  const tracks: Json[] = [];

  /** 素材原文件写进 zip 的 materials 目录，返回剪映里引用的路径 */
  async function addMaterialFile(source: { id: string, name: string }) {
    const file = await assetStore.file(source.id).catch(() => null);
    if (!file) throw new Error(t('素材 {name} 不存在', { name: source.name }));
    const fileName = `${source.id.slice(0, 8)}_${safeName(source.name)}`;
    files[`${folder}/materials/${fileName}`] = [new Uint8Array(await file.arrayBuffer()), { level: 0 }];
    return root ? `${root}/${folder}/materials/${fileName}` : `materials/${fileName}`;
  }
  const canvasImage = canvasBackground.kind === 'image' ? await addMaterialFile(canvasBackground.image) : '';

  async function mediaMaterial(track: VideoTrack | ImageTrack | AudioTrack) {
    // 分离出的音频和原视频共用素材文件，但要各自生成音频、视频素材
    const key = `${track instanceof AudioTrack ? 'audio' : 'visual'}:${track.source.id}`;
    const known = media.get(key);
    if (known) return known;
    const path = await addMaterialFile(track.source);
    const id = uuid();
    if (track instanceof AudioTrack) {
      materials.audios.push({
        app_id: 0, category_id: '', category_name: 'local', check_flag: 3, copyright_limit_type: 'none',
        duration: Math.round(track.source.duration * 1e6), effect_id: '', formula_id: '',
        id, local_material_id: id, music_id: id, name: track.source.name, path,
        source_platform: 0, type: 'extract_music', wave_points: []
      });
    } else {
      materials.videos.push({
        audio_fade: null, category_id: '', category_name: 'local', check_flag: 63487,
        crop: { upper_left_x: 0, upper_left_y: 0, upper_right_x: 1, upper_right_y: 0, lower_left_x: 0, lower_left_y: 1, lower_right_x: 1, lower_right_y: 1 },
        crop_ratio: 'free', crop_scale: 1,
        // 图片在剪映中按 3 小时时长的素材处理
        duration: track instanceof VideoTrack ? Math.round(track.source.duration * 1e6) : 10800000000,
        height: track.source.height, width: track.source.width,
        id, local_material_id: '', material_id: id, material_name: track.source.name,
        media_path: '', path, type: track instanceof VideoTrack ? 'video' : 'photo'
      });
    }
    media.set(key, id);
    return id;
  }

  function textMaterial(track: TextTrack) {
    const id = uuid();
    // 宽度为 0 的描边层画面上看不到，不导出
    const stroke = track.effect.strokes.find(({ width }) => width > 0)?.color;
    const style: Json = {
      fill: { alpha: 1, content: { render_type: 'solid', solid: { alpha: 1, color: color(track.fill, [1, 1, 1]) }}},
      range: [0, track.content.length],
      size: jianyingTextSize(track.fontSize * track.scale / 100, player),
      bold: track.bold,
      italic: track.italic,
      underline: false,
      strokes: stroke ? [{ content: { solid: { alpha: 1, color: color(stroke, [0, 0, 0]) }}, width: 0.08 }] : []
    };
    const background = track.textBackgroundColor ? {
      background_style: 1, background_color: `#${color(track.textBackgroundColor, [0, 0, 0]).map(c => Math.round(c * 255).toString(16)
.padStart(2, '0'))
.join('')}`,
      background_alpha: (track.effect.background?.opacity ?? 100) / 100, background_round_radius: 0, background_height: 0.14, background_width: 0.14,
      background_horizontal_offset: 0, background_vertical_offset: 0
    } : {};
    materials.texts.push({
      id, content: JSON.stringify({ styles: [style], text: track.content }),
      typesetting: 0, alignment: ['left', 'center', 'right'].indexOf(track.align), letter_spacing: 0, line_spacing: 0.02, line_feed: 1, line_max_width: 0.82,
      force_apply_line_max_width: false, check_flag: 7 | (stroke ? 8 : 0) | (track.textBackgroundColor ? 16 : 0),
      type: 'text', global_alpha: 1, ...background
    });
    return id;
  }

  /** 剪映的裁剪设置在素材上，有裁剪的片段各用一份素材 */
  async function croppedMaterial(track: VideoTrack | ImageTrack) {
    const id = await mediaMaterial(track);
    const { left, top, right, bottom } = track.crop;
    if (!(left || top || right || bottom) || fullyCropped(track.crop)) return id;
    const base = materials.videos.find(material => material.id === id);
    if (!base) return id;
    const copy = uuid();
    const x0 = left / 100;
    const x1 = 1 - right / 100;
    const y0 = top / 100;
    const y1 = 1 - bottom / 100;
    materials.videos.push({
      ...base, id: copy, material_id: copy,
      crop: { upper_left_x: x0, upper_left_y: y0, upper_right_x: x1, upper_right_y: y0, lower_left_x: x0, lower_left_y: y1, lower_right_x: x1, lower_right_y: y1 }
    });
    return copy;
  }

  /** 音频淡入淡出是一份 audio_fade 素材 */
  function fade(segment: Json, track: VideoTrack | AudioTrack) {
    if (!track.fadeIn && !track.fadeOut) return segment;
    const id = uuid();
    materials.audio_fades.push({ id, fade_in_duration: Math.round(track.fadeIn * 1e6), fade_out_duration: Math.round(track.fadeOut * 1e6), fade_type: 0, type: 'audio_fade' });
    (segment.extra_material_refs as string[]).push(id);
    return segment;
  }

  /** 音量关键帧；缓动段按若干点折线近似。静音的片段不写，保持音量 0 */
  function volumeKeyframes(segment: Json, track: VideoTrack | AudioTrack) {
    if (track.silent || !track.keyframes.some(keyframe => keyframe.volume !== undefined)) return segment;
    const end = track.start + (segment.target_timerange as { duration: number }).duration * baseFps / 1e6;
    const points = [track.start, ...keyframeSamples(track, track.start, end), end];
    (segment.common_keyframes as Json[]).push(keyframeList('KFTypeVolume', points.map(frame => [us(frame - track.start), valueAt(track, frame, 'volume') / 100])));
    return segment;
  }

  /** 蒙版、不透明度、亮度/对比度/饱和度和关键帧；剪映的基础调节范围是 -1 到 1，0 为原样，和 CSS 滤镜不完全一样 */
  function visualEffects(segment: Json, track: VideoTrack | ImageTrack) {
    const refs = segment.extra_material_refs as string[];
    const masked = maskConfig(track.mask, track.source.width, track.source.height, uuid());
    if (masked) {
      materials.masks.push(masked.mask);
      materials.common_mask.push(masked.common);
      refs.push(masked.mask.id);
    }
    const lists = segment.common_keyframes as Json[];
    const { brightness, contrast, saturation, hue } = track.adjust;
    const adjust = (value: number) => Math.max(-1, Math.min(1, (value - 100) / 100));
    if (brightness !== 100) lists.push(keyframeList('KFTypeBrightness', [[0, adjust(brightness)]]));
    if (contrast !== 100) lists.push(keyframeList('KFTypeContrast', [[0, adjust(contrast)]]));
    if (saturation !== 100) lists.push(keyframeList('KFTypeSaturation', [[0, adjust(saturation)]]));
    if (hue) skipped.add('画面「色相」');
    if (track.keyframes.length && !fullyCropped(track.crop)) {
      // 裁剪或分割后片段外的关键帧换成片段首尾的插值姿态；结尾以导出的片段时长为准，素材不够长时会比 flycut 的片段短
      const end = track.start + (segment.target_timerange as { duration: number }).duration * baseFps / 1e6;
      const inside = keyframeSamples(track, track.start, end);
      const points = [track.start, ...inside, end].map(frame => {
        const pose = poseAt(track, frame);
        return { time: us(frame - track.start), ...placement(track, pose, player), alpha: pose.opacity / 100, rotation: pose.rotation };
      });
      lists.push(
        keyframeList('KFTypePositionX', points.map(point => [point.time, point.x])),
        keyframeList('KFTypePositionY', points.map(point => [point.time, point.y])),
        keyframeList('KFTypeScaleX', points.map(point => [point.time, point.scale])),
        keyframeList('KFTypeAlpha', points.map(point => [point.time, point.alpha]))
      );
      if (track.rotation || points.some(point => point.rotation)) (segment.common_keyframes as Json[]).push(keyframeList('KFTypeRotation', points.map(point => [point.time, point.rotation])));
    }
    const before = previous.get(track.id);
    const transition = jianyingTransitions[track.transition.kind];
    const target = before?.end === track.start ? segmentOf.get(before.id) : undefined;
    // 剪映的转场挂在前一个片段上；和预览一样，两个片段要首尾相接
    if (transition && target && transitionFrames(track) > 0) {
      const [transitionName, resourceId, effectId, isOverlap] = transition;
      const id = uuid();
      materials.transitions.push({
        category_id: '', category_name: '', duration: us(transitionFrames(track)), effect_id: effectId,
        id, is_overlap: isOverlap, name: transitionName, platform: 'all', resource_id: resourceId, type: 'transition'
      });
      (target.extra_material_refs as string[]).push(id);
    } else if (track.transition.kind !== 'none' && target && transitionFrames(track) > 0) {
      skipped.add(`转场「${transitionOptions.find(option => option.value === track.transition.kind)?.label ?? track.transition.kind}」`);
    }
    return segment;
  }

  /** 文字的不透明度和关键帧；剪映的文字没有蒙版、滤镜和转场，字体用剪映默认字体 */
  function textEffects(segment: Json, track: TextTrack) {
    if (track.fontFamily !== 'Arial') skipped.add(`文字字体「${fontOptions.find(option => option.value === track.fontFamily)?.label ?? track.fontFamily}」`);
    if (track.mask.shape !== 'none') skipped.add('文字「蒙版」');
    const { fill, strokes, shadows, letterSpacing, lineHeight } = track.effect;
    if (fill.type === 'linear') skipped.add('文字「渐变填充」');
    if (fill.type === 'image') skipped.add('文字「纹理填充」');
    if (strokes.filter(({ width }) => width > 0).length > 1) skipped.add('文字「多层描边」');
    if (shadows.length) skipped.add('文字「阴影/发光」');
    if (letterSpacing) skipped.add('文字「字间距」');
    if (lineHeight !== defaultLineHeight) skipped.add('文字「行距」');
    const { brightness, contrast, saturation, hue } = track.adjust;
    if (brightness !== 100 || contrast !== 100 || saturation !== 100 || hue) skipped.add('文字「滤镜」');
    if (track.transition.kind !== 'none') skipped.add('文字「转场」');
    if (track.keyframes.length) {
      const end = track.end;
      const inside = keyframeSamples(track, track.start, end);
      // 文字的缩放已算进字号，关键帧的缩放相对片段本身的缩放
      const points = [track.start, ...inside, end].map(frame => {
        const pose = poseAt(track, frame);
        return {
          time: us(frame - track.start), x: pose.centerX / (player.width / 2), y: -pose.centerY / (player.height / 2),
          scale: pose.scale / (track.scale || 1), alpha: pose.opacity / 100, rotation: pose.rotation
        };
      });
      (segment.common_keyframes as Json[]).push(
        keyframeList('KFTypePositionX', points.map(point => [point.time, point.x])),
        keyframeList('KFTypePositionY', points.map(point => [point.time, point.y])),
        keyframeList('KFTypeScaleX', points.map(point => [point.time, point.scale])),
        keyframeList('KFTypeAlpha', points.map(point => [point.time, point.alpha]))
      );
      if (track.rotation || points.some(point => point.rotation)) (segment.common_keyframes as Json[]).push(keyframeList('KFTypeRotation', points.map(point => [point.time, point.rotation])));
    }
    return segment;
  }

  // flycut 越靠前的轨道层级越高，剪映则是越靠后的轨道越在上层
  for (const line of lines.filter(({ list }) => list.length).reverse()) {
    const renderIndex = tracks.length;
    const segments: Json[] = [];
    let type = 'video';
    for (const track of [...line.list].sort((a, b) => a.start - b.start)) {
      const speedId = uuid();
      const curve = track instanceof VideoTrack ? track.speedCurve : undefined;
      // 剪映曲线变速的 y 是相对平均速度的倍数
      const mean = curve ? curveMean(curve) : 1;
      const curveSpeed = curve ? { id: uuid(), name: '自定义', speed_points: curve.map(({ x, y }) => ({ x: round(x), y: round(y / mean) })) } : null;
      materials.speeds.push({ curve_speed: curveSpeed, id: speedId, mode: curve ? 1 : 0, speed: speedOf(track), type: 'speed' });
      if (track instanceof VideoTrack && track.reversed) skipped.add('画面「倒放」');
      if ((track instanceof VideoTrack || track instanceof AudioTrack) && track.denoise) skipped.add('声音「降噪」');
      if (track instanceof TextTrack) {
        type = 'text';
        segments.push(textEffects(animate({
          ...baseSegment(textMaterial(track), track, speedId, renderIndex), source_timerange: null,
          clip: { ...clip(track, 1, player), alpha: round(track.opacity / 100) }, uniform_scale: { on: true, value: 1 }
        }, track), track));
      } else if (track instanceof AudioTrack) {
        type = 'audio';
        segments.push(volumeKeyframes(fade({
          // eslint-disable-next-line no-await-in-loop -- 素材按顺序写入 zip
          ...baseSegment(await mediaMaterial(track), track, speedId, renderIndex),
          ...timing(track, track.offsetL, track.source.duration),
          volume: track.silent ? 0 : track.volume / 100, clip: null, hdr_settings: null
        }, track), track));
      } else if (track instanceof VideoTrack || track instanceof ImageTrack) {
        const { x, y, scale } = placement(track, track, player);
        const segment = animate({
          // eslint-disable-next-line no-await-in-loop -- 素材按顺序写入 zip
          ...baseSegment(await croppedMaterial(track), track, speedId, renderIndex),
          ...(track instanceof VideoTrack ? timing(track, track.offsetL, track.source.duration) : timing(track, 0)),
          volume: track instanceof VideoTrack && !track.silent ? track.volume / 100 : 0,
          clip: { ...clip(track, scale, player), alpha: fullyCropped(track.crop) ? 0 : round(track.opacity / 100), transform: { x: round(x), y: round(y) }},
          uniform_scale: { on: true, value: 1 },
          hdr_settings: { intensity: 1, mode: 1, nits: 1000 }
        }, track);
        visualEffects(track instanceof VideoTrack ? volumeKeyframes(fade(segment, track), track) : segment, track);
        // 剪映的画布背景挂在每个画面片段上，颜色格式为 #RRGGBBAA
        const canvasId = uuid();
        materials.canvases.push({
          id: canvasId, type: `canvas_${canvasBackground.kind}`, color: canvasBackground.kind === 'color' ? `${canvasBackground.color.toUpperCase()}FF` : '',
          blur: canvasBackground.kind === 'blur' ? 0.375 : 0, album_image: '', image: canvasImage, image_id: '',
          image_name: canvasBackground.kind === 'image' ? canvasBackground.image.name : '', source_platform: 0, team_id: ''
        });
        (segment.extra_material_refs as string[]).push(canvasId);
        segmentOf.set(track.id, segment);
        segments.push(segment);
      }
    }
    if (line.visible === false && type !== 'audio') segments.forEach(segment => { segment.visible = false; });
    if (line.muted) {
      segments.forEach(segment => {
        segment.volume = 0;
        segment.common_keyframes = (segment.common_keyframes as Json[]).filter(list => list.property_type !== 'KFTypeVolume');
      });
    }
    tracks.push({ attribute: 0, flag: 0, id: uuid(), is_default_name: true, name: '', segments, type });
  }

  const duration = Math.max(0, ...tracks.flatMap(track => (track.segments as { target_timerange: { start: number, duration: number }}[])
    .map(({ target_timerange: range }) => range.start + range.duration)));
  const content = structuredClone(contentTemplate) as Json & { materials: Json };
  Object.assign(content, {
    id: uuid(), name, fps: baseFps, duration,
    canvas_config: { width: canvas.width, height: canvas.height, ratio: 'original' },
    materials: { ...content.materials, ...materials },
    tracks
  });
  const now = Math.floor(Date.now() / 1000);
  const meta = {
    ...structuredClone(metaTemplate),
    draft_id: uuid(), draft_name: folder,
    draft_fold_path: root ? `${root}/${folder}` : '',
    draft_root_path: root ?? '',
    tm_duration: duration,
    tm_draft_create: now,
    tm_draft_modified: now
  };
  files[`${folder}/draft_content.json`] = strToU8(JSON.stringify(content));
  files[`${folder}/draft_meta_info.json`] = strToU8(JSON.stringify(meta));
  return { blob: new Blob([zipSync(files)], { type: 'application/zip' }), skipped: [...skipped], animated };
}
