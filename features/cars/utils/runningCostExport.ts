import * as XLSX from 'xlsx';
import { Car, CATEGORIES, MaintenanceRecord } from '../types/car.types';
import { saveOrShareFile, SaveOrShareResult } from './carFileOperations';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const XLSX_UTI = 'org.openxmlformats.spreadsheetml.sheet';

const DATE_FORMAT = 'dd/mm/yyyy';
const COST_FORMAT = '#,##0.00 "€"';
const NUMBER_FORMAT = '#,##0';

type Cell = string | number | Date | null;

const NON_OTHER_CATEGORIES = CATEGORIES.filter((c) => c !== 'other') as readonly string[];

/** Same grouping as the Running Costs screen: unknown categories fall under "other". */
const displayCategory = (category: string): string =>
  NON_OTHER_CATEGORIES.includes(category) ? category : 'other';

const toDate = (iso?: string): Date | null => {
  if (!iso) return null;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
};

const sortNewestFirst = (records: MaintenanceRecord[]) =>
  [...records].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

/** Applies a number format to every numeric cell in the given 0-based columns, skipping the header row. */
const formatColumns = (ws: XLSX.WorkSheet, columns: number[], format: string) => {
  const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1');
  for (let r = range.s.r + 1; r <= range.e.r; r++) {
    for (const c of columns) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell && cell.t === 'n') cell.z = format;
    }
  }
};

/** Puts a SUM formula (with a precomputed value) in `col` on the row below the data. */
const addTotalRow = (ws: XLSX.WorkSheet, labelCol: number, sumCol: number, total: number) => {
  const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1');
  const firstDataRow = range.s.r + 2; // 1-based, below header
  const lastDataRow = range.e.r + 1;
  const totalRow = range.e.r + 1; // 0-based index of the new row
  const colLetter = XLSX.utils.encode_col(sumCol);

  ws[XLSX.utils.encode_cell({ r: totalRow, c: labelCol })] = { t: 's', v: 'Total' };
  ws[XLSX.utils.encode_cell({ r: totalRow, c: sumCol })] = {
    t: 'n',
    v: total,
    f: lastDataRow >= firstDataRow ? `SUM(${colLetter}${firstDataRow}:${colLetter}${lastDataRow})` : undefined,
    z: COST_FORMAT,
  };
  range.e.r = totalRow;
  ws['!ref'] = XLSX.utils.encode_range(range);
};

const sheetFromRows = (rows: Cell[][], widths: number[]): XLSX.WorkSheet => {
  const ws = XLSX.utils.aoa_to_sheet(rows, { cellDates: true, dateNF: DATE_FORMAT });
  ws['!cols'] = widths.map((wch) => ({ wch }));
  return ws;
};

const buildRecordsSheet = (records: MaintenanceRecord[]): XLSX.WorkSheet => {
  const header: Cell[] = [
    'Date',
    'Category',
    'Type',
    'Description',
    'Service provider',
    'Mileage (km)',
    'Parts',
    'Cost',
    'Next service mileage (km)',
    'Next service date',
    'Notes',
  ];
  const rows: Cell[][] = records.map((r) => [
    toDate(r.date),
    displayCategory(r.category),
    r.type ?? '',
    r.description ?? '',
    r.serviceProvider ?? '',
    r.mileage ?? null,
    (r.partsReplaced ?? []).map((p) => `${p.name} (€${p.cost.toFixed(2)})`).join('; '),
    r.cost ?? 0,
    r.nextServiceMileage ?? null,
    toDate(r.nextServiceDate),
    r.notes ?? '',
  ]);

  const ws = sheetFromRows([header, ...rows], [12, 20, 18, 32, 20, 13, 40, 12, 22, 16, 32]);
  formatColumns(ws, [5, 8], NUMBER_FORMAT);
  formatColumns(ws, [7], COST_FORMAT);
  addTotalRow(ws, 0, 7, records.reduce((sum, r) => sum + (r.cost ?? 0), 0));
  return ws;
};

