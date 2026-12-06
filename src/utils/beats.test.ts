import { describe, expect, it } from 'vitest';
import { detectBeats, monoMix } from './beats';

describe('beat detection', () => {
  it('finds clicks in a quiet signal', () => {
    const rate = 8000;
    const samples = new Float32Array(rate * 4);
    for (let index = 0; index < samples.length; index++) samples[index] = Math.sin(index) * 0.001;
    [0.5, 1, 1.5, 2, 2.5, 3].forEach(time => {
      for (let index = 0; index < 400; index++) samples[Math.round(time * rate) + index] = Math.sin(index * 0.3) * (1 - index / 400);
    });
    const beats = detectBeats(samples, rate);
    expect(beats).toHaveLength(6);
    beats.forEach((beat, index) => expect(Math.abs(beat - (index + 1) * 0.5)).toBeLessThan(0.05));
  });

  it('finds beats in the first and last analysis frames', () => {
    const rate = 8000;
    const samples = new Float32Array(rate);
    samples.fill(0.5, 0, 100);
    samples.fill(0.5, rate - 100);
    const beats = detectBeats(samples, rate);
    expect(beats).toHaveLength(2);
    expect(beats[0]).toBe(0);
    expect(beats[1]).toBeGreaterThan(0.95);
  });

  it('ignores beats outside the range without letting them suppress beats inside', () => {
    const rate = 8000;
    const samples = new Float32Array(rate);
    samples.fill(0.5, 800, 900);
    samples.fill(0.5, 1600, 1700);
    expect(detectBeats(samples, rate)).toHaveLength(1);
    const inside = detectBeats(samples, rate, 0.25, [0.15, 1]);
    expect(inside).toHaveLength(1);
    expect(inside[0]).toBeGreaterThan(0.15);
  });

  it('ignores silence and keeps the minimum gap', () => {
    expect(detectBeats(new Float32Array(8000), 8000)).toEqual([]);
    expect(Array.from(monoMix([new Float32Array([1, 0]), new Float32Array([0, 1])]))).toEqual([0.5, 0.5]);
  });
});

describe('noise gate worklet', () => {
  it('lowers quiet noise and passes loud audio', async() => {
    const { gateSource, gateProcessor } = await import('./denoise');
    let Processor: any;
    class AudioWorkletProcessor { port = { onmessage: null as null | (() => void) }; }
    // eslint-disable-next-line no-new-func
    new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', gateSource)(AudioWorkletProcessor, (name: string, value: unknown) => {
      expect(name).toBe(gateProcessor);
      Processor = value;
    }, 8000);
    const gate = new Processor();
    const run = (amplitude: number) => {
      const input = Float32Array.from({ length: 4000 }, (_, index) => Math.sin(index * 0.5) * amplitude);
      const output = new Float32Array(4000);
      gate.process([[input]], [[output]]);
      return Math.max(...output.slice(3000).map(Math.abs)) / amplitude;
    };
    expect(run(0.001)).toBeLessThan(0.1);
    expect(run(0.5)).toBeGreaterThan(0.9);
    // 新建的噪声门遇到持续的声音直接打开
    const fresh = new Processor();
    const loud = Float32Array.from({ length: 128 }, (_, index) => Math.sin(index * 0.5) * 0.5);
    const output = new Float32Array(128);
    fresh.process([[loud]], [[output]]);
    expect(Math.abs(output[1] / loud[1])).toBeGreaterThan(0.99);
    expect(fresh.process([[loud]], [[output]])).toBe(true);
    fresh.port.onmessage();
    expect(fresh.process([[loud]], [[output]])).toBe(false);
  });
});
