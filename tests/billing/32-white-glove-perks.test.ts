import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { accessTo, FEATURE_KEYS } from "@/lib/entitlements";
import {
  PLAN_PERKS,
  SITE_PLANS,
  SITE_PLAN_ORDER,
  SITE_PLAN_DISPLAY_ORDER,
  includedSalesLogins,
  siteQuote,
} from "@/lib/pricing";

/**
 * 22 Nov 2026: plans are shown most expensive first, and White Glove carries
 * two extras: one free salesperson dashboard and one free update shoot a year.
 */
describe("the order plans are shown in", () => {
  it("shows White Glove first, then Premium, Light", () => {
    assert.deepEqual(SITE_PLAN_DISPLAY_ORDER, ["white_glove", "premium", "light"]);
  });

  it("leaves the ascending order alone, which the rest of the code relies on", () => {
    assert.deepEqual([...SITE_PLAN_DISPLAY_ORDER].reverse(), SITE_PLAN_ORDER);
    const prices = SITE_PLAN_ORDER.map((id) => SITE_PLANS[id].regularInr);
    assert.deepEqual([...prices].sort((a, b) => a - b), prices);
  });
});

describe("what Premium and White Glove include (Premium took Ultra's perks on 27 Nov 2026)", () => {
  it("have one free Sales Team login and one update shoot a year, and Light does not", () => {
    for (const id of ["premium", "white_glove"] as const) {
      assert.equal(SITE_PLANS[id].freeSalesLogins, 1, id);
      assert.equal(SITE_PLANS[id].updateShoots, 1, id);
    }
    for (const id of SITE_PLAN_ORDER.filter((p) => p !== "white_glove" && p !== "premium")) {
      assert.equal(SITE_PLANS[id].freeSalesLogins, 0, id);
      assert.equal(SITE_PLANS[id].updateShoots, 0, id);
    }
  });

  it("counts the free login from the plan, and not for a plan we do not know", () => {
    assert.equal(includedSalesLogins("white_glove"), 1);
    assert.equal(includedSalesLogins("premium"), 1);
    // VPV Ultra was withdrawn; a stray stored "ultra" counts as Premium.
    assert.equal(includedSalesLogins("ultra"), 1);
    for (const id of ["light", "confidence", "", null, undefined, "nonsense"]) {
      assert.equal(includedSalesLogins(id), 0, String(id));
    }
  });

  it("opens the Sales Team features with no paid seat, only for Premium and White Glove", () => {
    const salesKeys = FEATURE_KEYS.filter((k) => accessTo({ plan: "basic", site_plan: "light", sales_seats: 0 }, k).state === "locked" &&
      (accessTo({ plan: "basic", site_plan: "light", sales_seats: 0 }, k) as { upgradeTo: string }).upgradeTo === "sales_team");
    assert.ok(salesKeys.length > 0, "there is at least one Sales Team feature");
    for (const k of salesKeys) {
      assert.equal(accessTo({ plan: "basic", site_plan: "white_glove", sales_seats: 0 }, k).state, "open", k);
      assert.equal(accessTo({ plan: "basic", site_plan: "premium", sales_seats: 0 }, k).state, "open", k);
      assert.equal(accessTo({ plan: "basic", site_plan: "ultra", sales_seats: 0 }, k).state, "open", k);
      assert.equal(accessTo({ plan: "basic", site_plan: "light", sales_seats: 1 }, k).state, "open", k);
    }
  });

  it("shows both on the bill at no charge, and only on Premium and White Glove", () => {
    const wg = siteQuote("white_glove", { city: "Manesar" });
    const login = wg.lines.find((l) => l.kind === "bonus" && l.label.includes(PLAN_PERKS.salesLogin.row));
    const shoot = wg.lines.find((l) => l.kind === "bonus" && l.label.includes(PLAN_PERKS.updateShoot.row));
    assert.ok(login && shoot, "both perks are on the bill");
    assert.equal(login!.amountInr, 0);
    assert.equal(shoot!.amountInr, 0);

    const regular = siteQuote("white_glove", { city: "Manesar", offerOpen: false });
    assert.ok(regular.lines.some((l) => l.label.includes(PLAN_PERKS.updateShoot.row)), "still there once the offer ends");

    const premium = siteQuote("premium", { city: "Manesar" });
    assert.ok(premium.lines.some((l) => l.kind === "bonus" && l.label.includes(PLAN_PERKS.salesLogin.row)), "Premium: login on the bill");
    assert.ok(premium.lines.some((l) => l.kind === "bonus" && l.label.includes(PLAN_PERKS.updateShoot.row)), "Premium: update shoot on the bill");
    const light = siteQuote("light", { city: "Manesar" });
    assert.ok(!light.lines.some((l) => l.label.includes(PLAN_PERKS.salesLogin.row) || l.label.includes(PLAN_PERKS.updateShoot.row)));
  });

  it("does not change what White Glove costs", () => {
    const before = siteQuote("white_glove", { city: "Manesar" });
    assert.equal(before.lines.filter((l) => l.kind === "bonus").every((l) => l.amountInr === 0), true);
  });
});

