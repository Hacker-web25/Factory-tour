/**
 * lib/server/uniqueCodes.ts — new codes that are certain not to be in use.
 *
 * Codes are random, so a clash is very unlikely, but one would send a printed
 * QR to the wrong person. Make the codes, ask the database which of THOSE
 * already exist (not every code ever made: that read grows with each
 * campaign), and replace just the ones that do, until none clash.
 *
 * `findUsed` returns the codes that exist, upper-cased: codes are matched
 * without regard to case everywhere else.
 */

export class CodeLookupError extends Error {}

export async function uniqueCodes(
  count: number,
  make: (n: number, taken: Set<string>) => string[],
  findUsed: (codes: string[]) => Promise<Set<string>>,
  maxRounds = 6
): Promise<string[]> {
  const taken = new Set<string>();
  const codes = make(count, taken);
  for (let round = 0; round < maxRounds; round++) {
    const used = await findUsed(codes);
    if (!used.size) return codes;
    for (const c of used) taken.add(c);
    const at = codes.map((c, i) => (used.has(c.toUpperCase()) ? i : -1)).filter((i) => i >= 0);
    if (!at.length) return codes;
    const fresh = make(at.length, taken);
    at.forEach((i, j) => {
      codes[i] = fresh[j]!;
    });
  }
  throw new Error("could not find enough unused codes");
}
