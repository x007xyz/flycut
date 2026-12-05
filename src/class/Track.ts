import type { AudioTrack } from './AudioTrack';
import type { VideoTrack } from './VideoTrack';
import type { ImageTrack } from './ImageTrack';
import type { TextTrack } from './TextTrack';

export type Track = AudioTrack | ImageTrack | TextTrack | VideoTrack;

export interface TrackLineItem {
  type: Track['type'],
  main?: boolean,
  // 轨道锁定后不能编辑，隐藏后不出画面，静音后不出声
  locked?: boolean,
  visible?: boolean,
  muted?: boolean,
  list: Track[]
}