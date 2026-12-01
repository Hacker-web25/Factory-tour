/**
 * POST /api/admin/marketing/link2qr — copy LINK-2-QR's scans in now (platform owner only).
 *
 * The campaign pages call this in the background once they have drawn (with
 * ?quiet=1), so they open at once instead of waiting for LINK-2-QR. Without
 * the flag it is the button for when LINK-2-QR's server was asleep: it waits
 * long enough for it to wake up (up to ~50 s on its free hosting).
 */

import { fail, json } from "@/lib/server/billingGuard";
import { ownerGuard } from "@/lib/server/ownerGuard";
import { syncLink2Qr } from "@/lib/server/link2qrSync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const g = await ownerGuard(req);
  if ("error" in g) return g.error;
  // `?quiet=1` is the page asking in the background after it has drawn: it
  // respects the short reuse window, so opening five campaigns in a minute does
  // not wake LINK-2-QR five times. Without it, this is the "Sync scans now"
  // button: it always asks, and waits as long as a sleeping server needs.
  const quiet = new URL(req.url).searchParams.get("quiet") === "1";
  const result = await syncLink2Qr(g.sb, quiet ? { budgetMs: 15_000 } : { budgetMs: 50_000, force: true });
  if (!result.ok) return fail(502, "link2qr_unreachable", result.error ?? "LINK-2-QR did not answer.");
  return json({ ok: true, link2qr: result });
}
