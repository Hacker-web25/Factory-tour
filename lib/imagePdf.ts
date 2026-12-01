/**
 * lib/imagePdf.ts — a one-page PDF made of one JPEG picture.
 *
 * The QR maker draws each pamphlet as a picture in the browser, so a pamphlet
 * PDF is that picture placed on a page of the right size. This writes the
 * smallest correct PDF for that (catalog, page tree, one page, one image, one
 * line of drawing, the cross-reference table) instead of loading a PDF library
 * for the one thing it would be used for.
 *
 * The picture is stored as it is (JPEG passes straight through, "DCTDecode"),
 * so nothing is re-encoded and a 300 dpi A4 page is typically 1 to 3 MB.
 *
 * Pure: bytes in, bytes out. Tested in Node (tests/units/pamphletPdf.test.ts).
 */

export class PdfError extends Error {}

export type JpegInfo = { width: number; height: number; components: 1 | 3 };

/** Width, height and colour channels of a JPEG, read from its header. */
export function jpegInfo(b: Uint8Array): JpegInfo {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) throw new PdfError("That is not a JPEG picture.");
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = b[i + 1]!;
    // fill bytes, and markers that stand alone
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    // SOF0..SOF15 carry the size, except DHT (C4), JPG (C8) and DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (i + 9 >= b.length) break;
      const precision = b[i + 4]!;
      const height = (b[i + 5]! << 8) | b[i + 6]!;
      const width = (b[i + 7]! << 8) | b[i + 8]!;
      const components = b[i + 9]!;
      if (precision !== 8) throw new PdfError("Only 8-bit JPEG pictures can be placed in a PDF.");
      if (components !== 1 && components !== 3) throw new PdfError("Only grey or RGB JPEG pictures can be placed in a PDF.");
      if (!width || !height) throw new PdfError("The JPEG picture has no size.");
      return { width, height, components };
    }
    i += 2 + len;
  }
  throw new PdfError("The JPEG picture could not be read.");
}

const enc = new TextEncoder();

/** PDF numbers: no exponent, at most 3 decimals, no trailing zeros. */
export function num(n: number): string {
  if (!Number.isFinite(n)) throw new PdfError("Bad number in PDF.");
  const s = (Math.round(n * 1000) / 1000).toFixed(3).replace(/\.?0+$/, "");
  return s === "" || s === "-0" ? "0" : s;
}

/** A PDF text string as hex UTF-16BE with a byte-order mark, which any reader understands. */
export function pdfText(s: string): string {
  let hex = "FEFF";
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase();
  return `<${hex}>`;
}

const pdfDate = (d: Date) => {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `D:${p(d.getUTCFullYear(), 4)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
};

export type ImagePdfOptions = {
  /** Page size in PDF points (72 to an inch). */
  pageWidthPt: number;
  pageHeightPt: number;
  title?: string;
  author?: string;
  created?: Date;
};

/** One page, `jpeg` stretched across all of it. */
export function jpegToPdf(jpeg: Uint8Array, opts: ImagePdfOptions): Uint8Array {
  const { width, height, components } = jpegInfo(jpeg);
  const W = num(opts.pageWidthPt);
  const H = num(opts.pageHeightPt);
  if (!(opts.pageWidthPt > 0) || !(opts.pageHeightPt > 0)) throw new PdfError("The page has no size.");

  const info =
    `<< /Producer ${pdfText("VPV")}` +
    (opts.title ? ` /Title ${pdfText(opts.title)}` : "") +
    (opts.author ? ` /Author ${pdfText(opts.author)}` : "") +
    ` /CreationDate (${pdfDate(opts.created ?? new Date())}) >>`;
  const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
  const colorSpace = components === 1 ? "/DeviceGray" : "/DeviceRGB";

  // Objects 1 to 6, in file order. The picture's own stream is spliced in as bytes.
  const head = (n: number) => enc.encode(`${n} 0 obj\n`);
  const pieces: Uint8Array[][] = [
    [enc.encode("<< /Type /Catalog /Pages 2 0 R >>")],
    [enc.encode("<< /Type /Pages /Kids [3 0 R] /Count 1 >>")],
    [
      enc.encode(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 4 0 R >> /ProcSet [/PDF /ImageB /ImageC] >> /Contents 5 0 R >>`
      ),
    ],
    [
      enc.encode(
        `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace ${colorSpace} /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`
      ),
      jpeg,
      enc.encode("\nendstream"),
    ],
    [enc.encode(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`)],
    [enc.encode(info)],
  ];

  const out: Uint8Array[] = [];
  let pos = 0;
  const push = (u: Uint8Array) => {
    out.push(u);
    pos += u.length;
  };
  // The second line (four bytes above 127) tells transfer programs this file is binary.
  push(new Uint8Array([...enc.encode("%PDF-1.4\n%"), 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const offsets: number[] = [];
  pieces.forEach((parts, idx) => {
    offsets.push(pos);
    push(head(idx + 1));
    for (const p of parts) push(p);
    push(enc.encode("\nendobj\n"));
  });

  const xrefAt = pos;
  const count = pieces.length + 1;
  let xref = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (const o of offsets) xref += `${String(o).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${count} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  push(enc.encode(xref));

  const file = new Uint8Array(pos);
  let at = 0;
  for (const u of out) {
    file.set(u, at);
    at += u.length;
  }
  return file;
}

/** Points on a page printed `widthCm` wide, for a picture with this aspect. */
export function pageSizePt(widthCm: number, imgW: number, imgH: number): { w: number; h: number } {
  const w = (widthCm / 2.54) * 72;
  return { w, h: (w * imgH) / imgW };
}
