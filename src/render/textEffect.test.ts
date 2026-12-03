import { describe, expect, it, vi } from 'vitest';
import { effectFrom, isTextEffect, type TextEffect } from './textEffect';
import { textBleed } from './text';
import { TextTrack } from '@/class/TextTrack';

vi.mock('@/utils/common', () => ({ getTextRect: () => ({ width: 100, height: 40 }) }));

const effect = (patch: Partial<TextEffect> = {}): TextEffect => ({ fill: { type: 'solid', color: '#fff' }, strokes: [], shadows: [], letterSpacing: 0, lineHeight: 1.2, ...patch });

describe('text effect', () => {
  it('converts legacy fill, stroke and background to layers that keep the 4px look', () => {
    expect(effectFrom({ fill: '#fff', stroke: '#000', textBackgroundColor: '#f00', fontSize: 40 })).toEqual({
      fill: { type: 'solid', color: '#fff' },
      strokes: [{ color: '#000', width: 10 }],
      shadows: [],
      background: { color: '#f00', opacity: 100, radius: 10, padding: 10 },
      letterSpacing: 0,
      lineHeight: 1.2
    });
    expect(effectFrom({ fill: '#fff', fontSize: 40 })).toEqual(effect());
  });

  it('accepts layered effects and rejects untrusted textures or malformed layers', () => {
    expect(isTextEffect(effect({
      fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#f00' }, { offset: 1, color: '#00f' }] },
      strokes: [{ color: '#000', width: 20 }, { color: '#fff', width: 8 }],
      shadows: [{ color: '#ff0', blur: 30, x: 0, y: 0 }]
    }))).toBe(true);
    expect(isTextEffect(effect({ fill: { type: 'image', url: 'data:image/png;base64,AAAA' }}))).toBe(true);
    expect(isTextEffect(effect({ fill: { type: 'image', url: 'https://example.com/a.png' }}))).toBe(false);
    expect(isTextEffect(effect({ strokes: [{ color: '#000', width: Number.NaN }] }))).toBe(false);
    expect(isTextEffect(effect({ fill: { type: 'linear', angle: 0, stops: [{ offset: 0, color: '#f00' }] }}))).toBe(false);
  });

  it('grows the bleed with the widest stroke plus shadow reach and background padding', () => {
    expect(textBleed({ fontSize: 100, effect: effect() })).toBe(4 + 2 + 50);
    expect(textBleed({ fontSize: 100, effect: effect({ strokes: [{ color: '#000', width: 20 }], shadows: [{ color: '#000', blur: 10, x: 5, y: -15 }] }) })).toBe(10 + 15 + 10 + 2 + 50);
    expect(textBleed({ fontSize: 100, effect: effect({ background: { color: '#000', opacity: 100, radius: 0, padding: 40 }}) })).toBe(40 + 2 + 50);
  });

  it('edits the first layer through the legacy color accessors and copies effects on split', () => {
    const track = new TextTrack({ content: 'text', fill: '#fff', fontSize: 40, fontFamily: 'Arial', name: 'Text' }, 0);
    track.effect.strokes = [{ color: '#000', width: 20 }, { color: '#fff', width: 5 }];
    track.stroke = '#f00';
    expect(track.effect.strokes).toEqual([{ color: '#f00', width: 20 }, { color: '#fff', width: 5 }]);
    track.stroke = undefined;
    expect(track.effect.strokes).toEqual([{ color: '#fff', width: 5 }]);
    track.textBackgroundColor = '#00f';
    expect(track.effect.background).toEqual({ color: '#00f', opacity: 100, radius: 10, padding: 10 });
    track.effect.fill = { type: 'linear', angle: 0, stops: [{ offset: 0, color: '#123456' }, { offset: 1, color: '#fff' }] };
    expect(track.fill).toBe('#123456');
    const copy = track.split(30);
    expect(copy.effect).toEqual(track.effect);
    expect(copy.effect).not.toBe(track.effect);
  });
});
