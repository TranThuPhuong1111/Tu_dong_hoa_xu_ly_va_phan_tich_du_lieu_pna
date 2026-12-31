import { fold } from '../lib/dom';
import { ApiError, type Api, type ColumnMap, type StandardColumn } from './types';

// MOCK ONLY: reads the file in the browser with the approved HTML demo's own logic, and answers
// in the shape of POST /files. The real reader is the Python pipeline (task 3.3).

const ALIASES: Record<StandardColumn, string[]> = {
  order_id: ['order id', 'ma don', 'so hoa don', 'ma hoa don'],
  date: ['date', 'ngay ban', 'order date', 'ngay', 'ngay giao dich'],
  product: ['product', 'san pham', 'ten hang', 'ten san pham'],
  category: ['category', 'danh muc', 'nhom hang'],
  quantity: ['quantity', 'so luong', 'qty', 'sl'],
  unit_price: ['unit price', 'don gia', 'price', 'gia'],
  customer_id: ['customer id', 'ma kh', 'customer', 'khach hang', 'ma khach hang'],
  channel: ['channel', 'kenh ban', 'kenh'],
};
const COLUMN_BY_ALIAS = new Map(
  Object.entries(ALIASES).flatMap(([column, aliases]) =>
    aliases.map((alias) => [alias, column as StandardColumn] as const),
  ),
);

const SEPARATOR_LABELS: Record<string, string> = {
  ';': 'dấu ;',
  ',': 'dấu ,',
  '\t': 'Tab',
  '|': 'dấu |',
};

function detectSeparator(text: string): string {
  const head = text.split(/\r?\n/).slice(0, 5).join('\n');
  return Object.keys(SEPARATOR_LABELS)
    .map((sep) => ({ sep, count: head.split(sep).length }))
    .sort((a, b) => b.count - a.count)[0].sep;
}

const isBlank = (row: string[]): boolean => row.every((cell) => !cell.trim());

function parseCsv(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else cell += c;
  }
  rows.push([...row, cell]);
  return rows.filter((r) => !isBlank(r));
}

function findHeader(rows: string[][]): number {
  const index = rows
    .slice(0, 30)
    .findIndex((row) => row.filter((cell) => COLUMN_BY_ALIAS.has(fold(cell))).length >= 3);
  return Math.max(index, 0);
}

function mapColumns(header: string[]): ColumnMap {
  const map: ColumnMap = {};
  header.forEach((name, index) => {
    const column = COLUMN_BY_ALIAS.get(fold(name));
    if (column && map[column] === undefined) map[column] = index;
  });
  return map;
}

function guessBranch(fileName: string): string {
  const name = fold(fileName);
  if (/ha ?noi|\bhn\b/.test(name)) return 'Hà Nội';
  if (/hcm|sai ?gon|\bsg\b/.test(name)) return 'TP.HCM';
  if (/da ?nang|\bdn\b/.test(name)) return 'Đà Nẵng';
  return fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
}

interface Table {
  rows: string[][];
  headerIndex: number;
  format: string;
}

function readCsv(buffer: ArrayBuffer): Table {
  let encoding = 'UTF-8';
  let text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(buffer);
  if (text.includes('\uFFFD')) {
    encoding = 'Windows-1258';
    text = new TextDecoder('windows-1258', { ignoreBOM: true }).decode(buffer);
  }
  if (text.startsWith('\uFEFF')) {
    text = text.slice(1);
    encoding += ' BOM';
  }
  const sep = detectSeparator(text);
  const rows = parseCsv(text, sep);
  return { rows, headerIndex: findHeader(rows), format: `${encoding} · ${SEPARATOR_LABELS[sep]}` };
}

interface SheetJs {
  read(data: ArrayBuffer, options: object): { SheetNames: string[]; Sheets: Record<string, unknown> };
  utils: { sheet_to_json(sheet: unknown, options: object): unknown[][] };
}
const SHEETJS_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
let sheetJs: Promise<SheetJs> | undefined;

function loadSheetJs(): Promise<SheetJs> {
  sheetJs ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SHEETJS_URL;
    script.onload = () => resolve((window as unknown as { XLSX: SheetJs }).XLSX);
    script.onerror = () => {
      sheetJs = undefined;
      reject(new ApiError(503, 'cần Internet lần đầu để tải bộ đọc Excel'));
    };
    document.head.append(script);
  });
  return sheetJs;
}

async function readExcel(buffer: ArrayBuffer): Promise<Table> {
  const xlsx = await loadSheetJs();
  const book = xlsx.read(buffer, { type: 'array', cellDates: true });
  const sheets = book.SheetNames.map((name) =>
    xlsx.utils
      .sheet_to_json(book.Sheets[name], { header: 1, raw: false, defval: '', dateNF: 'yyyy-mm-dd' })
      .map((row) => row.map(String))
      .filter((row) => !isBlank(row)),
  ).filter((rows) => rows.length);
  const [first = [], ...rest] = sheets;
  return {
    rows: [...first, ...rest.flatMap((rows) => rows.slice(findHeader(rows) + 1))],
    headerIndex: findHeader(first),
    format: `Excel · ${sheets.length} sheet`,
  };
}

export const mockFiles: Pick<Api, 'uploadFile' | 'deleteFile'> = {
  async uploadFile(file) {
    const isExcel = /\.(xlsx|xls|xlsm)$/i.test(file.name);
    if (!isExcel && !/\.(csv|txt)$/i.test(file.name)) {
      throw new ApiError(415, 'không phải file CSV/Excel');
    }
    const buffer = await file.arrayBuffer();
    const { rows, headerIndex, format } = isExcel ? await readExcel(buffer) : readCsv(buffer);
    if (!rows.length) throw new ApiError(400, 'file không có dữ liệu');
    const header = rows[headerIndex];
    const data = rows.slice(headerIndex + 1);
    return {
      id: crypto.randomUUID(),
      name: file.name,
      sizeBytes: file.size,
      kind: isExcel ? 'xls' : 'csv',
      format,
      rows: data.length,
      junkRows: headerIndex,
      header,
      preview: data.slice(0, 12),
      columnMap: mapColumns(header),
      branch: guessBranch(file.name),
    };
  },

  async deleteFile() {},
};
