/**
 * tests/units/landing.test.ts — "where the codes land": Homepage, Calculator, Case study.
 *
 * All three are the homepage. The second and third carry ?go= so the scroll
 * story opens on the calculator part or the case-study part.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { LANDINGS, LANDING_PARAM, landingIdOf, landingLabel, storyPartFor } from "@/lib/landing";
import { isSafePath } from "@/lib/analytics/attribution";

describe("the three places a code can land", () => {
  it("are the homepage, the calculator and the case study", () => {
    assert.deepEqual(
      LANDINGS.map((l) => [l.id, l.title, l.path]),
      [
        ["home", "Homepage", "/"],
        ["calculator", "Calculator", `/?${LANDING_PARAM}=calculator`],
        ["case-study", "Case study", `/?${LANDING_PARAM}=case-study`],
      ]
    );
  });

  it("are all paths a code may point at, and none is a page of its own", () => {
    for (const l of LANDINGS) {
      assert.ok(isSafePath(l.path), l.path);
      assert.equal(new URL(l.path, "https://myvpv.com").pathname, "/", `${l.id} is the homepage`);
    }
  });

  it("are told apart again from what is stored on a campaign", () => {
    assert.equal(landingIdOf("/"), "home");
    assert.equal(landingIdOf(""), "home");
    assert.equal(landingIdOf(null), "home");
    assert.equal(landingIdOf("/?go=calculator"), "calculator");
    assert.equal(landingIdOf("/?go=case-study"), "case-study");
    assert.equal(landingIdOf("/plans"), "other", "an older campaign pointed somewhere else keeps working");
    assert.equal(landingIdOf("/?go=calculator&x=1"), "other");
  });

  it("have names an admin can read, and an older path stays as it is", () => {
    assert.equal(landingLabel("/"), "Homepage");
    assert.equal(landingLabel("/?go=calculator"), "Calculator");
    assert.equal(landingLabel("/?go=case-study"), "Case study");
    assert.equal(landingLabel("/plans"), "/plans");
  });
});

describe("what the homepage does with ?go=", () => {
  it("opens the cost part (the calculator) and the proof part (the case study)", () => {
    assert.equal(storyPartFor("calculator"), "cost");
    assert.equal(storyPartFor("case-study"), "proof");
    assert.equal(storyPartFor("Case-Study"), "proof");
    assert.equal(storyPartFor(" calculator "), "cost");
  });

  it("ignores anything else, so a stray link just opens the homepage from the top", () => {
    for (const v of [null, undefined, "", "home", "plans", "../", "calculator;drop"]) {
      assert.equal(storyPartFor(v as string | null | undefined), null, String(v));
    }
  });
});
