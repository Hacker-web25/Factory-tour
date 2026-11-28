import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  DEFAULT_ADJUSTMENTS,
  PRESETS,
  hasAdjustments,
  normalizeAdjustments,
} from "@/lib/imageAdjustments";
import {
  COMPANY_TEXT_MAX_CHARS,
  COMPANY_TEXT_MAX_SIZE,
  COMPANY_TEXT_MIN_SIZE,
  DEFAULT_COMPANY_TEXT,
  DEFAULT_HEADER_FONT,
  HEADER_FONTS,
  getHeaderFont,
  hasCompanyText,
  headerFontStack,
  logoHeightPx,
  normalizeCompanyText,
  textHalo,
} from "@/lib/headerFonts";
import {
  DEFAULT_MENU_PANEL_ALPHA,
  MENU_PANEL_ALPHA_MAX,
  MENU_PANEL_ALPHA_MIN,
  menuPanelAlpha,
} from "@/lib/menuGlass";

const root = process.cwd();
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

describe("low-light lift: the scene adjustments", () => {
  it("starts switched off, so every existing scene looks exactly as before", () => {
    assert.equal(DEFAULT_ADJUSTMENTS.shadows, 0);
    assert.equal(DEFAULT_ADJUSTMENTS.highlights, 0);
    assert.equal(hasAdjustments(DEFAULT_ADJUSTMENTS), false);
  });
  it("counts as an adjustment once either slider moves", () => {
    assert.equal(hasAdjustments({ ...DEFAULT_ADJUSTMENTS, shadows: 1 }), true);
    assert.equal(hasAdjustments({ ...DEFAULT_ADJUSTMENTS, highlights: 1 }), true);
  });
  it("fills the new fields for a scene saved before they existed", () => {
    const old = { exposure: 1.1, contrast: 1.2 } as never;
    const n = normalizeAdjustments(old);
    assert.equal(n.shadows, 0);
    assert.equal(n.highlights, 0);
    assert.equal(n.exposure, 1.1);
  });
  it("has a one-click Low light preset that uses them", () => {
    const p = PRESETS.find((x) => x.key === "lowlight");
    assert.ok(p, "preset missing");
    assert.ok((p!.values.shadows ?? 0) > 0);
  });
  it("is done on the graphics chip, before the contrast filter, and costs nothing at 0", () => {
    const src = read("components/panorama/PanoramaViewer.tsx");
    assert.match(src, /uniform float uShadows;/);
    assert.match(src, /uniform float uHighlights;/);
    assert.match(src, /if \( uShadows > 0\.0 \|\| uHighlights > 0\.0 \)/);
    // the gain is capped so no channel is pushed past white
    assert.match(src, /1\.0 \/ max\( max\( lc\.r, max\( lc\.g, lc\.b \) \), 1e-4 \)/);
    const tab = read("components/builder/EditSceneTab.tsx");
    assert.match(tab, /label="Low-light lift"/);
    assert.match(tab, /label="Recover brights"/);
  });
});

