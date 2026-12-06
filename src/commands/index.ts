import { curveNameOf, effectiveSpeed, isSpeedCurve, speedCurves, type SpeedCurveName, type SpeedPoint } from '@/render/speed';
import { hiddenClips, mutedClips, previousClips, type Adjust, type Crop, type Mask, type TextAlign, type Transition, type Track as SceneTrack } from '@/render/scene';
import { toRaw } from 'vue';
import { activeAnimations, isPreset, type AnimationKind } from '@/render/animation';
import { keyframeFrame, timelineFrame, type Keyed, type Keyframe, type KeyframeEase } from '@/render/keyframes';
import { renderProgress, showLoading } from '@/lib/feedback';
import tools from './tools.json';
import { baseFps } from '@/data/trackConfig';
import { TextTrack } from '@/class/TextTrack';
import { VideoTrack } from '@/class/VideoTrack';
import type { Track } from '@/class/Track';
import { usePlayerState } from '@/stores/playerState';
import { useMarkerState, type TimelineMarker } from '@/stores/markerState';
import { projectStore, type ProjectMeta } from '@/storage/projects';
import { buildCurrentJianyingDraft, jianyingRootKey } from '@/utils/jianyingExport';
import { backgroundImageOf, canvasRatios, isCanvasBackground, isCanvasRatio, outputSize, type CanvasBackground } from '@/data/canvas';
import { useProjectState } from '@/stores/projectState';
import { useResourceState } from '@/stores/resourceStore';
import { useTrackState } from '@/stores/trackState';
import { importMedia, insertAsset } from '@/utils/importMedia';
import { exportFile, isExportSupported, renderFrameImage, renderTimeline } from '@/utils/renderTimeline';
import { frameFile, gifOptions, isExportFormat, type ExportFormat, type FrameFormat } from '@/utils/exportFormats';
import { saveRenderedVideo } from '@/utils/videoExport';
import { addSubtitles, textSegments, transcribeTimeline } from '@/subtitles';
import { formatSrt, parseSrt } from '@/subtitles/srt';
import { t } from '@/lib/i18n';
import { isShape, isSticker, shapes, stickers } from '@/data/stickers';
import { insertSticker } from '@/utils/insertSticker';
import { canDetectBeats, detectClipBeats } from '@/utils/clipBeats';

/**
 * 编辑命令层：界面之外的调用方（本地 MCP 服务、WebMCP）都通过这里修改工程。
 * 命令只调用 store 已有的方法或修改片段属性，撤销/重做和自动保存照常生效。
 */

interface JsonSchema {
  type?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: JsonSchema;
  minItems?: number;
  minLength?: number;
  minimum?: number;
  exclusiveMinimum?: number;
  maximum?: number;
  enum?: string[];
  pattern?: string;
  description?: string;
}

export interface CommandTool {
  name: string;
  description: string;
  inputSchema: JsonSchema;
}

export const commandTools = tools as CommandTool[];

type Args = Record<string, unknown>;

let markReady: () => void;
const ready = new Promise<void>(resolve => {
  markReady = resolve;
});

/** 工程恢复完成后才执行命令，避免被恢复的草稿覆盖 */
export function markEditorReady() {
  markReady();
}

function check(schema: JsonSchema, value: unknown, at: string): string | null {
  if (schema.type === 'object') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return `${at} must be an object`;
    const record = value as Args;
    const missing = schema.required?.find(key => record[key] === undefined);
    if (missing) return `${at}.${missing} is required`;
    for (const [key, item] of Object.entries(record)) {
      const child = schema.properties?.[key];
      if (!child) {
        if (schema.additionalProperties === false) return `${at}.${key} is not allowed`;
      } else if (item !== undefined) {
        const error = check(child, item, `${at}.${key}`);
        if (error) return error;
      }
    }
    return null;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) return `${at} must be an array`;
    if (value.length < (schema.minItems ?? 0)) return `${at} needs at least ${schema.minItems} items`;
    const errors = schema.items ? value.map((item, index) => check(schema.items as JsonSchema, item, `${at}[${index}]`)) : [];
    return errors.find(Boolean) ?? null;
  }
  if (schema.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return `${at} must be a number`;
    if (schema.minimum !== undefined && value < schema.minimum) return `${at} must be >= ${schema.minimum}`;
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) return `${at} must be > ${schema.exclusiveMinimum}`;
    if (schema.maximum !== undefined && value > schema.maximum) return `${at} must be <= ${schema.maximum}`;
    return null;
  }
  if (schema.type === 'string') {
    if (typeof value !== 'string') return `${at} must be a string`;
    if (schema.enum && !schema.enum.includes(value)) return `${at} must be one of ${schema.enum.map(item => JSON.stringify(item)).join(', ')}`;
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) return `${at} must match ${schema.pattern}`;
    return value.length < (schema.minLength ?? 0) ? `${at} must not be empty` : null;
  }
  if (schema.type === 'boolean' && typeof value !== 'boolean') return `${at} must be a boolean`;
  return null;
}

