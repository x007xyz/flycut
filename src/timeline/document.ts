import type { TimelineClip, TimelineDocument } from '@flycut/timeline-kit/core';
import type { Track, TrackLineItem } from '@/class/Track';
import { baseFps } from '@/data/trackConfig';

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
    const { speed } = track;
    clip.durationMs = frameMs(track.frameCount / speed);
    clip.trim = { startMs: frameMs(track.offsetL / speed), endMs: frameMs((track.frameCount - track.offsetR) / speed) };
    clip.meta = { speed };
  }
  if ('source' in track && 'id' in track.source) clip.resource = track.source.id;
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
      clips: line.list.map(clipOf)
    }))
  };
}

// 把时间轴上的移动/裁剪/换行结果写回 Track 实例
export function applyDocument(lines: TrackLineItem[], document: TimelineDocument) {
  const tracks = new Map(lines.flatMap(line => line.list).map(track => [track.id, track]));
  const next: TrackLineItem[] = document.tracks.map(({ type, main, clips }) => ({
    type: type as Track['type'],
    ...(main ? { main } : {}),
    list: clips.flatMap(clip => {
      const track = tracks.get(clip.id);
      if (!track) return [];
      const length = track.end - track.start;
      const moved = Math.abs(clip.endMs - clip.startMs - (frameMs(track.end) - frameMs(track.start))) < 0.5;
      track.start = msFrame(clip.startMs);
      track.end = moved ? track.start + length : Math.max(track.start + 1, msFrame(clip.endMs));
      if (trimmable(track) && clip.trim) {
        const { speed } = track;
        const offsetL = clip.trim.startMs === frameMs(track.offsetL / speed) ? track.offsetL : Math.round(clip.trim.startMs * baseFps / 1000 * speed);
        // 只移动时保留原裁剪量，避免速度换算的取整误差累积
        if (!moved || offsetL !== track.offsetL) {
          track.offsetL = offsetL;
          track.offsetR = Math.max(0, track.frameCount - offsetL - Math.round((track.end - track.start) * speed));
        }
      }
      return [track];
    })
  })).filter(line => line.list.length || line.main);
  lines.splice(0, lines.length, ...next);
}
