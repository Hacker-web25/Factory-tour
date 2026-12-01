/**
 * tests/units/pamphletText.test.ts — the personal line on a pamphlet
 * ("Dear Aryan Kapoor Ji,") and the one-page PDFs the pamphlets are saved as.
 *
 * The words and the placement maths are pure and checked here; the drawing
 * itself (a canvas) is checked in a real browser. The PDF writer's output is
 * checked structurally: every cross-reference offset must land on its object,
 * stream lengths must be exact, and the picture must come back byte for byte.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  DEFAULT_TEXT,
  EDGE_MARGIN,
  FONTS,
  MAX_TEXT_SIZE,
  MIN_SHRINK,
  MIN_TEXT_SIZE,
  clampText,
  fillTemplate,
  fontOf,
  fontShorthand,
  keepOnPage,
  lineLeft,
  maxLineWidth,
  normalizeColor,
  ptOnPaper,
  realign,
  shippedFamily,
  shrinkToFit,
  sizeFromPt,
  type TextStyle,
} from "@/lib/pamphletText";
import { PdfError, jpegInfo, jpegToPdf, num, pageSizePt, pdfText } from "@/lib/imagePdf";

const RGB_JPEG = Uint8Array.from(Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAYABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDyPS9K6fLXYaXpXT5av6XpXT5a7DS9K6fLX6Bjcx31OrhjNvh1L2l6V0+Wuw0vSuny0UV8Zja89dT8+4YxNT3dT//Z", "base64"));
const GREY_JPEG = Uint8Array.from(Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAIAAgBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/ACv/2Q==", "base64"));

describe("the words for one person", () => {
  const dear = "Dear {name} Ji,";
  it("puts the full name in, exactly as the list has it", () => {
    assert.equal(fillTemplate(dear, { name: "Aryan Kapoor" }), "Dear Aryan Kapoor Ji,");
    assert.equal(fillTemplate(dear, { name: "Dr. Rajesh Kumar Sharma" }), "Dear Dr. Rajesh Kumar Sharma Ji,");
    assert.equal(fillTemplate(dear, { name: "राजेश शर्मा" }), "Dear राजेश शर्मा Ji,");
    assert.equal(fillTemplate(dear, { name: "Ørsted Müller" }), "Dear Ørsted Müller Ji,");
  });
  it("accepts the ways people type the placeholder", () => {
    for (const t of ["{name}", "{Name}", "{ name }", "{full name}", "{Full Name}", "{full_name}", "{fullname}", "{full-name}"]) {
      assert.equal(fillTemplate(`Dear ${t} Ji,`, { name: "Meera Shah" }), "Dear Meera Shah Ji,", t);
    }
  });
  it("fills every {name}, and {company}", () => {
    assert.equal(fillTemplate("{name} of {company}: hello {name}", { name: "A B", company: "Acme" }), "A B of Acme: hello A B");
  });
  it("tidies spaces and a dangling comma when a part is empty", () => {
    assert.equal(fillTemplate("Dear {name} Ji,", { name: "  Aryan   Kapoor " }), "Dear Aryan Kapoor Ji,");
    assert.equal(fillTemplate("{name}, {company}", { name: "Aryan", company: null }), "Aryan,");
    assert.equal(fillTemplate("{name} {company} Ji", { name: "Aryan", company: "" }), "Aryan Ji");
  });
  it("leaves other braces alone and never injects markup", () => {
    assert.equal(fillTemplate("{other} {name}", { name: "Aryan" }), "{other} Aryan");
    assert.equal(fillTemplate("{name}", { name: "<b>x</b> & $&" }), "<b>x</b> & $&");
  });
  it("is the same for everyone: only the name differs", () => {
    const a = fillTemplate(dear, { name: "AAAA" });
    const b = fillTemplate(dear, { name: "BBBB" });
    assert.equal(a.replace("AAAA", "x"), b.replace("BBBB", "x"));
  });
});

describe("colour", () => {
  it("normalises hex, and rejects the rest", () => {
    assert.equal(normalizeColor("#abc"), "#aabbcc");
    assert.equal(normalizeColor("ABCDEF"), "#abcdef");
    assert.equal(normalizeColor(" #0B3D91 "), "#0b3d91");
    for (const bad of ["", "red", "#12", "#12345", "#1234567", "rgb(1,2,3)", "#gggggg"]) assert.equal(normalizeColor(bad), null, bad);
  });
});

describe("fonts", () => {
  it("has the fonts that were asked for", () => {
    const labels = FONTS.map((f) => f.label);
    for (const want of ["Helvetica", "Arial", "Times New Roman", "Poppins", "Calibri"]) assert.ok(labels.includes(want), want);
  });
  it("has unique keys, and every one ships all four faces", () => {
    assert.equal(new Set(FONTS.map((f) => f.key)).size, FONTS.length);
    for (const f of FONTS) {
      for (const w of [400, 700]) {
        for (const s of ["normal", "italic"]) {
          assert.ok(existsSync(`public/fonts/pamphlet/${f.file}-${w}-${s}.woff2`), `${f.file}-${w}-${s}`);
        }
      }
    }
  });
  it("the shipped woff2 files really are woff2", () => {
    for (const f of FONTS) {
      const head = readFileSync(`public/fonts/pamphlet/${f.file}-400-normal.woff2`).subarray(0, 4).toString("latin1");
      assert.equal(head, "wOF2", f.file);
    }
  });
  it("names its fallback face in the stack, after the real font", () => {
    for (const f of FONTS) assert.ok(f.css.includes(`"${shippedFamily(f.file)}"`), f.key);
    for (const key of ["helvetica", "arial", "calibri", "times", "georgia"] as const) {
      const f = fontOf(key);
      assert.ok(f.twin, key);
      assert.ok(f.css.indexOf(f.label) < f.css.indexOf("VPV"), `${key}: the computer's own copy comes first`);
    }
  });
  it("falls back to the first font for an unknown key", () => {
    assert.equal(fontOf("nope").key, FONTS[0]!.key);
  });
  it("writes the canvas font shorthand", () => {
    const s = fontShorthand({ font: "poppins", bold: true, italic: true }, 99.123);
    assert.equal(s, 'italic 700 99.12px "VPV Poppins", sans-serif');
    assert.ok(fontShorthand({ font: "times", bold: false, italic: false }, 10).startsWith("400 10px "));
  });
});

describe("size on paper", () => {
  it("is points: 72 to an inch, whatever the picture's pixel size", () => {
    assert.ok(Math.abs(ptOnPaper(0.04, 21) - 23.81) < 0.01);
    assert.ok(Math.abs(ptOnPaper(0.04, 10.5) - 11.9) < 0.01);
    for (const w of [9.9, 14.8, 21, 42]) assert.ok(Math.abs(sizeFromPt(ptOnPaper(0.05, w), w) - 0.05) < 1e-12);
  });
  it("a 24 pt line on A4 is a size of about 4% of the width", () => {
    assert.ok(Math.abs(sizeFromPt(24, 21) - 0.0403) < 0.0005);
  });
});

describe("keeping the style sane", () => {
  const W = 2480;
  const H = 3508;
  it("clamps size and position, colour and font", () => {
    const t = clampText({ ...DEFAULT_TEXT, size: 5, x: -1, y: 9, color: "nope", font: "comic" as never, align: "up" as never }, W, H);
    assert.equal(t.size, MAX_TEXT_SIZE);
    assert.equal(t.x, 0);
    assert.ok(t.y > 0.8 && t.y < 0.9, "the line must still fit above the bottom edge");
    assert.equal(t.color, DEFAULT_TEXT.color);
    assert.equal(t.font, DEFAULT_TEXT.font);
    assert.equal(t.align, "left");
    assert.equal(clampText({ ...DEFAULT_TEXT, size: 0 }, W, H).size, MIN_TEXT_SIZE);
    assert.equal(clampText({ ...DEFAULT_TEXT, size: Number.NaN, x: Number.NaN }, W, H).size, DEFAULT_TEXT.size);
  });
  it("leaves a good style as it is", () => {
    const t: TextStyle = { ...DEFAULT_TEXT, x: 0.3, y: 0.2, size: 0.05 };
    assert.deepEqual(clampText(t, W, H), t);
  });
});

describe("a long name on a short page", () => {
  it("does not shrink what fits, and never below the floor", () => {
    assert.equal(shrinkToFit(500, 800), 1);
    assert.equal(shrinkToFit(800, 800), 1);
    assert.equal(shrinkToFit(1000, 800), 0.8);
    assert.equal(shrinkToFit(10_000, 800), MIN_SHRINK);
    assert.equal(shrinkToFit(0, 800), 1);
  });
  it("lets a line run as far as the edge it grows towards, less a margin", () => {
    const W = 1000;
    assert.equal(maxLineWidth({ x: 0.1, align: "left" }, W), (1 - 0.1 - EDGE_MARGIN) * W);
    assert.equal(maxLineWidth({ x: 0.9, align: "right" }, W), (0.9 - EDGE_MARGIN) * W);
    // centred: as far as the nearer edge, on both sides
    assert.equal(maxLineWidth({ x: 0.3, align: "center" }, W), (2 * 0.3 - EDGE_MARGIN * 2) * W);
    assert.ok(maxLineWidth({ x: 1, align: "left" }, W) > 0);
  });
});

describe("alignment", () => {
  const base: TextStyle = { ...DEFAULT_TEXT, x: 0.2, y: 0.1 };
  it("finds the left edge for each anchor", () => {
    assert.equal(lineLeft({ x: 0.2, align: "left" }, 0.4), 0.2);
    assert.ok(Math.abs(lineLeft({ x: 0.5, align: "center" }, 0.4) - 0.3) < 1e-12);
    assert.ok(Math.abs(lineLeft({ x: 0.9, align: "right" }, 0.4) - 0.5) < 1e-12);
  });
  it("changing alignment keeps the line exactly where it is", () => {
    const left = 0.2;
    const width = 0.4;
    for (const a of ["left", "center", "right"] as const) {
      const t = realign(base, a, left, width);
      assert.equal(t.align, a);
      assert.ok(Math.abs(lineLeft(t, width) - left) < 1e-12, a);
    }
  });
  it("keeps a line on the page while it is dragged", () => {
    const t = (x: number, y: number, align: TextStyle["align"]) => ({ ...base, x, y, align });
    assert.equal(keepOnPage(t(0.9, 0.5, "left"), 0.4, 0.05).x, 0.6);
    assert.equal(keepOnPage(t(-0.2, 0.5, "left"), 0.4, 0.05).x, 0);
    assert.equal(keepOnPage(t(0.05, 0.5, "center"), 0.4, 0.05).x, 0.2);
    assert.equal(keepOnPage(t(0.98, 0.5, "center"), 0.4, 0.05).x, 0.8);
    assert.equal(keepOnPage(t(0.1, 0.5, "right"), 0.4, 0.05).x, 0.4);
    assert.equal(keepOnPage(t(0.5, 0.99, "left"), 0.2, 0.05).y, 0.95);
    assert.equal(keepOnPage(t(0.5, -1, "left"), 0.2, 0.05).y, 0);
    // wider than the page: not moved sideways
    assert.equal(keepOnPage(t(0.3, 0.5, "left"), 1.2, 0.05).x, 0.3);
  });
});

/* ── PDF ──────────────────────────────────────────────────────────────────── */

