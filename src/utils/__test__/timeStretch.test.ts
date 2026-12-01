import { describe, expect, it } from 'vitest';
import { stretchChannels } from '../timeStretch';

const sampleRate = 8000;
const sine = (frequency: number, seconds: number) => Float32Array.from({ length: sampleRate * seconds }, (_, i) => Math.sin(2 * Math.PI * frequency * i / sampleRate));

// 按上升过零点数估算频率，跳过首尾半帧
function frequencyOf(samples: Float32Array) {
  const margin = Math.round(sampleRate * 0.05);
  let crossings = 0;
  for (let i = margin + 1; i < samples.length - margin; i++) if (samples[i - 1] < 0 && samples[i] >= 0) crossings++;
  return crossings / ((samples.length - 2 * margin) / sampleRate);
}

describe('stretchChannels', () => {
  it.each([0.5, 1.5, 2])('keeps the pitch at speed %s', speed => {
    const [out] = stretchChannels([sine(440, 2)], speed, sampleRate);
    expect(out.length).toBe(Math.round(2 * sampleRate / speed));
    expect(frequencyOf(out)).toBeGreaterThan(430);
    expect(frequencyOf(out)).toBeLessThan(450);
  });

  it('keeps the level steady', () => {
    const [out] = stretchChannels([sine(440, 2)], 1.5, sampleRate);
    const peak = Math.max(...out.subarray(800, out.length - 800).map(Math.abs));
    expect(peak).toBeGreaterThan(0.9);
    expect(peak).toBeLessThan(1.1);
  });

  it('stretches every channel the same way', () => {
    const channel = sine(300, 1);
    const [left, right] = stretchChannels([channel, channel], 2, sampleRate);
    expect(right).toEqual(left);
  });

  it('keeps the pitch of low bass notes', () => {
    const [out] = stretchChannels([sine(43.65, 4)], 2, sampleRate);
    expect(frequencyOf(out)).toBeGreaterThan(42);
    expect(frequencyOf(out)).toBeLessThan(45.5);
  });

  it('reaches the end of the input', () => {
    const input = new Float32Array(sampleRate);
    input.fill(1, sampleRate - 400);
    const [out] = stretchChannels([input], 2, sampleRate);
    expect(Math.max(...out.subarray(out.length - 40))).toBeGreaterThan(0.5);
  });

  it.each([0.5, 2, 2.5, 4])('keeps the level up to both ends at speed %s', speed => {
    const [out] = stretchChannels([new Float32Array(sampleRate + 37).fill(1)], speed, sampleRate);
    expect(Math.min(...out)).toBeGreaterThan(0.99);
    expect(Math.max(...out)).toBeLessThan(1.01);
  });

  it.each([0.5, 0.7, 1.3, 2])('has no jumps up to the end at speed %s', speed => {
    // 叠加缓慢上升的直流，帧间错位时会在拼接处显出跳变
    const input = sine(220, 1.013).map((value, i) => value + i / sampleRate);
    const [out] = stretchChannels([input], speed, sampleRate);
    const steps = out.subarray(1).map((value, i) => Math.abs(value - out[i]));
    expect(Math.max(...steps)).toBeLessThan(1.5 * 2 * Math.PI * 220 / sampleRate);
  });

  it('gives the same result when stretched in pieces', () => {
    const input = sine(220, 2);
    const total = Math.round(2 * sampleRate / 1.5);
    const [whole] = stretchChannels([input], 1.5, sampleRate);
    const offsets: number[] = [];
    const split = 3001;
    const [head] = stretchChannels([input], 1.5, sampleRate, { length: split, offsets });
    const [tail] = stretchChannels([input], 1.5, sampleRate, { outputFrom: split, length: total - split, offsets });
    expect(Array.from(head).concat(Array.from(tail))
.map(v => v.toFixed(4))).toEqual(Array.from(whole).map(v => v.toFixed(4)));
  });

  it('only changes the length of very short audio', () => {
    expect(stretchChannels([new Float32Array([0, 1, 0, -1])], 2, sampleRate)[0]).toHaveLength(2);
  });
});