const buildPartsSheet = (records: MaintenanceRecord[]): XLSX.WorkSheet => {
  const header: Cell[] = ['Date', 'Category', 'Record', 'Part', 'Cost'];
  const rows: Cell[][] = records.flatMap((r) =>
    (r.partsReplaced ?? []).map((p) => [
      toDate(r.date),
      displayCategory(r.category),
      r.description ?? '',
      p.name,
      p.cost,
    ]),
  );
  const ws = sheetFromRows([header, ...rows], [12, 20, 32, 28, 12]);
  formatColumns(ws, [4], COST_FORMAT);
  addTotalRow(
    ws,
    0,
    4,
    rows.reduce((sum, row) => sum + (row[4] as number), 0),
  );
  return ws;
};

// Columns of the Details sheet (0-based)
const COL = {
  date: 0,
  description: 1,
  type: 2,
  mileage: 3,
  part: 4,
  partCost: 5,
  cost: 6,
  provider: 7,
  notes: 8,
} as const;
const DETAIL_HEADER: Cell[] = [
  'Date',
  'Description',
  'Type',
  'Mileage (km)',
  'Part replaced',
  'Part cost',
  'Total cost',
  'Service provider',
  'Notes',
];
const DETAIL_WIDTHS = [12, 32, 18, 13, 28, 12, 12, 20, 32];

/**
 * One block per category (in the same order as the Running Costs screen):
 * a category title row, one row per record, extra rows for each additional
 * replaced part, and a category subtotal. A grand total closes the sheet.
 *
 * A record's total cost is only written on its first row, so summing the
 * "Total cost" column never counts a record twice.
 */
const buildDetailsSheet = (records: MaintenanceRecord[]): XLSX.WorkSheet => {
  const rows: Cell[][] = [DETAIL_HEADER];
  const blank = (): Cell[] => DETAIL_HEADER.map(() => null);
  const titleRows: number[] = [];
  const subtotals: { row: number; first: number; last: number; value: number }[] = [];

  for (const category of CATEGORIES) {
    const group = records.filter((r) => displayCategory(r.category) === category);
    if (group.length === 0) continue;

    const title = blank();
    title[COL.date] = category;
    titleRows.push(rows.length);
    rows.push(title);

    const first = rows.length;
    for (const r of group) {
      const parts = r.partsReplaced ?? [];
      const row = blank();
      row[COL.date] = toDate(r.date);
      row[COL.description] = r.description ?? '';
      row[COL.type] = r.type ?? '';
      row[COL.mileage] = r.mileage ?? null;
      row[COL.part] = parts[0]?.name ?? '';
      row[COL.partCost] = parts[0]?.cost ?? null;
      row[COL.cost] = r.cost ?? 0;
      row[COL.provider] = r.serviceProvider ?? '';
      row[COL.notes] = r.notes ?? '';
      rows.push(row);

      // Each additional part gets its own row under the record
      for (const part of parts.slice(1)) {
        const partRow = blank();
        partRow[COL.part] = part.name;
        partRow[COL.partCost] = part.cost;
        rows.push(partRow);
      }
    }
    const last = rows.length - 1;

    const subtotal = blank();
    subtotal[COL.description] = `${category} total`;
    const value = group.reduce((sum, r) => sum + (r.cost ?? 0), 0);
    subtotal[COL.cost] = value;
    subtotals.push({ row: rows.length, first, last, value });
    rows.push(subtotal);
    rows.push(blank());
  }

  const grandTotalRow = rows.length;
  const grandTotal = blank();
  grandTotal[COL.description] = 'Total';
  grandTotal[COL.cost] = subtotals.reduce((sum, s) => sum + s.value, 0);
  rows.push(grandTotal);

  const ws = sheetFromRows(rows, DETAIL_WIDTHS);
  formatColumns(ws, [COL.mileage], NUMBER_FORMAT);
  formatColumns(ws, [COL.partCost, COL.cost], COST_FORMAT);

  // Category titles span the whole row
  ws['!merges'] = titleRows.map((r) => ({
    s: { r, c: 0 },
    e: { r, c: DETAIL_HEADER.length - 1 },
  }));

  // Live formulas for subtotals and the grand total
  const costCol = XLSX.utils.encode_col(COL.cost);
  for (const s of subtotals) {
    ws[XLSX.utils.encode_cell({ r: s.row, c: COL.cost })].f =
      `SUM(${costCol}${s.first + 1}:${costCol}${s.last + 1})`;
  }
  if (subtotals.length > 0) {
    ws[XLSX.utils.encode_cell({ r: grandTotalRow, c: COL.cost })].f = subtotals
      .map((s) => `${costCol}${s.row + 1}`)
      .join('+');
  }
  return ws;
};

