import { cloneDeep, uniqueId } from 'lodash-es';
import { defaultAnimations, type ClipAnimations } from '@/render/animation';
import { noAdjust, noMask, noTransition, type Adjust, type Mask, type TextAlign, type Transition } from '@/render/scene';
import type { Keyframe } from '@/render/keyframes';
import type { BaseTractItem, TrackType } from './Base';
import { getTextRect } from '@/utils/common';
import { drawText } from '@/render/text';

export interface TextSource {
  content: string,
  fill: string,
  stroke?: string,
  fontSize: number,
  fontFamily: string,
  textBackgroundColor?: string
  bold?: boolean,
  italic?: boolean,
  align?: TextAlign,
  name: string
}

export class TextTrack implements BaseTractItem {
  source: TextSource;
  animations: ClipAnimations = defaultAnimations();
  // 文本内容
  fill: string;
  stroke?: string;
  textBackgroundColor?: string;
  // 影响文本绘制的属性都使用getter/setter，在设置时，需要重新计算文本宽高
  _fontSize = 24;
  get fontSize() {
    return this._fontSize;
  }
  set fontSize(value: number) {
    this._fontSize = value;
    // 绘制文本时，需要重新计算文本宽高
    this.calcSize();
  }
  _fontFamily = 'Arial';
  get fontFamily() {
    return this._fontFamily;
  }
  set fontFamily(value: string) {
    this._fontFamily = value;
    // 绘制文本时，需要重新计算文本宽高
    this.calcSize();
  }
  _content = '';
  get content() {
    return this._content;
  }
  set content(value: string) {
    this._content = value;
    // 绘制文本时，需要重新计算文本宽高
    this.calcSize();
  }
  _bold = false;
  get bold() {
    return this._bold;
  }
  set bold(value: boolean) {
    this._bold = value;
    this.calcSize();
  }
  _italic = false;
  get italic() {
    return this._italic;
  }
  set italic(value: boolean) {
    this._italic = value;
    this.calcSize();
  }
  align: TextAlign = 'left';
  adjust: Adjust = noAdjust();
  transition: Transition = noTransition();
  mask: Mask = noMask();
  // 不透明度百分比；有关键帧时位置、缩放和不透明度按关键帧变化，关键帧按片段内的帧记录
  opacity = 100;
  keyframes: Keyframe[] = [];
  constructor(source: TextSource, curFrame: number) {
    // 设置ID
    this.id = uniqueId();

    this.source = source;
    // 设置文字信息
    this._content = source.content;
    this.fill = source.fill;
    this.stroke = source.stroke;
    this.textBackgroundColor = source.textBackgroundColor;
    this._fontSize = source.fontSize;
    this._fontFamily = source.fontFamily;
    this._bold = source.bold ?? false;
    this._italic = source.italic ?? false;
    this.align = source.align ?? 'left';
    this.name = source.name;
    // 对于文本意义不大
    this.format = 'text';
    // 设置轨道信息
    this.frameCount = 30 * 60;
    this.start = curFrame;
    this.end = this.start + this.frameCount;
    // 设置绘制信息
    this.centerX = 0;
    this.centerY = 0;
    this.scale = 100;

    this.calcSize();
  }
  calcSize() {
    const { width, height } = getTextRect({ text: this._content, fontSize: this._fontSize, fontFamily: this._fontFamily, bold: this._bold, italic: this._italic });
    // 计算文本宽高
    this.height = height;
    this.width = width;
  }
  get drawWidth() {
    return this.width * this.scale / 100;
  }
  get drawHeight() {
    return this.height * this.scale / 100;
  }
  type = 'text' as const;
  centerX = 0;
  centerY = 0;
  scale = 100;
  width = 0;
  height = 0;
  getDrawX(width: number) {
    return width / 2 - this.drawWidth / 2 + this.centerX;
  }
  getDrawY(height: number) {
    return height / 2 - this.drawHeight / 2 + this.centerY;
  }
  // 渲染方法保持一致
  draw(ctx: OffscreenCanvasRenderingContext2D, { width, height }: { width: number, height: number }, _frameIndex?: number) {
    drawText(ctx, this.getDrawX(width), this.getDrawY(height), {
      content: this.content,
      fontSize: this.fontSize * this.scale / 100,
      fontFamily: this.fontFamily,
      fill: this.fill,
      stroke: this.stroke,
      background: this.textBackgroundColor,
      bold: this.bold,
      italic: this.italic,
      align: this.align
    });
    return Promise.resolve();
  }
  split(cutFrame: number) {
    const copy = new TextTrack(this.source, cutFrame);
    copy.end = this.end;
    copy.frameCount = this.frameCount;
    // 关键帧按片段内的帧记录，后半段要减去前半段的长度
    const shift = cutFrame - this.start;
    Object.assign(copy, {
      _content: this._content, _fontSize: this._fontSize, _fontFamily: this._fontFamily, _bold: this._bold, _italic: this._italic, align: this.align,
      fill: this.fill, stroke: this.stroke, textBackgroundColor: this.textBackgroundColor, name: this.name,
      centerX: this.centerX, centerY: this.centerY, scale: this.scale, adjust: { ...this.adjust }, mask: { ...this.mask }, opacity: this.opacity,
      keyframes: this.keyframes.map(keyframe => ({ ...keyframe, frame: keyframe.frame - shift }))
    });
    copy.calcSize();
    // 入场动画留在前半段，出场动画移到后半段
    copy.animations = { ...cloneDeep(this.animations), in: defaultAnimations().in };
    this.animations.out = defaultAnimations().out;
    this.end = cutFrame;
    return copy;
  }
  id: string;
  name: string;
  frameCount: number;
  start: number;
  end: number;
  format: string;
}