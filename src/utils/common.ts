import { fontOf } from '@/render/text';
import { fontVersion } from '@/utils/fonts';

export function formatPlayerTime(frameCount: number) {
    let f = Math.round(frameCount % 30);
    frameCount = Math.floor(frameCount / 30);
    let s = frameCount % 60;
    frameCount = Math.floor(frameCount / 60);
    let m = frameCount % 60;
    frameCount = Math.floor(frameCount / 60);
    let h = frameCount;
    return `${h < 10 ? '0' : ''}${h}:${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}:${f < 10 ? '0' : ''}${f}`;
}

const textRects = new Map<string, { width: number, height: number, lineHeight: number, lines: string[] }>();
let measuredVersion = -1;

// 结果按参数缓存，字体加载后（fontVersion 变化）重新测量；读取 fontVersion 让依赖尺寸的计算随之更新
export function getTextRect({ text = 'Hello World', fontSize = 40, fontFamily = 'Arial', bold = false, italic = false, letterSpacing = 0, lineHeight: lineScale = 1.2 }: { text?: string, fontSize?: number, fontFamily?: string, bold?: boolean, italic?: boolean, letterSpacing?: number, lineHeight?: number }) {
    if (fontVersion.value !== measuredVersion || textRects.size > 1000) {
        textRects.clear();
        measuredVersion = fontVersion.value;
    }
    const key = JSON.stringify([text, fontSize, fontFamily, bold, italic, letterSpacing, lineScale]);
    const cached = textRects.get(key);
    if (cached) return cached;

    const padding = 4;
    const ctx = new OffscreenCanvas(1, 1).getContext('2d');

    if (!ctx) {
        throw new Error('Canvas 2D context is not supported');
    }

    const lines = text.split('\n');
    ctx.font = fontOf({ fontSize, fontFamily, bold, italic });
    if ('letterSpacing' in ctx) (ctx as { letterSpacing: string }).letterSpacing = `${letterSpacing}px`;
    const lineHeight = fontSize * lineScale;

    // Measure the widest line
    const textWidth = Math.max(...lines.map(line => (line ? Math.max(0, ctx.measureText(line).width - letterSpacing) : 0)));

    // Calculate total height
    const totalHeight = lines.length * lineHeight;

    const rect = {
        width: textWidth + padding * 2,
        height: totalHeight + padding * 2,
        lineHeight,
        lines
    };
    textRects.set(key, rect);
    return rect;
}

/**
 * 精确计时器
 * @param callback 
 * @param interval 
 * @returns 
 */
export function preciseInterval(callback: () => void, interval: number) {
    let expected = performance.now() + interval;
    let stop = false;

    function step(timestamp: number) {
        if (stop) return;

        if (timestamp >= expected) {
            callback();
            // 累积期望的时间，以保持精确的间隔
            expected += interval;
        }

        requestAnimationFrame(step);
    }

    requestAnimationFrame(step);

    // 返回一个对象包含取消方法
    return {
        cancel: () => {
            stop = true;
        }
    };
}

export async function createFileWriter(
    extName = 'mp4'
): Promise<FileSystemWritableFileStream> {
    const fileHandle = await window.showSaveFilePicker({
        suggestedName: `WebAV-export-${Date.now()}.${extName}`
    });
    return fileHandle.createWritable();
}
