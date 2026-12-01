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

export interface StretchOptions {
  /** 片段输出第 0 个样本对应的素材位置在 channels 里的下标，可以为负 */
  origin?: number
  /** 本次输出在整个片段输出里的起点 */
  outputFrom?: number
  /** 本次输出的样本数，默认用到输入末尾 */
  length?: number
  /** 各帧相对名义位置的偏移，跨多次调用共用，分段计算的结果和一次算完一致 */
  offsets?: number[]
}

/**
 * WSOLA 变速不变调：输出按半帧间隔排帧，第 k 帧以输出第 k 个半帧为中心，
 * 在名义素材位置附近找和上一帧自然延续最相似的位置叠加，避免相位断裂。
 * channels 需要覆盖本次输出对应素材前后各约 0.02 × speed + 0.1 秒。
 */
export function stretchChannels(channels: Float32Array[], speed: number, sampleRate: number, options: StretchOptions = {}): Float32Array[] {
  const inputLength = channels[0]?.length ?? 0;
  const { origin = 0, outputFrom = 0, offsets = [] } = options;
  const outputLength = Math.max(0, options.length ?? Math.round((inputLength - origin) / speed) - outputFrom);
  const hop = Math.round(0.02 * sampleRate);
  const frame = hop * 2;
  if (speed === 1 || inputLength < frame * 2) {
    const begin = origin + Math.round(outputFrom * speed);
    return channels.map(channel => resample(channel.subarray(Math.max(0, begin), begin + Math.round(outputLength * speed)), outputLength));
  }
  // 搜索范围至少覆盖半个低音周期（约 40Hz），否则长音会被拉到错误的音高
  const tolerance = Math.round(0.013 * sampleRate);
  const window = Float32Array.from({ length: frame }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / frame));
  const mono = new Float32Array(inputLength);
  for (const channel of channels) for (let i = 0; i < inputLength; i++) mono[i] += channel[i];
  const at = (data: Float32Array, i: number) => (i >= 0 && i < inputLength ? data[i] : 0);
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
  const nominal = (k: number) => origin + Math.round(k * hop * speed) - hop;
  const position = (k: number) => {
    if (offsets[k] === undefined) {
      if (k === 0 || offsets[k - 1] === undefined) offsets[k] = 0;
      else {
        const natural = nominal(k - 1) + offsets[k - 1] + hop;
        const coarse = best(natural, nominal(k) - tolerance, nominal(k) + tolerance, 4, 8);
        offsets[k] = best(natural, coarse - 3, coarse + 3, 1, 2) - nominal(k);
      }
    }
    return nominal(k) + offsets[k];
  };
  const output = channels.map(() => new Float32Array(outputLength));
  const weight = new Float32Array(outputLength);
  const outputTo = outputFrom + outputLength;
  for (let k = Math.floor(outputFrom / hop); (k - 1) * hop < outputTo; k++) {
    const begin = k * hop - hop - outputFrom;
    const used = Math.max(0, -begin);
    const end = Math.min(frame, outputLength - begin);
    // 用到的部分超出素材时整帧往里挪，片段首尾仍是完整的交叉淡化，不会补静音或突然少一帧
    const source = Math.max(-used, Math.min(position(k), inputLength - end));
    const from = Math.max(used, -source);
    const to = Math.min(end, inputLength - source);
    for (let i = from; i < to; i++) weight[begin + i] += window[i];
    channels.forEach((channel, c) => {
      const out = output[c];
      for (let i = from; i < to; i++) out[begin + i] += channel[source + i] * window[i];
    });
  }
  return output.map(out => {
    for (let i = 0; i < outputLength; i++) if (weight[i] > 1e-3) out[i] /= weight[i];
    return out;
  });
}
