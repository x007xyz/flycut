import { beforeEach, describe, expect, it } from 'vitest';
import { formatFile, frameFile, gifSize, loadExportFormat, saveExportFormat } from './exportFormats';

describe('export formats', () => {
  beforeEach(() => localStorage.clear());

  it('scales GIFs to at most 480 px wide and keeps the canvas ratio', () => {
    expect(gifSize({ width: 180, height: 320 })).toEqual({ width: 480, height: 853 });
    expect(gifSize({ width: 320, height: 180 })).toEqual({ width: 480, height: 270 });
  });

  it('names compressed audio after the available codec', () => {
    expect(formatFile('audio', 'aac')).toEqual({ extension: 'm4a', mimeType: 'audio/mp4' });
    expect(formatFile('audio', 'opus')).toEqual({ extension: 'ogg', mimeType: 'audio/ogg' });
    expect(formatFile('webm').extension).toBe('webm');
    expect(frameFile('jpeg')).toEqual({ extension: 'jpg', mimeType: 'image/jpeg' });
  });

  it('persists the chosen format and falls back to MP4', () => {
    expect(loadExportFormat()).toBe('mp4');
    saveExportFormat('gif');
    expect(loadExportFormat()).toBe('gif');
    localStorage.setItem('flycut.exportFormat', 'avi');
    expect(loadExportFormat()).toBe('mp4');
  });
});
