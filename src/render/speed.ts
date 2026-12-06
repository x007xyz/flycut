/** 曲线变速的控制点：x 为片段内的进度 0-1，y 为相对片段速度的倍数，点之间线性过渡 */
export interface SpeedPoint { x: number, y: number }

export const speedCurves = {
  montage: [{ x: 0, y: 2 }, { x: 0.2, y: 2 }, { x: 0.4, y: 0.6 }, { x: 0.6, y: 0.6 }, { x: 0.8, y: 2 }, { x: 1, y: 2 }],
  hero: [{ x: 0, y: 2 }, { x: 0.35, y: 2 }, { x: 0.45, y: 0.3 }, { x: 0.6, y: 0.3 }, { x: 0.7, y: 2 }, { x: 1, y: 2 }],
  bullet: [{ x: 0, y: 2 }, { x: 0.4, y: 0.2 }, { x: 0.6, y: 0.2 }, { x: 1, y: 2 }],
  jump: [{ x: 0, y: 1 }, { x: 0.4, y: 1 }, { x: 0.45, y: 4 }, { x: 0.55, y: 4 }, { x: 0.6, y: 1 }, { x: 1, y: 1 }],
  flashIn: [{ x: 0, y: 4 }, { x: 0.3, y: 4 }, { x: 0.5, y: 1 }, { x: 1, y: 1 }],
  flashOut: [{ x: 0, y: 1 }, { x: 0.5, y: 1 }, { x: 0.7, y: 4 }, { x: 1, y: 4 }]
} satisfies Record<string, SpeedPoint[]>;
export type SpeedCurveName = keyof typeof speedCurves;
export const speedCurveLabels: Record<SpeedCurveName, string> = {
  montage: '蒙太奇', hero: '英雄时刻', bullet: '子弹时间', jump: '跳接', flashIn: '闪进', flashOut: '闪出'
};

export function isSpeedCurve(value: unknown): value is SpeedPoint[] {
  return Array.isArray(value) && value.length >= 2 && value.every((point, index) => typeof point === 'object' && point !== null
    && Number.isFinite(point.x) && Number.isFinite(point.y) && point.y > 0 && point.x >= 0 && point.x <= 1
    && (index === 0 ? point.x === 0 : point.x >= value[index - 1].x))
    && value[value.length - 1].x === 1;
}

/** p 处的速度倍数 */
export function curveRate(curve: readonly SpeedPoint[], p: number) {
  const x = Math.min(Math.max(p, 0), 1);
  const index = curve.findIndex(point => point.x >= x);
  if (index <= 0) return curve[0].y;
  const a = curve[index - 1];
  const b = curve[index];
  return b.x === a.x ? b.y : a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x);
}

/** 0 到 p 的速度积分，即这段时间内走过的素材量（按平均速度 1 归一前） */
export function curveArea(curve: readonly SpeedPoint[], p: number) {
  const x = Math.min(Math.max(p, 0), 1);
  let area = 0;
  for (let index = 1; index < curve.length && curve[index - 1].x < x; index++) {
    const a = curve[index - 1];
    const to = Math.min(curve[index].x, x);
    area += (to - a.x) * (a.y + curveRate(curve, to)) / 2;
  }
  return area;
}

export const curveMean = (curve: readonly SpeedPoint[]) => curveArea(curve, 1);

/** 取曲线 [from, to] 一段，重新映射到 0-1，用于分割片段 */
export function sliceCurve(curve: readonly SpeedPoint[], from: number, to: number): SpeedPoint[] {
  const inner = curve.filter(({ x }) => x > from && x < to);
  return [{ x: from, y: curveRate(curve, from) }, ...inner, { x: to, y: curveRate(curve, to) }]
    .map(({ x, y }) => ({ x: to > from ? (x - from) / (to - from) : 0, y }))
    .map((point, index, list) => (index === list.length - 1 ? { ...point, x: 1 } : point));
}

export interface Timed {
  start: number,
  end: number,
  offsetL?: number,
  speed?: number,
  speedCurve?: readonly SpeedPoint[],
  reversed?: boolean
}

/** 片段的平均速度：时间轴长度 = 素材长度 / 平均速度 */
export const effectiveSpeed = ({ speed = 1, speedCurve }: Timed) => speed * (speedCurve ? curveMean(speedCurve) : 1);

/** 正放时从片段起点到时间轴帧走过的素材帧数（片段外按两端的速度线性延伸） */
export function forwardAt(track: Timed, frame: number) {
  const { start, end, speed = 1, speedCurve } = track;
  if (!speedCurve) return (frame - start) * speed;
  const length = Math.max(end - start, 1);
  const p = (frame - start) / length;
  const inside = Math.min(Math.max(p, 0), 1);
  return length * speed * (curveArea(speedCurve, inside) + (p - inside) * curveRate(speedCurve, inside));
}

/** forwardAt 的反函数 */
function forwardFrame(track: Timed, forward: number) {
  const { start, end, speed = 1, speedCurve } = track;
  if (!speedCurve) return start + forward / speed;
  const length = Math.max(end - start, 1);
  const total = length * speed * curveMean(speedCurve);
  if (forward <= 0) return start + forward / (speed * curveRate(speedCurve, 0));
  if (forward >= total) return end + (forward - total) / (speed * curveRate(speedCurve, 1));
  let low = 0;
  let high = 1;
  for (let step = 0; step < 40; step++) {
    const mid = (low + high) / 2;
    if (length * speed * curveArea(speedCurve, mid) < forward) low = mid;
    else high = mid;
  }
  return start + (low + high) / 2 * length;
}

/** 时间轴帧对应的素材帧（不限制在片段范围内）；倒放时第 f 帧对应正放第 f + 1 帧之前的位置，分割后两段仍能接上 */
export function sourceFrameAt(track: Timed, frame: number) {
  const { end, offsetL = 0, reversed } = track;
  return reversed ? offsetL + forwardAt(track, end) - forwardAt(track, frame + 1) : offsetL + forwardAt(track, frame);
}

/** 素材帧对应的时间轴帧，sourceFrameAt 的反函数 */
export function timelineFrameAt(track: Timed, sourceFrame: number) {
  const { end, offsetL = 0, reversed } = track;
  return reversed ? forwardFrame(track, forwardAt(track, end) - (sourceFrame - offsetL)) - 1 : forwardFrame(track, sourceFrame - offsetL);
}

/** 时间轴帧处每帧推进的素材帧数 */
export const rateAt = (track: Timed, frame: number) => (track.speed ?? 1) * (track.speedCurve ? curveRate(track.speedCurve, (frame - track.start) / Math.max(track.end - track.start, 1)) : 1);

/** 曲线对应的预设名，没有曲线为 none，分割后的片段等非预设曲线为 custom */
export function curveNameOf(curve?: readonly SpeedPoint[]): SpeedCurveName | 'none' | 'custom' {
  if (!curve) return 'none';
  const name = (Object.keys(speedCurves) as SpeedCurveName[]).find(key => speedCurves[key].length === curve.length
    && speedCurves[key].every((point, index) => point.x === curve[index].x && point.y === curve[index].y));
  return name ?? 'custom';
}
