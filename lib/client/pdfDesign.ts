/**
 * lib/client/pdfDesign.ts — read one page of an uploaded PDF as a picture.
 *
 * A PDF pamphlet is turned into a 300 dpi picture of its page, and from there
 * it is placed, drawn on and exported exactly like a PNG or JPG design, so the
 * preview on screen and every print agree. pdf.js (Mozilla's PDF reader) does
 * the reading. It is not bundled with the app: it is copied to
 * /vendor/pdfjs-v1/ by scripts/copy-pdfjs-vendor.mjs and loaded only when
 * someone uploads a PDF, so no other admin page gets heavier. If pdf.js is
 * upgraded, change the folder name there AND PDFJS_BASE here.
 */

"use client";

const PDFJS_BASE = "/vendor/pdfjs-v1";

/** Pixels per inch the page is drawn at. */
export const DESIGN_DPI = 300;

type PdfJs = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (src: Record<string, unknown>) => {
    promise: Promise<PdfDoc>;
    /** Stops the reader and frees its worker. */
    destroy: () => Promise<void>;
  };
};
type PdfDoc = {
  numPages: number;
  getPage: (n: number) => Promise<PdfPage>;
};
type PdfPage = {
  getViewport: (o: { scale: number }) => { width: number; height: number };
  render: (o: {
    canvas: HTMLCanvasElement;
    viewport: { width: number; height: number };
    background?: string;
    intent?: string;
  }) => { promise: Promise<void> };
  cleanup: () => void;
};

let loading: Promise<PdfJs> | null = null;

function pdfjs(): Promise<PdfJs> {
  loading ??= (async () => {
    // A plain browser import of our own file; webpack must not try to bundle it.
    const mod = (await import(/* webpackIgnore: true */ `${PDFJS_BASE}/pdf.min.mjs`)) as PdfJs;
    mod.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}/pdf.worker.min.mjs`;
    return mod;
  })().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

export class PdfReadError extends Error {}

export type PdfPageBitmap = {
  canvas: HTMLCanvasElement;
  /** How many pages the PDF has. */
  pages: number;
  /** The page's own size in PDF points (72 to an inch). */
  pageWidthPt: number;
  pageHeightPt: number;
  /** Pixels per inch it was drawn at (300, less for a very big page). */
  dpi: number;
};

/**
 * Draw page `pageNumber` (1-based) of a PDF at about 300 dpi, on a white
 * background, never beyond `maxPixels` in all.
 */
export async function renderPdfPage(file: File, pageNumber: number, maxPixels: number): Promise<PdfPageBitmap> {
  let lib: PdfJs;
  try {
    lib = await pdfjs();
  } catch {
    throw new PdfReadError("The PDF reader could not be loaded. Refresh the page and try again, or upload the design as a PNG or JPG.");
  }

  const data = new Uint8Array(await file.arrayBuffer());
  const task = lib.getDocument({
    data,
    standardFontDataUrl: `${PDFJS_BASE}/standard_fonts/`,
    wasmUrl: `${PDFJS_BASE}/wasm/`,
    isEvalSupported: false,
  });
  let doc: PdfDoc;
  try {
    doc = await task.promise;
  } catch (e) {
    console.warn("[pdf] could not open the PDF:", e);
    const name = (e as { name?: string })?.name;
    if (name === "PasswordException") throw new PdfReadError("That PDF is password-protected. Remove the password, or export it again, then upload it.");
    throw new PdfReadError("That PDF could not be read. Try saving or exporting it again.");
  }

  try {
    const n = Math.min(Math.max(1, Math.round(pageNumber)), doc.numPages);
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    if (!(base.width > 0) || !(base.height > 0)) throw new PdfReadError("That PDF page has no size.");

    let scale = DESIGN_DPI / 72;
    if (base.width * scale * base.height * scale > maxPixels) scale = Math.sqrt(maxPixels / (base.width * base.height));
    const vp = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    // Printing intent: shows what would come out of a printer (print-only marks, no screen-only widgets).
    await page.render({ canvas, viewport: vp, background: "#ffffff", intent: "print" }).promise;
    page.cleanup();
    return {
      canvas,
      pages: doc.numPages,
      pageWidthPt: base.width,
      pageHeightPt: base.height,
      dpi: Math.round((scale * 72) / 1) ,
    };
  } catch (e) {
    if (e instanceof PdfReadError) throw e;
    console.warn("[pdf] could not draw the page:", e);
    throw new PdfReadError("That PDF page could not be drawn. Try exporting it again, or upload it as a PNG or JPG.");
  } finally {
    void task.destroy().catch(() => undefined);
  }
}