const buildSummarySheet = (car: Car, records: MaintenanceRecord[]): XLSX.WorkSheet => {
  const byCategory = new Map<string, { count: number; total: number }>();
  for (const cat of CATEGORIES) byCategory.set(cat, { count: 0, total: 0 });
  for (const r of records) {
    const entry = byCategory.get(displayCategory(r.category))!;
    entry.count += 1;
    entry.total += r.cost ?? 0;
  }

  const carInfo: Cell[][] = [
    ['Car', car.name ?? `${car.make} ${car.model}`],
    ['Make', car.make],
    ['Model', car.model],
    ['Year', car.year],
    ['License plate', car.licensePlate],
    ['Current mileage (km)', car.currentMileage ?? null],
    ['Exported', new Date()],
    [],
  ];
  const tableHeaderRow = carInfo.length;
  const categoryRows: Cell[][] = [...byCategory.entries()]
    .filter(([, v]) => v.count > 0)
    .map(([name, v]) => [name, v.count, v.total]);

  const ws = sheetFromRows(
    [...carInfo, ['Category', 'Records', 'Total cost'], ...categoryRows],
    [22, 24, 14],
  );

  // Cost format for the category totals
  categoryRows.forEach((_, i) => {
    const cell = ws[XLSX.utils.encode_cell({ r: tableHeaderRow + 1 + i, c: 2 })];
    if (cell) cell.z = COST_FORMAT;
  });

  // Grand total under the category table
  const totalRow = tableHeaderRow + 1 + categoryRows.length;
  const first = tableHeaderRow + 2;
  const last = totalRow;
  ws[XLSX.utils.encode_cell({ r: totalRow, c: 0 })] = { t: 's', v: 'Total' };
  ws[XLSX.utils.encode_cell({ r: totalRow, c: 1 })] = {
    t: 'n',
    v: records.length,
    f: categoryRows.length ? `SUM(B${first}:B${last})` : undefined,
  };
  ws[XLSX.utils.encode_cell({ r: totalRow, c: 2 })] = {
    t: 'n',
    v: records.reduce((sum, r) => sum + (r.cost ?? 0), 0),
    f: categoryRows.length ? `SUM(C${first}:C${last})` : undefined,
    z: COST_FORMAT,
  };
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: totalRow, c: 2 } });
  return ws;
};

/** Builds the running-costs workbook for one car. Pure: no file I/O. */
export const buildRunningCostWorkbook = (car: Car): XLSX.WorkBook => {
  const records = sortNewestFirst(car.maintenanceHistory ?? []);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildSummarySheet(car, records), 'Summary');
  XLSX.utils.book_append_sheet(wb, buildDetailsSheet(records), 'Details');
  XLSX.utils.book_append_sheet(wb, buildRecordsSheet(records), 'Records');
  XLSX.utils.book_append_sheet(wb, buildPartsSheet(records), 'Parts');
  return wb;
};

const safeFilePart = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // drop accents: Š -> S
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export const runningCostFileName = (car: Car) => {
  const parts = [car.make, car.model, car.licensePlate].map(safeFilePart).filter(Boolean);
  const date = new Date().toISOString().split('T')[0];
  return ['garage-flow', ...parts, 'running-costs', date].join('-');
};

export const exportRunningCostsToXlsx = async (
  car: Car,
  setIsLoading?: (loading: boolean) => void,
): Promise<SaveOrShareResult> => {
  const wb = buildRunningCostWorkbook(car);
  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx', compression: true });

  return saveOrShareFile({
    fileName: runningCostFileName(car),
    extension: 'xlsx',
    data: base64,
    encoding: 'base64',
    mimeType: XLSX_MIME,
    uti: XLSX_UTI,
    dialogTitle: 'Export Running Costs',
    setIsLoading,
  });
};
