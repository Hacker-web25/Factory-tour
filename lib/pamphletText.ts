/**
 * lib/pamphletText.ts — the personal line on a pamphlet ("Dear Aryan Kapoor Ji,"),
 * as numbers and words.
 *
 * Like the QR square (lib/pamphlet.ts), the line is placed once on the design and
 * stored as FRACTIONS of the picture, so the small preview on screen and every
 * full-size print agree whatever size each of them is:
 *
 *   x      where the line is anchored, as a fraction of the picture's width.
 *          Left-aligned: the left end of the text. Centred: its middle.
 *          Right-aligned: its right end. So a long name grows the way the
 *          alignment says, and never moves the anchor.
 *   y      the TOP of the line, as a fraction of the picture's height
 *   size   the font size, as a fraction of the picture's WIDTH
 *
 * The words are a template: "Dear {name} Ji," with {name} replaced by each
 * person's full name. Pure: no DOM, tested in Node. The drawing is in
 * lib/client/printKit.ts, and the font files in lib/client/pamphletFonts.ts.
 */

export type FontKey =
  | "helvetica"
  | "arial"
  | "calibri"
  | "times"
  | "georgia"
  | "poppins"
  | "montserrat"
  | "roboto"
  | "opensans"
  | "lato"
  | "playfair";

export type FontChoice = {
  key: FontKey;
  label: string;
  /**
   * The CSS font stack the canvas draws with. The real font first when the
   * computer has it (Helvetica, Arial, Calibri, Times New Roman and Georgia
   * are Apple's and Microsoft's, so cannot be shipped), then a free twin drawn
   * to the same widths that ships with this site, so a line never changes
   * length from one computer to another. "VPV x" families are the shipped files.
   */
  css: string;
  /** The shipped file family, in public/fonts/pamphlet/<file>-<weight>-<style>.woff2. */
  file: string;
  /** What the shipped face is, if it stands in for another font. */
  twin?: string;
};

export const FONTS: FontChoice[] = [
  { key: "helvetica", label: "Helvetica", css: 'Helvetica, "VPV Arimo", Arial, sans-serif', file: "arimo", twin: "Arimo" },
  { key: "arial", label: "Arial", css: 'Arial, "VPV Arimo", Helvetica, sans-serif', file: "arimo", twin: "Arimo" },
  { key: "calibri", label: "Calibri", css: 'Calibri, "VPV Carlito", sans-serif', file: "carlito", twin: "Carlito" },
  { key: "times", label: "Times New Roman", css: '"Times New Roman", "VPV Tinos", Times, serif', file: "tinos", twin: "Tinos" },
  { key: "georgia", label: "Georgia", css: 'Georgia, "VPV Gelasio", serif', file: "gelasio", twin: "Gelasio" },
  { key: "poppins", label: "Poppins", css: '"VPV Poppins", sans-serif', file: "poppins" },
  { key: "montserrat", label: "Montserrat", css: '"VPV Montserrat", sans-serif', file: "montserrat" },
  { key: "roboto", label: "Roboto", css: '"VPV Roboto", sans-serif', file: "roboto" },
  { key: "opensans", label: "Open Sans", css: '"VPV Open Sans", sans-serif', file: "open-sans" },
  { key: "lato", label: "Lato", css: '"VPV Lato", sans-serif', file: "lato" },
  { key: "playfair", label: "Playfair Display", css: '"VPV Playfair Display", serif', file: "playfair-display" },
];

export const fontOf = (key: string): FontChoice => FONTS.find((f) => f.key === key) ?? FONTS[0]!;

/** The shipped family name for a font file base ("arimo" → "VPV Arimo"). */
export const shippedFamily = (file: string) =>
  "VPV " +
  file
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

export type Align = "left" | "center" | "right";

export type TextStyle = {
  /** Words with {name} (and {company}) in them. */
  template: string;
  font: FontKey;
  bold: boolean;
  italic: boolean;
  /** "#rrggbb" */
  color: string;
  /** Font size as a fraction of the pamphlet's width. */
  size: number;
  align: Align;
  x: number;
  y: number;
};

/** About 24 pt on an A4 page. */
export const MIN_TEXT_SIZE = 0.012;
export const MAX_TEXT_SIZE = 0.15;

export const DEFAULT_TEXT: TextStyle = {
  template: "Dear {name} Ji,",
  font: "helvetica",
  bold: true,
  italic: false,
  color: "#0b3d91",
  size: 0.04,
  align: "left",
  x: 0.08,
  y: 0.06,
};

