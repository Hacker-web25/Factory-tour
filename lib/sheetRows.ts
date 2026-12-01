/**
 * lib/sheetRows.ts — read the rows out of an Excel (.xlsx) or CSV file.
 *
 * The campaign page takes the list of people as a file instead of a pasted
 * block of text. This turns the file into rows of cells, and lib/hiPeople.ts
 * (`parseHiRows`) turns those into people, so a pasted list, a CSV and an
 * Excel sheet all go through exactly the same reading.
 *
 * WHY NOT A LIBRARY. An .xlsx file is a zip of small XML files and we already
 * have a zip reader (fflate). Reading the one sheet that matters, as text, is
 * about a hundred lines; the popular spreadsheet libraries are a megabyte or
 * more of browser code, and the best-known one has open security advisories.
 * Only the visible text of each cell is read: no formulas are run, no macros
 * are touched (an .xlsm is refused), no links are followed.
 *
 * Pure: bytes in, rows out. No DOM, so it is tested in Node.
 */

import { unzipSync } from "fflate";

export class SheetError extends Error {}

export type SheetRows = {
  rows: string[][];
  kind: "xlsx" | "csv";
  /** The sheet that was read (xlsx only). */
  sheet: string | null;
  /** How many other sheets the workbook has, which were not read. */
  otherSheets: number;
};

/** A list of people is a few hundred lines. This is for the file, not the list. */
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_ROWS = 20_000;
const MAX_XML_BYTES = 60 * 1024 * 1024;

/* ── entry point ───────────────────────────────────────────────────────── */

export function readSheetRows(bytes: Uint8Array, fileName: string): SheetRows {
  if (bytes.byteLength > MAX_FILE_BYTES) {
    throw new SheetError("That file is bigger than 8 MB. A list of people is much smaller; is it the right file?");
  }
  const name = fileName.toLowerCase();

  // Old Excel (.xls) and Apple Numbers are not readable here, and saying so is
  // kinder than reading garbage. Both can be saved as .xlsx or .csv in one click.
  if (isOle(bytes) || /\.xls$/.test(name)) {
    throw new SheetError("That is an old Excel file (.xls). In Excel choose File → Save As → Excel Workbook (.xlsx) or CSV, then upload that.");
  }
  if (/\.numbers$/.test(name)) {
    throw new SheetError("Numbers files cannot be read. In Numbers choose File → Export To → CSV or Excel, then upload that.");
  }
  if (/\.xlsm$/.test(name)) {
    throw new SheetError("Files with macros (.xlsm) are not accepted. Save a copy as .xlsx or CSV.");
  }
  if (isZip(bytes)) {
    if (/\.ods$/.test(name)) {
      throw new SheetError("OpenDocument sheets (.ods) cannot be read. Save a copy as .xlsx or CSV.");
    }
    return readXlsx(bytes);
  }
  if (/\.(xlsx)$/.test(name)) {
    throw new SheetError("That does not look like a real Excel file. Open it in Excel and save it again as .xlsx, or save it as CSV.");
  }
  return { rows: parseCsv(decodeText(bytes)), kind: "csv", sheet: null, otherSheets: 0 };
}

const isZip = (b: Uint8Array) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5);
const isOle = (b: Uint8Array) => b.length > 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

/* ── text and CSV ──────────────────────────────────────────────────────── */

/** UTF-8 (with or without a byte-order mark) first; Excel's older "CSV" is Windows-1252. */
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Which character separates the cells: whichever the first line uses most. */
function delimiter(text: string): string {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  let best = ",";
  let bestN = 0;
  for (const d of ["\t", ",", ";", "|"]) {
    // Count outside quotes, so "Sharma, Rajesh" does not make a comma look popular.
    let n = 0;
    let inQ = false;
    for (const ch of firstLine) {
      if (ch === '"') inQ = !inQ;
      else if (ch === d && !inQ) n++;
    }
    if (n > bestN) {
      best = d;
      bestN = n;
    }
  }
  return best;
}

/** RFC 4180: quoted cells may hold the separator, quotes ("") and line breaks. */
export function parseCsv(text: string): string[][] {
  const sep = delimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQ = false;
  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim())) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQ = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") inQ = true;
    else if (ch === sep) endCell();
    else if (ch === "\n") endRow();
    else if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      endRow();
    } else cell += ch;
    if (rows.length > MAX_ROWS) break;
  }
  if (cell !== "" || row.length) endRow();
  return rows;
}