describe("header strip: the text beside the company logo", () => {
  it("is empty by default and an empty line is not shown", () => {
    assert.equal(hasCompanyText(null), false);
    assert.equal(hasCompanyText(normalizeCompanyText(null)), false);
    assert.equal(hasCompanyText({ ...DEFAULT_COMPANY_TEXT, text: "   " }), false);
    assert.equal(hasCompanyText({ ...DEFAULT_COMPANY_TEXT, text: "Acme" }), true);
  });
  it("turns anything the database holds into something safe to draw", () => {
    for (const junk of [null, undefined, 5, "x", [], { size: "big", color: 7, font: 3 }]) {
      const t = normalizeCompanyText(junk);
      assert.equal(typeof t.text, "string");
      assert.ok(HEADER_FONTS.some((f) => f.id === t.font));
      assert.match(t.color, /^#[0-9a-fA-F]{6}$/);
      assert.ok(t.size >= COMPANY_TEXT_MIN_SIZE && t.size <= COMPANY_TEXT_MAX_SIZE);
    }
  });
  it("holds the size, length, colour and font to their limits", () => {
    const t = normalizeCompanyText({
      text: "A".repeat(500),
      font: "comic-sans",
      size: 900,
      color: "red",
      bold: "yes",
      italic: 1,
    });
    assert.equal(t.text.length, COMPANY_TEXT_MAX_CHARS);
    assert.equal(t.font, DEFAULT_HEADER_FONT);
    assert.equal(t.size, COMPANY_TEXT_MAX_SIZE);
    assert.equal(t.color, DEFAULT_COMPANY_TEXT.color);
    assert.equal(t.bold, false);
    assert.equal(t.italic, false);
    assert.equal(normalizeCompanyText({ size: 2 }).size, COMPANY_TEXT_MIN_SIZE);
  });
  it("keeps a valid saved style as it is", () => {
    const saved = { text: "Precision since 1987", font: "playfair", bold: true, italic: true, size: 28, color: "#C9A227" };
    assert.deepEqual(normalizeCompanyText(saved), saved);
  });
  it("squashes line breaks so a quote stays on the strip", () => {
    assert.equal(normalizeCompanyText({ text: "Line one\n\n  line   two" }).text, "Line one line two");
  });
  it("draws a pale halo behind dark text and a dark one behind white text", () => {
    assert.match(textHalo("#0B3D91"), /255,255,255/);
    assert.match(textHalo("#FFFFFF"), /rgba\(0,0,0/);
  });
});

describe("header strip: the fonts", () => {
  it("offers professional serif, clean sans and script faces, each once", () => {
    const ids = HEADER_FONTS.map((f) => f.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const g of ["Classic", "Modern", "Script"]) {
      assert.ok(HEADER_FONTS.some((f) => f.group === g), `no ${g} font`);
    }
    assert.ok(getHeaderFont("tinos").label.includes("Times"));
  });
  it("falls back to the default font for an unknown id", () => {
    assert.equal(getHeaderFont("nope").id, DEFAULT_HEADER_FONT);
    assert.equal(getHeaderFont(null).id, DEFAULT_HEADER_FONT);
  });
  it("lists our own copy first, then a generic family, in the CSS stack", () => {
    for (const f of HEADER_FONTS) {
      const stack = headerFontStack(f);
      assert.ok(stack.startsWith(`"${f.family}",`), f.id);
      assert.match(stack, /(serif|sans-serif|cursive)$/);
    }
  });
  it("has every font file the catalogue promises, on our own server", () => {
    for (const f of HEADER_FONTS) {
      const files = ["400-normal"];
      if (f.bold) files.push("700-normal");
      if (f.italic) files.push("400-italic");
      if (f.bold && f.italic) files.push("700-italic");
      for (const k of files) {
        const p = `public/fonts/header/${f.file}-${k}.woff2`;
        assert.ok(existsSync(path.join(root, p)), `${p} missing`);
      }
    }
    assert.ok(existsSync(path.join(root, "public/fonts/header/LICENSES.md")));
  });
  it("is allowed by the security policy: fonts only from our own site", () => {
    const cfg = read("next.config.js");
    assert.match(cfg, /font-src 'self'/);
    // nothing in the new code reaches for an outside font host
    for (const f of ["lib/headerFonts.ts", "components/viewer/CompanyBrand.tsx"]) {
      assert.doesNotMatch(read(f), /fonts\.googleapis|fonts\.gstatic/);
    }
  });
});

describe("header strip: the logo size", () => {
  it("is 30 px at the standard 100%", () => {
    assert.equal(logoHeightPx(100), 30);
    assert.equal(logoHeightPx(null), 30);
    assert.equal(logoHeightPx(undefined), 30);
  });
  it("is no longer stopped at 80 px: the bar grows with the logo", () => {
    assert.equal(logoHeightPx(220), 66);
    assert.equal(logoHeightPx(300), 90);
    assert.equal(logoHeightPx(400), 120);
    const player = read("components/viewer/TourPlayer.tsx");
    assert.doesNotMatch(player, /Math\.min\(80,/);
    assert.match(player, /min-h-\[56px\]/);
    assert.doesNotMatch(player, /z-30 h-14 flex items-center justify-between/);
  });
  it("still holds absurd saved values to the slider's range", () => {
    assert.equal(logoHeightPx(5000), 120);
    assert.equal(logoHeightPx(-20), 12);
  });
});

/** WCAG contrast of dark text over the menu's white fill on a scene of one grey. */
function contrastOverGlass(textHex: string, alpha: number, sceneGrey: number): number {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const lum = (r: number, g: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const t = [1, 3, 5].map((i) => parseInt(textHex.slice(i, i + 2), 16));
  const bg = alpha * 255 + (1 - alpha) * sceneGrey;
  const a = lum(t[0], t[1], t[2]);
  const b = lum(bg, bg, bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe("scene menu: see-through panel", () => {
  it("is more see-through than the old 75% white box, by default", () => {
    assert.ok(DEFAULT_MENU_PANEL_ALPHA < 0.75);
    assert.equal(menuPanelAlpha(null), DEFAULT_MENU_PANEL_ALPHA);
    assert.equal(menuPanelAlpha(undefined), DEFAULT_MENU_PANEL_ALPHA);
    assert.equal(menuPanelAlpha(Number.NaN), DEFAULT_MENU_PANEL_ALPHA);
  });
  it("can never be set so clear that the names stop being readable", () => {
    assert.equal(menuPanelAlpha(0), MENU_PANEL_ALPHA_MIN);
    assert.equal(menuPanelAlpha(0.05), MENU_PANEL_ALPHA_MIN);
    assert.equal(menuPanelAlpha(7), MENU_PANEL_ALPHA_MAX);
    assert.equal(menuPanelAlpha(0.62), 0.62);
  });
  it("keeps scene names readable over even a near-black scene, at the default", () => {
    // WCAG AA for normal text is 4.5:1.
    assert.ok(contrastOverGlass("#0C1017", DEFAULT_MENU_PANEL_ALPHA, 15) >= 5);
    assert.ok(contrastOverGlass("#0C1017", DEFAULT_MENU_PANEL_ALPHA, 110) >= 9);
  });
  it("keeps the smaller grey text readable at the default too", () => {
    assert.ok(contrastOverGlass("#1B2533", DEFAULT_MENU_PANEL_ALPHA, 50) >= 4.5);
    assert.ok(contrastOverGlass("#1B2533", DEFAULT_MENU_PANEL_ALPHA, 110) >= 6);
  });
  it("still reads clearly on a typical scene at the lowest setting", () => {
    assert.ok(contrastOverGlass("#0C1017", MENU_PANEL_ALPHA_MIN, 110) >= 7);
    assert.ok(contrastOverGlass("#0C1017", MENU_PANEL_ALPHA_MIN, 15) >= 3.5);
  });
});

describe("scene menu and bottom strip: how they behave", () => {
  const menu = read("components/viewer/MenuOverlay.tsx");
  const player = read("components/viewer/TourPlayer.tsx");
  it("opens on hover for a mouse, closes after the pointer leaves, and a click keeps it open", () => {
    assert.match(menu, /onMouseEnter=\{hoverEnterButton\}/);
    assert.match(menu, /\(hover: hover\) and \(pointer: fine\)/);
    assert.match(menu, /openedBy\.current === "hover"/);
  });
  it("tells the player when it is pinned, and the player tucks the bottom strip away", () => {
    assert.match(menu, /onPinnedChange\?\.\(enabled && pinned\)/);
    assert.match(player, /const stripGone = stripHidden \|\| menuPinned;/);
    assert.match(player, /gridTemplateRows: stripGone \? "0fr" : "1fr"/);
  });
  it("lets a long scene name wrap onto the next line instead of ending in an ellipsis", () => {
    assert.doesNotMatch(menu, /className="truncate leading-tight"/);
    assert.match(menu, /overflowWrap: "anywhere"/);
  });
  it("animates the strip tiles on hover with motion off for reduced-motion visitors", () => {
    assert.match(player, /\.vpv-tile:hover/);
    assert.match(player, /@media \(prefers-reduced-motion:reduce\)/);
    assert.match(player, /@media \(hover:hover\) and \(pointer:fine\)/);
  });
});

describe("database: the two new columns", () => {
  const sql = read("supabase/viewer_polish.sql");
  it("adds them as nullable, additive columns, safe to run twice", () => {
    assert.match(sql, /add column if not exists company_logo_text jsonb/);
    assert.match(sql, /add column if not exists menu_panel_opacity double precision/);
    assert.doesNotMatch(sql, /not null/i);
    assert.doesNotMatch(sql, /drop |delete |truncate /i);
  });
  it("keeps the stored values small and in range", () => {
    assert.match(sql, /pg_column_size\(company_logo_text\) < 2048/);
    assert.match(sql, /menu_panel_opacity >= 0\.1 and menu_panel_opacity <= 1/);
  });
});
