import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { FACTORIES, ORDER_STEPS, PROOF, CALC_VALUES, CALC_LEADS, CALC_CONVS, worked } from "../../scripts/home-story/src/data";
import { EVENT_NAME_SET } from "@/lib/analytics/signals";

/**
 * The home page story (27 Nov 2026): seven parts, no live demo, the right-hand
 * side is a picture, a table, a video or a small animation. These tests keep
 * the pieces that must agree with other parts of the site in step.
 */
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
const story = read("scripts/home-story/src/story.ts");
const built = read("public/home-story/story.js");

describe("the home page story (27 Nov 2026)", () => {
  it("says what the owner asked for, part by part", () => {
    for (const text of [
      "You meet hundreds of buyers at exhibitions and generate opportunities worth crores,",
      "conversion is low.",
      "Lack of trust.",
      "Corporate videos, brochures and video calls don't build enough of the trust buyers need.",
      "How much is it costing you?",
      "Show your factory only to buyers. Keep competitors out.",
      "Control link expiry time",
      "Limit device access",
      "One-time view links",
      "Password protected link",
      "Order now in just 5 simple steps.",
    ]) {
      assert.ok(story.includes(text), text);
      assert.ok(built.includes(text.replace(/'/g, "'")), `built: ${text}`);
    }
  });

  it("has seven parts and no live demo in the page", () => {
    assert.equal((story.match(/<article class="hs-part" data-i="\d"/g) ?? []).length, 7);
    assert.equal((story.match(/<div class="hs-vis"[^>]*data-v="\d"/g) ?? []).length + (story.match(/<div class="hs-vis hs-vis--video" data-v="\d"/g) ?? []).length, 7);
    assert.ok(!story.includes("/experience"), "the story no longer frames the demo");
    assert.ok(!built.includes("/experience"), "nor does the built file");
    assert.ok(!/kuula\.co/i.test(built), "no Kuula frame either");
  });

  it("keeps the demo one click away", () => {
    assert.ok(story.includes('href="/demo"'), "a link in the how-it-works part");
    assert.ok(read("lib/site/header.ts").includes('{ href: "/demo", label: "Demo" }'), "and the header's Demo link");
    assert.ok(fs.existsSync(path.join(process.cwd(), "app/demo")), "and the page itself");
  });

  it("sends the buttons where the owner said", () => {
    assert.match(story, /href="\/case-studies"[^>]*data-testid="home-story-case-study"/);
    assert.match(story, /href="\/plans"[^>]*data-testid="home-story-cta"/);
  });

  it("is still mounted by the site's loader, with the plain hero as the fallback", () => {
    const home = read("lib/site/home.ts");
    assert.ok(home.includes('import("/home-story/story.js")'));
    assert.ok(home.includes("#home-classic{display:none}"));
  });

  it("only sends events the server accepts", () => {
    for (const name of ["section_view", "video_play", "calculator_used", "story_dwell"]) {
      assert.ok(EVENT_NAME_SET.has(name), name);
      assert.ok(story.includes(`"${name}"`), `${name} is sent`);
    }
  });

  it("uses pictures that exist", () => {
    for (const f of ["home-expo-tablet.webp", "home-expo-tablet-sm.webp", "home-buyer-tablet.webp", "home-buyer-tablet-sm.webp", "trusted-manufacturers.webp"]) {
      assert.ok(story.includes(f), `${f} is used`);
      assert.ok(fs.existsSync(path.join(process.cwd(), "public/img", f)), `${f} exists`);
    }
  });
});

describe("the home page story's wording and ticks (1 Dec 2026)", () => {
  it("says \"How it works in detail\" and \"See VPV Demo\" in the how-it-works part", () => {
    assert.match(story, /data-testid="home-story-how">How it works in detail /);
    assert.match(story, /data-testid="home-story-demo-link">See VPV Demo /);
    for (const gone of ["See it in detail", "Try the live demo"]) {
      assert.ok(!story.includes(gone), `${gone} is gone from the source`);
      assert.ok(!built.includes(gone), `${gone} is gone from the built file`);
    }
    assert.ok(built.includes("How it works in detail") && built.includes("See VPV Demo"));
  });

  it("shows blue ticks, not green switches, beside the four link controls", () => {
    const css = read("scripts/home-story/src/story.css");
    assert.ok(story.includes('class="hs-tick"') && !story.includes("hs-switch"), "ticks in the markup, no switch");
    assert.ok(built.includes("hs-tick") && !built.includes("hs-switch"), "and in the built file");
    assert.ok(!css.includes("#10a36a"), "no green left on the ticks");
    assert.match(css, /\.hs-tick\{[^}]*linear-gradient\(140deg,#2f7bff,#0b4fe0\)/, "the VPV blue gradient");
  });

  it("only animates the ticks when motion is welcome, and the default is the finished tick", () => {
    const css = read("scripts/home-story/src/story.css");
    const motion = css.slice(css.indexOf("@media (prefers-reduced-motion:no-preference){\n  .hs-pop"));
    const block = motion.slice(0, motion.indexOf("\n}\n") + 3);
    for (const rule of [".hs-tick{opacity:0;transform:scale(.4)}", "hs-tick-pop", "hs-tick-ring", "stroke-dashoffset"]) {
      assert.ok(block.includes(rule), `${rule} sits inside the no-preference block`);
    }
    // outside it, the tick is simply there
    const outside = css.replace(block, "");
    assert.ok(!/\.hs-tick\{[^}]*opacity:0/.test(outside), "no hidden start state outside the motion block");
  });
});

describe("the top bar and the footer (1 Dec 2026)", () => {
  it("keeps FAQ and About us out of the top bar and in the footers", async () => {
    const { SITE_NAV, SITE_NAV_MOBILE_MORE, siteHeaderInner } = await import("@/lib/site/header");
    const barLabels = SITE_NAV.map((l) => l.label);
    assert.deepEqual(barLabels, ["Home", "Demo", "Why VPV", "How it works", "Plans", "Case studies"]);
    const html = siteHeaderInner("/");
    const bar = html.slice(html.indexOf('<nav class="vh-nav"'), html.indexOf("</nav>", html.indexOf('<nav class="vh-nav"')));
    assert.ok(!bar.includes("FAQ") && !bar.includes("About us"), "not in the bar");
    assert.deepEqual(SITE_NAV_MOBILE_MORE.map((l) => l.label), ["FAQ", "About us"]);
    // the Next.js pages' footer
    const { COMPANY_LINKS } = await import("@/components/legal/nav");
    assert.ok(COMPANY_LINKS.some((l) => l.href === "/faq" && l.label === "FAQ"));
    assert.ok(COMPANY_LINKS.some((l) => l.href === "/about" && l.label === "About us"));
    // the marketing site's own footer, in the bundle: About us once, FAQ once
    const home = read("lib/site/home.ts");
    const jsSrc = home.match(/const JS_SRC = "(\/static\/js\/main\.[0-9a-f]+\.js)";/)![1];
    const bundle = read(`public${jsSrc}`);
    assert.equal(bundle.split('{id:"faq",label:"FAQ",href:"https://myvpv.com/faq"}').length - 1, 1);
    assert.equal(bundle.split('{id:"about",label:"About us",href:"https://myvpv.com/about"}').length - 1, 1);
  });
});

describe("the five order steps", () => {
  it("are the How it works page's five steps, word for word", () => {
    const guide = read("scripts/hiw-guide/src/guide.ts");
    const block = guide.slice(guide.indexOf("const STEPS: Step[] = ["), guide.indexOf("type Deliverable"));
    const titles = [...block.matchAll(/^\s{4}title: "([^"]+)"/gm)].map((m) => m[1]);
    const whens = [...block.matchAll(/^\s{4}when: "([^"]+)"/gm)].map((m) => m[1]);
    const who = [...block.matchAll(/^\s{4}who: "(you|us)"/gm)].map((m) => m[1]);
    assert.equal(titles.length, 5);
    assert.deepEqual(ORDER_STEPS.map((s) => s.title), titles);
    assert.deepEqual(ORDER_STEPS.map((s) => s.when), whens);
    assert.deepEqual(ORDER_STEPS.map((s) => s.who.toLowerCase()), who);
  });
});

describe("the four example factories", () => {
  it("use only values the calculator can be set to, so a tap lands exactly on a chip and the sliders", () => {
    for (const f of FACTORIES) {
      assert.ok(CALC_VALUES.includes(f.lakh), `${f.id}: business per lead is one of the chips`);
      assert.ok(f.leads >= CALC_LEADS.min && f.leads <= CALC_LEADS.max && (f.leads - CALC_LEADS.min) % CALC_LEADS.step === 0, `${f.id}: leads on the slider`);
      assert.ok(Number.isInteger(f.conv) && f.conv >= CALC_CONVS.min && f.conv <= CALC_CONVS.max, `${f.id}: conversion on the slider`);
    }
  });

  it("show the calculator's own figures", () => {
    // 1,000 leads × ₹50L each = ₹500 Cr; 5% won = ₹25 Cr; ₹475 Cr lost.
    const large = FACTORIES.find((f) => f.id === "large")!;
    assert.deepEqual(worked(large), { opportunity: 500_00_00_000, won: 25_00_00_000, lost: 475_00_00_000 });
    for (const f of FACTORIES) {
      const w = worked(f);
      assert.equal(w.won + w.lost, w.opportunity, f.id);
      assert.ok(w.lost > w.won, `${f.id}: most of the business is the part that did not convert`);
    }
  });

  it("tell the story the owner described: mega has few, valuable, well-converting leads; small and medium have very many and low value; large sits between", () => {
    const by = Object.fromEntries(FACTORIES.map((f) => [f.id, f]));
    assert.deepEqual(FACTORIES.map((f) => f.id), ["small", "medium", "large", "mega"]);
    assert.ok(by.mega.leads < by.large.leads && by.large.leads < by.medium.leads && by.medium.leads < by.small.leads, "fewer leads as the factory grows");
    assert.ok(by.small.lakh < by.medium.lakh && by.medium.lakh < by.large.lakh && by.large.lakh < by.mega.lakh, "more value per lead as the factory grows");
    assert.ok(by.small.conv < by.medium.conv && by.medium.conv < by.large.conv && by.large.conv < by.mega.conv, "better conversion as the factory grows");
    assert.ok(worked(by.mega).opportunity > worked(by.large).opportunity && worked(by.large).opportunity > worked(by.medium).opportunity, "bigger total value as the factory grows");
  });

  it("are labelled as examples on the page", () => {
    assert.ok(story.includes("Illustrative examples"));
  });
});

describe("the proof video", () => {
  it("is Mr. Anuj Anand's story, the one the case studies page opens on", () => {
    assert.equal(PROOF.id, "62asCfqRRbw");
    assert.ok(read("lib/site/home.ts").includes(`var ID="${PROOF.id}"`), "the case studies page autoplays the same video");
    assert.ok(read("lib/site/bundleData.ts").includes(`id:\\"${PROOF.id}\\",name:\\"Mr. Anuj Anand\\"`), "and puts him first");
  });

  it("plays with sound and has NO sound or mute button anywhere (1 Dec 2026)", () => {
    // Home page story: no button in the markup, the styles or the built bundle.
    for (const src of [story, built, read("scripts/home-story/src/story.css")]) {
      assert.ok(!src.includes("hs-sound"), "no sound button on the home page");
      assert.ok(!src.includes("Tap for sound"));
      assert.ok(!src.includes("Turn on sound"));
    }
    // The case studies page: the overlay has no sound button either.
    const home = read("lib/site/home.ts");
    assert.ok(!home.includes("vf-sound"), "no sound button on /case-studies");
    assert.ok(!home.includes("Turn on sound"));
    // The other case-study cards open on a click, so they already play with sound.
    assert.ok(!/mute=1/.test(read("public/static/js/main.3bb78762.js")), "the cards' player is not muted");
  });

  it("asks the browser for sound first and falls back to muted only when it has to", () => {
    assert.ok(story.includes("autoplay=1&mute=${muted ? 1 : 0}"));
    // starts with sound once the browser has seen a click, tap or key press ...
    assert.ok(story.includes("loadVideo(!activated())"), "sound whenever the browser allows it");
    // ... otherwise muted, and the first click, tap or key press turns the sound on
    assert.ok(story.includes('addEventListener("click", onGesture, true)'));
    assert.ok(story.includes('addEventListener("keydown", onGesture, true)'));
    assert.ok(story.includes("loadVideo(false, vSecond())"), "the sound comes on from the same second");
    // a browser that refuses sound must not leave a dead play button
    assert.ok(story.includes("loadVideo(true, vSecond())"), "falls back to muted");
    const home = read("lib/site/home.ts");
    assert.ok(home.includes("hasBeenActive"), "the case studies page asks the same question");
    assert.ok(home.includes('class="vf-guard"'), "and catches the first click on the video itself");
  });
});

describe("a link can open the story on the calculator or the case study (1 Dec 2026)", () => {
  it("reads ?go= and starts on that part, on the same page", () => {
    assert.ok(story.includes('from "@/lib/landing"'));
    assert.ok(story.includes("storyPartFor(new URLSearchParams(location.search).get(LANDING_PARAM))"));
    assert.ok(built.includes("go"), "built");
    assert.ok(!fs.existsSync(path.join(process.cwd(), "app/calculator-landing")), "no new page for it");
  });

  it("lands on the parts that really are the calculator and the case study", () => {
    const parts = [...story.matchAll(/\{ id: "(\w+)", label: "[^"]+" \}/g)].map((m) => m[1]);
    assert.equal(parts[2], "cost", "part 3 is the calculator");
    assert.equal(parts[3], "proof", "part 4 is the case study");
    assert.ok(story.includes("const PART_COST = 2;") && story.includes("const PART_PROOF = 3;"));
  });
});

describe("Premium's link controls in the database", () => {
  it("are the same in premium_perks.sql as in plans_yearly.sql, and both give Premium every control", () => {
    const fnOf = (sql: string) => {
      const a = sql.indexOf("create or replace function public.org_link_controls");
      return sql.slice(a, sql.indexOf("grant execute on function public.org_link_controls", a)).replace(/\s+/g, " ").trim();
    };
    const yearly = read("supabase/plans_yearly.sql");
    const perks = read("supabase/premium_perks.sql");
    assert.equal(fnOf(perks), fnOf(yearly));
    assert.ok(fnOf(yearly).includes("o.site_plan in ('premium', 'ultra', 'white_glove', 'control', 'enterprise')"));
    assert.ok(!/when o\.site_plan = 'premium'/.test(fnOf(yearly)), "no separate, smaller Premium case");
    assert.ok(!fs.existsSync(path.join(process.cwd(), "supabase/ultra_perks.sql")), "ultra_perks.sql was replaced by premium_perks.sql");
  });
});
