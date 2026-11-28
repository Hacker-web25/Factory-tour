"use client";

/**
 * Editor controls for the company mark in the viewer's header strip:
 *   - logo size (the bar grows with it, so there is no height ceiling)
 *   - a line of text beside the logo: font, bold, italic, size, colour
 *   - a live preview drawn by the same component the viewer uses
 *
 * Edits show instantly here; the save to the tour is sent a moment after
 * the last change, so dragging a slider does not write to the database on
 * every pixel.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Bold, Italic } from "lucide-react";
import type { Tour } from "@/lib/types";
import CompanyBrand from "@/components/viewer/CompanyBrand";
import {
  COMPANY_TEXT_MAX_CHARS,
  COMPANY_TEXT_MAX_SIZE,
  COMPANY_TEXT_MIN_SIZE,
  type CompanyText,
  HEADER_FONTS,
  LOGO_MAX_PCT,
  LOGO_MIN_PCT,
  ensureHeaderFont,
  getHeaderFont,
  headerFontStack,
  logoHeightPx,
  normalizeCompanyText,
} from "@/lib/headerFonts";

const SWATCHES = [
  "#0B3D91", // VPV navy
  "#1468D8", // VPV blue
  "#111111", // near black
  "#FFFFFF", // white
  "#C9A227", // gold
  "#9B1C1C", // deep red
  "#1F6B3A", // green
];

const SAVE_DELAY_MS = 400;

export default function HeaderBrandSettings({
  tour,
  logoUrl,
  onPatch,
}: {
  tour: Tour;
  logoUrl: string | null;
  onPatch: (fields: Partial<Tour>) => Promise<void>;
}) {
  const [text, setText] = useState<CompanyText>(() =>
    normalizeCompanyText(tour.company_logo_text)
  );
  const [pct, setPct] = useState<number>(tour.company_logo_size_pct ?? 100);

  // Save a moment after the last change; keep every pending field together.
  const pending = useRef<Partial<Tour>>({});
  const timer = useRef<number | null>(null);
  const patchRef = useRef(onPatch);
  patchRef.current = onPatch;
  const flush = () => {
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = null;
    const fields = pending.current;
    pending.current = {};
    if (Object.keys(fields).length) void patchRef.current(fields);
  };
  const schedule = (fields: Partial<Tour>) => {
    pending.current = { ...pending.current, ...fields };
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, SAVE_DELAY_MS);
  };
  // Never lose the last edit if the panel is closed straight after.
  useEffect(() => () => flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Pick up changes made elsewhere (another editor, another tab) when this
  // panel has nothing waiting to be saved.
  const savedText = JSON.stringify(normalizeCompanyText(tour.company_logo_text));
  useEffect(() => {
    if (Object.keys(pending.current).length) return;
    setText(JSON.parse(savedText));
  }, [savedText]);
  useEffect(() => {
    if (Object.keys(pending.current).length) return;
    setPct(tour.company_logo_size_pct ?? 100);
  }, [tour.company_logo_size_pct]);

  const setTextField = (patch: Partial<CompanyText>) => {
    const next = { ...text, ...patch };
    setText(next);
    schedule({ company_logo_text: next });
  };
  const setLogoPct = (v: number) => {
    setPct(v);
    schedule({ company_logo_size_pct: v });
  };

  const font = getHeaderFont(text.font);

  return (
    <div className="space-y-3">
      {/* Logo size */}
      {logoUrl ? (
        <div className="flex items-center gap-3">
          <div className="text-xs text-neutral-400 w-14">Logo size</div>
          <input
            type="range"
            min={LOGO_MIN_PCT}
            max={LOGO_MAX_PCT}
            step={5}
            value={pct}
            onChange={(e) => setLogoPct(parseInt(e.target.value))}
            className="flex-1"
          />
          <div className="text-xs text-cyan-400 w-12 text-right">
            {logoHeightPx(pct)}px
          </div>
        </div>
      ) : (
        <div className="text-[10.5px] text-neutral-500">
          Upload a logo above to set its size.
        </div>
      )}

      {/* Text beside the logo */}
      <div>
        <div className="text-[10.5px] uppercase tracking-wider text-neutral-400 mb-1.5">
          Text beside the logo
        </div>
        <input
          type="text"
          value={text.text}
          maxLength={COMPANY_TEXT_MAX_CHARS}
          onChange={(e) => setTextField({ text: e.target.value })}
          placeholder="Company name or slogan (optional)"
          className="w-full bg-panelSoft border border-border rounded-md px-2.5 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-accent"
        />
      </div>

      <div className="flex items-center gap-2">
        <FontPicker value={text.font} onChange={(id) => setTextField({ font: id })} />
        <button
          type="button"
          title="Bold"
          aria-pressed={text.bold}
          onClick={() => setTextField({ bold: !text.bold })}
          className={`w-8 h-8 grid place-items-center rounded-md border transition-colors ${
            text.bold
              ? "bg-accent text-black border-accent"
              : "bg-panelSoft text-neutral-300 border-border hover:border-neutral-500"
          }`}
        >
          <Bold size={14} />
        </button>
        <button
          type="button"
          title="Italic"
          aria-pressed={text.italic}
          onClick={() => setTextField({ italic: !text.italic })}
          className={`w-8 h-8 grid place-items-center rounded-md border transition-colors ${
            text.italic
              ? "bg-accent text-black border-accent"
              : "bg-panelSoft text-neutral-300 border-border hover:border-neutral-500"
          }`}
        >
          <Italic size={14} />
        </button>
      </div>
      {((text.bold && !font.bold) || (text.italic && !font.italic)) && (
        <div className="text-[10.5px] text-neutral-500 -mt-1.5">
          {font.label.replace(/\s*\(.*\)$/, "")} has no{" "}
          {text.bold && !font.bold ? "true bold" : "true italic"}; a simulated
          one is used.
        </div>
      )}

      <div className="flex items-center gap-3">
        <div className="text-xs text-neutral-400 w-14">Text size</div>
        <input
          type="range"
          min={COMPANY_TEXT_MIN_SIZE}
          max={COMPANY_TEXT_MAX_SIZE}
          step={1}
          value={text.size}
          onChange={(e) => setTextField({ size: parseInt(e.target.value) })}
          className="flex-1"
        />
        <div className="text-xs text-cyan-400 w-12 text-right">{text.size}px</div>
      </div>

      <div className="flex items-center gap-2">
        <div className="text-xs text-neutral-400 w-14">Colour</div>
        <div className="flex items-center gap-1.5 flex-wrap flex-1">
          {SWATCHES.map((c) => (
            <button
              key={c}
              type="button"
              title={c}
              aria-label={`Text colour ${c}`}
              onClick={() => setTextField({ color: c })}
              className={`w-5 h-5 rounded-full border ${
                text.color.toLowerCase() === c.toLowerCase()
                  ? "ring-2 ring-accent ring-offset-1 ring-offset-panel border-white/40"
                  : "border-neutral-600"
              }`}
              style={{ background: c }}
            />
          ))}
          <label
            title="Any colour"
            className="relative w-5 h-5 rounded-full border border-neutral-600 cursor-pointer overflow-hidden"
            style={{
              background:
                "conic-gradient(#f43f5e,#f59e0b,#22c55e,#06b6d4,#6366f1,#d946ef,#f43f5e)",
            }}
          >
            <input
              type="color"
              value={text.color}
              onChange={(e) => setTextField({ color: e.target.value.toUpperCase() })}
              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
              aria-label="Pick any text colour"
            />
          </label>
        </div>
      </div>

      {/* Live preview — the viewer's own component on a stand-in bar */}
      <div>
        <div className="text-[10.5px] uppercase tracking-wider text-neutral-400 mb-1.5">
          Preview
        </div>
        <div
          className="rounded-md overflow-hidden border border-border"
          style={{
            background:
              "linear-gradient(135deg,#5b7fa6 0%,#9db8d4 45%,#c9d6e2 70%,#7d93aa 100%)",
          }}
        >
          <div className="bg-white/25 border-b border-white/40 px-3 py-2 backdrop-blur-xl">
            <FitScale>
              <CompanyBrand
                logoUrl={logoUrl}
                logoPct={pct}
                text={text}
                preview
              />
            </FitScale>
          </div>
          <div className="h-5" />
        </div>
        <div className="text-[10.5px] text-neutral-500 mt-1.5">
          The bar grows to fit a bigger logo or larger text. On a phone the
          text shrinks with the screen so it always fits.
        </div>
      </div>
    </div>
  );
}

