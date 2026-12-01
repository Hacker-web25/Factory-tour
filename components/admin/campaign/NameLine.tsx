/**
 * NameLine — the personal line on the pamphlet ("Dear Aryan Kapoor Ji,"), as
 * two pieces that sit beside the QR square in the placement editor:
 *
 *   NameLineLayer  drawn over the pamphlet picture, with a box to drag it by.
 *                  It draws with the SAME function the export uses
 *                  (drawLine in lib/client/printKit.ts), at the picture's full
 *                  size and then scaled to the screen, so what is seen here is
 *                  what is printed.
 *   NameLinePanel  the controls: words, font, bold, italic, size, colour,
 *                  alignment, and which person to preview.
 *
 * The style is stored as fractions of the picture (lib/pamphletText.ts), so the
 * line sits in the same place and at the same relative size on every print.
 */

"use client";

import { useEffect, useRef, useState } from "react";
import { drawLine, measureLine } from "@/lib/client/printKit";
import { loadPamphletFont } from "@/lib/client/pamphletFonts";
import {
  FONTS,
  MAX_TEXT_SIZE,
  MIN_TEXT_SIZE,
  TEXT_SWATCHES,
  clampText,
  fillTemplate,
  fontOf,
  keepOnPage,
  normalizeColor,
  ptOnPaper,
  realign,
  sizeFromPt,
  type Align,
  type TextStyle,
} from "@/lib/pamphletText";

export type Who = { name: string; company?: string | null };

/** Where the line is on the picture, as fractions of the picture, and how much it was shrunk to fit. */
export type LineBox = { left: number; top: number; width: number; height: number; fit: number };

const LAYER_MAX_PX = 1400;

/* ── the line on the picture ─────────────────────────────────────────────── */

