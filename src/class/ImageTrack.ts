import { cloneDeep, uniqueId } from 'lodash-es';
import { noAdjust, noMask, noTransition, type Mask, type Transition, noCrop, type Adjust, type Crop } from '@/render/scene';
import { defaultAnimations, type ClipAnimations } from '@/render/animation';
import type { Keyframe } from '@/render/keyframes';
import type { BaseTractItem, TrackType } from './Base';

export interface ImageSource {
  id: string,
  url: string,
  name: string,
  format: string,
  width: number,
  height: number
}
/**
 * 解析文件不能放在片段中：
 * 1. 文件解析是一个耗时操作，需要提前解析好，然后传递给片段
 * 2. 文件可能是网络资源，也可能是本地资源，在片段对象中要收束
 * 3. 不同片段可能共享同一个文件，解析一次即可
 * 4. 片段信息需要转换为文本进行存储（草稿）
 */
export class ImageTrack implements BaseTractItem {
  id: string;
  type = 'image' as const;
  source: ImageSource;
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
  // 动图从第几帧开始播放，分割后的后半段接着前半段播放
  playOffset = 0;
  height: number;
  width: number;
  get drawHeight() {
    return this.height * this.scale / 100;
  }
  get drawWidth() {
    return this.width * this.scale / 100;
  }
  constructor(source: ImageSource, curFrame: number) {
    // 设置ID
    this.id = uniqueId();
    // 设置图片信息
    this.source = source;
    // 获取文件名称
    this.name = source.name;
    // 获取文件类型
    this.format = source.format;
    // 设置轨道信息
    this.frameCount = 30 * 60;
    this.start = curFrame;
    this.end = this.start + this.frameCount;

    // 设置绘制信息
    this.centerX = 0;
    this.centerY = 0;
    this.scale = 100;
    this.height = source.height;
    this.width = source.width;
  }
  getDrawX(width: number) {
    return width / 2 - this.drawWidth / 2 + this.centerX;
  }
  getDrawY(height: number) {
    return height / 2 - this.drawHeight / 2 + this.centerY;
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
  split(cutFrame: number) {
    const copy = new ImageTrack(this.source, cutFrame);
    copy.end = this.end;
    copy.frameCount = this.frameCount;
    copy.playOffset = this.playOffset + cutFrame - this.start;
    // 图片关键帧按片段内的帧记录，后半段要减去前半段的长度
    const shift = cutFrame - this.start;
    Object.assign(copy, { width: this.width, height: this.height, centerX: this.centerX, centerY: this.centerY, scale: this.scale, rotation: this.rotation, flipX: this.flipX, flipY: this.flipY, crop: { ...this.crop }, adjust: { ...this.adjust }, mask: { ...this.mask }, opacity: this.opacity, keyframes: this.keyframes.map(keyframe => ({ ...keyframe, frame: keyframe.frame - shift })) });
    // 入场动画留在前半段，出场动画移到后半段
    copy.animations = { ...cloneDeep(this.animations), in: defaultAnimations().in };
    this.animations.out = defaultAnimations().out;
    this.end = cutFrame;
    return copy;
  }
}
