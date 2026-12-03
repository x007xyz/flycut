// 花字分层样式：背景 → 阴影/发光 → 描边（从宽到窄）→ 填充
// 长度都按字号的百分比记录，文字缩放和导出放大时效果按比例变化
export interface GradientStop { offset: number, color: string }
export type Paint =
  | { type: 'solid', color: string }
  // angle 为角度，0 表示从左到右；offset 为 0–1
  | { type: 'linear', angle: number, stops: GradientStop[] }
  // 纹理按 cover 方式铺满文字框
  | { type: 'image', url: string };

export interface TextStroke { color: string, width: number }
export interface TextShadow { color: string, blur: number, x: number, y: number }
export interface TextBackground { color: string, opacity: number, radius: number, padding: number }

export interface TextEffect {
  fill: Paint,
  strokes: TextStroke[],
  shadows: TextShadow[],
  background?: TextBackground,
  letterSpacing: number,
  // 行高为字号的倍数
  lineHeight: number
}

export const defaultLineHeight = 1.2;

// 旧版描边、背景内边距和圆角固定为 4px，换算成字号百分比后外观不变
export const legacyLength = (fontSize: number) => Math.round(400 / fontSize * 10) / 10;

export function effectFrom({ fill, stroke, textBackgroundColor, fontSize }: { fill: string, stroke?: string, textBackgroundColor?: string, fontSize: number }): TextEffect {
  const length = legacyLength(fontSize);
  return {
    fill: { type: 'solid', color: fill },
    strokes: stroke ? [{ color: stroke, width: length }] : [],
    shadows: [],
    ...(textBackgroundColor ? { background: { color: textBackgroundColor, opacity: 100, radius: length, padding: length }} : {}),
    letterSpacing: 0,
    lineHeight: defaultLineHeight
  };
}

export const paintColor = (paint: Paint) => (paint.type === 'solid' ? paint.color : paint.type === 'linear' ? paint.stops[0]?.color ?? '#ffffff' : '#ffffff');

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isColor = (value: unknown) => typeof value === 'string' && value.length < 64;
const isNumber = (value: unknown, min = -Infinity, max = Infinity) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
// 纹理只接受内嵌图片和站内路径，导入的草稿不能让编辑器去请求任意地址
export const isTextureUrl = (value: unknown) => typeof value === 'string' && (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(value) || /^\/?textures\/[\w.-]+$/.test(value));

function isPaint(value: unknown): value is Paint {
  if (!isRecord(value)) return false;
  if (value.type === 'solid') return isColor(value.color);
  if (value.type === 'image') return isTextureUrl(value.url);
  return value.type === 'linear' && isNumber(value.angle) && Array.isArray(value.stops) && value.stops.length >= 2 && value.stops.length <= 16
    && value.stops.every(stop => isRecord(stop) && isNumber(stop.offset, 0, 1) && isColor(stop.color));
}

// 旧版 4px 换算到 1px 字号时是 400%，上限要留出余量
const maxLength = 1000;
const list = (value: unknown, valid: (item: Record<string, unknown>) => boolean) => Array.isArray(value) && value.length <= 16 && value.every(item => isRecord(item) && valid(item));

export function isTextEffect(value: unknown): value is TextEffect {
  if (!isRecord(value)) return false;
  const { background } = value;
  return isPaint(value.fill)
    && list(value.strokes, stroke => isColor(stroke.color) && isNumber(stroke.width, 0, maxLength))
    && list(value.shadows, shadow => isColor(shadow.color) && isNumber(shadow.blur, 0, maxLength) && isNumber(shadow.x, -maxLength, maxLength) && isNumber(shadow.y, -maxLength, maxLength))
    && (background === undefined || (isRecord(background) && isColor(background.color) && isNumber(background.opacity, 0, 100)
      && isNumber(background.radius, 0, maxLength) && isNumber(background.padding, 0, maxLength)))
    && isNumber(value.letterSpacing, -100, 200) && isNumber(value.lineHeight, 0.5, 5);
}
