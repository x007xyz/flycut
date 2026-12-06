import { describe, expect, it, vi } from 'vitest';
import { clipGainAt, gainAt, gainEnvelope, scheduleGain } from './audioGain';

describe('audio gain envelope', () => {
  it('applies volume and linear fades over the clip', () => {
    // 片段位于 1s–5s，音量 50%，淡入 1s、淡出 2s
    const envelope = gainEnvelope({ start: 30, end: 150, volume: 50, fadeIn: 1, fadeOut: 2 });
    expect(gainAt(envelope, 1)).toBe(0);
    expect(gainAt(envelope, 1.5)).toBeCloseTo(0.25);
    expect(gainAt(envelope, 2.5)).toBe(0.5);
    expect(gainAt(envelope, 4)).toBeCloseTo(0.25);
    expect(gainAt(envelope, 5)).toBe(0);
  });

  it('keeps a constant gain without fades and shortens fades longer than the clip', () => {
    expect(gainAt(gainEnvelope({ start: 0, end: 30 }), 0)).toBe(1);
    const envelope = gainEnvelope({ start: 0, end: 30, fadeIn: 1, fadeOut: 1 });
    expect(gainAt(envelope, 0.5)).toBeCloseTo(1);
    expect(gainAt(envelope, 0.25)).toBeCloseTo(0.5);
  });

  it('follows volume keyframes, multiplied by the fades', () => {
    // 片段位于 1s–3s，素材第 0 帧音量 0、第 60 帧 100%
    const keyframes = [{ frame: 0, volume: 0 }, { frame: 60, volume: 100 }];
    expect(gainAt(gainEnvelope({ start: 30, end: 90, keyframes }), 2)).toBeCloseTo(0.5);
    const faded = gainEnvelope({ start: 30, end: 90, fadeOut: 1, keyframes });
    expect(gainAt(faded, 2.5)).toBeCloseTo(0.375);
    expect(gainAt(faded, 3)).toBe(0);
    const eased = gainEnvelope({ start: 30, end: 90, keyframes: [{ frame: 0, volume: 0, ease: 'inQuad' as const }, { frame: 60, volume: 100 }] });
    expect(gainAt(eased, 2)).toBeCloseTo(0.25);
    // 2 倍速、裁掉开头 30 帧：时间轴 1.5s 对应素材第 60 帧
    expect(gainAt(gainEnvelope({ start: 30, end: 90, offsetL: 30, speed: 2, keyframes }), 1.5)).toBeCloseTo(1);
  });

  it('gives the preview the same gain without building the envelope', () => {
    const keyframes = [{ frame: 0, volume: 0, ease: 'outQuad' as const }, { frame: 60, volume: 100 }];
    const clip = { start: 30, end: 90, volume: 80, fadeIn: 0.5, fadeOut: 1, keyframes };
    for (const time of [1, 1.25, 2, 2.5, 3]) expect(clipGainAt(clip, time)).toBeCloseTo(gainAt(gainEnvelope(clip), time), 1);
    expect(clipGainAt({ start: 30, end: 90, volume: 80, fadeOut: 1 }, 2.5)).toBeCloseTo(0.4);
  });

  it('schedules the envelope inside a mixing window', () => {
    const calls: [string, number, number][] = [];
    const param = {
      setValueAtTime: (value: number, time: number) => calls.push(['set', value, time]),
      linearRampToValueAtTime: (value: number, time: number) => calls.push(['ramp', value, time])
    } as unknown as AudioParam;
    const envelope = gainEnvelope({ start: 0, end: 300, fadeOut: 2 });
    // 混音窗口 5s–10s，片段淡出从 8s 开始
    scheduleGain(param, envelope, 5, 10, 5);
    expect(calls).toEqual([['set', 1, 0], ['ramp', 1, 3], ['ramp', 0, 5]]);
  });
});

describe('preview element gain', () => {
  it('connects the element while playing and disconnects it on release', async() => {
    const node = () => ({ connect: vi.fn((next: unknown) => next), disconnect: vi.fn(), gain: { value: 1 }});
    const source = node();
    const gain = node();
    class FakeContext {
      state = 'running';
      destination = {};
      createMediaElementSource = vi.fn(() => source);
      createGain = vi.fn(() => gain);
    }
    vi.stubGlobal('AudioContext', FakeContext);
    const { setElementGain, releaseElementGain } = await import('./audioGain');
    const element = {} as HTMLMediaElement;
    setElementGain(element, 1.5);
    setElementGain(element, 0.5);
    expect(source.connect).toHaveBeenCalledTimes(1);
    expect(gain.gain.value).toBe(0.5);
    releaseElementGain(element);
    expect(source.disconnect).toHaveBeenCalledTimes(1);
    setElementGain(element, 1);
    expect(source.connect).toHaveBeenCalledTimes(2);
    Reflect.deleteProperty(window, 'AudioContext');
  });
});
