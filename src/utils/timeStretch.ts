// 太短无法分帧时按线性插值改变长度
function resample(channel: Float32Array, length: number) {
  if (length === channel.length) return channel.slice();
  const ratio = channel.length / (length || 1);
  return Float32Array.from({ length }, (_, i) => {
    const x = i * ratio;
    const j = Math.floor(x);
    const a = channel[j] ?? 0;
    const b = channel[j + 1] ?? a;
    return a + (b - a) * (x - j);
  });
}

/**
 * WSOLA 变速不变调：按目标速度从输入里取一帧帧加窗的片段叠加到输出，
 * 每帧在名义位置附近找和上一帧自然延续最相似的位置，避免相位断裂。
 * 返回的每个声道长度为 round(输入长度 / speed)。
 */
export function stretchChannels(channels: Float32Array[], speed: number, sampleRate: number): Float32Array[] {
  const inputLength = channels[0]?.length ?? 0;
  const outputLength = Math.max(0, Math.round(inputLength / speed));
  const frame = 2 * Math.round(0.02 * sampleRate);
  if (speed === 1 || inputLength < frame * 2) return channels.map(channel => resample(channel, outputLength));
  const hop = frame / 2;
  const tolerance = Math.round(0.008 * sampleRate);
  const window = Float32Array.from({ length: frame }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / frame));
  const mono = new Float32Array(inputLength);
  for (const channel of channels) for (let i = 0; i < inputLength; i++) mono[i] += channel[i];
  const at = (data: Float32Array, i: number) => (i < inputLength ? data[i] : 0);
  // 粗略比较隔点采样，候选位置先隔 4 个样本找，再在附近逐个细找
  const similarity = (a: number, b: number, stride: number) => {
    let sum = 0;
    for (let i = 0; i < frame; i += stride) sum += at(mono, a + i) * at(mono, b + i);
    return sum;
  };
  const best = (natural: number, from: number, to: number, step: number, stride: number) => {
    let position = from;
    let score = -Infinity;
    for (let candidate = from; candidate <= to; candidate += step) {
      const value = similarity(candidate, natural, stride);
      if (value > score) {
        score = value;
        position = candidate;
      }
    }
    return position;
  };
  const output = channels.map(() => new Float32Array(outputLength + frame));
  const weight = new Float32Array(outputLength + frame);
  const last = Math.max(0, inputLength - frame);
  let previous = 0;
  for (let k = 0; k * hop < outputLength; k++) {
    let position = 0;
    if (k > 0) {
      const nominal = Math.min(Math.round(k * hop * speed), last);
      const natural = previous + hop;
      const from = Math.max(0, nominal - tolerance);
      const to = Math.min(last, nominal + tolerance);
      const coarse = best(natural, from, to, 4, 8);
      position = best(natural, Math.max(from, coarse - 3), Math.min(to, coarse + 3), 1, 2);
    }
    const target = k * hop;
    for (let i = 0; i < frame; i++) weight[target + i] += window[i];
    channels.forEach((channel, c) => {
      const out = output[c];
      for (let i = 0; i < frame; i++) out[target + i] += at(channel, position + i) * window[i];
    });
    previous = position;
  }
  return output.map(out => {
    const result = out.subarray(0, outputLength);
    for (let i = 0; i < outputLength; i++) if (weight[i] > 1e-3) result[i] /= weight[i];
    return result;
  });
}
