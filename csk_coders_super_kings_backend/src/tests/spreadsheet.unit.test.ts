import * as XLSX from 'xlsx';
import { MAX_IMPORT_ROWS, readTable } from '../lib/spreadsheet';

const make = (rows: unknown[][]) => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Sheet1');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
};

/** The position of the end-of-central-directory record, and of the first central-directory entry. */
const zipPositions = (b: Buffer) => {
  const eocd = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  return { eocd, first: b.readUInt32LE(eocd + 16) };
};

describe('readTable (xlsx and csv uploads)', () => {
  it('reads the first sheet as text cells, dropping empty rows', () => {
    const t = readTable(make([['Name', 'Seats'], ['Zoom', 150], [], ['Slack', 60]]), 'apps.xlsx');
    expect(t).toEqual([['Name', 'Seats'], ['Zoom', '150'], ['Slack', '60']]);
  });

  it('reads only the first sheet', () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['a'], ['1']]), 'One');
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['b'], ['2']]), 'Two');
    const buf = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    expect(readTable(buf, 'x.xlsx')).toEqual([['a'], ['1']]);
  });

  it('still reads csv', () => {
    expect(readTable(Buffer.from('a,b\n1,2\n'), 'x.csv')).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('refuses other file types and files that are not zips', () => {
    expect(() => readTable(Buffer.from('hello'), 'x.txt')).toThrow(/CSV or Excel/);
    expect(() => readTable(Buffer.from('not a zip at all'), 'x.xlsx')).toThrow(/does not look like an Excel file/);
  });

  it('refuses a zip that would unpack to gigabytes (zip bomb)', () => {
    const buf = make([['a'], ['1']]);
    buf.writeUInt32LE(0xfffffff0, zipPositions(buf).first + 24); // declared unpacked size of the first part
    expect(() => readTable(buf, 'x.xlsx')).toThrow(/could not read that Excel file/);
  });

  it('refuses a zip with far too many parts', () => {
    const buf = make([['a'], ['1']]);
    buf.writeUInt16LE(5000, zipPositions(buf).eocd + 10);
    expect(() => readTable(buf, 'x.xlsx')).toThrow(/could not read that Excel file/);
  });

  it('reads at most the importer limit of rows, so the importer still says "too many rows"', () => {
    const rows: unknown[][] = [['n']];
    for (let i = 0; i < MAX_IMPORT_ROWS + 500; i++) rows.push([i]);
    const t = readTable(make(rows), 'big.xlsx');
    expect(t.length).toBeGreaterThan(MAX_IMPORT_ROWS + 1); // more than allowed: the importer refuses it
    expect(t.length).toBeLessThanOrEqual(MAX_IMPORT_ROWS + 100);
  }, 60_000);

  it('a workbook full of prototype-pollution names does not change Object.prototype', () => {
    const book = XLSX.utils.book_new();
    for (const name of ['__proto__', 'constructor', 'prototype']) {
      try {
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['polluted'], ['yes']]), name);
      } catch {
        /* the library may refuse the name: also fine */
      }
    }
    const buf = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    try {
      readTable(buf, 'x.xlsx');
    } catch {
      /* refused: fine */
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
  });
});
