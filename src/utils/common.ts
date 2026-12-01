import { fontOf } from '@/render/text';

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

export function getTextRect({ text = 'Hello World', fontSize = 40, fontFamily = 'Arial', bold = false, italic = false }: { text?: string, fontSize?: number, fontFamily?: string, bold?: boolean, italic?: boolean }) {
    const padding = 4;
    const canvas = new OffscreenCanvas(1000, 1000);
    const ctx = canvas.getContext('2d');

    if (!ctx) {
        throw new Error('Canvas 2D context is not supported');
    }

    const lines = text.split('\n');
    ctx.font = fontOf({ fontSize, fontFamily, bold, italic });
    const lineHeight = fontSize * 1.2; // Adjust line height as needed

    // Measure the widest line
    const textWidth = Math.max(...lines.map(line => ctx.measureText(line).width));

    // Calculate total height
    const totalHeight = lines.length * lineHeight;

    return {
        width: textWidth + padding * 2,
        height: totalHeight + padding * 2,
        lineHeight,
        lines
    };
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