const seconds = (frames: number) => Math.round(frames / baseFps * 1000) / 1000;
const frames = (time: number) => Math.round(time * baseFps);

const describeBackground = (background: CanvasBackground) => (background.kind === 'image'
  ? { kind: 'image', assetId: background.image.id, name: background.image.name }
  : { ...background });

async function canvasBackgroundOf(value: unknown): Promise<CanvasBackground> {
  const { kind, assetId } = (value ?? {}) as Record<string, unknown>;
  if (kind === 'image') {
    const resources = useResourceState();
    await resources.load();
    const asset = resources.assets.find(({ id }) => id === assetId);
    if (asset?.kind !== 'image') throw new Error(`No image asset ${String(assetId)}; call list_assets or import_asset first`);
    return { kind: 'image', image: backgroundImageOf(asset) };
  }
  if (kind !== 'image' && isCanvasBackground(value)) return kind === 'blur' ? { kind: 'blur' } : { kind: 'color', color: (value as { color: string }).color };
  throw new Error('background must be { kind: "blur" }, { kind: "color", color: "#rrggbb" } or { kind: "image", assetId }');
}

const describeMarker = ({ id, frame, label }: TimelineMarker) => ({ id, time: seconds(frame), ...(label ? { label } : {}) });

function markerById(markerId: unknown) {
  const marker = useMarkerState().list.find(({ id }) => id === markerId);
  if (!marker) throw new Error(`No marker with id ${String(markerId)}`);
  return marker;
}

function describeClip(track: Track, line: number) {
  const clip: Record<string, unknown> = {
    id: track.id, type: track.type, line, name: track.name, start: seconds(track.start), end: seconds(track.end)
  };
  if ('source' in track && 'id' in track.source) clip.assetId = track.source.id;
  if (track.type === 'video' || track.type === 'audio') {
    Object.assign(clip, { trimStart: seconds(track.offsetL), trimEnd: seconds(track.offsetR), muted: Boolean(track.silent), denoise: track.denoise, volume: track.volume, fadeIn: track.fadeIn, fadeOut: track.fadeOut, speed: track.speed });
    if (track instanceof VideoTrack) Object.assign(clip, { speedCurve: curveNameOf(track.speedCurve) === 'custom' ? track.speedCurve : curveNameOf(track.speedCurve), reversed: track.reversed });
  }
  if (track.type !== 'audio') {
    Object.assign(clip, { x: track.centerX, y: track.centerY, scale: track.scale, rotation: track.rotation, flipX: track.flipX, flipY: track.flipY });
    if (track.type !== 'text') clip.crop = { ...track.crop };
    Object.assign(clip, { adjust: { ...track.adjust }, transition: { ...track.transition }, mask: { ...track.mask }, opacity: track.opacity });
    const animations = activeAnimations(track.animations);
    if (animations) clip.animations = animations;
  }
  if (track.keyframes.length) {
    const audible = track.type === 'video' || track.type === 'audio';
    clip.keyframes = track.keyframes.map((keyframe: Keyframe) => ({
      // 不按整帧取整：变速、裁剪后关键帧可能落在两帧之间或片段开头之前，原样传回不会丢失
      time: Math.round((timelineFrame(track, keyframe.frame) - track.start) / baseFps * 1e6) / 1e6,
      ...(track.type !== 'audio' ? { x: keyframe.centerX ?? track.centerX, y: keyframe.centerY ?? track.centerY, scale: keyframe.scale ?? track.scale, opacity: keyframe.opacity ?? track.opacity, rotation: keyframe.rotation ?? 0 } : {}),
      ...(audible ? { volume: keyframe.volume ?? track.volume } : {}),
      ...(keyframe.ease ? { ease: keyframe.ease } : {})
    }));
  }
  if (track instanceof TextTrack) {
    Object.assign(clip, { content: track.content, fontSize: track.fontSize, fill: track.fill, stroke: track.stroke ?? null, bold: track.bold, italic: track.italic, align: track.align });
  }
  return clip;
}

