/**
 * GET /api/admin/marketing/people/pack — the files to print for a batch of
 * personal letters, as one ZIP. Platform owner only.
 *
 *   GET ?folder=<print run slug>   everyone filed under that print run
 *   GET ?batch=<batch name>        everyone in a batch that has no print run
 *
 * Built from what is in the database, so the pack can be downloaded again
 * whenever it is needed (a reprint, a lost file) and always matches the codes
 * that are live. Contents: links.csv, letters.pdf, png/ and svg/ (see
 * lib/server/hiLetters.ts).
 */

import { clean, fail } from "@/lib/server/billingGuard";
import { ownerGuard } from "@/lib/server/ownerGuard";
import { lettersPack } from "@/lib/server/hiLetters";
import { loadLetterRows } from "@/lib/server/hiLettersLoad";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Drawing two thousand pages and QR images takes a few seconds.
export const maxDuration = 60;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "letters";

export async function GET(req: Request) {
  const g = await ownerGuard(req);
  if ("error" in g) return g.error;
  const { sb } = g;

  const url = new URL(req.url);
  const folderSlug = clean(url.searchParams.get("folder"), 60);
  const batch = clean(url.searchParams.get("batch"), 120);
  if (!folderSlug && !batch) return fail(400, "bad_request", "Say which print run or batch to pack.");

  const loaded = await loadLetterRows(sb, folderSlug ? { folderSlug } : { batch });
  if (!loaded.ok) return fail(loaded.status, loaded.error, loaded.message);

  const zip = await lettersPack(loaded.rows);
  return new Response(zip as unknown as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${slug(loaded.name)}-letters.zip"`,
      "Cache-Control": "no-store",
      "Content-Length": String(zip.byteLength),
    },
  });
}
