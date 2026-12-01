/**
 * lib/pamphlet.ts — where the QR goes on a pamphlet, as numbers.
 *
 * The owner uploads the pamphlet design and drags a square onto it. That
 * square is stored as fractions of the picture, not pixels, so the same
 * placement is right for the small preview on screen and for the full-size
 * print file, whatever size each of them is.
 *
 *   x, y   the top-left corner, as a fraction of the picture's width / height
 *   size   the side of the square, as a fraction of the picture's WIDTH
 *
 * Pure: no DOM, tested in Node. The drawing itself is in lib/client/printKit.ts.
 */

import { QUIET } from "@/lib/hiPrint";

export type Placement = { x: number; y: number; size: number };

/** Smallest and largest QR, as a share of the pamphlet's width. */
export const MIN_SIZE = 0.06;
export const MAX_SIZE = 0.6;

/** Below this printed width a QR becomes unreliable for a phone held at arm's length. */
export const MIN_PRINT_CM = 2;

/** A good first guess: bottom-right corner, about a fifth of the width. */
export const DEFAULT_PLACEMENT: Placement = { x: 0.74, y: 0.72, size: 0.2 };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Keep the square inside the picture, and its size sane. */
export function clampPlacement(p: Placement, imgW: number, imgH: number): Placement {
  const size = clamp(Number.isFinite(p.size) ? p.size : DEFAULT_PLACEMENT.size, MIN_SIZE, MAX_SIZE);
  // The square is `size` of the width wide, so it is size*imgW/imgH of the height tall.
  const hFrac = (size * imgW) / imgH;
  const fitSize = hFrac > 1 ? size / hFrac : size; // a very wide picture: shrink to fit the height
  const h = (fitSize * imgW) / imgH;
  return {
    size: fitSize,
    x: clamp(Number.isFinite(p.x) ? p.x : 0, 0, Math.max(0, 1 - fitSize)),
    y: clamp(Number.isFinite(p.y) ? p.y : 0, 0, Math.max(0, 1 - h)),
  };
}

/** The square, in pixels of a picture `imgW` × `imgH`. Whole pixels, so edges are sharp. */
export function placementBox(p: Placement, imgW: number, imgH: number): { x: number; y: number; side: number } {
  const c = clampPlacement(p, imgW, imgH);
  const side = Math.max(1, Math.round(c.size * imgW));
  return {
    side,
    x: Math.min(Math.round(c.x * imgW), Math.max(0, imgW - side)),
    y: Math.min(Math.round(c.y * imgH), Math.max(0, imgH - side)),
  };
}

export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right" | "center";

/** Snap the square to a corner (4% in from the edge, so a printer's trim never cuts it) or the middle. */
export function presetPlacement(corner: Corner, size: number, imgW: number, imgH: number): Placement {
  const s = clamp(size, MIN_SIZE, MAX_SIZE);
  const margin = 0.04;
  const hFrac = (s * imgW) / imgH;
  const left = margin;
  const right = 1 - s - margin;
  const top = margin * (imgW / imgH);
  const bottom = 1 - hFrac - margin * (imgW / imgH);
  const p: Placement =
    corner === "top-left"
      ? { x: left, y: top, size: s }
      : corner === "top-right"
        ? { x: right, y: top, size: s }
        : corner === "bottom-left"
          ? { x: left, y: bottom, size: s }
          : corner === "bottom-right"
            ? { x: right, y: bottom, size: s }
            : { x: (1 - s) / 2, y: (1 - hFrac) / 2, size: s };
  return clampPlacement(p, imgW, imgH);
}

/**
 * How big the QR will be on paper, in centimetres, when the pamphlet prints
 * `printWidthCm` wide. The white margin around the code is part of the square,
 * so the dark code itself is a little smaller than the square.
 */
export function printedCm(p: Placement, printWidthCm: number, modules: number): { square: number; code: number } {
  const square = p.size * printWidthCm;
  return { square, code: (square * modules) / (modules + QUIET * 2) };
}

/** What to tell the owner about the size they chose, or null when it is fine. */
export function sizeWarning(p: Placement, printWidthCm: number, modules = 29): string | null {
  if (!(printWidthCm > 0)) return null;
  const { code } = printedCm(p, printWidthCm, modules);
  if (code < MIN_PRINT_CM) {
    return `On a ${printWidthCm} cm wide pamphlet the code itself would be only ${code.toFixed(1)} cm. Make it at least ${MIN_PRINT_CM} cm so phones read it first time.`;
  }
  return null;
}

/** Common paper widths, for the "printed width" shortcut. */
export const PAPER_WIDTHS_CM: { label: string; cm: number }[] = [
  { label: "A4", cm: 21 },
  { label: "A5", cm: 14.8 },
  { label: "A6", cm: 10.5 },
  { label: "DL", cm: 9.9 },
];
