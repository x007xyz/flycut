/**
 * 节拍检测：按 ~23ms 一帧计算能量，能量相对前一帧上升（谱通量的简化）超过
 * 自适应阈值且是局部峰值时记为一拍，相邻两拍至少间隔 minGap 秒。
 * range 为只保留节拍的时间范围（秒），范围外的音频只用来比较，不参与最小间隔。
 */
export function detectBeats(samples: Float32Array, sampleRate: number, minGap = 0.25, range: [number, number] = [0, Infinity]) {
  const hop = Math.max(1, Math.round(sampleRate * 0.0232));
  const count = Math.floor(samples.length / hop);
  const energy = new Float32Array(count);
  for (let frame = 0; frame < count; frame++) {
    let sum = 0;
    for (let index = frame * hop; index < (frame + 1) * hop; index++) sum += samples[index] * samples[index];
    energy[frame] = Math.sqrt(sum / hop);
  }
  const flux = energy.map((value, frame) => Math.max(0, value - (frame ? energy[frame - 1] : 0)));
  const window = Math.max(1, Math.round(0.5 * sampleRate / hop));
  const beats: number[] = [];
  let last = -Infinity;
  const isPeak = (frame: number) => flux[frame] > 0 && flux[frame] >= (flux[frame - 1] ?? 0) && flux[frame] >= (flux[frame + 1] ?? 0);
  const threshold = (frame: number) => {
    let sum = 0;
    let squares = 0;
    let size = 0;
    for (let other = Math.max(0, frame - window); other <= Math.min(count - 1, frame + window); other++) {
      sum += flux[other];
      squares += flux[other] * flux[other];
      size++;
    }
    const mean = sum / size;
    return mean + 1.5 * Math.sqrt(Math.max(0, squares / size - mean * mean));
  };
  for (let frame = 0; frame < count; frame++) {
    const time = frame * hop / sampleRate;
    const inRange = time >= range[0] && time < range[1];
    if (inRange && isPeak(frame) && flux[frame] > 0.01 && time - last >= minGap && flux[frame] > threshold(frame)) {
      beats.push(Math.round(time * 1000) / 1000);
      last = time;
    }
  }
  return beats;
}

/** 多声道混成单声道 */
export function monoMix(channels: Float32Array[]) {
  if (channels.length === 1) return channels[0];
  const mono = new Float32Array(channels[0].length);
  channels.forEach(channel => channel.forEach((value, index) => {
    mono[index] += value / channels.length;
  }));
  return mono;
}
