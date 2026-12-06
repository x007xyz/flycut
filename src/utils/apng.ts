/**
 * 把同尺寸的 PNG 帧拼成 APNG：第一帧的 IDAT 作为默认图像，其余帧写成 fdAT。
 * 浏览器解码 APNG 得到逐帧时长，素材按动图处理，透明背景保留。
 */
const signature = [137, 80, 78, 71, 13, 10, 26, 10];

const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xEDB88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

function crc32(bytes: Uint8Array) {
  let crc = 0xFFFFFFFF;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

interface Chunk { type: string, data: Uint8Array }

export function readChunks(png: Uint8Array) {
  if (signature.some((byte, index) => png[index] !== byte)) throw new Error('Not a PNG file');
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks: Chunk[] = [];
  for (let offset = 8; offset + 8 <= png.length;) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...png.subarray(offset + 4, offset + 8));
    chunks.push({ type, data: png.subarray(offset + 8, offset + 8 + length) });
    offset += 12 + length;
  }
  return chunks;
}

function chunk(type: string, data: Uint8Array) {
  const bytes = new Uint8Array(12 + data.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  for (let index = 0; index < 4; index++) bytes[4 + index] = type.charCodeAt(index);
  bytes.set(data, 8);
  view.setUint32(8 + data.length, crc32(bytes.subarray(4, 8 + data.length)));
  return bytes;
}

function uint32s(...values: number[]) {
  const bytes = new Uint8Array(values.length * 4);
  values.forEach((value, index) => new DataView(bytes.buffer).setUint32(index * 4, value));
  return bytes;
}

/** frames 为同尺寸 PNG，每帧 1/fps 秒；无限循环，返回 APNG 文件内容 */
export function encodeApng(frames: Uint8Array[], fps: number) {
  if (!frames.length) throw new Error('No frames');
  const parsed = frames.map(readChunks);
  const header = parsed[0].find(({ type }) => type === 'IHDR');
  if (!header) throw new Error('PNG frame has no IHDR');
  const width = new DataView(header.data.buffer, header.data.byteOffset).getUint32(0);
  const height = new DataView(header.data.buffer, header.data.byteOffset).getUint32(4);
  const parts: Uint8Array[] = [new Uint8Array(signature), chunk('IHDR', header.data), chunk('acTL', uint32s(frames.length, 0))];
  let sequence = 0;
  parsed.forEach((chunks, index) => {
    const control = new Uint8Array(26);
    control.set(uint32s(sequence++, width, height, 0, 0));
    const view = new DataView(control.buffer);
    view.setUint16(20, 1);
    view.setUint16(22, Math.round(fps));
    // dispose_op = 1：下一帧前清空成透明；blend_op = 0：直接覆盖
    control[24] = 1;
    control[25] = 0;
    parts.push(chunk('fcTL', control));
    for (const { data } of chunks.filter(({ type }) => type === 'IDAT')) {
      if (index === 0) parts.push(chunk('IDAT', data));
      else {
        const body = new Uint8Array(4 + data.length);
        body.set(uint32s(sequence++));
        body.set(data, 4);
        parts.push(chunk('fdAT', body));
      }
    }
  });
  parts.push(chunk('IEND', new Uint8Array(0)));
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  parts.reduce((offset, part) => {
    bytes.set(part, offset);
    return offset + part.length;
  }, 0);
  return bytes;
}
