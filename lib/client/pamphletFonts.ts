/**
 * lib/client/pamphletFonts.ts — make the pamphlet fonts ready before drawing.
 *
 * A canvas draws text in whatever font is ready at that instant; if a web font
 * is still downloading it quietly draws in a stand-in, and the print would come
 * out in the wrong face. So before the preview, and again before an export,
 * the exact face (font, bold, italic) is loaded and awaited.
 *
 * The files are the free fonts in public/fonts/pamphlet/ (see LICENSES.txt
 * there). Helvetica, Arial, Calibri, Times New Roman and Georgia are not free
 * to ship, so each is paired with a free twin drawn to the same widths
 * (lib/pamphletText.ts: FONTS). The canvas uses the computer's own copy of the
 * real font when it has one, and the twin otherwise.
 */

"use client";

import { fontOf, shippedFamily, type FontKey } from "@/lib/pamphletText";

const BASE = "/fonts/pamphlet";
const pending = new Map<string, Promise<void>>();

/** Load the shipped face behind a font choice. Resolves quietly if it cannot (the stack then falls back). */
export function loadPamphletFont(key: FontKey, bold: boolean, italic: boolean): Promise<void> {
  const f = fontOf(key);
  const weight = bold ? 700 : 400;
  const style = italic ? "italic" : "normal";
  const id = `${f.file}-${weight}-${style}`;
  const have = pending.get(id);
  if (have) return have;

  const run = (async () => {
    if (typeof document === "undefined" || typeof FontFace === "undefined") return;
    const face = new FontFace(shippedFamily(f.file), `url(${BASE}/${id}.woff2) format("woff2")`, {
      weight: String(weight),
      style,
      display: "block",
    });
    try {
      await face.load();
      document.fonts.add(face);
    } catch {
      // A missing file must not stop the export: the font stack falls back to the next family.
      pending.delete(id);
    }
  })();
  pending.set(id, run);
  return run;
}
