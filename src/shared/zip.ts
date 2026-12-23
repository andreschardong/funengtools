// A ZIP archive, which is what an Excel file is.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = (TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Numbers of two or four bytes, low byte first. */
const bytes = (...fields: readonly (readonly [value: number, size: 2 | 4])[]): number[] => fields
  .flatMap(([value, size]) => Array.from({ length: size }, (_, i) => (value >>> (8 * i)) & 0xff));

/** 1 January 2026: the same content always gives the same file. */
const [TIME, DATE] = [0, ((2026 - 1980) << 9) | (1 << 5) | 1];
const DEFLATED = 8;

async function deflate(data: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(data.stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
}

/** Each text comes in pieces, because one string of a large sheet would be longer than a browser allows. */
export async function zip(files: readonly (readonly [name: string, pieces: readonly string[]])[], type: string): Promise<Blob> {
  const encoder = new TextEncoder();
  const [parts, directory]: [Uint8Array<ArrayBuffer>[], Uint8Array<ArrayBuffer>[]] = [[], []];
  let offset = 0;
  for (const [name, pieces] of files) {
    const text = new Blob([...pieces]);
    const data = await deflate(text);
    const title = encoder.encode(name);
    const about = bytes([20, 2], [0x0800, 2], [DEFLATED, 2], [TIME, 2], [DATE, 2], [crc32(new Uint8Array(await text.arrayBuffer())), 4], [data.length, 4], [text.size, 4], [title.length, 2], [0, 2]);
    const head = Uint8Array.from([...bytes([0x04034b50, 4]), ...about]);
    parts.push(head, title, data);
    directory.push(Uint8Array.from([...bytes([0x02014b50, 4], [20, 2]), ...about, ...bytes([0, 2], [0, 2], [0, 2], [0, 4], [offset, 4])]), title);
    offset += head.length + title.length + data.length;
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0);
  const end = Uint8Array.from(bytes([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [offset, 4], [0, 2]));
  return new Blob([...parts, ...directory, end], { type });
}
