"use client";

/**
 * Where do the codes land? Homepage, Calculator or Case study.
 *
 * All three are the homepage (lib/landing.ts): the second and third just open
 * its scroll story on that part. A fourth choice, "A different page", keeps
 * the old free-text path for the odd campaign that points at /plans or similar.
 */

import { useState } from "react";
import { LANDINGS, landingIdOf } from "@/lib/landing";

const ICONS: Record<string, string> = {
  // 16px outline icons, one path each
  home: "M3 9.5 10 3l7 6.5V17a1 1 0 0 1-1 1h-3.5v-5h-5v5H4a1 1 0 0 1-1-1V9.5Z",
  calculator:
    "M5 2.5h10a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1Zm1.5 3.5h7M7 10h.01M10 10h.01M13 10h.01M7 13.5h.01M10 13.5h.01M13 13.5h.01",
  "case-study": "M4 4.5h12v8H4v-8Zm4.5 1.8 3.5 2.2-3.5 2.2V6.3ZM7 16h6M10 12.5V16",
};

export function LandingPicker({
  value,
  onChange,
  idPrefix = "landing",
}: {
  value: string;
  onChange: (path: string) => void;
  idPrefix?: string;
}) {
  const current = landingIdOf(value);
  // Once somebody has chosen "A different page", keep the box open even while
  // the path they type happens to look like one of the three.
  const [custom, setCustom] = useState(current === "other");
  const showCustom = custom || current === "other";

  return (
    <div data-testid="landing-picker">
      <div role="radiogroup" aria-label="Where the codes land" className="grid gap-2.5 sm:grid-cols-3">
        {LANDINGS.map((l) => {
          const on = !showCustom && current === l.id;
          return (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={on}
              id={`${idPrefix}-${l.id}`}
              data-testid={`landing-${l.id}`}
              onClick={() => {
                setCustom(false);
                onChange(l.path);
              }}
              className={`group flex flex-col items-start gap-1.5 rounded-xl border px-3.5 py-3 text-left outline-none transition focus-visible:ring-2 focus-visible:ring-vpv-blue/50 ${
                on
                  ? "border-vpv-blue bg-vpv-tint shadow-[0_8px_20px_-14px_rgba(11,61,145,.55)]"
                  : "border-vpv-line bg-white hover:border-vpv-blue/50"
              }`}
            >
              <span className="flex w-full items-center gap-2">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className={on ? "text-vpv-blue" : "text-vpv-muted"}
                >
                  <path d={ICONS[l.id]} />
                </svg>
                <span className="text-[13.5px] font-semibold text-vpv-ink">{l.title}</span>
                <span
                  aria-hidden="true"
                  className={`ml-auto flex h-4 w-4 items-center justify-center rounded-full border ${
                    on ? "border-vpv-blue bg-vpv-blue" : "border-vpv-line bg-white"
                  }`}
                >
                  {on && (
                    <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m2.5 6.2 2.3 2.3 4.7-5" />
                    </svg>
                  )}
                </span>
              </span>
              <span className="text-[12px] leading-snug text-vpv-muted">{l.note}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-2.5">
        {!showCustom ? (
          <button
            type="button"
            onClick={() => setCustom(true)}
            className="text-[12.5px] font-medium text-vpv-muted underline decoration-vpv-line underline-offset-2 hover:text-vpv-blue"
            data-testid="landing-other"
          >
            Or send them to a different page
          </button>
        ) : (
          <label className="block">
            <span className="text-[12.5px] font-medium text-vpv-muted">A different page on myvpv.com</span>
            <input
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder="/plans"
              data-testid="landing-custom"
              className="mt-1 w-full rounded-lg border border-vpv-line px-3 py-2 text-[14px]"
            />
          </label>
        )}
      </div>
    </div>
  );
}
