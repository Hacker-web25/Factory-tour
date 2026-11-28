"use client";

/**
 * The company's mark in the viewer's header strip: the logo with an optional
 * line of styled text to its right (a name, a slogan, a quote).
 *
 * The same component draws the strip in the viewer and the live preview in
 * the editor, so what the owner sees while styling is what visitors get.
 *
 * Sizing: the logo height comes straight from the owner's slider (no ceiling
 * tied to the bar: the bar grows to fit, see TourPlayer). Only on short or
 * narrow screens is it held to 18% of the window height / 12% of its width so
 * the strip can never swallow the picture. In `preview` mode the viewport
 * limits are skipped.
 */

import { useEffect } from "react";
import {
  type CompanyText,
  ensureHeaderFont,
  getHeaderFont,
  hasCompanyText,
  headerFontStack,
  logoHeightPx,
  textHalo,
} from "@/lib/headerFonts";

export default function CompanyBrand({
  logoUrl,
  logoPct,
  text,
  preview = false,
}: {
  logoUrl: string | null;
  logoPct: number | null | undefined;
  text: CompanyText | null | undefined;
  /** Editor preview: ignore viewport-relative limits. */
  preview?: boolean;
}) {
  const showText = hasCompanyText(text);
  const fontId = text?.font;
  useEffect(() => {
    if (showText && fontId) ensureHeaderFont(fontId);
  }, [showText, fontId]);

  if (!logoUrl && !showText) return null;

  const logoH = logoHeightPx(logoPct);
  // The gap grows a little with the logo so a big mark does not crowd its text.
  const gap = Math.max(8, Math.min(22, Math.round(logoH * 0.3)));

  return (
    <div
      // Side by side when there is room; on a narrow phone the text drops
      // below the logo instead of being squeezed to a word or two.
      className="flex flex-wrap items-center justify-center min-w-0 max-w-full"
      style={{ columnGap: gap, rowGap: 4 }}
      data-company-brand
    >
      {logoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          // Company logos live in the "tours" bucket; the caller resolves the URL.
          src={logoUrl}
          alt="Company logo"
          draggable={false}
          style={{
            height: preview ? logoH : `min(${logoH}px, 18vh, 12vw)`,
            width: "auto",
            maxWidth: preview ? undefined : "40vw",
            minWidth: 0,
            flex: "0 1 auto",
            objectFit: "contain",
            display: "block",
            filter: "drop-shadow(0 1px 3px rgba(255,255,255,0.6))",
            transition: "height 240ms cubic-bezier(0.16, 1, 0.3, 1)",
          }}
        />
      )}
      {showText && text && (
        <span
          data-company-text
          style={{
            fontFamily: headerFontStack(getHeaderFont(text.font)),
            fontWeight: text.bold ? 700 : 400,
            fontStyle: text.italic ? "italic" : "normal",
            // On a phone the size scales down with the screen width.
            fontSize: preview ? text.size : `min(${text.size}px, 4.4vw)`,
            lineHeight: 1.15,
            color: text.color,
            textShadow: textHalo(text.color),
            minWidth: 0,
            flex: "0 1 auto",
            maxWidth: "100%",
            overflowWrap: "anywhere",
            textWrap: "balance",
            textAlign: logoUrl ? "left" : "center",
            // Two lines is plenty for a name or a slogan; more is clipped.
            display: "-webkit-box",
            WebkitBoxOrient: "vertical",
            WebkitLineClamp: 2,
            overflow: "hidden",
            // Room for descenders in script fonts under the line clamp.
            paddingBottom: "0.08em",
          }}
        >
          {text.text}
        </span>
      )}
    </div>
  );
}
