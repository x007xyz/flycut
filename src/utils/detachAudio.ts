import { AudioTrack } from '@/class/AudioTrack';
import { VideoTrack } from '@/class/VideoTrack';
import { useTrackState } from '@/stores/trackState';

export function canDetachAudio(track: unknown): track is VideoTrack {
  return track instanceof VideoTrack && !track.silent;
}

/** 视频片段的声音拆到音频轨：音频片段与视频片段对齐，沿用裁剪、速度、音量和淡入淡出，原视频静音 */
export function detachAudio(video: VideoTrack) {
  const store = useTrackState();
  const { id, url, name, format, duration } = video.source;
  const audio = new AudioTrack({ id, url, name, format, duration }, video.start);
  Object.assign(audio, {
    end: video.end, frameCount: video.frameCount, speed: video.speed, offsetL: video.offsetL, offsetR: video.offsetR,
    volume: video.volume, fadeIn: video.fadeIn, fadeOut: video.fadeOut
  });
  store.flushHistory();
  video.silent = true;
  store.addTrack(audio, false);
  store.setSelection([audio.id]);
  return audio;
}