describe("the recommendation does not move with the wider slider", () => {
  it("still sends a plant past the largest plan plus 15 extra areas to White Glove", async () => {
    const { recommendPlan } = await import("@/lib/funnel");
    const at60 = recommendPlan({ aoaCount: 60, pdfCount: 0, wantsSharingControls: false });
    assert.equal(at60.plan, "premium");
    assert.equal(at60.extraAreas, 15);
    const at61 = recommendPlan({ aoaCount: 61, pdfCount: 0, wantsSharingControls: false });
    assert.equal(at61.plan, "white_glove");
  });
});

describe("the plan cards on the marketing site (22 Nov 2026)", () => {
  const fs = require("node:fs") as typeof import("node:fs");
  const path = require("node:path") as typeof import("node:path");
  const home = fs.readFileSync(path.join(process.cwd(), "lib/site/home.ts"), "utf8");
  const jsSrc = home.match(/const JS_SRC = "(\/static\/js\/main\.[0-9a-f]+\.js)";/)![1];
  const bundle = fs.readFileSync(path.join(process.cwd(), "public", jsSrc), "utf8");

  it("puts the support block beside the AOAs on every card", () => {
    assert.ok(bundle.includes('className:"vpv-pc-care"'));
    assert.ok(bundle.includes("Support, hosting & security: ₹999/month"));
    assert.ok(bundle.includes("Billed yearly (₹11,988 + GST)."));
    assert.ok(!bundle.includes('className:"vpv-care-free"'), "the free months moved to the list under the price (23 Nov)");
  });

  it("lists what each plan gets free under its price, worked out from the plan (23 Nov 2026)", async () => {
    const { FREE_FIGURES } = await import("@/lib/site/bundleData");
    const { SITE_PLANS, SITE_PLAN_ORDER, SUPPORT_MONTHLY_INR, LAUNCH_OFFER, inr } = await import("@/lib/pricing");
    const { CAB_TRAVEL } = await import("@/lib/logistics");
    for (const id of SITE_PLAN_ORDER) {
      const p = SITE_PLANS[id];
      const months = p.monthlyInr * LAUNCH_OFFER.freeMonths;
      const shared = SUPPORT_MONTHLY_INR * 15 + CAB_TRAVEL.amountInr;
      assert.equal(FREE_FIGURES[id].months, inr(months));
      assert.equal(FREE_FIGURES[id].yearSave, inr(p.regularInr - p.priceInr + months + shared));
      assert.equal(FREE_FIGURES[id].lifeSave, inr(p.regularLifetimeInr - p.lifetimeInr + shared));
    }
    assert.equal(FREE_FIGURES.white_glove.yearSave, "₹2,19,685");
    assert.equal(FREE_FIGURES.white_glove.lifeSave, "₹7,73,305");
    assert.ok(bundle.includes('className:"vpv-free"'));
    assert.ok(bundle.includes("Free for our first 20"));
    assert.ok(bundle.includes("3 months of the plan") && bundle.includes("15 months of support") && bundle.includes("Factory Visit "));
    assert.ok(bundle.includes('ln.active&&(()=>{const f='), "only while the offer runs");
    assert.match(home, /html\.vpv-life \.vpv-save-yr,html\.vpv-life \.vpv-fr-yr\{display:none\}/, "lifetime hides the yearly-only lines");
  });

  it("adds up: the lines of the free list are the total, and the total is on the right (1 Dec 2026)", async () => {
    const { FREE_FIGURES } = await import("@/lib/site/bundleData");
    const { SITE_PLANS, SITE_PLAN_ORDER, SUPPORT_MONTHLY_INR, LAUNCH_OFFER } = await import("@/lib/pricing");
    const { CAB_TRAVEL } = await import("@/lib/logistics");
    const rupees = (v: string) => Number(v.replace(/[^\d]/g, ""));
    for (const id of SITE_PLAN_ORDER) {
      const f = FREE_FIGURES[id];
      const support = SUPPORT_MONTHLY_INR * (12 + LAUNCH_OFFER.freeMonths);
      // yearly: the 50% off + the 3 free months + the support + the factory visit
      assert.equal(rupees(f.yearOff) + rupees(f.months) + support + CAB_TRAVEL.amountInr, rupees(f.yearSave), `${id}: yearly lines add up`);
      // lifetime: the 50% off + the support + the factory visit (those months are support, already counted)
      assert.equal(rupees(f.lifeOff) + support + CAB_TRAVEL.amountInr, rupees(f.lifeSave), `${id}: lifetime lines add up`);
      assert.equal(rupees(f.yearOff), SITE_PLANS[id].regularInr - SITE_PLANS[id].priceInr, `${id}: the yearly offer line is the 50%`);
      assert.equal(rupees(f.lifeOff), SITE_PLANS[id].regularLifetimeInr - SITE_PLANS[id].lifetimeInr, `${id}: the lifetime offer line is the 50%`);
    }
    // the offer is a line of the list, with an amount and OFF, on each side of the toggle
    assert.ok(bundle.includes('className:"vpv-fr vpv-fr-off vpv-fr-yr"') && bundle.includes('className:"vpv-fr vpv-fr-off vpv-fr-life"'));
    assert.ok(bundle.includes("children:f.yearOff") && bundle.includes("children:f.lifeOff"));
    // the total: words left, the amount alone on the right (no amount inside the sentence any more)
    assert.ok(bundle.includes('children:[(0,Dt.jsx)("span",{children:"You save in year one"}),(0,Dt.jsx)("b",{children:f.yearSave})]'));
    assert.ok(bundle.includes('children:[(0,Dt.jsx)("span",{children:"You save"}),(0,Dt.jsx)("b",{children:f.lifeSave})]'));
    assert.ok(!bundle.includes('"You save ",(0,Dt.jsx)("b",{children:f.yearSave})'), "the old sentence with the amount in the middle is gone");
    assert.match(home, /\.vpv-save\{display:flex;[^}]*justify-content:space-between/, "the total is laid out words-left, amount-right");
    assert.match(home, /html\.vpv-life \.vpv-fr-life\{display:grid\}/, "the lifetime offer line shows only on the lifetime side");
  });

  it("names the factory visit's reach, smaller, in brackets (1 Dec 2026)", () => {
    assert.ok(bundle.includes('"Factory Visit ",(0,Dt.jsx)("small",{className:"vpv-fr-n",children:"(Applicable for Delhi NCR)"})'));
    assert.ok(!bundle.includes('children:"Factory visit"'));
    assert.match(home, /\.vpv-fr-n\{[^}]*font-size:\.75em/, "the bracket is set smaller than the label");
  });

  it("no longer tags the offer under the plan's name on a card, only in the small table price (1 Dec 2026)", () => {
    assert.ok(bundle.includes('b=L?null:(0,Dt.jsx)("span",{className:"rounded-full bg-emerald-50'), "the tag is not drawn on a card");
    assert.ok(!bundle.includes('+(L?" vpv-off":"")'), "no card tag class is left");
    assert.ok(bundle.includes("Special offer (50% off)"), "the offer's label still exists, for the list's first line");
  });

  it("keeps the founding block's code but does not show it", async () => {
    const { SHOW_FOUNDING_BLOCK, PLAN_BILLING_SCRIPT } = await import("@/lib/site/planBilling");
    assert.equal(SHOW_FOUNDING_BLOCK, false);
    assert.match(PLAN_BILLING_SCRIPT, /,ON=false;/);
    assert.ok(PLAN_BILLING_SCRIPT.includes("vpv-fo"), "the block is still there to bring back");
  });

  it("strikes the regular price as the larger figure and sets /month smaller", () => {
    assert.ok(bundle.includes('children:[mn(t.price),m]'), "/month is its own, smaller span inside the struck price");
    assert.match(home, /\.vpv-pc \.vpv-was \.vpv-strike\{font-size:clamp\(1\.9rem/);
    assert.match(home, /\.vpv-pc \.vpv-now\{[^}]*font-size:clamp\(1\.5rem/);
  });

  it("sets the sales team note in the brand blue", () => {
    assert.ok(bundle.includes('className:"vpv-sales-note"'));
    assert.match(home, /\.vpv-sales-note\{color:" \+ BRAND/);
  });

  it("marks VPV Premium, and only Premium, as the most popular plan", () => {
    assert.ok(bundle.includes('("premium"===t.id?"vpv-pc-pop ":"")'), "the blue frame class is set from the plan id");
    assert.ok(bundle.includes('"premium"===t.id&&(0,Dt.jsx)("span",{className:"vpv-pc-poptag"'), "the tag is set from the plan id");
    assert.ok(bundle.includes('children:"Most popular"'));
    assert.equal(bundle.split("vpv-pc-poptag").length - 1, 1, "one tag in the card, nowhere else");
    assert.match(home, /\.vpv-pc-pop\{border-color:#0b5cff!important/);
    assert.match(home, /\.vpv-pc-poptag\{position:absolute/);
    assert.match(home, /prefers-reduced-motion:no-preference\)\{\.vpv-pc-pop::before\{animation/, "the glow is gated");
  });
});
