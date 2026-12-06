import { uniqueId } from 'lodash-es';
import type { BaseTractItem, TrackType } from './Base';
import { baseFps } from '@/data/trackConfig';
import type { Keyframe } from '@/render/keyframes';
import { clipGainAt, playAtSpeed, releaseElementGain, setElementGain } from '@/utils/audioGain';

export interface AudioSource {
  id: string,
  url: string,
  name: string,
  format: string,
  duration: number
}

export class AudioTrack implements BaseTractItem {
  id: string;
  type = 'audio' as const;
  source: AudioSource;
  name: string;
  format: string;
  frameCount: number;
  start: number;
  end: number;
  offsetL: number;
  offsetR: number;
  // 播放速度倍数；裁剪量和 frameCount 以素材帧计
  speed = 1;
  silent = false;
  denoise = false;
  // 音量百分比；淡入、淡出时长（秒）
  volume = 100;
  fadeIn = 0;
  fadeOut = 0;
  // 音量关键帧，帧按素材计
  keyframes: Keyframe[] = [];
  constructor(source: AudioSource, curFrame: number) {
    // 设置ID
    this.id = uniqueId();
    // 设置音频信息
    this.source = source;
    // 获取文件名称
    this.name = source.name;
    // 获取文件类型
    this.format = source.format;

    // 获取音频时长，转换为frameCount
    this.frameCount = source.duration * 30;
    this.start = curFrame;
    this.end = this.start + this.frameCount;

    // 设置裁剪信息
    this.offsetL = 0;
    this.offsetR = 0;
  }
  audio: HTMLAudioElement | null = null;
  play(currentFrame: number) {
    if (!this.audio) {
      this.audio = new Audio(this.source.url);
    }
    if (this.audio?.paused) {
      this.audio.currentTime = Math.max(this.offsetL + (currentFrame - this.start) * this.speed, 0) / baseFps;
      playAtSpeed(this.audio, this.speed);
    }
    setElementGain(this.audio, clipGainAt(this, currentFrame / baseFps), this.denoise);
  }
  pause() {
    if (this.audio && !this.audio.paused) {
      this.audio.pause();
    }
    releaseElementGain(this.audio);
  }
  split(cutFrame: number) {
    const copy = new AudioTrack(this.source, cutFrame);
    copy.end = this.end;
    copy.speed = this.speed;
    copy.offsetL = this.offsetL + (cutFrame - this.start) * this.speed;
    copy.offsetR = this.offsetR;
    copy.silent = this.silent;
    copy.denoise = this.denoise;
    // 淡入留在前半段，淡出移到后半段
    copy.volume = this.volume;
    copy.keyframes = this.keyframes.map(keyframe => ({ ...keyframe }));
    copy.fadeOut = this.fadeOut;
    this.fadeOut = 0;
    // 前半段的素材终点就是后半段的起点，避免时长取整后两段之间出现空隙或重叠
    this.offsetR = this.frameCount - copy.offsetL;
    this.end = cutFrame;
    return copy;
  }
}
