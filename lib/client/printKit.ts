/**
 * lib/client/printKit.ts — build the zip to print from, in the browser.
 *
 * For everyone in a campaign it makes:
 *
 *   qr-png/007-aryan-kapoor-K7M2XQ.png     the QR alone, for a designer
 *   qr-svg/007-aryan-kapoor-K7M2XQ.svg     the same, as a sharp vector
 *   pamphlets/007-aryan-kapoor-K7M2XQ.pdf  the pamphlet with that person's QR on it, and
 *   pamphlets/007-aryan-kapoor-K7M2XQ.png  their name in the greeting ("Dear Aryan Kapoor Ji,"),
 *                                          as a PDF, a picture, or both (only when a design
 *                                          was uploaded). Both: pamphlets/pdf/ and pamphlets/pictures/.
 *   links.csv                              name, company, code, link, file
 *
 * Every file carries the person's number, name and code, so a pile of printed
 * pieces can be matched to the people they were made for; the number is the
 * place on the stack.
 *
 * WHY THE BROWSER AND NOT THE SERVER. A pamphlet is a big picture, and a
 * campaign is hundreds of copies of it: tens or hundreds of megabytes. The
 * server could not send that back in one response, and would have to be sent
 * the design first. Here the design never leaves the computer, nothing waits
 * in a queue, and a long run can be cancelled.
 *
 * Big runs are split into several zips (each part is a complete, openable
 * zip), because a single multi-gigabyte file is where browsers give up.
 */

"use client";

import { Zip, ZipDeflate, ZipPassThrough, strToU8 } from "fflate";
import { QUIET, fileStem, letterUrl, lettersCsv, qrMatrix, qrPng, qrSvg, type LetterRow } from "@/lib/hiPrint";
import { placementBox, type Placement } from "@/lib/pamphlet";
import { jpegToPdf, pageSizePt } from "@/lib/imagePdf";
import {
  fillTemplate,
  fontShorthand,
  lineLeft,
  maxLineWidth,
  shrinkToFit,
  type TextStyle,
} from "@/lib/pamphletText";
import { PdfReadError, renderPdfPage } from "@/lib/client/pdfDesign";
import { loadPamphletFont } from "@/lib/client/pamphletFonts";

/** A zip part is closed once it reaches this size, and the next one is started. */
export const PART_BYTES = 350 * 1024 * 1024;

const MAX_DESIGN_BYTES = 60 * 1024 * 1024;
const MAX_PDF_BYTES = 100 * 1024 * 1024;
/** Pixels in the design. Phones and older browsers refuse a canvas bigger than this. */
const MAX_DESIGN_PIXELS = 100_000_000;
/** A PDF page is drawn no larger than this (an A3 page at 300 dpi is 17 million), to stay light on memory. */
const MAX_PDF_PIXELS = 60_000_000;
/** The picture shown on screen for a PDF design is no wider than this. */
const PREVIEW_MAX_WIDTH = 1600;

export class KitError extends Error {}

export type Design = {
  bitmap: ImageBitmap;
  width: number;
  height: number;
  /** For showing it on screen. Revoke with URL.revokeObjectURL when done. */
  url: string;
  name: string;
  /** What the pamphlet pictures will be saved as. */
  mime: "image/png" | "image/jpeg";
  ext: "png" | "jpg";
  /** What was uploaded. A PDF is drawn to a picture of one of its pages. */
  source: "image" | "pdf";
  /** The upload itself, kept so another page of a PDF can be read. */
  file: File;
  /** PDF only: the page in use (1-based), how many there are, the page's own size in cm, and the dpi it was drawn at. */
  page: number;
  pages: number;
  pageWidthCm: number | null;
  dpi: number | null;
};

export type KitPart = { name: string; blob: Blob; people: number };

const isPdfFile = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/** A smaller JPEG of a canvas, for showing on screen. */
async function previewUrlOf(src: HTMLCanvasElement): Promise<string> {
  const k = Math.min(1, PREVIEW_MAX_WIDTH / src.width);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(src.width * k));
  c.height = Math.max(1, Math.round(src.height * k));
  const ctx = c.getContext("2d");
  if (!ctx) throw new KitError("This browser cannot draw the pamphlets.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, c.width, c.height);
  const blob = await toBlob(c, "image/jpeg", 0.9);
  c.width = c.height = 0;
  return URL.createObjectURL(blob);
}

