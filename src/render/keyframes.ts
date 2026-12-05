// rotation 为顺时针角度，旧工程的片段和关键帧没有这一项，按 0 处理
export type Pose = { centerX: number, centerY: number, scale: number, opacity: number, rotation: number };
// 视频按素材帧记录，裁剪、变速后关键帧仍对应同一画面；图片按片段内的帧记录
type Stored = Omit<Pose, 'rotation'> & { rotation?: number };
export type Keyframe = Stored & { frame: number };
export const poseKeys = ['centerX', 'centerY', 'scale', 'opacity', 'rotation'] as const;

export interface Keyed extends Stored {
  keyframes: Keyframe[],
  start: number,
  end: number,
  offsetL?: number,
  speed?: number
}

const speedOf = (track: Keyed) => track.speed ?? 1;

/** 时间轴帧对应的关键帧位置（不限制在片段范围内） */
export function keyframeFrame(track: Keyed, frame: number) {
  return (track.offsetL ?? 0) + (frame - track.start) * speedOf(track);
}

/** 关键帧位置对应的时间轴帧 */
export function timelineFrame(track: Keyed, keyframe: number) {
  return track.start + (keyframe - (track.offsetL ?? 0)) / speedOf(track);
}

const clamped = (track: Keyed, frame: number) => keyframeFrame(track, Math.min(Math.max(frame, track.start), Math.max(track.end - 1, track.start)));
const basePose = ({ centerX, centerY, scale, opacity, rotation }: Stored): Pose => ({ centerX, centerY, scale, opacity, rotation: rotation ?? 0 });

/** 某一帧的位置、缩放和不透明度：关键帧之间线性过渡，第一个之前和最后一个之后保持不变 */
export function poseAt(track: Keyed, frame: number): Pose {
  const { keyframes } = track;
  if (!keyframes?.length) return basePose(track);
  const at = keyframeFrame(track, frame);
  const next = keyframes.findIndex(keyframe => keyframe.frame >= at);
  if (next === 0) return basePose(keyframes[0]);
  if (next === -1) return basePose(keyframes[keyframes.length - 1]);
  const a = keyframes[next - 1];
  const b = keyframes[next];
  const t = (at - a.frame) / (b.frame - a.frame);
  return Object.fromEntries(poseKeys.map(key => [key, (a[key] ?? 0) + ((b[key] ?? 0) - (a[key] ?? 0)) * t])) as Pose;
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

/** 修改位置、缩放或不透明度：有关键帧时写到播放头处的关键帧（没有就新建），否则直接改片段 */
export function setPose(clip: object, frame: number, patch: Partial<Pose>) {
  const track = clip as Keyed;
  if (!track.keyframes?.length) {
    Object.assign(track, patch);
    return;
  }
  const pose = { ...poseAt(track, frame), ...patch };
  const index = keyframeIndexAt(track, frame);
  if (index !== -1) Object.assign(track.keyframes[index], patch);
  else insert(track, { frame: clamped(track, frame), ...pose });
}

/** 在播放头处添加关键帧，已有时删除；删掉最后一个时片段停在当前画面 */
export function toggleKeyframe(track: Keyed, frame: number) {
  const index = keyframeIndexAt(track, frame);
  if (index === -1) {
    insert(track, { frame: clamped(track, frame), ...poseAt(track, frame) });
    return;
  }
  if (track.keyframes.length === 1) Object.assign(track, poseAt(track, frame));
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
