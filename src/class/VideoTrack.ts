import { cloneDeep, uniqueId } from 'lodash-es';
import { noAdjust, noMask, noTransition, type Mask, type Transition, noCrop, type Adjust, type Crop } from '@/render/scene';
import { defaultAnimations, type ClipAnimations } from '@/render/animation';
import type { Keyframe } from '@/render/keyframes';
import type { BaseTractItem, TrackType } from './Base';
import { baseFps } from '@/data/trackConfig';
import { forwardAt, rateAt, sliceCurve, sourceFrameAt, type SpeedPoint } from '@/render/speed';
import { clipGainAt, playAtSpeed, releaseElementGain, setElementGain } from '@/utils/audioGain';

export interface VideoSource {
  id: string,
  url: string,
  name: string,
  format: string,
  duration: number,
  width: number,
  height: number
}

export class VideoTrack implements BaseTractItem {
  id: string;
  type = 'video' as const;
  source: VideoSource;
  animations: ClipAnimations = defaultAnimations();
  name: string;
  format: string;
  frameCount: number;
  start: number;
  end: any;
  centerX: number;
  centerY: number;
  scale: number;
  crop: Crop = noCrop();
  adjust: Adjust = noAdjust();
  transition: Transition = noTransition();
  mask: Mask = noMask();
  // 不透明度百分比；有关键帧时位置、缩放和不透明度按关键帧变化
  opacity = 100;
  rotation = 0;
  flipX = false;
  flipY = false;
  keyframes: Keyframe[] = [];
  height: number;
  width: number;
  offsetL: number;
  offsetR: number;
  // 播放速度倍数；裁剪量和 frameCount 以素材帧计，时间轴长度为素材长度除以速度
  speed = 1;
  // 曲线变速，铺满片段当前的可见区间，见 render/speed
  speedCurve?: SpeedPoint[];
  // 倒放时不出声
  reversed = false;
  get drawHeight() {
    return this.height * this.scale / 100;
  }
  get drawWidth() {
    return this.width * this.scale / 100;
  }
  constructor(source: VideoSource, curFrame: number) {
    // 设置ID
    this.id = uniqueId();
    // 设置视频信息
    this.source = source;
    // 获取文件名称
    this.name = source.name;
    // 获取文件类型
    this.format = source.format;
    // 设置轨道信息
    this.frameCount = Math.max(1, Math.round(source.duration * baseFps));
    this.start = curFrame;
    this.end = this.start + this.frameCount;

    // 设置绘制信息
    this.centerX = 0;
    this.centerY = 0;
    this.scale = 100;
    this.height = source.height;
    this.width = source.width;

    // 设置裁剪信息
    this.offsetL = 0;
    this.offsetR = 0;
  }
  getDrawX(width: number) {
    return width / 2 - this.drawWidth / 2 + this.centerX;
  }
  getDrawY(height: number) {
    return height / 2 - this.drawHeight / 2 + this.centerY;
  }
  // 片段内某一帧对应的素材时间，单位为秒
  sourceTime(frameIndex: number) {
    // 小数帧位置（如 60 fps 导出）可能越过片段两端，不能取到裁掉的素材
    return Math.max(sourceFrameAt(this, frameIndex), this.offsetL, 0) / baseFps;
  }
  resize({ width, height }: { width: number, height: number }) {
    // 视频、图片元素，在添加到画布中时，需要缩放为合适的尺寸，目标是能在画布中完整显示内容
    let scale = 1;
    if (this.source.width > width) {
      scale = width / this.source.width;
    }
    if (this.source.height > height) {
      scale = Math.min(scale, height / this.source.height);
    }
    this.width = this.source.width * scale;
    this.height = this.source.height * scale;
  }
  silent = false;
  denoise = false;
  // 音量百分比；淡入、淡出时长（秒）
  volume = 100;
  fadeIn = 0;
  fadeOut = 0;
  audio: HTMLAudioElement | null = null;
  play(currentFrame: number) {
    if (this.reversed) return;
    if (!this.audio) {
      this.audio = new Audio(this.source.url);
    }
    if (this.audio?.paused) {
      this.audio.currentTime = this.sourceTime(currentFrame);
      playAtSpeed(this.audio, rateAt(this, currentFrame));
    } else if (this.speedCurve) playAtSpeed(this.audio, rateAt(this, currentFrame));
    setElementGain(this.audio, clipGainAt(this, currentFrame / baseFps), this.denoise);
  }
  pause() {
    if (this.audio && !this.audio.paused) {
      this.audio.pause();
    }
    releaseElementGain(this.audio);
  }
  split(cutFrame: number) {
    const copy = new VideoTrack(this.source, cutFrame);
    copy.end = this.end;
    copy.speed = this.speed;
    copy.reversed = this.reversed;
    // 倒放时前半段是素材的后一部分
    const boundary = this.reversed ? this.offsetL + forwardAt(this, this.end) - forwardAt(this, cutFrame) : sourceFrameAt(this, cutFrame);
    copy.offsetL = this.reversed ? this.offsetL : boundary;
    copy.offsetR = this.reversed ? this.frameCount - boundary : this.offsetR;
    if (this.speedCurve) {
      const at = (cutFrame - this.start) / (this.end - this.start);
      copy.speedCurve = sliceCurve(this.speedCurve, at, 1);
      this.speedCurve = sliceCurve(this.speedCurve, 0, at);
    }
    copy.silent = this.silent;
    copy.denoise = this.denoise;
    // 淡入留在前半段，淡出移到后半段
    copy.volume = this.volume;
    copy.fadeOut = this.fadeOut;
    this.fadeOut = 0;
    // 后半段沿用前半段的位置和尺寸，画布比例改过时也不会在分割处跳变
    Object.assign(copy, { width: this.width, height: this.height, centerX: this.centerX, centerY: this.centerY, scale: this.scale, rotation: this.rotation, flipX: this.flipX, flipY: this.flipY, crop: { ...this.crop }, adjust: { ...this.adjust }, mask: { ...this.mask }, opacity: this.opacity, keyframes: this.keyframes.map(keyframe => ({ ...keyframe })) });
    // 入场动画留在前半段，出场动画移到后半段
    copy.animations = { ...cloneDeep(this.animations), in: defaultAnimations().in };
    this.animations.out = defaultAnimations().out;

    // 前半段的素材终点就是后半段的起点，避免时长取整后两段之间出现空隙或重叠
    if (this.reversed) this.offsetL = boundary;
    else this.offsetR = this.frameCount - boundary;
    this.end = cutFrame;
    return copy;
  }
}