async function loadPdfDesign(file: File, page: number): Promise<Design> {
  if (file.size > MAX_PDF_BYTES) {
    throw new KitError("That PDF is over 100 MB. Save it again with smaller pictures (or export the page as a 300 dpi PNG or JPG) and upload that.");
  }
  let got;
  try {
    got = await renderPdfPage(file, page, MAX_PDF_PIXELS);
  } catch (e) {
    console.warn("[pdf] could not read the design:", e);
    throw new KitError(e instanceof PdfReadError ? e.message : "That PDF could not be read. Try saving or exporting it again.");
  }
  const { canvas } = got;
  try {
    const bitmap = await createImageBitmap(canvas);
    const url = await previewUrlOf(canvas);
    return {
      bitmap,
      width: bitmap.width,
      height: bitmap.height,
      url,
      name: file.name,
      mime: "image/jpeg",
      ext: "jpg",
      source: "pdf",
      file,
      page: Math.min(Math.max(1, Math.round(page)), got.pages),
      pages: got.pages,
      pageWidthCm: Math.round(((got.pageWidthPt / 72) * 2.54) * 10) / 10,
      dpi: got.dpi,
    };
  } catch (e) {
    if (e instanceof KitError) throw e;
    throw new KitError("That PDF page could not be turned into a picture. Try exporting it again, or upload it as a PNG or JPG.");
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/**
 * Read and check a pamphlet design: a PDF (one page of it, `page`, 1-based) or a
 * PNG, JPG or WebP picture. Throws KitError with something the owner can act on.
 */
export async function loadDesign(file: File, page = 1): Promise<Design> {
  const lower = file.name.toLowerCase();
  if (isPdfFile(file)) return loadPdfDesign(file, page);
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !/\.(png|jpe?g|webp)$/.test(lower)) {
    throw new KitError("Upload the pamphlet as a PDF, or as a PNG or JPG picture.");
  }
  if (file.size > MAX_DESIGN_BYTES) {
    throw new KitError("That picture is over 60 MB. Export it again at a smaller size (300 dpi at the printed size is plenty).");
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new KitError("That picture could not be read. Try exporting it again as PNG or JPG.");
  }
  if (bitmap.width * bitmap.height > MAX_DESIGN_PIXELS) {
    bitmap.close();
    throw new KitError("That picture is too large for a browser to work with. Export it at 300 dpi at the printed size, not larger.");
  }
  const jpeg = file.type === "image/jpeg" || /\.jpe?g$/.test(lower);
  return {
    bitmap,
    width: bitmap.width,
    height: bitmap.height,
    url: URL.createObjectURL(file),
    name: file.name,
    mime: jpeg ? "image/jpeg" : "image/png",
    ext: jpeg ? "jpg" : "png",
    source: "image",
    file,
    page: 1,
    pages: 1,
    pageWidthCm: null,
    dpi: null,
  };
}

export function releaseDesign(d: Design | null) {
  if (!d) return;
  d.bitmap.close();
  URL.revokeObjectURL(d.url);
}

/* ── the name line ("Dear Aryan Kapoor Ji,") ───────────────────────────── */

export type LineMetrics = {
  /** The font size actually used, in pixels of the picture (smaller than asked when the name is too long for the page). */
  fontPx: number;
  /** Pixels, in the picture's own size. */
  width: number;
  ascent: number;
  descent: number;
  /** 1, or less when a long name was shrunk to fit the page. */
  fit: number;
};

/**
 * How big a line of text comes out, in pixels of a picture `imgW` wide. The
 * preview on screen and the export both measure through this, at the picture's
 * full size, so a name that fits on the screen fits on the paper.
 */
export function measureLine(ctx: CanvasRenderingContext2D, style: TextStyle, text: string, imgW: number): LineMetrics {
  const asked = Math.max(1, style.size * imgW);
  // Same letter shapes and spacing at every size, so the small preview and the 300 dpi print match.
  (ctx as unknown as { textRendering?: string }).textRendering = "geometricPrecision";
  ctx.textBaseline = "alphabetic";
  ctx.font = fontShorthand(style, asked);
  let m = ctx.measureText(text);
  let px = asked;
  const fit = shrinkToFit(m.width, maxLineWidth(style, imgW));
  if (fit < 1) {
    px = Math.max(1, asked * fit);
    ctx.font = fontShorthand(style, px);
    m = ctx.measureText(text);
  }
  const ascent = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent ?? px * 0.93;
  const descent = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent ?? px * 0.24;
  return { fontPx: px, width: m.width, ascent, descent, fit };
}

/** Draw `text` as `style` says, in a picture `imgW` by `imgH`. Returns where it landed (px of the picture). */
export function drawLine(
  ctx: CanvasRenderingContext2D,
  style: TextStyle,
  text: string,
  imgW: number,
  imgH: number
): LineMetrics & { left: number; top: number } {
  const m = measureLine(ctx, style, text, imgW);
  const left = lineLeft(style, m.width / imgW) * imgW;
  const top = style.y * imgH;
  ctx.fillStyle = style.color;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, left, top + m.ascent);
  return { ...m, left, top };
}

