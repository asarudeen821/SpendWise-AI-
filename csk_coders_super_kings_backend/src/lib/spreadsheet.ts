import * as XLSX from 'xlsx';
import { parseCsv } from './csv';
import { unprocessable } from './errors';

export const MAX_IMPORT_ROWS = 20_000;
/** A zip bomb is a small upload that unpacks to gigabytes: the unpacked size and the number of parts are capped. */
const MAX_UNPACKED_BYTES = 200 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 2_000;

/** Reads the zip directory (not the data) and refuses a file that would unpack too large. */
function checkZipSize(buf: Buffer): boolean {
  const min = Math.max(0, buf.length - 65_557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return false;
  const entries = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  if (entries > MAX_ZIP_ENTRIES) return false;
  let total = 0;
  for (let i = 0; i < entries; i++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) return false;
    total += buf.readUInt32LE(at + 24);
    if (total > MAX_UNPACKED_BYTES) return false;
    at += 46 + buf.readUInt16LE(at + 28) + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return true;
}

/** The file's first sheet as rows of text cells. Reads .csv and .xlsx; anything else is refused. */
export function readTable(buffer: Buffer, fileName: string): string[][] {
  if (/\.xlsx$/i.test(fileName)) {
    // PK: a real xlsx is a zip file
    if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      throw unprocessable('This does not look like an Excel file. Save it as .xlsx or CSV and try again.', 'UNSUPPORTED_FILE');
    }
    let rows: unknown[][];
    try {
      if (!checkZipSize(buffer)) throw new Error('zip too large');
      // Only the first sheet is read, and only as many rows as the importer accepts (plus the header and a blank row or two),
      // so the importer's own "too many rows" message still appears for a bigger file.
      const book = XLSX.read(buffer, { type: 'buffer', cellDates: true, sheets: 0, sheetRows: MAX_IMPORT_ROWS + 100 });
      const sheet = book.Sheets[book.SheetNames[0] ?? ''];
      if (!sheet) throw new Error('no sheet');
      rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '', blankrows: false });
    } catch {
      throw unprocessable('We could not read that Excel file. Save it as CSV and try again.', 'UNSUPPORTED_FILE');
    }
    return rows.map((r) => r.map(cellText)).filter((r) => r.some((c) => c.trim() !== ''));
  }
  if (/\.csv$/i.test(fileName)) return parseCsv(buffer.toString('utf8'));
  throw unprocessable('Upload a CSV or Excel (.xlsx) file.', 'UNSUPPORTED_FILE');
}

function cellText(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (v === null || v === undefined) return '';
  return String(v);
}

/**
 * An Excel workbook with one sheet per table, as SpreadsheetML (XML Spreadsheet 2003). Excel and LibreOffice
 * open it as a normal spreadsheet, and it needs no extra package. Numbers stay numbers, so they add up in Excel.
 */
export interface Sheet {
  name: string;
  columns: string[];
  rows: (string | number | null)[][];
}

const xml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    // Characters XML 1.0 cannot hold at all
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

// Excel's limits: 31 characters, none of : \ / ? * [ ]
const sheetName = (s: string) => s.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31) || 'Sheet';

/** A value that starts like a formula is kept as text, so a cell from the data can never run as one. */
const cell = (v: string | number | null) => {
  if (v === null || v === undefined) return '<Cell/>';
  if (typeof v === 'number' && Number.isFinite(v)) return `<Cell><Data ss:Type="Number">${v}</Data></Cell>`;
  const text = String(v);
  return `<Cell><Data ss:Type="String">${xml(/^[=+\-@]/.test(text) ? `'${text}` : text)}</Data></Cell>`;
};

export function workbook(sheets: Sheet[]): Buffer {
  const body = sheets
    .map(
      (s) =>
        `<Worksheet ss:Name="${xml(sheetName(s.name))}"><Table>` +
        `<Row ss:StyleID="h">${s.columns.map((c) => cell(c)).join('')}</Row>` +
        s.rows.map((r) => `<Row>${r.map(cell).join('')}</Row>`).join('') +
        '</Table></Worksheet>',
    )
    .join('');
  return Buffer.from(
    '<?xml version="1.0" encoding="UTF-8"?>\n<?mso-application progid="Excel.Sheet"?>\n' +
      '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
      '<Styles><Style ss:ID="h"><Font ss:Bold="1"/></Style></Styles>' +
      body +
      '</Workbook>',
    'utf8',
  );
}

export const EXCEL_MIME = 'application/vnd.ms-excel';