const latin = (u: Uint8Array) => Buffer.from(u).toString("latin1");

describe("reading a JPEG's header", () => {
  it("reads size and channels", () => {
    assert.deepEqual(jpegInfo(RGB_JPEG), { width: 16, height: 24, components: 3 });
    assert.deepEqual(jpegInfo(GREY_JPEG), { width: 8, height: 8, components: 1 });
  });
  it("refuses what is not a JPEG, or is cut short", () => {
    assert.throws(() => jpegInfo(new Uint8Array([1, 2, 3, 4, 5])), PdfError);
    assert.throws(() => jpegInfo(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])), PdfError);
    assert.throws(() => jpegInfo(RGB_JPEG.subarray(0, 12)), PdfError);
  });
});

describe("PDF numbers and text", () => {
  it("writes plain decimals", () => {
    assert.equal(num(595.2756), "595.276");
    assert.equal(num(100), "100");
    assert.equal(num(0), "0");
    assert.equal(num(-0.0001), "0");
    assert.equal(num(10.5), "10.5");
    assert.equal(num(200), "200");
    assert.throws(() => num(Number.NaN), PdfError);
  });
  it("writes titles as UTF-16, so any language survives", () => {
    assert.equal(pdfText("Hi"), "<FEFF00480069>");
    const s = pdfText("राजेश");
    assert.ok(s.startsWith("<FEFF0930"));
    assert.equal(pdfText("𝒜"), "<FEFFD835DC9C>");
  });
});

