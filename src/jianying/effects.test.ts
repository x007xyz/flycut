import { describe, expect, it } from 'vitest';
import { keyframeList, maskConfig } from './effects';

describe('maskConfig', () => {
  it('sizes a circle by the shorter side of the clip', () => {
    const { config } = maskConfig({ shape: 'ellipse', size: 50, invert: true }, 1920, 1080, 'id')?.mask ?? {};
    expect(config).toMatchObject({ height: 0.5, width: 0.2813, invert: true, centerY: 0 });
  });

  it('puts the linear mask line at the kept height', () => {
    expect(maskConfig({ shape: 'linear', size: 75, invert: false }, 100, 100, 'id')?.mask.config.centerY).toBe(-0.5);
  });

  it('shares the id between masks and common_mask', () => {
    const result = maskConfig({ shape: 'heart', size: 60, invert: false }, 100, 200, 'm1');
    if (!result) throw new Error('missing mask');
    const { mask, common } = result;
    expect(common.id).toBe(mask.id);
    expect(common.config.expansion).toBe(0);
    expect(mask.config.width).toBeCloseTo(0.3 * 200 * 1.115 / 100, 3);
  });

  it('skips clips without a mask', () => {
    expect(maskConfig({ shape: 'none', size: 60, invert: false }, 100, 100, 'id')).toBeUndefined();
  });
});

describe('keyframeList', () => {
  it('builds linear keyframes in microseconds', () => {
    const list = keyframeList('KFTypeAlpha', [[0, 1], [500000, 0.25]]);
    expect(list.property_type).toBe('KFTypeAlpha');
    expect(list.keyframe_list.map(item => [item.time_offset, item.values[0], item.curveType])).toEqual([[0, 1, 'Line'], [500000, 0.25, 'Line']]);
  });
});