function findClip(id: unknown) {
  const { trackList } = useTrackState();
  for (let line = 0; line < trackList.length; line++) {
    const index = trackList[line].list.findIndex(track => track.id === id);
    if (index !== -1) return { track: trackList[line].list[index], line, index };
  }
  throw new Error(`Clip ${String(id)} not found`);
}

/** 要修改的片段：锁定轨道上的片段不能改 */
/** 曲线变速参数：预设名、none 或 [{ x, y }] 点列；返回 null 表示取消曲线 */
function curveArg(value: unknown): SpeedPoint[] | null {
  if (value === 'none') return null;
  if (typeof value === 'string' && value in speedCurves) return speedCurves[value as SpeedCurveName].map(point => ({ ...point }));
  if (isSpeedCurve(value)) return value.map(({ x, y }) => ({ x, y }));
  throw new Error(`speedCurve must be none, one of ${Object.keys(speedCurves).join(', ')}, or points [{ x, y }] from x 0 to 1`);
}

function editableClip(id: unknown) {
  const found = findClip(id);
  if (useTrackState().trackList[found.line].locked) throw new Error(`Clip ${String(id)} is on a locked track`);
  return found;
}

function describeById(id: string) {
  const { track, line } = findClip(id);
  return describeClip(track, line);
}

/** 移动片段后检查同一轨道不重叠，并按开始时间排序 */
function placeOnLine(track: Track, line: number) {
  const { trackList } = useTrackState();
  const { list } = trackList[line];
  const overlap = list.find(other => other !== track && other.start < track.end && track.start < other.end);
  if (overlap) throw new Error(`Clip would overlap clip ${overlap.id} on the same track`);
  list.sort((a, b) => a.start - b.start);
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60e3);
}

const describeProject = ({ id, name, createdAt, updatedAt }: ProjectMeta) => ({
  id, name, createdAt: new Date(createdAt).toISOString(), updatedAt: new Date(updatedAt).toISOString()
});

// 切换工程会刷新页面，刷新前不再执行命令
let switchingProject = false;
async function switchProject(open: () => Promise<ProjectMeta>) {
  switchingProject = true;
  try {
    return { project: describeProject(await open()), reloading: true };
  } catch (error) {
    switchingProject = false;
    throw error;
  }
}