export function NameLineLayer({
  width,
  height,
  style,
  value,
  stage,
  onStyle,
  onBox,
}: {
  width: number;
  height: number;
  style: TextStyle;
  value: string;
  stage: React.RefObject<HTMLDivElement | null>;
  onStyle: (t: TextStyle) => void;
  onBox: (b: LineBox | null) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState<LineBox | null>(null);
  const boxRef = useRef<LineBox | null>(null);
  const drag = useRef<null | { kind: "move" | "size"; px: number; py: number; start: TextStyle; box: LineBox }>(null);
  const onBoxRef = useRef(onBox);
  onBoxRef.current = onBox;
  const k = Math.min(1, LAYER_MAX_PX / width);

  useEffect(() => {
    let live = true;
    void (async () => {
      await loadPamphletFont(style.font, style.bold, style.italic);
      const c = canvas.current;
      if (!live || !c) return;
      c.width = Math.max(1, Math.round(width * k));
      c.height = Math.max(1, Math.round(height * k));
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      if (!value) {
        setBox(null);
        boxRef.current = null;
        onBoxRef.current(null);
        return;
      }
      const m = drawLine(ctx, style, value, width, height);
      const b: LineBox = {
        left: m.left / width,
        top: m.top / height,
        width: m.width / width,
        height: (m.ascent + m.descent) / height,
        fit: m.fit,
      };
      boxRef.current = b;
      setBox(b);
      onBoxRef.current(b);
    })();
    return () => {
      live = false;
    };
  }, [style, value, width, height, k]);

  const apply = (t: TextStyle, b: LineBox) => onStyle(keepOnPage(clampText(t, width, height), b.width, b.height));

  const down = (kind: "move" | "size") => (e: React.PointerEvent) => {
    if (!boxRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { kind, px: e.clientX, py: e.clientY, start: style, box: boxRef.current };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    const rect = stage.current?.getBoundingClientRect();
    if (!d || !rect || !rect.width) return;
    const dx = (e.clientX - d.px) / rect.width;
    const dy = (e.clientY - d.py) / rect.height;
    if (d.kind === "move") {
      apply({ ...d.start, x: d.start.x + dx, y: d.start.y + dy }, d.box);
    } else {
      // The handle sits on the end that grows: dragging it outwards by dx makes the line dx wider
      // (twice that for a centred line, which grows both ways).
      const grow = d.start.align === "center" ? dx * 2 : d.start.align === "left" ? dx : -dx;
      const f = Math.max(0.2, (d.box.width + grow) / Math.max(0.01, d.box.width));
      const next = clampText({ ...d.start, size: d.start.size * f }, width, height);
      onStyle(keepOnPage(next, d.box.width * (next.size / d.start.size), d.box.height * (next.size / d.start.size)));
    }
  };
  const up = () => {
    drag.current = null;
  };
  const key = (e: React.KeyboardEvent) => {
    const b = boxRef.current;
    if (!b) return;
    const step = e.shiftKey ? 0.02 : 0.005;
    const k2 = e.key;
    if (k2 === "ArrowLeft") apply({ ...style, x: style.x - step }, b);
    else if (k2 === "ArrowRight") apply({ ...style, x: style.x + step }, b);
    else if (k2 === "ArrowUp") apply({ ...style, y: style.y - step }, b);
    else if (k2 === "ArrowDown") apply({ ...style, y: style.y + step }, b);
    else if (k2 === "+" || k2 === "=") onStyle(clampText({ ...style, size: style.size * 1.06 }, width, height));
    else if (k2 === "-") onStyle(clampText({ ...style, size: style.size / 1.06 }, width, height));
    else return;
    e.preventDefault();
  };

  return (
    <>
      <canvas
        ref={canvas}
        aria-hidden
        data-testid="name-canvas"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />
      {box && (
        <div
          role="group"
          tabIndex={0}
          aria-label="Name line position. Drag it, or use the arrow keys; plus and minus change its size."
          onPointerDown={down("move")}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onKeyDown={key}
          data-testid="name-box"
          className="absolute cursor-move rounded-[3px] outline outline-2 outline-dashed outline-vpv-cyan hover:bg-vpv-cyan/10 focus-visible:bg-vpv-cyan/10 focus-visible:outline-4"
          style={{
            left: `${box.left * 100}%`,
            top: `${box.top * 100}%`,
            width: `${box.width * 100}%`,
            height: `${box.height * 100}%`,
          }}
        >
          <span
            onPointerDown={down("size")}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            aria-hidden
            data-testid="name-handle"
            className={`absolute -bottom-2 h-4 w-4 cursor-ew-resize rounded-full border-2 border-white bg-vpv-cyan shadow ${
              style.align === "right" ? "-left-2" : "-right-2"
            }`}
          />
        </div>
      )}
    </>
  );
}

/* ── how many names did not fit ──────────────────────────────────────────── */

export type Shrunk = { count: number; total: number; worst: string; worstIndex: number; longestIndex: number } | null;

/**
 * Measure everyone's line with the chosen font and size, to find the names too
 * long for the page (they are shrunk to fit) and the longest one.
 */
export function useShrunk(on: boolean, style: TextStyle, people: Who[], width: number, height: number): Shrunk {
  const [res, setRes] = useState<Shrunk>(null);
  useEffect(() => {
    if (!on || !people.length) {
      setRes(null);
      return;
    }
    let live = true;
    // Wait a moment, so dragging does not re-measure a long list on every frame.
    const timer = setTimeout(() => void (async () => {
      await loadPamphletFont(style.font, style.bold, style.italic);
      if (!live) return;
      const ctx = document.createElement("canvas").getContext("2d");
      if (!ctx) return;
      let count = 0;
      let worst = 1;
      let worstIndex = 0;
      let widest = -1;
      let longestIndex = 0;
      for (let i = 0; i < people.length; i++) {
        const text = fillTemplate(style.template, people[i]!);
        const m = measureLine(ctx, style, text, width);
        const full = m.width / m.fit;
        if (full > widest) {
          widest = full;
          longestIndex = i;
        }
        if (m.fit < 1) {
          count++;
          if (m.fit < worst) {
            worst = m.fit;
            worstIndex = i;
          }
        }
      }
      if (live) setRes({ count, total: people.length, worst: people[worstIndex]?.name ?? "", worstIndex, longestIndex });
    })(), 120);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [on, style, people, width, height]);
  return res;
}

/* ── controls ───────────────────────────────────────────────────────────── */

const btn = (on: boolean) =>
  `rounded-lg border px-2.5 py-1 text-[12.5px] font-semibold transition-colors ${
    on ? "border-vpv-blue bg-vpv-tint text-vpv-blue" : "border-vpv-line text-slate-700 hover:bg-vpv-canvas"
  }`;

export function NameLinePanel({
  on,
  onOn,
  style,
  onStyle,
  printWidth,
  box,
  people,
  who,
  onWho,
  shrunk,
  width,
  height,
}: {
  on: boolean;
  onOn: (v: boolean) => void;
  style: TextStyle;
  onStyle: (t: TextStyle) => void;
  printWidth: number;
  box: LineBox | null;
  people: Who[];
  who: number;
  onWho: (i: number) => void;
  shrunk: Shrunk;
  width: number;
  height: number;
}) {
  const pt = ptOnPaper(style.size, printWidth);
  const ptMin = Math.ceil(ptOnPaper(MIN_TEXT_SIZE, printWidth));
  const ptMax = Math.floor(ptOnPaper(MAX_TEXT_SIZE, printWidth));
  const [hex, setHex] = useState(style.color);
  useEffect(() => setHex(style.color), [style.color]);
  const f = fontOf(style.font);
  const hasTwin = !!f.twin;
  const set = (p: Partial<TextStyle>) => onStyle(clampText({ ...style, ...p }, width, height));
  const total = people.length;
  const shown = people[Math.min(who, Math.max(0, total - 1))];

  const setAlign = (a: Align) => {
    if (a === style.align) return;
    onStyle(box ? realign(style, a, box.left, box.width) : { ...style, align: a });
  };

  return (
    <div className="rounded-xl border border-vpv-line bg-white p-3.5" data-testid="name-panel">
      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span>
          <span className="block text-[13.5px] font-semibold text-vpv-ink">Add each person&rsquo;s name</span>
          <span className="block text-[12px] text-vpv-muted">
            e.g. &ldquo;Dear Aryan Kapoor Ji,&rdquo; &mdash; filled in on every pamphlet
          </span>
        </span>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => onOn(e.target.checked)}
          data-testid="name-on"
          className="h-5 w-5 flex-none accent-vpv-blue"
          aria-label="Add each person's name to their pamphlet"
        />
      </label>

      {on && (
        <div className="mt-3 space-y-3.5 border-t border-vpv-line pt-3.5">
          <div>
            <label className="block text-[13px] font-medium text-vpv-ink" htmlFor="name-template">
              Words
            </label>
            <div className="mt-1.5 flex gap-1.5">
              <input
                id="name-template"
                type="text"
                value={style.template}
                maxLength={120}
                onChange={(e) => onStyle({ ...style, template: e.target.value })}
                data-testid="name-template"
                className="min-w-0 flex-1 rounded-lg border border-vpv-line px-2.5 py-1.5 text-[13.5px] outline-none focus:border-vpv-blue"
              />
              <button
                type="button"
                onClick={() => onStyle({ ...style, template: `${style.template}${style.template && !/\s$/.test(style.template) ? " " : ""}{name}` })}
                className="flex-none rounded-lg border border-vpv-line px-2.5 py-1.5 font-mono text-[12px] font-semibold text-vpv-blue hover:bg-vpv-canvas"
                title="Put each person's full name here"
              >
                {"{name}"}
              </button>
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-vpv-muted">
              <span className="font-mono text-vpv-ink">{"{name}"}</span> becomes each person&rsquo;s full name, exactly as it is
              in your list. {style.template.includes("{") ? "" : "Add {name} or nobody’s name will show."}
            </p>
          </div>

          <div>
            <p className="text-[13px] font-medium text-vpv-ink">Font</p>
            <div className="mt-1.5 flex gap-1.5">
              <select
                value={style.font}
                onChange={(e) => set({ font: e.target.value as TextStyle["font"] })}
                data-testid="name-font"
                aria-label="Font"
                className="min-w-0 flex-1 rounded-lg border border-vpv-line bg-white px-2 py-1.5 text-[13.5px] outline-none focus:border-vpv-blue"
              >
                {FONTS.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-pressed={style.bold}
                aria-label="Bold"
                onClick={() => set({ bold: !style.bold })}
                data-testid="name-bold"
                className={`${btn(style.bold)} w-9 font-bold`}
              >
                B
              </button>
              <button
                type="button"
                aria-pressed={style.italic}
                aria-label="Italic"
                onClick={() => set({ italic: !style.italic })}
                data-testid="name-italic"
                className={`${btn(style.italic)} w-9 italic`}
              >
                I
              </button>
            </div>
            {hasTwin && (
              <p className="mt-1 text-[12px] leading-relaxed text-vpv-muted">
                Uses {f.label} from this computer; if it is not installed, {f.twin} (same letter widths) is used.
              </p>
            )}
          </div>

          <div>
            <label className="flex items-baseline justify-between text-[13px] font-medium text-vpv-ink" htmlFor="name-size">
              Size
              <span className="font-normal tabular-nums text-vpv-muted">
                <input
                  type="number"
                  min={ptMin}
                  max={ptMax}
                  step={1}
                  value={Math.round(pt)}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v > 0) set({ size: sizeFromPt(v, printWidth) });
                  }}
                  data-testid="name-size-pt"
                  aria-label="Name size in points"
                  className="w-14 rounded-md border border-vpv-line px-1.5 py-0.5 text-right text-[13px]"
                />{" "}
                pt on paper
              </span>
            </label>
            <input
              id="name-size"
              type="range"
              min={ptMin}
              max={ptMax}
              step={1}
              value={Math.min(ptMax, Math.max(ptMin, Math.round(pt)))}
              onChange={(e) => set({ size: sizeFromPt(Number(e.target.value), printWidth) })}
              data-testid="name-size"
              className="mt-1.5 w-full accent-vpv-blue"
              aria-label="Name size"
            />
          </div>

          <div>
            <p className="text-[13px] font-medium text-vpv-ink">Colour</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {TEXT_SWATCHES.map((s) => (
                <button
                  key={s.hex}
                  type="button"
                  title={s.label}
                  aria-label={s.label}
                  aria-pressed={style.color.toLowerCase() === s.hex.toLowerCase()}
                  onClick={() => set({ color: s.hex })}
                  className={`h-6 w-6 rounded-full border ${
                    style.color.toLowerCase() === s.hex.toLowerCase() ? "ring-2 ring-vpv-blue ring-offset-1" : ""
                  } ${s.hex === "#FFFFFF" ? "border-slate-300" : "border-white/0"}`}
                  style={{ background: s.hex }}
                />
              ))}
              <input
                type="color"
                value={normalizeColor(style.color) ?? "#000000"}
                onChange={(e) => set({ color: e.target.value })}
                aria-label="Pick any colour"
                data-testid="name-color"
                className="h-7 w-9 cursor-pointer rounded border border-vpv-line bg-white p-0.5"
              />
              <input
                type="text"
                value={hex}
                maxLength={7}
                onChange={(e) => {
                  setHex(e.target.value);
                  const c = normalizeColor(e.target.value);
                  if (c) set({ color: c });
                }}
                onBlur={() => setHex(style.color)}
                data-testid="name-color-hex"
                aria-label="Colour as a hex code"
                className="w-[78px] rounded-lg border border-vpv-line px-2 py-1 font-mono text-[12.5px] uppercase"
              />
            </div>
          </div>

          <div>
            <p className="text-[13px] font-medium text-vpv-ink">Position</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {(
                [
                  ["left", "Left"],
                  ["center", "Centre"],
                  ["right", "Right"],
                ] as const
              ).map(([a, l]) => (
                <button
                  key={a}
                  type="button"
                  aria-pressed={style.align === a}
                  onClick={() => setAlign(a)}
                  data-testid={`name-align-${a}`}
                  className={btn(style.align === a)}
                >
                  {l}
                </button>
              ))}
              <button
                type="button"
                onClick={() => onStyle({ ...style, align: "center", x: 0.5 })}
                data-testid="name-center-page"
                className={btn(false)}
              >
                Centre on page
              </button>
            </div>
            <p className="mt-1 text-[12px] text-vpv-muted">
              Drag the dashed box on the picture. Left, centre or right is the edge the line stays fixed to when names are longer or shorter.
            </p>
          </div>

          {total > 0 && shown && (
            <div>
              <p className="text-[13px] font-medium text-vpv-ink">Preview with</p>
              <div className="mt-1.5 flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous person"
                  disabled={total < 2}
                  onClick={() => onWho((who - 1 + total) % total)}
                  className={`${btn(false)} w-8 disabled:opacity-40`}
                >
                  ‹
                </button>
                <span className="min-w-0 flex-1 truncate text-center text-[13px] text-vpv-ink" data-testid="name-who">
                  {shown.name}
                </span>
                <button
                  type="button"
                  aria-label="Next person"
                  disabled={total < 2}
                  onClick={() => onWho((who + 1) % total)}
                  data-testid="name-next"
                  className={`${btn(false)} w-8 disabled:opacity-40`}
                >
                  ›
                </button>
              </div>
              <div className="mt-1 flex items-center justify-between text-[12px] text-vpv-muted">
                <span className="tabular-nums">
                  {Math.min(who, total - 1) + 1} of {total}
                </span>
                {shrunk && total > 1 && (
                  <button
                    type="button"
                    onClick={() => onWho(shrunk.longestIndex)}
                    data-testid="name-longest"
                    className="font-medium text-vpv-blue underline underline-offset-2"
                  >
                    Show the longest name
                  </button>
                )}
              </div>
            </div>
          )}

          {shrunk && shrunk.count > 0 && (
            <p role="alert" data-testid="name-shrunk" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12.5px] leading-relaxed text-amber-900">
              {shrunk.count} of {shrunk.total} name{shrunk.count === 1 ? " is" : "s are"} too long for this size and position, so
              {shrunk.count === 1 ? " it prints" : " they print"} a little smaller to stay on the page (the worst: {shrunk.worst}). Make
              the text smaller, or move it left, to keep every name the same size.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
