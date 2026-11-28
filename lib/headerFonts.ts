/**
 * Fonts and styling for the text beside the company logo in the viewer's
 * header strip ("Header strip" in the editor).
 *
 * The fonts are open-licence (SIL OFL) families kept on our own server in
 * /public/fonts/header (latin subset, woff2, see LICENSES.md there). They are
 * NOT loaded from Google: the site's security policy only allows fonts from
 * itself, and our own copies are faster and need no outside connection.
 * A font file is fetched only when some text actually uses it.
 *
 * "Times New Roman" and "Arial" are not free to ship, so the closest
 * look-alikes are offered under their own names: Tinos is drawn to match
 * Times New Roman letter for letter and Arimo does the same for Arial.
 */

export type HeaderFontGroup = "Classic" | "Modern" | "Script";

export type HeaderFont = {
  id: string;
  /** Name shown in the picker. */
  label: string;
  group: HeaderFontGroup;
  /** CSS family name given to our own copy. */
  family: string;
  /** Generic fallbacks, so text never disappears while the file loads. */
  fallback: string;
  /** File stem in /fonts/header. */
  file: string;
  /** True when the family has a real bold file (otherwise the browser fakes it). */
  bold: boolean;
  /** True when the family has a real italic file (otherwise the browser slants it). */
  italic: boolean;
};

export const HEADER_FONTS: HeaderFont[] = [
  // Classic serifs: formal, trustworthy, good for company names.
  { id: "tinos", label: "Times Classic", group: "Classic", family: "VPV Tinos", fallback: '"Times New Roman", Times, serif', file: "tinos", bold: true, italic: true },
  { id: "gelasio", label: "Georgia Classic", group: "Classic", family: "VPV Gelasio", fallback: "Georgia, serif", file: "gelasio", bold: true, italic: true },
  { id: "playfair", label: "Playfair Display", group: "Classic", family: "VPV Playfair Display", fallback: "Georgia, serif", file: "playfair-display", bold: true, italic: true },
  { id: "cormorant", label: "Cormorant Garamond", group: "Classic", family: "VPV Cormorant Garamond", fallback: "Georgia, serif", file: "cormorant-garamond", bold: true, italic: true },
  { id: "merriweather", label: "Merriweather", group: "Classic", family: "VPV Merriweather", fallback: "Georgia, serif", file: "merriweather", bold: true, italic: true },
  { id: "cinzel", label: "Cinzel (capitals)", group: "Classic", family: "VPV Cinzel", fallback: "Georgia, serif", file: "cinzel", bold: true, italic: false },
  // Modern sans-serifs: clean and corporate.
  { id: "arimo", label: "Arial Clean", group: "Modern", family: "VPV Arimo", fallback: "Arial, Helvetica, sans-serif", file: "arimo", bold: true, italic: true },
  { id: "montserrat", label: "Montserrat", group: "Modern", family: "VPV Montserrat", fallback: "Arial, Helvetica, sans-serif", file: "montserrat", bold: true, italic: true },
  { id: "poppins", label: "Poppins", group: "Modern", family: "VPV Poppins", fallback: "Arial, Helvetica, sans-serif", file: "poppins", bold: true, italic: true },
  { id: "lato", label: "Lato", group: "Modern", family: "VPV Lato", fallback: "Arial, Helvetica, sans-serif", file: "lato", bold: true, italic: true },
  { id: "oswald", label: "Oswald (condensed)", group: "Modern", family: "VPV Oswald", fallback: "Arial Narrow, Arial, sans-serif", file: "oswald", bold: true, italic: false },
  // Handwriting and calligraphy: for a signature or a slogan.
  { id: "greatvibes", label: "Great Vibes (calligraphy)", group: "Script", family: "VPV Great Vibes", fallback: "cursive", file: "great-vibes", bold: false, italic: false },
  { id: "dancing", label: "Dancing Script", group: "Script", family: "VPV Dancing Script", fallback: "cursive", file: "dancing-script", bold: true, italic: false },
  { id: "parisienne", label: "Parisienne", group: "Script", family: "VPV Parisienne", fallback: "cursive", file: "parisienne", bold: false, italic: false },
];

export const DEFAULT_HEADER_FONT = "tinos";

