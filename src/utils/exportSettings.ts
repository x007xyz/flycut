import { baseFps } from '@/data/trackConfig';
import { outputSize } from '@/data/canvas';

export interface ExportSettings {
  /** 输出画面短边像素 */
  resolution: number;
  fps: number;
  /** 视频码率（Mbps），0 表示按分辨率和帧率自动计算 */
  bitrate: number;
}

export const resolutionOptions = [720, 1080, 1440, 2160];
export const fpsOptions = [24, 25, 30, 50, 60];
export const bitrateOptions = [0, 4, 8, 12, 20, 40];

export const defaultExportSettings: ExportSettings = { resolution: 1080, fps: baseFps, bitrate: 0 };

const storageKey = 'flycut.exportSettings';

export function loadExportSettings(): ExportSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    return {
      resolution: resolutionOptions.includes(saved.resolution) ? saved.resolution : defaultExportSettings.resolution,
      fps: fpsOptions.includes(saved.fps) ? saved.fps : defaultExportSettings.fps,
      bitrate: bitrateOptions.includes(saved.bitrate) ? saved.bitrate : defaultExportSettings.bitrate
    };
  } catch {
    return { ...defaultExportSettings };
  }
}

export function saveExportSettings(settings: ExportSettings) {
  localStorage.setItem(storageKey, JSON.stringify(settings));
}

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);

/** 按画布比例缩放到所选分辨率（短边），H.264 要求宽高为偶数 */
export function exportSize(playerSize: { width: number, height: number }, resolution: number) {
  const { width, height } = outputSize(playerSize);
  const scale = resolution / Math.min(width, height);
  return { width: even(width * scale), height: even(height * scale) };
}

/** 以 1080×1920、30 帧 5 Mbps 为基准按像素率换算 */
export function autoBitrate(width: number, height: number, fps: number) {
  return Math.max(1e6, Math.round(5e6 * width * height * fps / (1080 * 1920 * 30) / 1e5) * 1e5);
}

// H.264 Baseline 各级别的每秒宏块数和每帧宏块数上限
const avcLevels: [number, number, number][] = [[0x32, 589824, 22080], [0x33, 983040, 36864], [0x34, 2073600, 36864]];

export function avcCodec(width: number, height: number, fps: number) {
  const macroblocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const [level] = avcLevels.find(([, rate, size]) => macroblocks <= size && macroblocks * fps <= rate) ?? avcLevels[avcLevels.length - 1];
  return `avc1.42E0${level.toString(16).toUpperCase()}`;
}

export function encoderConfig(playerSize: { width: number, height: number }, settings: ExportSettings) {
  const { width, height } = exportSize(playerSize, settings.resolution);
  const { fps } = settings;
  return {
    width,
    height,
    fps,
    bitrate: settings.bitrate ? settings.bitrate * 1e6 : autoBitrate(width, height, fps),
    videoCodec: avcCodec(width, height, fps)
  };
}
