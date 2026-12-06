import { isShape, shapeLabel, shapeSvg, stickerLabel, stickerSvg, type ShapeStyle } from '@/data/stickers';
import { usePlayerState } from '@/stores/playerState';
import { importMedia, insertAsset } from '@/utils/importMedia';
import type { ImageTrack } from '@/class/ImageTrack';

// 贴纸和形状的长边占画布短边的比例
const stickerRatio = 1 / 3;
const rasterWidth = 512;

/** 把 SVG 画成 PNG，作为普通图片素材导入 */
export async function rasterizeSvg(svg: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = rasterWidth;
    canvas.height = Math.round(rasterWidth * image.naturalHeight / image.naturalWidth);
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => {
      canvas.toBlob(resolve, 'image/png');
    });
    if (!blob) throw new Error('Failed to rasterize SVG');
    return new File([blob], fileName, { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 生成贴纸或形状图片，导入素材列表后放到时间轴的播放头位置 */
export async function insertSticker(name: string, style?: ShapeStyle, start?: number, place?: (track: ImageTrack) => void) {
  const shape = isShape(name);
  const svg = shape ? shapeSvg(name, style ?? { color: '#FFFFFF' }) : stickerSvg(name);
  const label = shape ? shapeLabel(name) : stickerLabel(name);
  const [record] = await importMedia([await rasterizeSvg(svg, `${label}.png`)]);
  if (!record) throw new Error('Failed to import sticker');
  const player = usePlayerState();
  return await insertAsset(record, start, track => {
    const scale = Math.min(player.playerWidth, player.playerHeight) * stickerRatio / Math.max(track.source.width, track.source.height);
    track.width = track.source.width * scale;
    track.height = track.source.height * scale;
    place?.(track);
  }) as ImageTrack;
}
