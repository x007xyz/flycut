import { AudioTrack } from '@/class/AudioTrack';
import { VideoTrack } from '@/class/VideoTrack';
import { t } from '@/lib/i18n';
import { useTrackState } from '@/stores/trackState';
import { videoDecoder } from '@/utils/webcodecs';

export function canDetachAudio(track: unknown): track is VideoTrack {
  return track instanceof VideoTrack && !track.silent;
}

/** 视频片段的声音拆到音频轨：音频片段与视频片段对齐，沿用裁剪、速度、音量和淡入淡出，原视频静音 */
export async function detachAudio(video: VideoTrack) {
  const store = useTrackState();
  const { id, url, name, format, duration } = video.source;
  if (!(await videoDecoder.decode({ id, type: format })).audioSink) throw new Error(t('该视频没有声音'));
  // 所在轨道已静音时，分离出的音频也不出声
  const lineMuted = Boolean(store.trackList.find(({ list }) => list.includes(video))?.muted);
  const audio = new AudioTrack({ id, url, name, format, duration }, video.start);
  Object.assign(audio, {
    end: video.end, frameCount: video.frameCount, speed: video.speed, offsetL: video.offsetL, offsetR: video.offsetR,
    volume: video.volume, fadeIn: video.fadeIn, fadeOut: video.fadeOut, silent: lineMuted
  });
  store.flushHistory();
  video.silent = true;
  store.addTrack(audio, false);
  store.setSelection([audio.id]);
  return audio;
}
