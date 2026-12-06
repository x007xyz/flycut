import { effectiveSpeed } from '@/render/speed';
import type { TimelineClip, TimelineDocument } from '@flycut/timeline-kit/core';
import type { Track, TrackLineItem } from '@/class/Track';
import { baseFps } from '@/data/trackConfig';
import { type Keyed, keyframeFrame, timelineFrame } from '@/render/keyframes';

// 倒放片段在时间轴左端显示的是素材的结尾，左边裁剪对应 offsetR
const trimSides = (track: object) => ('reversed' in track && track.reversed ? ['offsetR', 'offsetL'] as const : ['offsetL', 'offsetR'] as const);

const frameMs = (frame: number) => Math.round(frame * 1000 / baseFps);
const msFrame = (ms: number) => Math.round(ms * baseFps / 1000);

function trimmable(track: Track): track is Extract<Track, { offsetL: number }> {
  return 'offsetL' in track && 'offsetR' in track;
}

function clipOf(track: Track): TimelineClip {
  // 文字片段直接显示文字内容
  const name = 'content' in track ? track.content.replace(/\s+/g, ' ').trim() || track.name : track.name;
  const clip: TimelineClip = { id: track.id, type: track.type, name, startMs: frameMs(track.start), endMs: frameMs(track.end) };
  if (trimmable(track)) {
    // 时间轴上的素材长度和裁剪点按速度换算成时间轴时长
    const speed = effectiveSpeed(track);
    clip.durationMs = frameMs(track.frameCount / speed);
    const [lead, trail] = trimSides(track);
    clip.trim = { startMs: frameMs(track[lead] / speed), endMs: frameMs((track.frameCount - track[trail]) / speed) };
    clip.meta = { speed };
  }
  if ('source' in track && 'id' in track.source) clip.resource = track.source.id;
  // 关键帧换算成时间轴位置后显示在片段上，被裁掉的不显示
  if ('keyframes' in track && track.keyframes.length) {
    // 标记 id 是关键帧序号，拖动标记时据此找回关键帧
    const markers = track.keyframes.map(({ frame }, index) => ({ offset: Math.round(timelineFrame(track as Keyed, frame)) - track.start, id: String(index) }))
      .filter(({ offset }) => offset >= 0 && offset < track.end - track.start);
    if (markers.length) clip.markers = markers.map(({ offset, id }) => ({ offsetMs: frameMs(offset), id }));
  }
  return clip;
}

// flycut 的轨道行（Pinia）是唯一数据源，时间轴文档由它派生
export function toDocument(lines: TrackLineItem[]): TimelineDocument {
  return {
    id: 'flycut',
    name: 'flycut',
    fps: baseFps,
    tracks: lines.map((line, index) => ({
      id: line.list.reduce((key, track) => `${key}-${track.id}`, `line${index}`),
      type: line.type,
      name: line.type,
      main: line.main,
      ...(line.locked ? { locked: true } : {}),
      ...(line.visible === false ? { visible: false } : {}),
      ...(line.muted ? { muted: true } : {}),
      clips: line.list.map(clipOf)
    }))
  };
}

// 把时间轴上的移动/裁剪/换行结果写回 Track 实例
export function applyDocument(lines: TrackLineItem[], document: TimelineDocument) {
  const tracks = new Map(lines.flatMap(line => line.list).map(track => [track.id, track]));
  const next: TrackLineItem[] = document.tracks.map(({ type, main, locked, visible, muted, clips }) => ({
    type: type as Track['type'],
    ...(main ? { main } : {}),
    ...(locked ? { locked } : {}),
    ...(visible === false ? { visible } : {}),
    ...(muted ? { muted } : {}),
    list: clips.flatMap(clip => {
      const track = tracks.get(clip.id);
      if (!track) return [];
      const length = track.end - track.start;
      const moved = Math.abs(clip.endMs - clip.startMs - (frameMs(track.end) - frameMs(track.start))) < 0.5;
      track.start = msFrame(clip.startMs);
      track.end = moved ? track.start + length : Math.max(track.start + 1, msFrame(clip.endMs));
      if (trimmable(track) && clip.trim) {
        const { frameCount } = track;
        const speed = effectiveSpeed(track);
        const [lead, trail] = trimSides(track);
        // 拖动量按时间轴整帧取整，和片段起止一致，再换算成素材帧；定格这类极慢片段因此保留小数帧
        const shift = (ms: number) => msFrame(ms) * speed;
        const startMs = frameMs(track[lead] / speed);
        const endMs = frameMs((frameCount - track[trail]) / speed);
        // 只改动被拖动的一侧，另一侧保留原裁剪量，避免速度换算的取整误差累积
        // 拖到素材尽头时不留取整剩下的零头
        if (Math.abs(clip.trim.startMs - startMs) >= 0.5) {
          track[lead] = clip.trim.startMs <= 0.5 ? 0 : Math.max(0, track[lead] + shift(clip.trim.startMs - startMs));
        }
        if (Math.abs(clip.trim.endMs - endMs) >= 0.5) {
          track[trail] = clip.trim.endMs >= frameMs(frameCount / speed) - 0.5 ? 0 : Math.max(0, track[trail] - shift(clip.trim.endMs - endMs));
        }
      }
      return [track];
    })
  })).filter(line => line.list.length || line.main);
  lines.splice(0, lines.length, ...next);
}

/** 时间轴上拖动关键帧标记后，把关键帧移到新位置；落在别的关键帧标记上时替换它。返回关键帧所在的时间轴帧 */
export function moveKeyframe(lines: TrackLineItem[], clipId: string, markerId: string | undefined, offsetMs: number): number | undefined {
  const track = lines.flatMap(line => line.list).find(item => item.id === clipId) as (Track & Keyed) | undefined;
  const keyframe = track && 'keyframes' in track ? track.keyframes[Number(markerId)] : undefined;
  if (!track || !keyframe) return undefined;
  const at = Math.min(Math.max(track.start + msFrame(offsetMs), track.start), track.end - 1);
  // 和标记一样按取整后的时间轴帧比较
  const shownAt = (frame: number) => Math.round(timelineFrame(track, frame));
  if (shownAt(keyframe.frame) === at) return at;
  const frame = keyframeFrame(track, at);
  track.keyframes = track.keyframes
    .filter(other => other === keyframe || shownAt(other.frame) !== at)
    .map(other => (other === keyframe ? { ...other, frame } : other))
    .sort((a, b) => a.frame - b.frame);
  return at;
}