export const TEXT_SWATCHES: { hex: string; label: string }[] = [
  { hex: "#0C1017", label: "Black" },
  { hex: "#0B3D91", label: "VPV navy" },
  { hex: "#1468D8", label: "VPV blue" },
  { hex: "#FFFFFF", label: "White" },
  { hex: "#B8860B", label: "Gold" },
  { hex: "#B91C1C", label: "Red" },
];

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** "#abc" and "ABCDEF" become "#aabbcc" and "#abcdef"; anything else is null. */
export function normalizeColor(input: string): string | null {
  const s = (input || "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(s)) return "#" + s.split("").map((c) => c + c).join("").toLowerCase();
  if (/^[0-9a-f]{6}$/i.test(s)) return "#" + s.toLowerCase();
  return null;
}

/** Keep the style sane and the anchor on the page. `line` is the height of one line as a fraction of the picture's height. */
export function clampText(t: TextStyle, imgW: number, imgH: number): TextStyle {
  const size = clamp(Number.isFinite(t.size) ? t.size : DEFAULT_TEXT.size, MIN_TEXT_SIZE, MAX_TEXT_SIZE);
  const line = (size * imgW * 1.25) / imgH;
  return {
    ...t,
    font: FONTS.some((f) => f.key === t.font) ? t.font : DEFAULT_TEXT.font,
    color: normalizeColor(t.color) ?? DEFAULT_TEXT.color,
    align: t.align === "center" || t.align === "right" ? t.align : "left",
    size,
    x: clamp(Number.isFinite(t.x) ? t.x : DEFAULT_TEXT.x, 0, 1),
    y: clamp(Number.isFinite(t.y) ? t.y : DEFAULT_TEXT.y, 0, Math.max(0, 1 - line)),
  };
}

/**
 * The words for one person. {name} is the full name as it is in the list;
 * {full name}, {full_name} and {fullname} mean the same, because that is what
 * people type. {company} is the company ("" when there is none). Anything else
 * in braces is left alone. Spaces left over from an empty {company} are tidied.
 */
export function fillTemplate(template: string, person: { name: string; company?: string | null }): string {
  const name = (person.name || "").replace(/\s+/g, " ").trim();
  const company = (person.company || "").replace(/\s+/g, " ").trim();
  // Replacement FUNCTIONS, not strings: a name containing "$&" or "$1" must come out as typed.
  return template
    .replace(/\{\s*(?:full[ _-]?)?name\s*\}/gi, () => name)
    .replace(/\{\s*company\s*\}/gi, () => company)
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
}

/** The canvas `font` value: "italic 700 64px Helvetica, …". */
export function fontShorthand(t: Pick<TextStyle, "font" | "bold" | "italic">, px: number): string {
  return `${t.italic ? "italic " : ""}${t.bold ? 700 : 400} ${Math.max(1, Math.round(px * 100) / 100)}px ${fontOf(t.font).css}`;
}

/** Points on paper, for a pamphlet printed `printWidthCm` wide. 72 points to an inch. */
export const ptOnPaper = (size: number, printWidthCm: number) => (size * printWidthCm * 72) / 2.54;
export const sizeFromPt = (pt: number, printWidthCm: number) => (pt * 2.54) / (printWidthCm * 72);

/** Leave this much of the page's width free at the edge when a long name has to shrink to fit. */
export const EDGE_MARGIN = 0.03;
/** A name is never shrunk below this share of the chosen size. */
export const MIN_SHRINK = 0.5;

/** The widest a line may be, in pixels of a picture `imgW` wide, before it would run off the page. */
export function maxLineWidth(t: Pick<TextStyle, "x" | "align">, imgW: number): number {
  const room =
    t.align === "left" ? 1 - t.x - EDGE_MARGIN : t.align === "right" ? t.x - EDGE_MARGIN : 2 * Math.min(t.x, 1 - t.x) - EDGE_MARGIN * 2;
  return Math.max(0.05, room) * imgW;
}

/** How much to shrink a line that measures `widthPx` so it fits `maxPx`: 1 when it already fits. */
export function shrinkToFit(widthPx: number, maxPx: number): number {
  if (!(widthPx > 0) || widthPx <= maxPx) return 1;
  return clamp(maxPx / widthPx, MIN_SHRINK, 1);
}

/**
 * Re-anchor a line when its alignment changes, so it stays exactly where it
 * is on the page. `left` and `width` are the line's present left edge and
 * width, as fractions of the picture's width.
 */
export function realign(t: TextStyle, align: Align, left: number, width: number): TextStyle {
  const x = align === "left" ? left : align === "center" ? left + width / 2 : left + width;
  return { ...t, align, x: clamp(x, 0, 1) };
}

/** The left edge of a line of `width` (a fraction of the picture's width) given where it is anchored. */
export function lineLeft(t: Pick<TextStyle, "x" | "align">, width: number): number {
  return t.align === "left" ? t.x : t.align === "center" ? t.x - width / 2 : t.x - width;
}

/**
 * Nudge the anchor so a line `width` wide and `height` tall (fractions of the
 * picture) sits wholly on the page. Used while dragging, so the line cannot be
 * pushed off an edge. A line wider than the page is left where it is.
 */
export function keepOnPage(t: TextStyle, width: number, height: number): TextStyle {
  const lo = t.align === "left" ? 0 : t.align === "center" ? width / 2 : width;
  const hi = t.align === "left" ? 1 - width : t.align === "center" ? 1 - width / 2 : 1;
  const x = hi >= lo ? clamp(t.x, lo, hi) : t.x;
  const y = height <= 1 ? clamp(t.y, 0, 1 - height) : t.y;
  return { ...t, x, y };
}
