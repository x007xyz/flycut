import { sourceFrameAt, timelineFrameAt, type SpeedPoint } from './speed';
// rotation 为顺时针角度，旧工程的片段和关键帧没有这一项，按 0 处理
export type Pose = { centerX: number, centerY: number, scale: number, opacity: number, rotation: number };
/** 关键帧到下一个关键帧之间的变化曲线，不设为匀速 */
export type KeyframeEase = 'inQuad' | 'outQuad' | 'inOutQuad';
export const keyframeEases: { value: KeyframeEase | 'linear', label: string }[] = [
  { value: 'linear', label: '匀速' },
  { value: 'inQuad', label: '加速' },
  { value: 'outQuad', label: '减速' },
  { value: 'inOutQuad', label: '先加速后减速' }
];
export const poseKeys = ['centerX', 'centerY', 'scale', 'opacity', 'rotation'] as const;
/** 可做关键帧的属性：画面片段有位置、缩放、不透明度和旋转，有声音的片段有音量（百分比） */
export type KeyframeKey = typeof poseKeys[number] | 'volume';
type Values = Partial<Record<KeyframeKey, number>>;
// 视频、音频按素材帧记录，裁剪、变速后关键帧仍对应同一画面；图片、文字按片段内的帧记录
export type Keyframe = Values & { frame: number, ease?: KeyframeEase };
const defaults: Record<KeyframeKey, number> = { centerX: 0, centerY: 0, scale: 100, opacity: 100, rotation: 0, volume: 100 };

export interface Keyed extends Values {
  keyframes: Keyframe[],
  start: number,
  end: number,
  offsetL?: number,
  speed?: number,
  speedCurve?: readonly SpeedPoint[],
  reversed?: boolean
}

const speedOf = (track: Keyed) => track.speed ?? 1;

/** 时间轴帧对应的关键帧位置（不限制在片段范围内） */
export function keyframeFrame(track: Keyed, frame: number) {
  return sourceFrameAt(track, frame);
}

/** 关键帧位置对应的时间轴帧 */
export function timelineFrame(track: Keyed, keyframe: number) {
  return timelineFrameAt(track, keyframe);
}

const clamped = (track: Keyed, frame: number) => keyframeFrame(track, Math.min(Math.max(frame, track.start), Math.max(track.end - 1, track.start)));

export function ease(t: number, kind?: KeyframeEase) {
  if (kind === 'inQuad') return t * t;
  if (kind === 'outQuad') return t * (2 - t);
  if (kind === 'inOutQuad') return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
  return t;
}

/** 片段的哪些属性跟随关键帧变化 */
export function keyframeKeys(track: Keyed): KeyframeKey[] {
  return [...('centerX' in track ? poseKeys : []), ...('volume' in track ? ['volume' as const] : [])];
}

/** 某一帧的属性值：关键帧之间按前一个关键帧的缓动过渡，第一个之前和最后一个之后保持不变；关键帧没记录的属性用片段本身的值 */
export function valueAt(track: Keyed, frame: number, key: KeyframeKey) {
  const base = track[key] ?? defaults[key];
  const { keyframes } = track;
  if (!keyframes?.length) return base;
  const at = keyframeFrame(track, frame);
  const next = keyframes.findIndex(keyframe => keyframe.frame >= at);
  if (next === 0) return keyframes[0][key] ?? base;
  if (next === -1) return keyframes[keyframes.length - 1][key] ?? base;
  const a = keyframes[next - 1];
  const b = keyframes[next];
  const from = a[key] ?? base;
  return from + ((b[key] ?? base) - from) * ease((at - a.frame) / (b.frame - a.frame), a.ease);
}

/** 某一帧的位置、缩放、不透明度和旋转 */
export function poseAt(track: Keyed, frame: number): Pose {
  return Object.fromEntries(poseKeys.map(key => [key, valueAt(track, frame, key)])) as Pose;
}

function valuesAt(track: Keyed, frame: number, keys = keyframeKeys(track)): Values {
  return Object.fromEntries(keys.map(key => [key, valueAt(track, frame, key)]));
}

// 新关键帧记录的属性：画面片段还没有音量关键帧时不记录音量，改片段音量仍然生效
function recordedKeys(track: Keyed) {
  const keys = keyframeKeys(track);
  if (!('centerX' in track) || track.keyframes.some(keyframe => keyframe.volume !== undefined)) return keys;
  return keys.filter(key => key !== 'volume');
}

/** [from, to) 内需要单独取值的时间轴帧：关键帧所在帧，以及缓动段内的若干点（剪映、音量包络只能按直线连接） */
export function keyframeSamples(track: Keyed, from: number, to: number, steps = 8) {
  const frames = track.keyframes.map(keyframe => timelineFrame(track, keyframe.frame));
  const samples = frames.flatMap((at, index) => {
    const following = frames[index + 1];
    if (!track.keyframes[index].ease || following === undefined) return [at];
    return Array.from({ length: steps }, (_, step) => at + (following - at) * step / steps);
  });
  return samples.filter(at => at > from && at < to);
}

/** 播放头所在帧上的关键帧序号，同一时间轴帧内的都算 */
export function keyframeIndexAt(track: Keyed, frame: number) {
  if (!track.keyframes?.length) return -1;
  const at = clamped(track, frame);
  return track.keyframes.findIndex(keyframe => Math.abs(keyframe.frame - at) <= speedOf(track) / 2 + 1e-6);
}

function insert(track: Keyed, keyframe: Keyframe) {
  const index = track.keyframes.findIndex(other => other.frame > keyframe.frame);
  track.keyframes.splice(index === -1 ? track.keyframes.length : index, 0, keyframe);
}

/** 修改位置、缩放、不透明度、旋转或音量：有关键帧时写到播放头处的关键帧（没有就新建），否则直接改片段 */
export function setPose(clip: object, frame: number, patch: Values) {
  const track = clip as Keyed;
  if (!track.keyframes?.length) {
    Object.assign(track, patch);
    return;
  }
  const index = keyframeIndexAt(track, frame);
  if (index !== -1) Object.assign(track.keyframes[index], patch);
  else insert(track, { frame: clamped(track, frame), ...valuesAt(track, frame, recordedKeys(track)), ...patch });
}

/** 在播放头处添加关键帧，已有时删除；删掉最后一个时片段停在当前画面 */
export function toggleKeyframe(track: Keyed, frame: number) {
  const index = keyframeIndexAt(track, frame);
  if (index === -1) {
    insert(track, { frame: clamped(track, frame), ...valuesAt(track, frame, recordedKeys(track)) });
    return;
  }
  if (track.keyframes.length === 1) Object.assign(track, valuesAt(track, frame));
  track.keyframes.splice(index, 1);
}

/** 片段内播放头前（dir = -1）或后（dir = 1）最近的关键帧所在的时间轴帧 */
export function neighborKeyframe(track: Keyed, frame: number, dir: 1 | -1) {
  const frames = (track.keyframes ?? [])
    .map(keyframe => Math.round(timelineFrame(track, keyframe.frame)))
    .filter(at => at >= track.start && at < track.end && (dir > 0 ? at > frame : at < frame));
  if (!frames.length) return undefined;
  return dir > 0 ? Math.min(...frames) : Math.max(...frames);
}

/** 设置播放头处关键帧到下一个关键帧之间的缓动 */
export function setKeyframeEase(track: Keyed, frame: number, kind: KeyframeEase | 'linear') {
  const keyframe = track.keyframes[keyframeIndexAt(track, frame)];
  if (!keyframe) return;
  if (kind === 'linear') delete keyframe.ease;
  else keyframe.ease = kind;
}