/** The words printed for one person. */
export const lineFor = (style: TextStyle, r: Pick<LetterRow, "name" | "company">) =>
  fillTemplate(style.template, { name: r.name, company: r.company });

/* ── drawing one pamphlet ──────────────────────────────────────────────── */

/**
 * The design with `url`'s QR on it, and `line` (the person's name line) when
 * given. Draws onto `canvas`, which must be the design's size; reused for
 * every person so a run of hundreds stays quick.
 */
export function drawPamphlet(
  canvas: HTMLCanvasElement,
  design: Pick<Design, "bitmap" | "width" | "height">,
  placement: Placement,
  url: string,
  line?: { style: TextStyle; text: string } | null
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new KitError("This browser cannot draw the pamphlets.");
  ctx.imageSmoothingEnabled = true;
  // White first: a pamphlet with see-through parts would come out black in a JPEG or PDF.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, design.width, design.height);
  ctx.drawImage(design.bitmap, 0, 0);
  if (line && line.text) drawLine(ctx, line.style, line.text, design.width, design.height);

  const box = placementBox(placement, design.width, design.height);
  const m = qrMatrix(url);
  const total = m.size + QUIET * 2;
  // A whole number of pixels per module keeps every edge sharp. The square
  // shrinks by a pixel or two at most, and stays where it was put.
  const px = Math.max(1, Math.floor(box.side / total));
  const side = px * total;
  const x0 = box.x + Math.floor((box.side - side) / 2);
  const y0 = box.y + Math.floor((box.side - side) / 2);

  // The white margin is part of the code (the "quiet zone"): without it a QR
  // sitting on a coloured or busy design will not scan.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x0, y0, side, side);
  ctx.fillStyle = "#000000";
  for (let r = 0; r < m.size; r++) {
    let c = 0;
    while (c < m.size) {
      if (!m.dark(r, c)) {
        c++;
        continue;
      }
      let end = c;
      while (end < m.size && m.dark(r, end)) end++;
      ctx.fillRect(x0 + (c + QUIET) * px, y0 + (r + QUIET) * px, (end - c) * px, px);
      c = end;
    }
  }
}

const toBlob = (canvas: HTMLCanvasElement, mime: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new KitError("A pamphlet could not be saved."))), mime, quality)
  );

/* ── zip, in parts ─────────────────────────────────────────────────────── */

class PartWriter {
  private zip!: Zip;
  private chunks: Uint8Array[] = [];
  private size = 0;
  private people = 0;
  private open = false;
  readonly parts: { blob: Blob; people: number }[] = [];

  constructor(
    private readonly limit: number,
    private readonly always: () => { name: string; data: Uint8Array }[]
  ) {}

