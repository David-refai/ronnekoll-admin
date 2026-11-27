/** CSV/TSV/semicolon parser that respects quotes ("7B,7A,7C" stays one cell). */
export function parseTable(text: string): string[][] {
  const t = text.replace(/^﻿/, '');
  const first = t.split(/\r?\n/, 1)[0] ?? '';
  const sep = first.includes('\t') ? '\t' : first.split(';').length > first.split(',').length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(cell.trim()); cell = '';
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

/** Reads .csv/.txt/.xlsx into objects keyed by the header row. */
export async function readRecords(f: File): Promise<Record<string, string>[]> {
  let rows: string[][];
  if (/\.xlsx$/i.test(f.name)) {
    const { readSheet } = await import('read-excel-file/browser');
    const sheet = (await readSheet(f)) as unknown[][];
    rows = sheet.map((r) => r.map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? '' : String(v).trim())));
  } else rows = parseTable(await f.text());
  if (rows.length < 2) throw new Error('Filen har inga rader under rubrikraden.');
  const hdr = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(hdr.map((h, i) => [h, (r[i] ?? '').trim()])));
}

/** Case/accent-insensitive column lookup: get(rec, 'Status (ny)', 'Status'). */
export function pick(rec: Record<string, string>, ...names: string[]): string {
  const n = (s: string) => s.normalize('NFD').replace(/[̀-ͯ\s_]/g, '').toLowerCase();
  for (const want of names) {
    const k = Object.keys(rec).find((x) => n(x) === n(want));
    if (k && rec[k] !== undefined && rec[k] !== '') return rec[k];
  }
  return '';
}
