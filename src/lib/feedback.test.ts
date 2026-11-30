import { describe, it, expect, vi } from 'vitest';
import { formatRemaining, renderProgress } from './feedback';

describe('export progress', () => {
  it('estimates the remaining time from elapsed time and progress', () => {
    expect(formatRemaining(10_000, 0.5)).toBe('约 10 秒');
    expect(formatRemaining(30_000, 0.25)).toBe('约 1 分 30 秒');
    expect(formatRemaining(500, 0.5)).toBe('');
    expect(formatRemaining(10_000, 1)).toBe('');
  });
  it('throttles updates but always reports the last frame', () => {
    let time = 0;
    const update = vi.fn();
    const report = renderProgress({ update }, () => time);
    report(1, 100);
    time = 100;
    report(2, 100);
    time = 2000;
    report(50, 100);
    report(100, 100);
    expect(update.mock.calls).toEqual([[0.01, ''], [0.5, '约 2 秒'], [1, '']]);
  });
});