/** Scales its content down (never up) to fit the width, so a large logo
 *  and big text can be previewed inside a narrow side panel. */
function FitScale({ children }: { children: React.ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ k: number; h: number | null }>({ k: 1, h: null });
  useLayoutEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (!o || !i) return;
    const fit = () => {
      const w = i.scrollWidth;
      const k = w > o.clientWidth && w > 0 ? o.clientWidth / w : 1;
      const h = Math.ceil(i.offsetHeight * k);
      setBox((b) => (Math.abs(b.k - k) < 0.001 && b.h === h ? b : { k, h }));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(o);
    ro.observe(i);
    return () => ro.disconnect();
  }, []);
  return (
    <div
      ref={outer}
      style={{ height: box.h ?? undefined, minHeight: 32 }}
      className="flex justify-center items-center"
    >
      <div
        ref={inner}
        style={{
          transform: box.k < 1 ? `scale(${box.k})` : undefined,
          transformOrigin: "center center",
          flex: "none",
          width: "max-content",
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** Dropdown that shows every font in its own face. */
function FontPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const current = getHeaderFont(value);

  // The list shows each font in its own face, so all of them load once it opens.
  useEffect(() => {
    ensureHeaderFont(value);
    if (open) for (const f of HEADER_FONTS) ensureHeaderFont(f.id);
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const groups = ["Classic", "Modern", "Script"] as const;
  return (
    <div ref={wrap} className="relative flex-1 min-w-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="w-full h-8 flex items-center justify-between gap-2 bg-panelSoft border border-border hover:border-neutral-500 rounded-md px-2.5 text-[13px] text-neutral-100"
      >
        <span className="truncate" style={{ fontFamily: headerFontStack(current) }}>
          {current.label}
        </span>
        <span className="text-neutral-500 text-[10px]">▾</span>
      </button>
      {open && (
        <div
          role="listbox"
          className="absolute z-50 left-0 right-0 mt-1 max-h-72 overflow-y-auto rounded-md border border-border bg-panel shadow-xl py-1"
        >
          {groups.map((g) => (
            <div key={g}>
              <div className="px-2.5 pt-1.5 pb-1 text-[9.5px] uppercase tracking-wider text-neutral-500">
                {g === "Classic" ? "Classic serif" : g === "Modern" ? "Clean sans-serif" : "Script & calligraphy"}
              </div>
              {HEADER_FONTS.filter((f) => f.group === g).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="option"
                  aria-selected={f.id === value}
                  onClick={() => {
                    onChange(f.id);
                    setOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 text-[15px] leading-tight truncate hover:bg-panelHover ${
                    f.id === value ? "text-accent" : "text-neutral-100"
                  }`}
                  style={{ fontFamily: headerFontStack(f) }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
