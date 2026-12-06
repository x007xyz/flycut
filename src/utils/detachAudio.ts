import { AudioTrack } from '@/class/AudioTrack';
import { VideoTrack } from '@/class/VideoTrack';
import { t } from '@/lib/i18n';
import { useTrackState } from '@/stores/trackState';
import { audioDecoder, videoDecoder } from '@/utils/webcodecs';

export function canDetachAudio(track: unknown): track is VideoTrack {
  return track instanceof VideoTrack && !track.silent && !track.reversed && !track.speedCurve;
}

/** 视频片段的声音拆到音频轨：音频片段与视频片段对齐，沿用裁剪、速度、音量和淡入淡出，原视频静音 */
export async function detachAudio(video: VideoTrack) {
  const store = useTrackState();
  const { id, url, name, format, duration } = video.source;
  // 文件没有音轨就不能分离；音轨或画面 WebCodecs 解不了时检查 audioDecoder（含 Web Audio 解码）能否打开
  const asset = await videoDecoder.decode({ id, type: format }).catch(() => null);
  const decoded = asset && (asset.audioSink || !asset.hasAudio) ? asset : await audioDecoder.decode({ id, type: format }).catch(() => null);
  if (!decoded?.audioSink) throw new Error(t('该视频没有声音'));
  // 所在轨道已静音时，分离出的音频也不出声
  const lineMuted = Boolean(store.trackList.find(({ list }) => list.includes(video))?.muted);
  const audio = new AudioTrack({ id, url, name, format, duration }, video.start);
  Object.assign(audio, {
    end: video.end, frameCount: video.frameCount, speed: video.speed, offsetL: video.offsetL, offsetR: video.offsetR,
    volume: video.volume, fadeIn: video.fadeIn, fadeOut: video.fadeOut, silent: lineMuted, denoise: video.denoise,
    // 音量关键帧随声音一起移到音频片段；两者的 offsetL、speed 相同，关键帧帧号不用换算
    keyframes: (video.keyframes ?? []).filter(({ volume }) => volume !== undefined).map(({ frame, volume, ease }) => ({ frame, volume, ...(ease ? { ease } : {}) }))
  });
  store.flushHistory();
  video.silent = true;
  store.addTrack(audio, false, { skipMuted: true });
  store.setSelection([audio.id]);
  return audio;
}
