/**
 * lib/hiPeople.ts — turn a pasted list into the people who get a personal letter.
 *
 * The owner pastes straight from a spreadsheet (tab-separated) or types
 * lines by hand (commas). Two shapes are understood:
 *
 *   1. With a header row, the columns can come in any order:
 *
 *        Name         Company        Phone         Email   Greeting name
 *        Aryan Kapoor Kapoor Pumps   98xxxxxx12            Aryan
 *
 *   2. Without one, a line is  name, company  (an e-mail address or a phone
 *      number anywhere after the name is kept as the contact). A greeting is
 *      only read from a "Greeting name" column, never guessed from a line.
 *
 * "Greeting name" is optional everywhere. Left empty, the welcome uses the
 * first name (see greetingName in lib/hiLinks.ts); filled, it wins. That is
 * how "Rajesh Kumar Sharma" can be greeted as "Rajesh" and "Er. K. Mehta"
 * as "Mehta" without anyone editing a link.
 *
 * Pure and dependency-free, so it is tested without a database.
 */

export const MAX_HI_PEOPLE = 2000;

export type HiPerson = {
  name: string;
  company: string | null;
  /** What the owner typed to be said in the welcome; null = use the first name. */
  greeting: string | null;
  phone: string | null;
  email: string | null;
};

const HEADER_WORDS: Record<string, keyof HiPerson> = {
  name: "name",
  "full name": "name",
  fullname: "name",
  person: "name",
  buyer: "name",
  company: "company",
  firm: "company",
  business: "company",
  organisation: "company",
  organization: "company",
  greeting: "greeting",
  "greeting name": "greeting",
  greetingname: "greeting",
  "call me": "greeting",
  phone: "phone",
  mobile: "phone",
  whatsapp: "phone",
  contact: "phone",
  "phone number": "phone",
  email: "email",
  "e-mail": "email",
  "email address": "email",
};

const EMAIL = /^[^\s@,;|]+@[^\s@,;|]+\.[^\s@,;|]+$/;
const PHONE = /^\+?[\d][\d\s().-]{6,18}\d$/;

/** Split one line into cells. A tab wins (a spreadsheet paste); else , | or ; */
function cells(line: string): string[] {
  const sep = line.includes("\t") ? /\t/ : /[,|;]/;
  return line
    .split(sep)
    .map((c) => c.trim().replace(/^"(.*)"$/, "$1").replace(/""/g, '"').trim());
}

const clip = (s: string | undefined, n: number): string | null => {
  const v = (s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  return v || null;
};

/** Keep digits and a leading +, so "+91 98765-43210" and "098765 43210" both dial. */
function cleanPhone(s: string): string | null {
  const t = s.trim();
  if (!PHONE.test(t)) return null;
  const digits = t.replace(/[^\d]/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return (t.startsWith("+") ? "+" : "") + digits;
}

const cleanEmail = (s: string): string | null => {
  const t = s.trim().toLowerCase();
  return EMAIL.test(t) && t.length <= 120 ? t : null;
};

/** What `parseHiRows` found, and what it had to leave out. */
export type HiParse = {
  people: HiPerson[];
  /** People beyond `max`, left out. */
  overflow: number;
  /** True when the first row named its columns. */
  header: boolean;
  /** Rows that had no name in them (blank lines are not counted). */
  skipped: number;
};

/**
 * The same reading for rows that are already split into cells: a spreadsheet
 * (.xlsx) or a CSV that has been parsed properly, quotes and all. A pasted
 * list goes through `parseHiPeople`, which splits the lines and ends up here.
 */
export function parseHiRows(rows: string[][], max = MAX_HI_PEOPLE): HiParse {
  const used = rows
    .map((r) => r.map((c) => (c ?? "").toString().trim()))
    .filter((r) => r.some((c) => c));
  if (!used.length) return { people: [], overflow: 0, header: false, skipped: 0 };

  // A header row names its columns. It must contain a name column, so a
  // person who happens to be called "Contact" is not mistaken for one.
  let columns: (keyof HiPerson | null)[] | null = null;
  const first = used[0]!.map((c) => HEADER_WORDS[c.toLowerCase()] ?? null);
  if (first.includes("name")) columns = first;

  const people: HiPerson[] = [];
  let overflow = 0;
  let skipped = 0;
  for (const c of columns ? used.slice(1) : used) {
    let name: string | null = null;
    let company: string | null = null;
    let greeting: string | null = null;
    let phone: string | null = null;
    let email: string | null = null;

    if (columns) {
      for (let i = 0; i < columns.length; i++) {
        const k = columns[i];
        const v = c[i] ?? "";
        if (k === "name") name = clip(v, 80);
        else if (k === "company") company = clip(v, 80);
        else if (k === "greeting") greeting = clip(v, 24);
        else if (k === "phone") phone = cleanPhone(v);
        else if (k === "email") email = cleanEmail(v);
      }
    } else {
      name = clip(c[0], 80);
      // Everything after the name: contacts are recognised by their shape and
      // the rest is the company ("Aryan, Acme Pumps, Pune" keeps "Acme Pumps, Pune").
      // A greeting is only ever taken from a "Greeting name" column, never
      // guessed, so a city can never end up in the welcome.
      const rest: string[] = [];
      for (const extra of c.slice(1)) {
        if (!extra) continue;
        const e = cleanEmail(extra);
        const p = e ? null : cleanPhone(extra);
        if (e) email = email ?? e;
        else if (p) phone = phone ?? p;
        else rest.push(extra);
      }
      company = clip(rest.join(", "), 80);
    }

    if (!name) {
      skipped += 1;
      continue;
    }
    if (people.length >= max) {
      overflow += 1;
      continue;
    }
    people.push({ name, company, greeting, phone, email });
  }
  return { people, overflow, header: !!columns, skipped };
}

export function parseHiPeople(
  text: unknown,
  max = MAX_HI_PEOPLE
): { people: HiPerson[]; overflow: number; header: boolean } {
  if (typeof text !== "string") return { people: [], overflow: 0, header: false };
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const r = parseHiRows(lines.map(cells), max);
  return { people: r.people, overflow: r.overflow, header: r.header };
}

/**
 * People sent as data (the campaign page sends what it read from the file),
 * cleaned by the same rules as typed text, so the database never holds
 * anything the paste box would have refused.
 */
export function normalizeHiPeople(input: unknown, max = MAX_HI_PEOPLE): { people: HiPerson[]; overflow: number } {
  if (!Array.isArray(input)) return { people: [], overflow: 0 };
  const people: HiPerson[] = [];
  let overflow = 0;
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
    const name = clip(str(r.name), 80);
    if (!name) continue;
    if (people.length >= max) {
      overflow += 1;
      continue;
    }
    people.push({
      name,
      company: clip(str(r.company), 80),
      greeting: clip(str(r.greeting), 24),
      phone: cleanPhone(str(r.phone)),
      email: cleanEmail(str(r.email)),
    });
  }
  return { people, overflow };
}
