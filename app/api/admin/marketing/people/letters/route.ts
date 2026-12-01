/**
 * GET /api/admin/marketing/people/letters?folder=<slug> — the people of one
 * campaign, as the rows the print files are made from. Platform owner only.
 *
 * The campaign page builds its zip (QR codes, and the pamphlets with a QR on
 * each) in the browser, so it asks for the list here and does the rest itself.
 * Read fresh from the database each time: whatever is live is what is printed.
 */

import { clean, fail, json } from "@/lib/server/billingGuard";
import { ownerGuard } from "@/lib/server/ownerGuard";
import { loadLetterRows } from "@/lib/server/hiLettersLoad";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const g = await ownerGuard(req);
  if ("error" in g) return g.error;

  const folderSlug = clean(new URL(req.url).searchParams.get("folder"), 60);
  if (!folderSlug) return fail(400, "bad_request", "Say which campaign.");

  const loaded = await loadLetterRows(g.sb, { folderSlug });
  if (!loaded.ok) return fail(loaded.status, loaded.error, loaded.message);
  return json({ ok: true, name: loaded.name, rows: loaded.rows });
}