export function getHeaderFont(id: string | null | undefined): HeaderFont {
  return (
    HEADER_FONTS.find((f) => f.id === id) ??
    HEADER_FONTS.find((f) => f.id === DEFAULT_HEADER_FONT)!
  );
}

/** The CSS font-family value for a font, our copy first. */
export function headerFontStack(f: HeaderFont): string {
  return `"${f.family}", ${f.fallback}`;
}

/* ----------------------------- Saved text ------------------------------ */

/** What is stored in tours.company_logo_text (jsonb). */
export type CompanyText = {
  text: string;
  font: string;
  bold: boolean;
  italic: boolean;
  /** Pixels at a normal desktop width (shrinks on small phones). */
  size: number;
  /** #rrggbb */
  color: string;
};

export const COMPANY_TEXT_MAX_CHARS = 120;
export const COMPANY_TEXT_MIN_SIZE = 10;
export const COMPANY_TEXT_MAX_SIZE = 64;

export const DEFAULT_COMPANY_TEXT: CompanyText = {
  text: "",
  font: DEFAULT_HEADER_FONT,
  bold: false,
  italic: false,
  size: 20,
  color: "#0B3D91",
};

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Turn whatever the database returned (null, an old shape, junk) into
 *  something safe to render. Never throws. */
export function normalizeCompanyText(raw: unknown): CompanyText {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const size = Number(r.size);
  return {
    text:
      typeof r.text === "string"
        ? r.text.replace(/\s+/g, " ").slice(0, COMPANY_TEXT_MAX_CHARS)
        : "",
    font: HEADER_FONTS.some((f) => f.id === r.font)
      ? (r.font as string)
      : DEFAULT_COMPANY_TEXT.font,
    bold: r.bold === true,
    italic: r.italic === true,
    size: Number.isFinite(size)
      ? Math.max(COMPANY_TEXT_MIN_SIZE, Math.min(COMPANY_TEXT_MAX_SIZE, Math.round(size)))
      : DEFAULT_COMPANY_TEXT.size,
    color: typeof r.color === "string" && HEX.test(r.color) ? r.color : DEFAULT_COMPANY_TEXT.color,
  };
}

export function hasCompanyText(t: CompanyText | null | undefined): boolean {
  return !!t && t.text.trim().length > 0;
}

/* ----------------------------- Logo sizing ----------------------------- */

export const LOGO_BASE_PX = 30;
export const LOGO_MIN_PCT = 40;
export const LOGO_MAX_PCT = 400;

/** Logo height in px for the saved percentage (100 = 30 px). The strip
 *  grows to fit, so the old 80 px ceiling is gone; the viewer only keeps
 *  the bar from swallowing the picture on short screens. */
export function logoHeightPx(pct: number | null | undefined): number {
  const p = Number.isFinite(pct as number) ? (pct as number) : 100;
  return Math.round(
    (LOGO_BASE_PX * Math.max(LOGO_MIN_PCT, Math.min(LOGO_MAX_PCT, p))) / 100
  );
}

/* ------------------------------ Rendering ------------------------------ */

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** A soft halo that keeps the text readable over any picture: pale for dark
 *  text, dark for pale text. */
export function textHalo(color: string): string {
  return luminance(color) > 0.5
    ? "0 1px 3px rgba(0,0,0,0.55), 0 0 12px rgba(0,0,0,0.25)"
    : "0 1px 3px rgba(255,255,255,0.65), 0 0 12px rgba(255,255,255,0.35)";
}

/** Add the @font-face rules for one font (once per page). Safe to call
 *  on the server or many times. */
export function ensureHeaderFont(id: string): void {
  if (typeof document === "undefined") return;
  const f = getHeaderFont(id);
  const tag = `vpv-hf-${f.id}`;
  if (document.getElementById(tag)) return;
  const weights = f.bold ? [400, 700] : [400];
  const rules: string[] = [];
  for (const w of weights) {
    for (const style of ["normal", ...(f.italic ? ["italic"] : [])]) {
      rules.push(
        `@font-face{font-family:"${f.family}";font-style:${style};font-weight:${w};font-display:swap;` +
          `src:url("/fonts/header/${f.file}-${w}-${style}.woff2") format("woff2")}`
      );
    }
  }
  const el = document.createElement("style");
  el.id = tag;
  el.textContent = rules.join("");
  document.head.appendChild(el);
}