  private start() {
    this.chunks = [];
    this.size = 0;
    this.people = 0;
    this.zip = new Zip((err, chunk) => {
      if (err) throw err;
      this.chunks.push(chunk);
    });
    this.open = true;
    for (const f of this.always()) this.put(f.name, f.data, true);
  }

  private put(name: string, data: Uint8Array, compress: boolean) {
    const file = compress ? new ZipDeflate(name, { level: 6 }) : new ZipPassThrough(name);
    this.zip.add(file);
    file.push(data, true);
    this.size += data.byteLength;
  }

  private finish() {
    if (!this.open) return;
    this.zip.end();
    this.parts.push({ blob: new Blob(this.chunks as BlobPart[], { type: "application/zip" }), people: this.people });
    this.chunks = [];
    this.open = false;
  }

  /** One person's files go in together, so a person is never split across two zips. */
  addPerson(files: { name: string; data: Uint8Array; compress?: boolean }[]) {
    const add = files.reduce((n, f) => n + f.data.byteLength, 0);
    if (this.open && this.people > 0 && this.size + add > this.limit) this.finish();
    if (!this.open) this.start();
    for (const f of files) this.put(f.name, f.data, f.compress ?? false);
    this.people += 1;
  }

  end(): { blob: Blob; people: number }[] {
    if (!this.open) this.start();
    this.finish();
    return this.parts;
  }
}

export type KitProgress = { done: number; total: number; stage: "files" | "pamphlets" };

/** Which files each person's pamphlet is saved as. At least one must be true. */
export type PamphletFormats = { pdf: boolean; picture: boolean };

export type KitOptions = {
  rows: LetterRow[];
  /** Name for the zip, e.g. the campaign's name. */
  title: string;
  design?: {
    design: Design;
    placement: Placement;
    /** The personal line ("Dear {name} Ji,"), or null / absent for none. */
    text?: TextStyle | null;
    /** Defaults to a PDF each, plus a picture each when the design was a picture. */
    formats?: PamphletFormats;
    /** How wide the pamphlet is when printed, in cm: the PDF page is this wide. Default 21 (A4). */
    printWidthCm?: number;
  } | null;
  origin?: string;
  partBytes?: number;
  onProgress?: (p: KitProgress) => void;
  signal?: AbortSignal;
};

/** What a design is saved as when nobody picked: PDF always, plus a picture when a picture was uploaded. */
export const defaultFormats = (d: Pick<Design, "source">): PamphletFormats => ({ pdf: true, picture: d.source === "image" });

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "qr-codes";

const README = (n: number, pam: { formats: PamphletFormats; named: boolean } | null) =>
  [
    "VPV personal QR codes",
    "",
    `${n} people.`,
    "",
    "Every file is named  <number>-<name>-<code>  (for example 007-aryan-kapoor-K7M2XQ).",
    "The number is the place on the printed stack. The code is what ties the piece to that person",
    "in the campaign, so scans, visits and enquiries are counted against them.",
    "",
    pam
      ? `pamphlets/   your design with each person's QR${pam.named ? " and their name" : ""} already on it: print these.`
      : null,
    pam && pam.formats.pdf && pam.formats.picture
      ? "             pamphlets/pdf/ has one PDF each; pamphlets/pictures/ has the same pamphlets as pictures."
      : null,
    pam && pam.formats.pdf
      ? "             The PDFs are print-quality pictures of the page (300 dpi at the printed size), not editable text."
      : null,
    "qr-png/      the QR alone, as a picture (for placing in your own design).",
    "qr-svg/      the same QR as a sharp vector, for professional printing.",
    "links.csv    everyone's name, company, code and link, in print order.",
    "",
    "These QR codes are already part of the campaign: nothing needs to be uploaded back.",
    "Print the QR at least 2 cm wide, on a light background, with the white border kept.",
    "",
  ]
    .filter((l) => l !== null)
    .join("\n");

