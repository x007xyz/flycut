import type { Paint, TextEffect, TextShadow, TextStroke } from '@/render/textEffect';
import { defaultLineHeight } from '@/render/textEffect';

// 长度都是字号的百分比
const solid = (color: string): Paint => ({ type: 'solid', color });
const linear = (angle: number, ...colors: string[]): Paint => ({
  type: 'linear',
  angle,
  stops: colors.map((color, index) => ({ offset: index / (colors.length - 1), color }))
});
const texture = (name: string): Paint => ({ type: 'image', url: `textures/${name}` });
const stroke = (color: string, width = 16): TextStroke => ({ color, width });
const glow = (color: string, blur = 30): TextShadow => ({ color, blur, x: 0, y: 0 });
const drop = (color: string, offset = 8, blur = 0): TextShadow => ({ color, blur, x: offset, y: offset });

function effect(fill: Paint, { strokes = [], shadows = [], background }: Partial<Pick<TextEffect, 'strokes' | 'shadows' | 'background'>> = {}): TextEffect {
  return { fill, strokes, shadows, ...(background ? { background } : {}), letterSpacing: 0, lineHeight: defaultLineHeight };
}
const box = (color: string, opacity = 100) => ({ color, opacity, radius: 16, padding: 16 });

const outlined: [string, string][] = [
  ['#FFFFFF', '#000000'], ['#000000', '#FFFFFF'], ['#FFDE02', '#000000'], ['#FFFFFF', '#F57165'],
  ['#B7DCF6', '#000000'], ['#FFD9E8', '#FF619D'], ['#C0F1F5', '#1B81E7'], ['#DCE57E', '#2B6323'],
  ['#C1E8BF', '#027B88'], ['#FFFFFF', '#FF2570'], ['#AB4A37', '#FFFFFF'], ['#F9F3C4', '#4A4238'],
  ['#FFD9C6', '#A74F59'], ['#69F0AE', '#000000'], ['#FFFFFF', '#00A16C']
];
const doubleOutlined: [string, string, string][] = [
  ['#FFFFFF', '#FF2570', '#FFFFFF'], ['#FFDE02', '#000000', '#FFFFFF'], ['#FFFFFF', '#1B81E7', '#FFFFFF'],
  ['#FFFFFF', '#000000', '#FFDE02'], ['#FFD9E8', '#FF619D', '#7A1F45'], ['#FFFFFF', '#00A16C', '#063B2A']
];
const boxed: [string, string, number?][] = [
  ['#0A0A15', '#FFFFFF'], ['#FFFFFF', '#000000'], ['#FFFFFF', '#EB6969'], ['#000000', '#FFDE02'],
  ['#FFFFFF', '#000000', 50], ['#FFFFFF', '#1B81E7']
];

export const textPresets: TextEffect[] = [
  ...outlined.map(([fill, color]) => effect(solid(fill), { strokes: [stroke(color)] })),
  ...doubleOutlined.map(([fill, inner, outer]) => effect(solid(fill), { strokes: [stroke(inner, 14), stroke(outer, 28)] })),
  ...['#00E5FF', '#FF2DF1', '#FFE600', '#39FF14', '#FF3B3B'].map(color => effect(solid('#FFFFFF'), { shadows: [glow(color), glow(color, 12)] })),
  effect(solid('#FFFFFF'), { shadows: [drop('#000000')] }),
  effect(solid('#FFDE02'), { strokes: [stroke('#000000', 10)], shadows: [drop('#000000', 10)] }),
  effect(solid('#FFFFFF'), { strokes: [stroke('#FF2570', 10)], shadows: [drop('#7A1F45', 10)] }),
  effect(linear(90, '#FFF6A5', '#FF9A1F'), { strokes: [stroke('#5A2A00', 14)] }),
  effect(linear(90, '#FFFFFF', '#8FD3FF'), { strokes: [stroke('#0A3D91', 14)] }),
  effect(linear(0, '#FF5EAE', '#FFB86B', '#FFF36B'), { strokes: [stroke('#FFFFFF', 14)] }),
  effect(linear(90, '#B8FF5E', '#00B386'), { strokes: [stroke('#FFFFFF', 12), stroke('#00573F', 26)] }),
  effect(linear(0, '#7F5CFF', '#00D2FF'), { shadows: [glow('#7F5CFF', 24)] }),
  effect(texture('gold.jpg'), { strokes: [stroke('#5A3A00', 12)] }),
  effect(texture('rainbow.jpg'), { strokes: [stroke('#FFFFFF', 14)] }),
  effect(texture('marble.jpg'), { strokes: [stroke('#333333', 10)] }),
  effect(texture('galaxy.jpg'), { strokes: [stroke('#FFFFFF', 10)], shadows: [glow('#B983FF', 24)] }),
  effect(texture('candy.png'), { strokes: [stroke('#FFFFFF', 12), stroke('#FF619D', 24)] }),
  ...boxed.map(([fill, color, opacity]) => effect(solid(fill), { background: box(color, opacity) }))
];
