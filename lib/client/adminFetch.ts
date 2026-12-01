/**
 * lib/client/adminFetch.ts — what makes the admin pages open at once.
 *
 * Three things, all in the browser:
 *
 *   1. SHOW WHAT WE ALREADY KNOW. The last answer for an address is kept, so
 *      opening a page you have seen (or one you hovered over a moment ago)
 *      draws immediately, and the fresh answer replaces it when it arrives.
 *      Nobody waits at a "Loading…" for data they were looking at a minute ago.
 *
 *   2. ONE REQUEST, NOT TWO. Asking for the same address twice at once (a
 *      hover and then the click) shares one request.
 *
 *   3. NEVER AN OLD ANSWER FOR A DIFFERENT PERSON. The cache lives in memory
 *      and is emptied when the tab closes or the user signs out; nothing is
 *      written to disk.
 *
 * The server still decides who may see what. This only changes when we ask.
 */

"use client";

import { supabase } from "@/lib/supabase";

export type AdminResult<T> = { ok: boolean; status: number; body: T };

type Entry = { at: number; status: number; body: unknown };

const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<AdminResult<unknown>>>();

/** An answer this fresh needs no new request when a page is only being prefetched. */
const FRESH_MS = 15_000;
/** Keep the cache from growing for ever in a long session. */
const MAX_ENTRIES = 60;

export async function adminToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? "";
}

/** The last good answer for `url`, if any: draw this first, then replace it. */
export function peek<T>(url: string): T | undefined {
  const hit = cache.get(url);
  return hit && hit.status >= 200 && hit.status < 300 ? (hit.body as T) : undefined;
}

/** Forget one address (after a write that changes it), or everything. */
export function forget(prefix?: string): void {
  if (!prefix) {
    cache.clear();
    return;
  }
  for (const k of [...cache.keys()]) if (k.startsWith(prefix)) cache.delete(k);
}

function remember(url: string, status: number, body: unknown) {
  if (status < 200 || status >= 300) return;
  cache.set(url, { at: Date.now(), status, body });
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** GET an admin address with the signed-in user's token. */
export function adminGet<T>(url: string, opts: { maxAgeMs?: number } = {}): Promise<AdminResult<T>> {
  const hit = cache.get(url);
  if (opts.maxAgeMs && hit && Date.now() - hit.at < opts.maxAgeMs) {
    return Promise.resolve({ ok: true, status: hit.status, body: hit.body as T });
  }
  const running = inflight.get(url);
  if (running) return running as Promise<AdminResult<T>>;

  const p = (async (): Promise<AdminResult<unknown>> => {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${await adminToken()}` } });
      const body = (await res.json().catch(() => ({}))) as unknown;
      remember(url, res.status, body);
      return { ok: res.ok, status: res.status, body };
    } catch {
      return { ok: false, status: 0, body: {} };
    } finally {
      inflight.delete(url);
    }
  })();
  inflight.set(url, p);
  return p as Promise<AdminResult<T>>;
}

/** Start loading `url` now, so it is ready by the time the page asks (hover, focus, touch). */
export function prefetch(url: string): void {
  void adminGet(url, { maxAgeMs: FRESH_MS });
}

// Signing out must not leave one person's numbers in memory for the next.
if (typeof window !== "undefined") {
  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") cache.clear();
  });
}
