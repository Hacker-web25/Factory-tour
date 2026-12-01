/**
 * lib/server/hiLettersLoad.ts — the people of one print run, as the rows the
 * print files are made from. SERVER ONLY.
 *
 * Read from the database each time, so a pack or a pamphlet run always matches
 * the codes that are live: a lost zip can be made again and is never stale.
 * Used by the pack download and by the campaign page's own zip builder.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingColumn, MIGRATION_HINT } from "@/lib/server/ownerGuard";
import { MAX_HI_PEOPLE } from "@/lib/hiPeople";
import type { LetterRow } from "@/lib/hiPrint";

type Row = {
  code: string;
  person_name: string | null;
  person_company: string | null;
  print_seq?: number | null;
  created_at: string;
  greeting_name?: string | null;
  recipient_phone?: string | null;
  recipient_email?: string | null;
};

export type LoadedLetters =
  | { ok: true; name: string; rows: LetterRow[] }
  | { ok: false; status: number; error: string; message?: string };

/** `folderSlug` for a print run, or `batch` for the older batches that have none. */
export async function loadLetterRows(
  sb: SupabaseClient,
  by: { folderSlug?: string; batch?: string }
): Promise<LoadedLetters> {
  let name = by.batch ?? "";
  let folderId: string | null = null;
  if (by.folderSlug) {
    const f = await sb.from("campaign_folders").select("id, name").eq("slug", by.folderSlug).maybeSingle();
    if (f.error) {
      if (isMissingColumn(f.error) || /campaign_folders/.test(f.error.message)) {
        return { ok: false, status: 409, error: "migration_needed", message: "Run supabase/campaign_folders.sql in the Supabase SQL editor." };
      }
      return { ok: false, status: 500, error: "read_failed", message: f.error.message };
    }
    if (!f.data) return { ok: false, status: 404, error: "no_folder", message: "No print run by that name." };
    folderId = (f.data as { id: string; name: string }).id;
    name = (f.data as { id: string; name: string }).name;
  }

  // The newer columns are asked for first and dropped if the migration that
  // adds them has not been run, so an older database still gets its pack.
  const LEVELS = [
    "code, person_name, person_company, print_seq, created_at, greeting_name, recipient_phone, recipient_email",
    "code, person_name, person_company, print_seq, created_at, greeting_name",
    "code, person_name, person_company, print_seq, created_at",
    "code, person_name, person_company, created_at",
  ];
  let data: Row[] | null = null;
  let lastError: { code?: string; message?: string } | null = null;
  for (const cols of LEVELS) {
    let q = sb.from("campaign_codes").select(cols).not("person_name", "is", null).limit(MAX_HI_PEOPLE + 1);
    q = folderId ? q.eq("folder_id", folderId) : q.eq("campaign", by.batch ?? "");
    q = cols.includes("print_seq") ? q.order("print_seq", { ascending: true, nullsFirst: false }) : q;
    const r = await q.order("created_at", { ascending: true });
    if (!r.error) {
      data = (r.data ?? []) as unknown as Row[];
      lastError = null;
      break;
    }
    lastError = r.error;
    if (!isMissingColumn(r.error)) return { ok: false, status: 500, error: "read_failed", message: r.error.message };
  }
  if (lastError || !data) return { ok: false, status: 409, error: "migration_needed", message: MIGRATION_HINT };
  if (!data.length) return { ok: false, status: 404, error: "empty", message: "Nobody is in that print run or batch yet." };
  if (data.length > MAX_HI_PEOPLE) {
    return {
      ok: false,
      status: 413,
      error: "too_many",
      message: `That is more than ${MAX_HI_PEOPLE} people; split it into smaller print runs.`,
    };
  }

  const rows: LetterRow[] = data.map((r, i) => ({
    // The stack position: the stored number when there is one, else the order made.
    seq: Number(r.print_seq) > 0 ? Number(r.print_seq) : i + 1,
    name: r.person_name ?? "",
    company: r.person_company,
    code: r.code,
    greeting: r.greeting_name ?? null,
    phone: r.recipient_phone ?? null,
    email: r.recipient_email ?? null,
  }));
  return { ok: true, name, rows };
}
