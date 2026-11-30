import { beforeEach, describe, expect, it } from 'vitest';
import { autoBitrate, avcCodec, encoderConfig, exportSize, loadExportSettings, saveExportSettings } from './exportSettings';

// 预览画布 180×320，导出时放大 6 倍为 1080×1920
const portrait = { width: 180, height: 320 };

describe('export settings', () => {
  beforeEach(() => localStorage.clear());

  it('scales the canvas so its short side matches the resolution', () => {
    expect(exportSize(portrait, 1080)).toEqual({ width: 1080, height: 1920 });
    expect(exportSize(portrait, 720)).toEqual({ width: 720, height: 1280 });
    expect(exportSize({ width: 320, height: 180 }, 2160)).toEqual({ width: 3840, height: 2160 });
  });

  it('keeps the previous defaults and raises the H.264 level for larger outputs', () => {
    expect(encoderConfig(portrait, loadExportSettings())).toEqual({ width: 1080, height: 1920, fps: 30, bitrate: 5e6, videoCodec: 'avc1.42E032' });
    expect(avcCodec(2160, 3840, 30)).toBe('avc1.42E033');
    expect(avcCodec(2160, 3840, 60)).toBe('avc1.42E034');
    expect(autoBitrate(720, 1280, 30)).toBe(2.2e6);
    expect(encoderConfig(portrait, { resolution: 1080, fps: 60, bitrate: 12 }).bitrate).toBe(12e6);
  });

  it('persists valid settings and ignores unknown values', () => {
    saveExportSettings({ resolution: 720, fps: 60, bitrate: 8 });
    expect(loadExportSettings()).toEqual({ resolution: 720, fps: 60, bitrate: 8 });
    localStorage.setItem('flycut.exportSettings', JSON.stringify({ resolution: 999, fps: 'x' }));
    expect(loadExportSettings()).toEqual({ resolution: 1080, fps: 30, bitrate: 0 });
  });
});