/* ── .xlsx ─────────────────────────────────────────────────────────────── */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function unxml(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e] ?? m;
  });
}

const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return m ? unxml(m[1]!) : null;
};

/** The text of an <si> or <is>: every <t> run, minus phonetic (furigana) hints. */
function runsText(xml: string): string {
  const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  let out = "";
  for (const m of clean.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)) out += m[1] ?? "";
  return unxml(out);
}

/** "B3" → 1 (zero-based column). */
function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

/** A number as Excel shows it for a typed-in value: 9876543210, not 9.87654321E9. */
function plainNumber(v: string): string {
  const t = v.trim();
  if (/^-?\d+$/.test(t)) return t;
  if (/^-?\d*\.?\d+([eE][+-]?\d+)?$/.test(t)) {
    const n = Number(t);
    if (Number.isFinite(n) && Math.abs(n) < 1e21) return String(n);
  }
  return t;
}

function readXlsx(bytes: Uint8Array): SheetRows {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) =>
        f.originalSize <= MAX_XML_BYTES &&
        (f.name === "xl/workbook.xml" ||
          f.name === "xl/_rels/workbook.xml.rels" ||
          f.name === "xl/sharedStrings.xml" ||
          /^xl\/worksheets\/[^/]+\.xml$/.test(f.name)),
    });
  } catch {
    throw new SheetError("That file could not be opened. Save it again from Excel as .xlsx, or as CSV.");
  }
  const text = (name: string) => (files[name] ? new TextDecoder().decode(files[name]) : null);

  const workbook = text("xl/workbook.xml");
  if (!workbook) throw new SheetError("That does not look like an Excel workbook. Save it again as .xlsx, or as CSV.");

  // The sheets, in the order Excel shows them, and where each one lives.
  const rels = new Map<string, string>();
  for (const m of (text("xl/_rels/workbook.xml.rels") ?? "").matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], "Id");
    const target = attr(m[0], "Target");
    if (id && target) rels.set(id, target.replace(/^\//, "").replace(/^(?!xl\/)/, "xl/"));
  }
  const sheets: { name: string; path: string | null; hidden: boolean }[] = [];
  for (const m of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const rid = attr(m[0], "r:id");
    sheets.push({
      name: attr(m[0], "name") ?? "Sheet",
      path: rid ? rels.get(rid) ?? null : null,
      hidden: /state="(hidden|veryHidden)"/.test(m[0]),
    });
  }
  const visible = sheets.filter((s) => !s.hidden && s.path && files[s.path]);
  const chosen = visible[0] ?? (files["xl/worksheets/sheet1.xml"] ? { name: "Sheet1", path: "xl/worksheets/sheet1.xml" } : null);
  if (!chosen?.path) throw new SheetError("That workbook has no sheet to read.");
  const xml = text(chosen.path);
  if (!xml) throw new SheetError("That workbook has no sheet to read.");

  const shared: string[] = [];
  const sst = text("xl/sharedStrings.xml");
  if (sst) for (const m of sst.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) shared.push(runsText(m[1] ?? ""));

  const rows: string[][] = [];
  for (const rm of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const body = rm[1];
    if (!body) continue;
    const row: string[] = [];
    let next = 0;
    for (const cm of body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const head = cm[1] ?? "";
      const inner = cm[2] ?? "";
      const ref = attr(head, "r");
      const col = ref ? colIndex(ref) : next;
      next = col + 1;
      const type = attr(head, "t");
      let value = "";
      if (type === "inlineStr") value = runsText(inner);
      else {
        const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1];
        if (v !== undefined) {
          if (type === "s") value = shared[Number(v)] ?? "";
          else if (type === "str") value = unxml(v);
          else if (type === "b") value = v === "1" ? "TRUE" : "FALSE";
          else if (type === "e") value = "";
          else value = plainNumber(unxml(v));
        }
      }
      if (col >= 0 && col < 200) {
        while (row.length < col) row.push("");
        row[col] = value;
      }
    }
    if (row.some((c) => c.trim())) rows.push(row);
    if (rows.length > MAX_ROWS) break;
  }

  return { rows, kind: "xlsx", sheet: chosen.name, otherSheets: Math.max(0, visible.length - 1) };
}