function base64ToBlob(data: string, type: string) {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

/* eslint-disable camelcase -- 命令名与 MCP 工具名一致 */
const handlers: Record<string, (args: Args) => unknown> = {
  get_timeline() {
    const timeline = useTrackState();
    const player = usePlayerState();
    return {
      project: useProjectState().current?.name ?? null,
      fps: baseFps,
      canvas: { width: player.playerWidth, height: player.playerHeight, ratio: player.canvasRatio, background: describeBackground(player.canvasBackground) },
      duration: seconds(timeline.frameCount),
      playhead: seconds(player.playStartFrame),
      clips: timeline.trackList.flatMap(({ list }, line) => list.map(track => describeClip(track, line))),
      markers: useMarkerState().markers.map(describeMarker)
    };
  },
  async set_canvas({ ratio, background }) {
    const player = usePlayerState();
    if (ratio !== undefined && !isCanvasRatio(ratio)) throw new Error(`ratio must be one of ${Object.keys(canvasRatios).join(', ')}`);
    const next = background === undefined ? undefined : await canvasBackgroundOf(background);
    if (ratio !== undefined) player.setCanvasRatio(ratio);
    if (next) player.canvasBackground = next;
    return { width: player.playerWidth, height: player.playerHeight, ratio: player.canvasRatio, background: describeBackground(player.canvasBackground) };
  },
  add_marker({ time, label }) {
    return describeMarker(useMarkerState().add(frames(time as number), label as string | undefined));
  },
  update_marker({ markerId, time, label }) {
    const marker = markerById(markerId);
    return describeMarker(useMarkerState().update(marker.id, { frame: time === undefined ? undefined : frames(time as number), label: label as string | undefined }) as TimelineMarker);
  },
  remove_marker({ markerId }) {
    useMarkerState().remove(markerById(markerId).id);
    return { removed: markerId };
  },
  list_assets() {
    return useResourceState().assets.map(({ id, kind, name, format, duration, width, height, size }) => ({
      id, kind, name, format, duration, width, height, size
    }));
  },
  async import_asset({ url, data, name, mimeType }) {
    let blob: Blob;
    if (typeof url === 'string') {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
      blob = await response.blob();
    } else if (typeof data === 'string') blob = base64ToBlob(data, String(mimeType ?? ''));
    else throw new Error('Either url or data is required');
    const fileName = typeof name === 'string' && name ? name : (typeof url === 'string' && new URL(url, location.href).pathname.split('/').pop()) || 'media';
    const file = new File([blob], fileName, { type: typeof mimeType === 'string' && mimeType ? mimeType : blob.type });
    const [record] = await importMedia([file]);
    if (!record) throw new Error('Unsupported or unreadable media file');
    return record;
  },
  async add_clip({ assetId, start }) {
    const record = useResourceState().assets.find(({ id }) => id === assetId);
    if (!record) throw new Error(`Asset ${String(assetId)} not found, call list_assets first`);
    const track = await insertAsset(record, typeof start === 'number' ? frames(start) : undefined);
    return describeById(track.id);
  },
  async add_sticker({ name, color, outline, start, duration, x, y }) {
    const key = String(name);
    if (!isShape(key) && !isSticker(key)) {
      throw new Error(`Unknown sticker or shape ${key}; stickers: ${stickers.map(item => item.name).join(', ')}; shapes: ${shapes.map(item => item.name).join(', ')}`);
    }
    if (color !== undefined && (typeof color !== 'string' || !CSS.supports('color', color))) throw new Error('color must be a CSS colour');
    // 时长和位置在加入时间轴前设置，按最终时长选轨道，一次撤销即可移除
    const track = await insertSticker(key, { color: typeof color === 'string' ? color : '#FFFFFF', outline: outline === true }, typeof start === 'number' ? frames(start) : undefined, sticker => {
      if (typeof duration === 'number') {
        sticker.frameCount = Math.max(1, frames(duration));
        sticker.end = sticker.start + sticker.frameCount;
      }
      if (typeof x === 'number') sticker.centerX = x;
      if (typeof y === 'number') sticker.centerY = y;
    });
    return describeById(track.id);
  },
  add_text({ content, start, duration, fontSize, fill, stroke, x, y }) {
    const track = new TextTrack({
      content: String(content),
      fontSize: typeof fontSize === 'number' ? fontSize : 24,
      fontFamily: 'Arial',
      name: '文本',
      fill: typeof fill === 'string' ? fill : '#FFFFFF',
      stroke: typeof stroke === 'string' ? stroke : undefined
    }, typeof start === 'number' ? frames(start) : usePlayerState().playStartFrame);
    if (typeof duration === 'number') {
      track.frameCount = Math.max(1, frames(duration));
      track.end = track.start + track.frameCount;
    }
    if (typeof x === 'number') track.centerX = x;
    if (typeof y === 'number') track.centerY = y;
    useTrackState().addTrack(track);
    return describeById(track.id);
  },
  update_clip({ clipId, start, duration, x, y, scale, rotation, flipX, flipY, opacity, keyframes, crop, adjust, transition, mask, muted, denoise, volume, fadeIn, fadeOut, speed, speedCurve, reversed, content, fontSize, fill, stroke, bold, italic, align }) {
    const { track, line } = editableClip(clipId);
    // 先提交上一步的修改，每个命令单独一条撤销记录
    useTrackState().flushHistory();
    const isText = track instanceof TextTrack;
    if ((content ?? fontSize ?? fill ?? stroke ?? bold ?? italic ?? align) !== undefined && !isText) throw new Error('content, fontSize, fill, stroke, bold, italic and align apply to text clips');
    if ((muted ?? denoise ?? volume ?? fadeIn ?? fadeOut ?? speed) !== undefined && track.type !== 'video' && track.type !== 'audio') throw new Error('muted, denoise, volume, fadeIn, fadeOut and speed apply to video and audio clips');
    if ((speedCurve ?? reversed) !== undefined && !(track instanceof VideoTrack)) throw new Error('speedCurve and reversed apply to video clips');
    const curve = speedCurve === undefined ? undefined : curveArg(speedCurve);
    if (duration !== undefined && track.type !== 'text' && track.type !== 'image') throw new Error('duration applies to text and image clips; use trim_clip for video and audio');
    if ((x ?? y ?? scale ?? rotation ?? flipX ?? flipY) !== undefined && track.type === 'audio') throw new Error('Audio clips have no position');
    if (crop !== undefined && track.type !== 'video' && track.type !== 'image') throw new Error('crop applies to video and image clips');
    if ((adjust ?? transition ?? mask ?? opacity) !== undefined && track.type === 'audio') {
      throw new Error('adjust, transition, mask and opacity apply to video, image and text clips');
    }
    type KeyframeArgs = { time: number, x?: number, y?: number, scale?: number, opacity?: number, rotation?: number, volume?: number, ease?: KeyframeEase | 'linear' };
    const keyframeArgs = Array.isArray(keyframes) ? keyframes as KeyframeArgs[] : undefined;
    const audible = track.type === 'video' || track.type === 'audio';
    if (track.type === 'audio' && keyframeArgs?.some(keyframe => (keyframe.x ?? keyframe.y ?? keyframe.scale ?? keyframe.opacity ?? keyframe.rotation) !== undefined)) {
      throw new Error('Audio keyframes only take time, volume and ease');
    }
    if (!audible && keyframeArgs?.some(keyframe => keyframe.volume !== undefined)) throw new Error('Keyframe volume applies to video and audio clips');
    const previous = { start: track.start, end: track.end, frameCount: track.frameCount, ...('speed' in track ? { speed: track.speed } : {}), ...(track instanceof VideoTrack ? { speedCurve: track.speedCurve } : {}) };
    if (typeof start === 'number') {
      const length = track.end - track.start;
      track.start = frames(start);
      track.end = track.start + length;
    }
    if (typeof speed === 'number' && (track.type === 'video' || track.type === 'audio')) {
      track.speed = speed;
      track.end = track.start + Math.max(1, Math.round((track.frameCount - track.offsetL - track.offsetR) / effectiveSpeed(track)));
    }
    if (curve !== undefined && track instanceof VideoTrack) {
      track.speedCurve = curve ?? undefined;
      track.end = track.start + Math.max(1, Math.round((track.frameCount - track.offsetL - track.offsetR) / effectiveSpeed(track)));
    }
    if (typeof reversed === 'boolean' && track instanceof VideoTrack) track.reversed = reversed;
    if (typeof duration === 'number') {
      track.frameCount = Math.max(1, frames(duration));
      track.end = track.start + track.frameCount;
    }
    try {
      placeOnLine(track, line);
    } catch (error) {
      Object.assign(track, previous);
      throw error;
    }
    if (track.type !== 'audio') {
      if (typeof x === 'number') track.centerX = x;
      if (typeof y === 'number') track.centerY = y;
      if (typeof scale === 'number') track.scale = scale;
      if (typeof rotation === 'number') track.rotation = rotation;
      if (typeof flipX === 'boolean') track.flipX = flipX;
      if (typeof flipY === 'boolean') track.flipY = flipY;
    }
    if ((track.type === 'video' || track.type === 'image') && crop && typeof crop === 'object') {
      track.crop = { ...track.crop, ...crop as Partial<Crop> };
    }
    if (track.type !== 'audio' && adjust && typeof adjust === 'object') {
      track.adjust = { ...track.adjust, ...adjust as Partial<Adjust> };
    }
    if (track.type !== 'audio' && transition && typeof transition === 'object') {
      track.transition = { ...track.transition, ...transition as Partial<Transition> };
    }
    if (track.type !== 'audio' && mask && typeof mask === 'object') {
      track.mask = { ...track.mask, ...mask as Partial<Mask> };
    }
    if (track.type !== 'audio' && typeof opacity === 'number') track.opacity = opacity;
    if (keyframeArgs) {
      // 只给画面设关键帧时不记录音量，之后改片段音量仍然生效
      const volumeKeyed = audible && (track.type === 'audio' || keyframeArgs.some(keyframe => keyframe.volume !== undefined));
      track.keyframes = keyframeArgs
        .map((keyframe): Keyframe => ({
          // 和工程保存一样精确到 0.01 帧，重复的只留一个，重新打开后不会变
          frame: Math.round(keyframeFrame(track as Keyed, track.start + keyframe.time * baseFps) * 100) / 100,
          ...(track.type !== 'audio' ? {
            centerX: keyframe.x ?? track.centerX,
            centerY: keyframe.y ?? track.centerY,
            scale: keyframe.scale ?? track.scale,
            opacity: keyframe.opacity ?? track.opacity,
            rotation: keyframe.rotation ?? track.rotation
          } : {}),
          ...(volumeKeyed ? { volume: keyframe.volume ?? (typeof volume === 'number' ? volume : track.volume) } : {}),
          ...(keyframe.ease && keyframe.ease !== 'linear' ? { ease: keyframe.ease } : {})
        }))
        .sort((a, b) => a.frame - b.frame)
        .filter((keyframe, index, list) => !index || keyframe.frame !== list[index - 1].frame);
    }
    if (track.type === 'video' || track.type === 'audio') {
      if (typeof muted === 'boolean') track.silent = muted;
      if (typeof denoise === 'boolean') track.denoise = denoise;
      if (typeof volume === 'number') track.volume = volume;
      if (typeof fadeIn === 'number') track.fadeIn = fadeIn;
      if (typeof fadeOut === 'number') track.fadeOut = fadeOut;
    }
    if (isText) {
      if (typeof content === 'string') track.content = content;
      if (typeof fontSize === 'number') track.fontSize = fontSize;
      if (typeof fill === 'string') track.fill = fill;
      if (typeof stroke === 'string') track.stroke = stroke;
      if (typeof bold === 'boolean') track.bold = bold;
      if (typeof italic === 'boolean') track.italic = italic;
      if (typeof align === 'string') track.align = align as TextAlign;
    }
    return describeById(track.id);
  },
  set_animation({ clipId, kind, preset, duration, ease }) {
    const { track } = editableClip(clipId);
    if (track.type === 'audio') throw new Error('Audio clips have no animations');
    const type = kind as AnimationKind;
    if (!isPreset(type, preset)) throw new Error(`${String(preset)} is not a ${type} animation preset`);
    if (preset === 'typewriter' && track.type !== 'text') throw new Error('typewriter applies to text clips');
    useTrackState().flushHistory();
    const spec = track.animations[type];
    spec.preset = preset as string;
    if (typeof duration === 'number') spec.duration = duration;
    if (typeof ease === 'string') spec.ease = ease;
    return describeById(track.id);
  },
  trim_clip({ clipId, trimStart, trimEnd }) {
    const { track } = editableClip(clipId);
    if (track.type !== 'video' && track.type !== 'audio') throw new Error('Only video and audio clips can be trimmed');
    const left = typeof trimStart === 'number' ? frames(trimStart) : track.offsetL;
    const right = typeof trimEnd === 'number' ? frames(trimEnd) : track.offsetR;
    if (left + right >= track.frameCount) throw new Error(`Trim leaves nothing of the ${seconds(track.frameCount)}s source`);
    useTrackState().flushHistory();
    const previous = { offsetL: track.offsetL, offsetR: track.offsetR, end: track.end };
    Object.assign(track, { offsetL: left, offsetR: right, end: track.start + Math.max(1, Math.round((track.frameCount - left - right) / effectiveSpeed(track))) });
    try {
      placeOnLine(track, findClip(clipId).line);
    } catch (error) {
      Object.assign(track, previous);
      throw error;
    }
    return describeById(track.id);
  },
  split_clip({ clipId, time }) {
    const timeline = useTrackState();
    const { track } = editableClip(clipId);
    const frame = frames(Number(time));
    if (frame <= track.start || frame >= track.end) throw new Error('time must be inside the clip');
    timeline.selectTrackById(track.id);
    const before = new Set(timeline.trackList.flatMap(({ list }) => list.map(({ id }) => id)));
    timeline.splitSelected(frame);
    const tail = timeline.trackList.flatMap(({ list }) => list).find(({ id }) => !before.has(id));
    if (!tail) throw new Error('Split failed');
    return [describeById(track.id), describeById(tail.id)];
  },
  async detect_beats({ clipId }) {
    const { track } = findClip(clipId);
    if (!canDetectBeats(track)) throw new Error('detect_beats applies to audio clips and non-reversed video clips');
    const beats = await detectClipBeats(track);
    return { beats: beats.map(seconds), markers: useMarkerState().markers.map(describeMarker) };
  },
  freeze_frame({ clipId, time, duration = 3 }) {
    const timeline = useTrackState();
    const { track } = editableClip(clipId);
    if (!(track instanceof VideoTrack)) throw new Error('freeze_frame applies to video clips');
    const frame = frames(Number(time));
    if (frame < track.start || frame >= track.end) throw new Error('time must be inside the clip');
    timeline.selectTrackById(track.id);
    const freeze = timeline.freezeFrame(frame, Math.max(1, frames(Number(duration))));
    if (!freeze) throw new Error('Freeze frame failed');
    return describeById(freeze.id);
  },
  delete_clips({ clipIds }) {
    const ids = clipIds as string[];
    ids.forEach(id => editableClip(id));
    useTrackState().removeTracks(ids);
    return { deleted: ids };
  },
  move_clip({ clipId, line, newLine, start }) {
    const { trackList, flushHistory } = useTrackState();
    const { track, line: from } = editableClip(clipId);
    if ((line === undefined) === !newLine) throw new Error('Pass either line or newLine: true');
    const source = trackList[from];
    let target = newLine ? undefined : trackList[line as number];
    if (!newLine) {
      if (!Number.isInteger(line) || !target) throw new Error(`line must be a track index from 0 to ${trackList.length - 1}`);
      if (target.type !== track.type) throw new Error(`Track ${line} holds ${target.type} clips, not ${track.type}`);
      if (target.locked) throw new Error(`Track ${line} is locked`);
    }
    const nextStart = typeof start === 'number' ? frames(start) : track.start;
    const nextEnd = nextStart + track.end - track.start;
    const overlap = target?.list.find(other => other !== track && other.start < nextEnd && nextStart < other.end);
    if (overlap) throw new Error(`Clip would overlap clip ${overlap.id} on track ${line}`);
    flushHistory();
    if (!target) {
      const at = track.type === 'audio' ? from + 1 : from;
      // 新轨道放在原轨道上面（音频放在下面），画面层次与原来相邻
      trackList.splice(at, 0, { type: track.type, list: [] });
      // 取回响应式代理，后面的 push 才会被撤销记录看到
      target = trackList[at];
    }
    Object.assign(track, { start: nextStart, end: nextEnd });
    if (target !== source) {
      source.list.splice(source.list.indexOf(track), 1);
      target.list.push(track);
      if (!source.list.length && !source.main) trackList.splice(trackList.indexOf(source), 1);
    }
    target.list.sort((a, b) => a.start - b.start);
    return describeById(track.id);
  },
  copy_clips({ clipIds, start }) {
    const timeline = useTrackState();
    const found = (clipIds as string[]).map(id => findClip(id)).sort((a, b) => a.line - b.line || a.track.start - b.track.start);
    const at = typeof start === 'number' ? frames(start) : Math.max(...found.map(({ track }) => track.end));
    timeline.insertCopies(found.map(({ track }) => track), found.map(({ line }) => line), at);
    return timeline.selectedTracks.map(({ id }) => describeById(id));
  },
  set_playhead({ time }) {
    const timeline = useTrackState();
    const player = usePlayerState();
    player.playStartFrame = Math.min(frames(Number(time)), timeline.frameCount);
    return { playhead: seconds(player.playStartFrame) };
  },
  async list_projects() {
    const project = useProjectState();
    await project.refresh();
    return { currentId: project.current?.id ?? null, projects: project.projects.map(describeProject) };
  },
  async save_project({ name }) {
    const project = useProjectState();
    if (typeof name === 'string') await project.rename(name);
    await project.save();
    if (!project.current) throw new Error('No project is open');
    return describeProject(project.current);
  },
  create_project({ name }) {
    return switchProject(() => useProjectState().create(typeof name === 'string' ? name : undefined, { deferReload: true }));
  },
  open_project({ projectId }) {
    return switchProject(async() => {
      const meta = await projectStore.meta(String(projectId));
      if (!meta) throw new Error(`No project with id ${String(projectId)}`);
      await useProjectState().switchTo(meta.id, { deferReload: true });
      return meta;
    });
  },
  async export_jianying({ draftRoot }) {
    if (!useTrackState().frameCount) throw new Error('The timeline is empty');
    const root = typeof draftRoot === 'string' ? draftRoot.trim() : localStorage.getItem(jianyingRootKey) ?? '';
    const { blob, skipped, fileName } = await buildCurrentJianyingDraft(root);
    downloadBlob(blob, fileName);
    return { fileName, size: blob.size, draftRoot: root, skipped };
  },
  undo() {
    useTrackState().undo();
    return handlers.get_timeline({});
  },
  redo() {
    useTrackState().redo();
    return handlers.get_timeline({});
  },
  async generate_subtitles({ language, model }) {
    const segments = await transcribeTimeline({
      language: typeof language === 'string' && language ? language : undefined,
      model: typeof model === 'string' && model ? model : undefined
    });
    return addSubtitles(segments).map(track => describeById(track.id));
  },
  import_srt({ content }) {
    const segments = parseSrt(String(content));
    if (!segments.length) throw new Error('No valid SRT cues found');
    return addSubtitles(segments).map(track => describeById(track.id));
  },
  export_srt() {
    return { srt: formatSrt(textSegments()) };
  },
  async export_video({ fileName, format: requested }) {
    const timeline = useTrackState();
    const player = usePlayerState();
    if (!timeline.frameCount) throw new Error('The timeline is empty');
    const format: ExportFormat = isExportFormat(requested) ? requested : 'mp4';
    const playerSize = { width: player.playerWidth, height: player.playerHeight };
    if (!await isExportSupported(playerSize, undefined, format)) throw new Error(format === 'mp4' ? 'This browser cannot encode H.264 with AAC or Opus MP4' : `This browser cannot export ${format}`);
    const { extension, mimeType } = await exportFile(format);
    const tracks = toRaw(timeline.trackList).flatMap(({ list }) => list.map(track => toRaw(track) as Track));
    const lines = toRaw(timeline.trackList) as unknown as { list: SceneTrack[] }[];
    const name = typeof fileName === 'string' && fileName ? fileName : `${useProjectState().current?.name ?? 'flycut'}.${extension}`;
    const chunks: Blob[] = [];
    let size = 0;
    // 与界面导出一样遮住编辑器，合成期间片段不能被修改
    const loading = showLoading(t('正在合成视频'));
    // 没有用户手势时无法弹出保存对话框，合成后直接下载
    try {
      await saveRenderedVideo(target => renderTimeline(tracks, playerSize, target, { onProgress: renderProgress(loading), previous: previousClips(lines), hidden: hiddenClips(lines), muted: mutedClips(lines), background: toRaw(player.canvasBackground), format }), async() => new WritableStream<Uint8Array>({
        write(chunk) {
          chunks.push(new Blob([chunk]));
          size += chunk.byteLength;
        }
      }));
    } finally {
      loading.close();
    }
    const outputName = name.toLowerCase().endsWith(`.${extension}`) ? name : `${name}.${extension}`;
    downloadBlob(new Blob(chunks, { type: mimeType }), outputName);
    const duration = seconds(timeline.frameCount);
    return { fileName: outputName, format, size, duration: format === 'gif' ? Math.min(duration, gifOptions.maxSeconds) : duration };
  },
  async export_frame({ time, format: requested, fileName }) {
    const timeline = useTrackState();
    const player = usePlayerState();
    if (!timeline.frameCount) throw new Error('The timeline is empty');
    const format: FrameFormat = requested === 'jpeg' ? 'jpeg' : 'png';
    // 播放结束后播放头停在时间轴末尾，预览仍显示最后一帧，默认导出同一画面
    const frame = typeof time === 'number' ? Math.round(time * baseFps) : Math.min(player.playStartFrame, timeline.frameCount - 1);
    if (frame < 0 || frame >= timeline.frameCount) throw new Error(`time must be between 0 and ${seconds(timeline.frameCount)}`);
    const lines = toRaw(timeline.trackList) as unknown as { list: SceneTrack[] }[];
    const tracks = toRaw(timeline.trackList).flatMap(({ list }) => list.map(track => toRaw(track) as Track));
    const playerSize = { width: player.playerWidth, height: player.playerHeight };
    const image = await renderFrameImage(tracks, playerSize, frame, format, { previous: previousClips(lines), hidden: hiddenClips(lines), background: toRaw(player.canvasBackground) });
    const { extension } = frameFile(format);
    const base = typeof fileName === 'string' && fileName ? fileName : `${useProjectState().current?.name ?? 'flycut'}-frame.${extension}`;
    const outputName = base.toLowerCase().endsWith(`.${extension}`) ? base : `${base}.${extension}`;
    downloadBlob(image, outputName);
    return { fileName: outputName, format, size: image.size, time: seconds(frame), ...outputSize(playerSize) };
  }
};
/* eslint-enable camelcase */

let queue: Promise<unknown> = Promise.resolve();

/** 校验参数后依次执行命令，返回可 JSON 序列化的结果 */
export function runCommand(name: string, args: Args = {}) {
  const tool = commandTools.find(item => item.name === name);
  if (!tool) return Promise.reject(new Error(`Unknown command: ${name}`));
  const error = check(tool.inputSchema, args, 'arguments');
  if (error) return Promise.reject(new Error(error));
  // 在轮到执行时检查，排在切换工程后面的命令不会改到即将关闭的工程
  const run = queue.then(() => ready).then(() => {
    if (switchingProject) throw new Error('The editor is switching projects; retry after it reconnects');
    return handlers[name](args);
  });
  queue = run.catch(() => {});
  return run;
}
