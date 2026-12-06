/**
 * 降噪：高通滤掉低频嗡声，低通滤掉高频嘶声，再用噪声门压低停顿处的底噪。
 * 预览和导出用同一个 AudioWorklet，听到的和导出的一致。
 */
export const gateProcessor = 'flycut-noise-gate';

export const gateSource = `
const threshold = Math.pow(10, -45 / 20);
const floor = Math.pow(10, -24 / 20);
class NoiseGate extends AudioWorkletProcessor {
  constructor() {
    super();
    this.level = 0;
    this.gain = floor;
    this.fresh = true;
    this.stopped = false;
    this.port.onmessage = () => {
      this.stopped = true;
    };
    this.attack = 1 - Math.exp(-1 / (0.005 * sampleRate));
    this.release = 1 - Math.exp(-1 / (0.08 * sampleRate));
    this.detect = 1 - Math.exp(-1 / (0.01 * sampleRate));
  }
  process(inputs, outputs) {
    if (this.stopped) return false;
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input.length) return true;
    const length = input[0].length;
    // 导出按窗口分段混音，每段新建噪声门：按开头 10ms 的电平直接决定开合，持续的声音在段首不会重新淡入
    if (this.fresh) {
      this.fresh = false;
      let peak = 0;
      for (let index = 0; index < Math.min(length, Math.round(0.01 * sampleRate)); index++) {
        for (let channel = 0; channel < input.length; channel++) peak = Math.max(peak, Math.abs(input[channel][index]));
      }
      this.level = peak;
      this.gain = peak >= threshold ? 1 : floor;
    }
    for (let index = 0; index < length; index++) {
      let peak = 0;
      for (let channel = 0; channel < input.length; channel++) peak = Math.max(peak, Math.abs(input[channel][index]));
      this.level += (peak - this.level) * this.detect;
      const target = this.level >= threshold ? 1 : floor;
      this.gain += (target - this.gain) * (target > this.gain ? this.attack : this.release);
      for (let channel = 0; channel < output.length; channel++) output[channel][index] = (input[channel] || input[0])[index] * this.gain;
    }
    return true;
  }
}
registerProcessor('${gateProcessor}', NoiseGate);
`;

let moduleUrl: string | undefined;
const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

/** 为音频上下文注册噪声门，每个上下文只注册一次 */
export function loadDenoise(context: BaseAudioContext) {
  let ready = loaded.get(context);
  if (!ready) {
    moduleUrl ??= URL.createObjectURL(new Blob([gateSource], { type: 'text/javascript' }));
    ready = context.audioWorklet.addModule(moduleUrl);
    loaded.set(context, ready);
  }
  return ready;
}

/** 已注册噪声门时建立降噪链，返回链的输入节点 */
export function denoiseChain(context: BaseAudioContext, output: AudioNode) {
  const highpass = new BiquadFilterNode(context, { type: 'highpass', frequency: 100 });
  const lowpass = new BiquadFilterNode(context, { type: 'lowpass', frequency: 8000 });
  const gate = new AudioWorkletNode(context, gateProcessor);
  highpass.connect(lowpass);
  lowpass.connect(gate);
  gate.connect(output);
  return { input: highpass as AudioNode, nodes: [highpass, lowpass, gate] as AudioNode[] };
}
