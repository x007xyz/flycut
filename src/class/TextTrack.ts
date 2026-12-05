import { cloneDeep, uniqueId } from 'lodash-es';
import { defaultAnimations, type ClipAnimations } from '@/render/animation';
import { noAdjust, noMask, noTransition, type Adjust, type Mask, type TextAlign, type Transition } from '@/render/scene';
import type { Keyframe } from '@/render/keyframes';
import type { BaseTractItem, TrackType } from './Base';
import { getTextRect } from '@/utils/common';
import { drawText } from '@/render/text';
import { effectFrom, legacyLength, paintColor, type TextEffect } from '@/render/textEffect';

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
  // 分层花字样式；旧草稿只有 fill、stroke、textBackgroundColor，读取时转换
  effect?: TextEffect,
  name: string
}

export class TextTrack implements BaseTractItem {
  source: TextSource;
  animations: ClipAnimations = defaultAnimations();
  effect: TextEffect;
  // 单色填充、第一层描边和背景色的简便读写，供属性面板和命令使用
  get fill() {
    return paintColor(this.effect.fill);
  }
  set fill(color: string) {
    this.effect.fill = { type: 'solid', color };
  }
  get stroke() {
    return this.effect.strokes[0]?.color;
  }
  set stroke(color: string | undefined) {
    const [first, ...rest] = this.effect.strokes;
    this.effect.strokes = color ? [first ? { ...first, color } : { color, width: legacyLength(this._fontSize) }, ...rest] : rest;
  }
  get textBackgroundColor() {
    return this.effect.background?.color;
  }
  set textBackgroundColor(color: string | undefined) {
    const length = legacyLength(this._fontSize);
    if (color) this.effect.background = { opacity: 100, radius: length, padding: length, ...this.effect.background, color };
    else delete this.effect.background;
  }
  _fontSize = 24;
  get fontSize() {
    return this._fontSize;
  }
  set fontSize(value: number) {
    this._fontSize = value;
  }
  _fontFamily = 'Arial';
  get fontFamily() {
    return this._fontFamily;
  }
  set fontFamily(value: string) {
    this._fontFamily = value;
  }
  _content = '';
  get content() {
    return this._content;
  }
  set content(value: string) {
    this._content = value;
  }
  _bold = false;
  get bold() {
    return this._bold;
  }
  set bold(value: boolean) {
    this._bold = value;
  }
  _italic = false;
  get italic() {
    return this._italic;
  }
  set italic(value: boolean) {
    this._italic = value;
  }
  align: TextAlign = 'left';
  adjust: Adjust = noAdjust();
  transition: Transition = noTransition();
  mask: Mask = noMask();
  // 不透明度百分比；有关键帧时位置、缩放和不透明度按关键帧变化，关键帧按片段内的帧记录
  opacity = 100;
  rotation = 0;
  flipX = false;
  flipY = false;
  keyframes: Keyframe[] = [];
  constructor(source: TextSource, curFrame: number) {
    // 设置ID
    this.id = uniqueId();

    this.source = source;
    // 设置文字信息
    this._content = source.content;
    this.effect = source.effect ? cloneDeep(source.effect) : effectFrom(source);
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
  }
  // 宽高由文字排版得出，字体加载后自动更新
  get rect() {
    const { _content: text, _fontSize: fontSize, _fontFamily: fontFamily, _bold: bold, _italic: italic, effect: { letterSpacing, lineHeight }} = this;
    return getTextRect({ text, fontSize, fontFamily, bold, italic, letterSpacing: letterSpacing * fontSize / 100, lineHeight });
  }
  get width() {
    return this.rect.width;
  }
  get height() {
    return this.rect.height;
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
      effect: this.effect,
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
      effect: cloneDeep(this.effect), name: this.name,
      centerX: this.centerX, centerY: this.centerY, scale: this.scale, rotation: this.rotation, flipX: this.flipX, flipY: this.flipY, adjust: { ...this.adjust }, mask: { ...this.mask }, opacity: this.opacity,
      keyframes: this.keyframes.map(keyframe => ({ ...keyframe, frame: keyframe.frame - shift }))
    });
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