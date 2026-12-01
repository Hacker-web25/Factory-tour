// Copies pdf.js (the PDF reader the QR maker uses to show an uploaded PDF
// pamphlet) into public/vendor/pdfjs-v1/, so it is served from myvpv.com
// itself.
//
// Why not bundled with the app, and why not a CDN: the QR maker only needs it
// when someone uploads a PDF, so it is loaded on demand instead of making every
// admin page heavier; and the site's Content-Security-Policy allows scripts
// only from our own origin. The copies are build output (git-ignored, like
// the Beautify libraries); this runs after `npm install` and before
// `next build` / `next dev`.
//
// If you upgrade pdfjs-dist, change VERSION_DIR here AND PDFJS_BASE in
// lib/client/pdfDesign.ts, so browsers do not keep serving the old files from
// their cache (they are cached for a year).

import { copyFileSync, cpSync, mkdirSync, existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION_DIR = "pdfjs-v1";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = join(root, "node_modules", "pdfjs-dist");
const out = join(root, "public", "vendor", VERSION_DIR);

const files = [
  // The reader, and the worker it runs in.
  ["build/pdf.min.mjs", "pdf.min.mjs"],
  ["build/pdf.worker.min.mjs", "pdf.worker.min.mjs"],
];
// Folders pdf.js fetches only when a PDF needs them: the 14 standard fonts a
// PDF may use without embedding them, and decoders for rarer picture formats.
const folders = ["standard_fonts", "wasm"];

if (!existsSync(pkg)) {
  console.error("[pdfjs-vendor] missing node_modules/pdfjs-dist - run npm install");
  process.exit(1);
}
mkdirSync(out, { recursive: true });
let missing = 0;
for (const [from, to] of files) {
  const src = join(pkg, from);
  if (!existsSync(src)) {
    console.error(`[pdfjs-vendor] missing ${from}`);
    missing++;
    continue;
  }
  copyFileSync(src, join(out, to));
  console.log(`[pdfjs-vendor] ${to} (${(statSync(src).size / 1e6).toFixed(1)} MB)`);
}
for (const f of folders) {
  const src = join(pkg, f);
  if (!existsSync(src)) {
    console.error(`[pdfjs-vendor] missing ${f}/`);
    missing++;
    continue;
  }
  cpSync(src, join(out, f), { recursive: true });
  console.log(`[pdfjs-vendor] ${f}/`);
}
if (missing) process.exit(1);
