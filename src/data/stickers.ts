import { t } from '@/lib/i18n';

export interface ShapeItem {
  name: string,
  label: string,
  /** viewBox 宽高，高默认等于宽 */
  height?: number,
  /** 路径，填充或描边按用户选择；line 只有描边 */
  path: string,
  strokeOnly?: boolean
}

export interface StickerItem {
  name: string,
  label: string,
  /** 100x100 画布内的 SVG 内容，自带颜色 */
  body: string
}

const star = (cx: number, cy: number, outer: number, inner: number, points = 5) => `${Array.from({ length: points * 2 }, (_, index) => {
  const radius = index % 2 ? inner : outer;
  const angle = Math.PI * index / points - Math.PI / 2;
  return `${index ? 'L' : 'M'}${(cx + radius * Math.cos(angle)).toFixed(2)} ${(cy + radius * Math.sin(angle)).toFixed(2)}`;
}).join(' ')} Z`;

const heart = 'M50 88 C20 66 6 50 6 32 C6 16 18 6 31 6 C40 6 46 11 50 18 C54 11 60 6 69 6 C82 6 94 16 94 32 C94 50 80 66 50 88 Z';

export const shapes: ShapeItem[] = [
  { name: 'rect', label: '矩形', path: 'M6 6 H94 V94 H6 Z' },
  { name: 'roundRect', label: '圆角矩形', path: 'M24 6 H76 A18 18 0 0 1 94 24 V76 A18 18 0 0 1 76 94 H24 A18 18 0 0 1 6 76 V24 A18 18 0 0 1 24 6 Z' },
  { name: 'circle', label: '圆形', path: 'M50 6 A44 44 0 1 1 49.99 6 Z' },
  { name: 'triangle', label: '三角形', path: 'M50 8 L94 90 H6 Z' },
  { name: 'diamond', label: '菱形', path: 'M50 6 L94 50 L50 94 L6 50 Z' },
  { name: 'hexagon', label: '六边形', path: 'M28 10 H72 L94 50 L72 90 H28 L6 50 Z' },
  { name: 'star', label: '星形', path: star(50, 52, 46, 19) },
  { name: 'heart', label: '心形', path: heart },
  { name: 'bubble', label: '对话框', path: 'M14 8 H86 A8 8 0 0 1 94 16 V64 A8 8 0 0 1 86 72 H40 L22 92 V72 H14 A8 8 0 0 1 6 64 V16 A8 8 0 0 1 14 8 Z' },
  { name: 'arrow', label: '箭头', height: 50, path: 'M6 18 H64 V6 L94 25 L64 44 V32 H6 Z' },
  { name: 'line', label: '直线', height: 12, path: 'M6 6 H94', strokeOnly: true }
];

