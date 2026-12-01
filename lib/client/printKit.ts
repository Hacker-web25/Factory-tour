/**
 * lib/client/printKit.ts — build the zip to print from, in the browser.
 *
 * For everyone in a campaign it makes:
 *
 *   qr-png/007-aryan-kapoor-K7M2XQ.png     the QR alone, for a designer
 *   qr-svg/007-aryan-kapoor-K7M2XQ.svg     the same, as a sharp vector
 *   pamphlets/007-aryan-kapoor-K7M2XQ.png  the pamphlet with that person's QR on it
 *                                          (only when a design was uploaded)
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

/** A zip part is closed once it reaches this size, and the next one is started. */
export const PART_BYTES = 350 * 1024 * 1024;

const MAX_DESIGN_BYTES = 60 * 1024 * 1024;
/** Pixels in the design. Phones and older browsers refuse a canvas bigger than this. */
const MAX_DESIGN_PIXELS = 100_000_000;

export class KitError extends Error {}

export type Design = {
  bitmap: ImageBitmap;
  width: number;
  height: number;
  /** For showing it on screen. Revoke with URL.revokeObjectURL when done. */
  url: string;
  name: string;
  /** What the pamphlet files will be saved as. */
  mime: "image/png" | "image/jpeg";
  ext: "png" | "jpg";
};

export type KitPart = { name: string; blob: Blob; people: number };

/** Read and check a pamphlet design picture. Throws KitError with something the owner can act on. */
export async function loadDesign(file: File): Promise<Design> {
  const lower = file.name.toLowerCase();
  if (file.type === "application/pdf" || lower.endsWith(".pdf")) {
    throw new KitError(
      "PDF designs cannot be placed yet. Export the page as a PNG or JPG first (Canva: Share → Download → PNG; Illustrator or Photoshop: Export → PNG at 300 dpi), then upload that."
    );
  }
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !/\.(png|jpe?g|webp)$/.test(lower)) {
    throw new KitError("Upload the pamphlet as a PNG or JPG picture.");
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
  };
}

export function releaseDesign(d: Design | null) {
  if (!d) return;
  d.bitmap.close();
  URL.revokeObjectURL(d.url);
}

/* ── drawing one pamphlet ──────────────────────────────────────────────── */

/**
 * The design with `url`'s QR on it. Draws onto `canvas`, which must be the
 * design's size; reused for every person so a run of hundreds stays quick.
 */
export function drawPamphlet(
  canvas: HTMLCanvasElement,
  design: Pick<Design, "bitmap" | "width" | "height">,
  placement: Placement,
  url: string
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new KitError("This browser cannot draw the pamphlets.");
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(design.bitmap, 0, 0);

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

export type KitOptions = {
  rows: LetterRow[];
  /** Name for the zip, e.g. the campaign's name. */
  title: string;
  design?: { design: Design; placement: Placement } | null;
  origin?: string;
  partBytes?: number;
  onProgress?: (p: KitProgress) => void;
  signal?: AbortSignal;
};

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "qr-codes";

const README = (n: number, withPamphlets: boolean) =>
  [
    "VPV personal QR codes",
    "",
    `${n} people.`,
    "",
    "Every file is named  <number>-<name>-<code>  (for example 007-aryan-kapoor-K7M2XQ).",
    "The number is the place on the printed stack. The code is what ties the piece to that person",
    "in the campaign, so scans, visits and enquiries are counted against them.",
    "",
    withPamphlets ? "pamphlets/   your design with each person's QR already on it: print these." : null,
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

  const csv = strToU8(lettersCsv(rows, origin));
  const readme = strToU8(README(rows.length, pamphlets));
  const writer = new PartWriter(opts.partBytes ?? PART_BYTES, () => [
    { name: "links.csv", data: csv },
    { name: "README.txt", data: readme },
  ]);

  let canvas: HTMLCanvasElement | null = null;
  if (design) {
    canvas = document.createElement("canvas");
    canvas.width = design.design.width;
    canvas.height = design.design.height;
  }

  for (let i = 0; i < rows.length; i++) {
    if (signal?.aborted) throw new KitError("Cancelled.");
    const r = rows[i]!;
    const stem = fileStem(r);
    const url = letterUrl(r, origin);
    const files: { name: string; data: Uint8Array; compress?: boolean }[] = [
      { name: `qr-png/${stem}.png`, data: qrPng(url) },
      { name: `qr-svg/${stem}.svg`, data: strToU8(qrSvg(url)), compress: true },
    ];
    if (design && canvas) {
      drawPamphlet(canvas, design.design, design.placement, url);
      const blob = await toBlob(canvas, design.design.mime, 0.95);
      files.unshift({
        name: `pamphlets/${stem}.${design.design.ext}`,
        data: new Uint8Array(await blob.arrayBuffer()),
      });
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
