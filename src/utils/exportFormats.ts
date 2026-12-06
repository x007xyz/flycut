import { outputSize } from '@/data/canvas';

export type ExportFormat = 'mp4' | 'webm' | 'gif' | 'wav' | 'audio';
export type FrameFormat = 'png' | 'jpeg';

export const exportFormats: ExportFormat[] = ['mp4', 'webm', 'gif', 'wav', 'audio'];
export const frameFormats: FrameFormat[] = ['png', 'jpeg'];

export const isExportFormat = (value: unknown): value is ExportFormat => exportFormats.includes(value as ExportFormat);
export const isAudioFormat = (format: ExportFormat) => format === 'wav' || format === 'audio';
export const isVideoFormat = (format: ExportFormat) => format === 'mp4' || format === 'webm';

/** GIF 没有声音，按较低帧率和宽度输出控制文件大小 */
export const gifOptions = { fps: 15, width: 480, maxSeconds: 30 };

export function gifSize(playerSize: { width: number, height: number }) {
  const { width, height } = outputSize(playerSize);
  const target = Math.min(gifOptions.width, width);
  return { width: target, height: Math.max(1, Math.round(height * target / width)) };
}

const storageKey = 'flycut.exportFormat';

export function loadExportFormat(): ExportFormat {
  const saved = localStorage.getItem(storageKey);
  return isExportFormat(saved) ? saved : 'mp4';
}

export function saveExportFormat(format: ExportFormat) {
  localStorage.setItem(storageKey, format);
}

/** 文件扩展名和 MIME；压缩音频在支持 AAC 时为 M4A，否则为 Ogg Opus */
export function formatFile(format: ExportFormat, audioCodec: 'aac' | 'opus' | null = 'aac') {
  if (format === 'audio') return audioCodec === 'opus' ? { extension: 'ogg', mimeType: 'audio/ogg' } : { extension: 'm4a', mimeType: 'audio/mp4' };
  return {
    mp4: { extension: 'mp4', mimeType: 'video/mp4' },
    webm: { extension: 'webm', mimeType: 'video/webm' },
    gif: { extension: 'gif', mimeType: 'image/gif' },
    wav: { extension: 'wav', mimeType: 'audio/wav' }
  }[format];
}

export const frameFile = (format: FrameFormat) => (format === 'png' ? { extension: 'png', mimeType: 'image/png' } : { extension: 'jpg', mimeType: 'image/jpeg' });