export const stickers: StickerItem[] = [
  {
    name: 'smile',
    label: '笑脸',
    body: '<circle cx="50" cy="50" r="44" fill="#FFD43B" stroke="#E8A400" stroke-width="3"/><circle cx="35" cy="40" r="6" fill="#4A2C00"/><circle cx="65" cy="40" r="6" fill="#4A2C00"/><path d="M28 58 Q50 82 72 58" fill="none" stroke="#4A2C00" stroke-width="6" stroke-linecap="round"/>'
  },
  {
    name: 'love',
    label: '爱心',
    body: `<path d="${heart}" fill="#FF4D6D" stroke="#C9184A" stroke-width="3"/><path d="M26 24 Q20 30 22 40" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round" opacity="0.7"/>`
  },
  {
    name: 'starBadge',
    label: '星星',
    body: `<path d="${star(50, 52, 46, 20)}" fill="#FFC300" stroke="#FF8C00" stroke-width="3" stroke-linejoin="round"/>`
  },
  {
    name: 'fire',
    label: '火焰',
    body: '<path d="M50 6 C56 26 80 36 80 62 C80 82 66 94 50 94 C34 94 20 82 20 62 C20 46 30 38 34 26 C40 36 42 42 46 44 C48 32 46 18 50 6 Z" fill="#FF5A1F"/><path d="M50 50 C56 60 66 66 66 78 C66 88 58 94 50 94 C42 94 34 88 34 78 C34 68 44 62 50 50 Z" fill="#FFC300"/>'
  },
  {
    name: 'sparkle',
    label: '闪光',
    body: '<path d="M44 8 L52 38 L82 46 L52 54 L44 84 L36 54 L6 46 L36 38 Z" fill="#FFE066"/><path d="M78 6 L82 18 L94 22 L82 26 L78 38 L74 26 L62 22 L74 18 Z" fill="#FFFFFF"/><path d="M80 66 L83 75 L92 78 L83 81 L80 90 L77 81 L68 78 L77 75 Z" fill="#FFF3BF"/>'
  },
  {
    name: 'check',
    label: '对勾',
    body: '<circle cx="50" cy="50" r="44" fill="#2FB344"/><path d="M28 52 L44 68 L74 34" fill="none" stroke="#FFFFFF" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>'
  },
  {
    name: 'cross',
    label: '叉号',
    body: '<circle cx="50" cy="50" r="44" fill="#E03131"/><path d="M33 33 L67 67 M67 33 L33 67" stroke="#FFFFFF" stroke-width="10" stroke-linecap="round"/>'
  },
  {
    name: 'question',
    label: '问号',
    body: '<circle cx="50" cy="50" r="44" fill="#4C6EF5"/><path d="M36 38 C36 22 64 22 64 38 C64 50 50 50 50 62" fill="none" stroke="#FFFFFF" stroke-width="9" stroke-linecap="round"/><circle cx="50" cy="77" r="6" fill="#FFFFFF"/>'
  },
  {
    name: 'exclaim',
    label: '感叹号',
    body: '<path d="M50 6 L96 88 H4 Z" fill="#FAB005" stroke="#E67700" stroke-width="3" stroke-linejoin="round"/><path d="M50 34 V60" stroke="#212529" stroke-width="9" stroke-linecap="round"/><circle cx="50" cy="74" r="5.5" fill="#212529"/>'
  },
  {
    name: 'lightning',
    label: '闪电',
    body: '<path d="M58 4 L18 56 H46 L38 96 L82 40 H54 Z" fill="#FFD43B" stroke="#F08C00" stroke-width="3" stroke-linejoin="round"/>'
  },
  {
    name: 'music',
    label: '音符',
    body: '<path d="M38 74 V20 L84 10 V64" fill="none" stroke="#7048E8" stroke-width="8" stroke-linejoin="round"/><ellipse cx="28" cy="76" rx="14" ry="11" fill="#7048E8"/><ellipse cx="74" cy="66" rx="14" ry="11" fill="#7048E8"/>'
  },
  {
    name: 'crown',
    label: '皇冠',
    body: '<path d="M10 78 L6 26 L30 48 L50 14 L70 48 L94 26 L90 78 Z" fill="#FCC419" stroke="#E67700" stroke-width="3" stroke-linejoin="round"/><rect x="10" y="80" width="80" height="10" rx="3" fill="#E67700"/>'
  },
  {
    name: 'new',
    label: 'NEW',
    body: '<rect x="4" y="24" width="92" height="52" rx="12" fill="#F03E3E"/><text x="50" y="61" text-anchor="middle" font-family="Arial, sans-serif" font-weight="bold" font-size="32" fill="#FFFFFF">NEW</text>'
  },
  {
    name: 'hot',
    label: 'HOT',
    body: '<rect x="4" y="24" width="92" height="52" rx="26" fill="#FF922B"/><text x="50" y="61" text-anchor="middle" font-family="Arial, sans-serif" font-weight="bold" font-size="32" fill="#FFFFFF">HOT</text>'
  },
  {
    name: 'like',
    label: '点赞',
    body: '<circle cx="50" cy="50" r="44" fill="#1C7ED6"/><path d="M26 46 H36 V76 H26 Z M40 46 L52 24 C58 24 60 30 58 36 L56 44 H72 C77 44 80 48 79 53 L75 71 C74 74 71 76 68 76 H40 Z" fill="#FFFFFF"/>'
  },
  {
    name: 'sun',
    label: '太阳',
    body: `<g stroke="#FAB005" stroke-width="7" stroke-linecap="round">${Array.from({ length: 8 }, (_, index) => {
      const angle = Math.PI * index / 4;
      const point = (radius: number) => `${(50 + radius * Math.cos(angle)).toFixed(1)} ${(50 + radius * Math.sin(angle)).toFixed(1)}`;
      return `<path d="M${point(34)} L${point(46)}"/>`;
    }).join('')}</g><circle cx="50" cy="50" r="24" fill="#FFD43B"/>`
  }
];

export interface ShapeStyle {
  color: string,
  /** 只描边不填充 */
  outline?: boolean
}

export const isShape = (name: string) => shapes.some(shape => shape.name === name);
export const isSticker = (name: string) => stickers.some(sticker => sticker.name === name);

const wrap = (width: number, height: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${body}</svg>`;
const escapeAttr = (value: string) => value.replace(/[&"<>]/g, char => `&#${char.charCodeAt(0)};`);

export function shapeSvg(name: string, { color, outline }: ShapeStyle) {
  const shape = shapes.find(item => item.name === name);
  if (!shape) throw new Error(`Unknown shape ${name}`);
  const paint = escapeAttr(color);
  const stroke = shape.strokeOnly || outline;
  const style = stroke ? `fill="none" stroke="${paint}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"` : `fill="${paint}"`;
  return wrap(100, shape.height ?? 100, `<path d="${shape.path}" ${style}/>`);
}

export function stickerSvg(name: string) {
  const sticker = stickers.find(item => item.name === name);
  if (!sticker) throw new Error(`Unknown sticker ${name}`);
  return wrap(100, 100, sticker.body);
}

export const shapeLabel = (name: string) => t(shapes.find(item => item.name === name)?.label ?? name);
export const stickerLabel = (name: string) => t(stickers.find(item => item.name === name)?.label ?? name);
