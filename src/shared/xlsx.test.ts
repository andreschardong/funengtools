import { crc32, inflateRawSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { columnName, excelDay, workbook } from './xlsx';

/** Unpacks the files of an archive that this site made. */
async function unpack(file: Blob): Promise<Map<string, string>> {
  const bytes = Buffer.from(await file.arrayBuffer());
  const files = new Map<string, string>();
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50;) {
    const [crc, packed, size, name] = [bytes.readUInt32LE(at + 14), bytes.readUInt32LE(at + 18), bytes.readUInt32LE(at + 22), bytes.readUInt16LE(at + 26)];
    const data = inflateRawSync(bytes.subarray(at + 30 + name, at + 30 + name + packed));
    expect(data.length).toBe(size);
    expect(crc32(data)).toBe(crc);
    files.set(bytes.toString('utf8', at + 30, at + 30 + name), data.toString('utf8'));
    at += 30 + name + packed;
  }
  return files;
}

it('writes text, numbers and dates that Excel can read', async () => {
  const files = await unpack(await workbook([{ name: 'A & B', widths: [10, 20], head: ['When', 'What <is>'], rows: [[{ moment: 0 }, 'é & "x"'], [null, 1.5]] }]));
  expect(files.get('xl/workbook.xml')).toContain('name="A &amp; B"');
  const sheet = files.get('xl/worksheets/sheet1.xml') as string;
  expect(sheet).toContain('What &lt;is&gt;');
  expect(sheet).toContain('é &amp; &quot;x&quot;');
  expect(sheet).toContain('<c r="A2" s="2"><v>25569</v></c>');
  expect(sheet).toContain('<c r="B3"><v>1.5</v></c>');
});

it('counts columns and days like Excel', () => {
  expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
  expect(excelDay(Date.UTC(2024, 6, 16, 12) / 3_600_000)).toBe(45489.5);
});