describe("the one-page PDF", () => {
  const A4 = pageSizePt(21, 2480, 3508);
  const pdf = jpegToPdf(RGB_JPEG, { pageWidthPt: A4.w, pageHeightPt: A4.h, title: "Aryan Kapoor - Gurugram", created: new Date("2026-12-01T10:00:00Z") });
  const text = latin(pdf);

  it("is a PDF, marked binary", () => {
    assert.ok(text.startsWith("%PDF-1.4\n%"));
    assert.ok(text.trimEnd().endsWith("%%EOF"));
    assert.ok(pdf[10]! > 127 && pdf[11]! > 127 && pdf[12]! > 127 && pdf[13]! > 127);
  });
  it("every cross-reference offset lands on its object", () => {
    const at = Number(/startxref\n(\d+)\n%%EOF/.exec(text)![1]);
    assert.equal(text.slice(at, at + 4), "xref");
    const table = /xref\n0 (\d+)\n([\s\S]*?)trailer/.exec(text.slice(at))!;
    assert.equal(Number(table[1]), 7);
    const lines = table[2]!.split("\n").filter(Boolean);
    assert.equal(lines.length, 7);
    assert.equal(lines[0], "0000000000 65535 f ");
    lines.slice(1).forEach((l, i) => {
      assert.equal(l.length + 1, 20, "each entry is exactly 20 bytes with its newline");
      const off = Number(l.slice(0, 10));
      assert.ok(text.slice(off).startsWith(`${i + 1} 0 obj\n`), `object ${i + 1}`);
    });
    assert.ok(/trailer\n<< \/Size 7 \/Root 1 0 R \/Info 6 0 R >>/.test(text));
  });
  it("sizes the page, and stretches the picture across all of it", () => {
    assert.ok(text.includes(`/MediaBox [0 0 595.276 ${num(A4.h)}]`));
    assert.ok(text.includes(`q 595.276 0 0 ${num(A4.h)} 0 0 cm /Im0 Do Q`));
    assert.equal(num(A4.h), "842.027");
    assert.ok(Math.abs(A4.w - 595.276) < 0.001);
  });
  it("stores the JPEG untouched, with an exact length", () => {
    const m = /\/Width 16 \/Height 24 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode \/Length (\d+) >>\nstream\n/.exec(text)!;
    assert.ok(m, "image dictionary");
    const len = Number(m[1]);
    assert.equal(len, RGB_JPEG.length);
    const start = m.index + m[0].length;
    assert.deepEqual([...pdf.subarray(start, start + len)], [...RGB_JPEG]);
    assert.equal(text.slice(start + len, start + len + 10), "\nendstream");
  });
  it("the drawing instruction's length is exact", () => {
    const m = /<< \/Length (\d+) >>\nstream\n(q [^\n]*Q)\nendstream/.exec(text)!;
    assert.equal(Number(m[1]), m[2]!.length);
  });
  it("carries the title and a date", () => {
    assert.ok(text.includes(`/Title ${pdfText("Aryan Kapoor - Gurugram")}`));
    assert.ok(text.includes("/CreationDate (D:20261201100000Z)"));
  });
  it("uses grey for a grey picture", () => {
    const g = latin(jpegToPdf(GREY_JPEG, { pageWidthPt: 100, pageHeightPt: 100 }));
    assert.ok(g.includes("/ColorSpace /DeviceGray"));
  });
  it("refuses a page with no size", () => {
    assert.throws(() => jpegToPdf(RGB_JPEG, { pageWidthPt: 0, pageHeightPt: 10 }), PdfError);
    assert.throws(() => jpegToPdf(new Uint8Array([1, 2, 3]), { pageWidthPt: 10, pageHeightPt: 10 }), PdfError);
  });
  it("page size follows the printed width and the picture's shape", () => {
    const a5 = pageSizePt(14.8, 1000, 1500);
    assert.ok(Math.abs(a5.w - 419.528) < 0.01);
    assert.ok(Math.abs(a5.h / a5.w - 1.5) < 1e-9);
  });
});
