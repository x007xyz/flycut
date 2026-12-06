import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { encodeApng, readChunks } from './apng';

/** 1×1 RGBA PNG */
function png(rgba: number[]) {
  const chunks: Buffer[] = [Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])];
  const add = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    chunks.push(length, Buffer.from(type), data, Buffer.alloc(4));
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header.set([8, 6, 0, 0, 0], 8);
  add('IHDR', header);
  add('IDAT', deflateSync(Buffer.from([0, ...rgba])));
  add('IEND', Buffer.alloc(0));
  return new Uint8Array(Buffer.concat(chunks));
}

describe('APNG encoder', () => {
  it('writes animation control, frame controls and sequence numbers', () => {
    const chunks = readChunks(encodeApng([png([255, 0, 0, 255]), png([0, 255, 0, 128]), png([0, 0, 255, 0])], 25));
    expect(chunks.map(({ type }) => type)).toEqual(['IHDR', 'acTL', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'fcTL', 'fdAT', 'IEND']);
    const number = (data: Uint8Array, at = 0) => new DataView(data.buffer, data.byteOffset).getUint32(at);
    expect(number(chunks[1].data)).toBe(3);
    expect([chunks[2], chunks[4], chunks[5], chunks[6], chunks[7]].map(({ data }) => number(data))).toEqual([0, 1, 2, 3, 4]);
    const control = new DataView(chunks[2].data.buffer, chunks[2].data.byteOffset);
    expect([control.getUint16(20), control.getUint16(22)]).toEqual([1, 25]);
  });

  it('rejects data that is not a PNG', () => {
    expect(() => encodeApng([new Uint8Array([1, 2, 3])], 33)).toThrow('Not a PNG');
  });
});
