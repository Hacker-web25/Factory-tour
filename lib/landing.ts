/**
 * lib/landing.ts — where a QR code, a pamphlet or an e-mail link lands.
 *
 * There is only ONE page: the homepage, with its scroll story. A campaign
 * can choose which part of that story the visitor sees first:
 *
 *   home        /                  the story from the top (problem, trust, ...)
 *   calculator  /?go=calculator    straight onto "How much is it costing you?"
 *   case-study  /?go=case-study    straight onto Mr. Anuj Anand's story
 *
 * No new page exists for the last two. The destination stored on a campaign is
 * just the path above, so nothing changes in the database, the scan redirect
 * (it keeps the query and adds utm_* and vpv) or the analytics (the landing
 * path now says which of the three a visitor came in on).
 *
 * Shared by the admin pickers and by the homepage story
 * (scripts/home-story/src/story.ts), so the two can never disagree.
 */

/** The query parameter the homepage reads. */
export const LANDING_PARAM = "go";

export type LandingId = "home" | "calculator" | "case-study";

/** The story's part ids (scripts/home-story/src/story.ts) a link can open on. */
export type StoryPartId = "cost" | "proof";

export const LANDINGS: ReadonlyArray<{
  id: LandingId;
  path: string;
  title: string;
  note: string;
}> = [
  {
    id: "home",
    path: "/",
    title: "Homepage",
    note: "The full scroll story, from the first screen. They can explore it all.",
  },
  {
    id: "calculator",
    path: `/?${LANDING_PARAM}=calculator`,
    title: "Calculator",
    note: "Opens straight on “How much is it costing you?”, skipping the first two screens.",
  },
  {
    id: "case-study",
    path: `/?${LANDING_PARAM}=case-study`,
    title: "Case study",
    note: "Opens straight on Mr. Anuj Anand’s story, playing with sound.",
  },
];

/** Which of the three a stored destination is, or "other" for any other path
 *  (a campaign made before this, or one pointed at /plans, say). */
export function landingIdOf(destination: string | null | undefined): LandingId | "other" {
  const d = (destination ?? "").trim();
  if (d === "" || d === "/") return "home";
  const hit = LANDINGS.find((l) => l.path === d);
  return hit ? hit.id : "other";
}

/** The name an admin sees for a destination: "Homepage", "Calculator", "Case
 *  study", or the path itself. */
export function landingLabel(destination: string | null | undefined): string {
  const id = landingIdOf(destination);
  if (id === "other") return (destination ?? "").trim() || "/";
  return LANDINGS.find((l) => l.id === id)!.title;
}

/** The story part a `?go=` value opens, or null for none or anything unknown. */
export function storyPartFor(value: string | null | undefined): StoryPartId | null {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "calculator" || v === "cost" || v === "calc") return "cost";
  if (v === "case-study" || v === "case-studies" || v === "casestudy" || v === "proof") return "proof";
  return null;
}
