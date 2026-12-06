import { describe, expect, it } from 'vitest';
import { isShape, isSticker, shapes, shapeSvg, stickers, stickerSvg } from './stickers';

const parse = (svg: string) => new DOMParser().parseFromString(svg, 'image/svg+xml');

describe('stickers and shapes', () => {
  it('builds well-formed SVG for every item', () => {
    [...shapes.map(({ name }) => shapeSvg(name, { color: '#FF0000' })), ...stickers.map(({ name }) => stickerSvg(name))].forEach(svg => {
      expect(parse(svg).querySelector('parsererror')).toBeNull();
      expect(parse(svg).documentElement.getAttribute('viewBox')).toMatch(/^0 0 100 \d+$/);
    });
  });

  it('fills or outlines shapes in the chosen colour', () => {
    const filled = parse(shapeSvg('star', { color: '#123456' })).querySelector('path')!;
    expect(filled.getAttribute('fill')).toBe('#123456');
    const outlined = parse(shapeSvg('star', { color: '#123456', outline: true })).querySelector('path')!;
    expect(outlined.getAttribute('fill')).toBe('none');
    expect(outlined.getAttribute('stroke')).toBe('#123456');
    expect(parse(shapeSvg('line', { color: 'red' })).querySelector('path')!.getAttribute('stroke')).toBe('red');
  });

  it('escapes colour values and keeps names unique', () => {
    expect(shapeSvg('rect', { color: '"><script>' })).not.toContain('<script>');
    expect(new Set([...shapes, ...stickers].map(({ name }) => name)).size).toBe(shapes.length + stickers.length);
    expect(isShape('arrow') && isSticker('fire') && !isShape('fire')).toBe(true);
  });
});