/** Build the zip(s). Resolves with one part, or several when the run is large. */
export async function buildPrintKit(opts: KitOptions): Promise<KitPart[]> {
  const { rows, design, origin = "https://myvpv.com", onProgress, signal } = opts;
  if (!rows.length) throw new KitError("There is nobody to make QR codes for.");
  const pamphlets = !!design;
  const formats = design ? design.formats ?? defaultFormats(design.design) : { pdf: false, picture: false };
  if (design && !formats.pdf && !formats.picture) throw new KitError("Pick at least one pamphlet format: PDF or picture.");
  const text = design?.text ?? null;
  const printWidthCm = design?.printWidthCm && design.printWidthCm > 0 ? design.printWidthCm : 21;

  const csv = strToU8(lettersCsv(rows, origin));
  const readme = strToU8(README(rows.length, design ? { formats, named: !!text } : null));
  const writer = new PartWriter(opts.partBytes ?? PART_BYTES, () => [
    { name: "links.csv", data: csv },
    { name: "README.txt", data: readme },
  ]);

  let canvas: HTMLCanvasElement | null = null;
  if (design) {
    canvas = document.createElement("canvas");
    canvas.width = design.design.width;
    canvas.height = design.design.height;
    // The font must be ready before the first name is drawn, or it is drawn in a stand-in.
    if (text) await loadPamphletFont(text.font, text.bold, text.italic);
  }
  const folder = (kind: "pdf" | "pictures") => (formats.pdf && formats.picture ? `pamphlets/${kind}` : "pamphlets");
  const pageSize = design ? pageSizePt(printWidthCm, design.design.width, design.design.height) : null;
  const jpegDesign = design?.design.mime === "image/jpeg";

  for (let i = 0; i < rows.length; i++) {
    if (signal?.aborted) throw new KitError("Cancelled.");
    const r = rows[i]!;
    const stem = fileStem(r);
    const url = letterUrl(r, origin);
    const files: { name: string; data: Uint8Array; compress?: boolean }[] = [
      { name: `qr-png/${stem}.png`, data: qrPng(url) },
      { name: `qr-svg/${stem}.svg`, data: strToU8(qrSvg(url)), compress: true },
    ];
    if (design && canvas && pageSize) {
      const line = text ? { style: text, text: lineFor(text, r) } : null;
      drawPamphlet(canvas, design.design, design.placement, url, line);
      // One JPEG serves the PDF, and the picture too when the picture is a JPEG.
      let jpeg: Uint8Array | null = null;
      if (formats.pdf || (formats.picture && jpegDesign)) {
        jpeg = new Uint8Array(await (await toBlob(canvas, "image/jpeg", 0.95)).arrayBuffer());
      }
      if (formats.picture) {
        const data = jpegDesign && jpeg ? jpeg : new Uint8Array(await (await toBlob(canvas, design.design.mime, 0.95)).arrayBuffer());
        files.unshift({ name: `${folder("pictures")}/${stem}.${design.design.ext}`, data });
      }
      if (formats.pdf && jpeg) {
        files.unshift({
          name: `${folder("pdf")}/${stem}.pdf`,
          data: jpegToPdf(jpeg, {
            pageWidthPt: pageSize.w,
            pageHeightPt: pageSize.h,
            title: `${r.name} - ${opts.title}`.slice(0, 200),
          }),
        });
      }
    }
    writer.addPerson(files);
    onProgress?.({ done: i + 1, total: rows.length, stage: pamphlets ? "pamphlets" : "files" });
    // Let the screen update (and a Cancel click land) between pamphlets.
    if (pamphlets || i % 200 === 199) await new Promise((res) => setTimeout(res, 0));
  }

  const parts = writer.end();
  const base = `${slug(opts.title)}-${pamphlets ? "pamphlets" : "qr-codes"}`;
  return parts.map((p, i) => ({
    name: parts.length === 1 ? `${base}.zip` : `${base}-part-${i + 1}-of-${parts.length}.zip`,
    blob: p.blob,
    people: p.people,
  }));
}

/** Save a file the way a download link would. */
export function saveBlob(blob: Blob, name: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}

/** Save several parts one after another, so the browser does not drop any. */
export async function saveParts(parts: KitPart[]): Promise<void> {
  for (const p of parts) {
    saveBlob(p.blob, p.name);
    if (parts.length > 1) await new Promise((res) => setTimeout(res, 700));
  }
}
