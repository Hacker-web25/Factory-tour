/**
 * tests/units/campaignQr.test.ts — the pieces behind "Create QR codes" on a campaign.
 *
 * Reading the people from an Excel or CSV file, placing the QR on a pamphlet,
 * replacing a code that clashes, and reading a long list from the database in
 * parallel without changing what comes back.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { readSheetRows, parseCsv, SheetError, MAX_FILE_BYTES } from "@/lib/sheetRows";
import { parseHiRows, parseHiPeople, normalizeHiPeople } from "@/lib/hiPeople";
import {
  DEFAULT_PLACEMENT,
  MAX_SIZE,
  MIN_SIZE,
  clampPlacement,
  placementBox,
  presetPlacement,
  printedCm,
  sizeWarning,
} from "@/lib/pamphlet";
import { uniqueCodes } from "@/lib/server/uniqueCodes";
import { makeBareCodes } from "@/lib/hiPrint";
import { inChunks, CHUNK } from "@/lib/server/campaignQueries";

/** A tiny but valid .xlsx, built by hand: the same parts Excel writes. */
function xlsx(
  rows: (string | number | null)[][],
  opts: { shared?: boolean; sheetName?: string; extraSheet?: boolean; hiddenFirst?: boolean } = {}
): Uint8Array {
  const shared: string[] = [];
  const cell = (v: string | number | null, r: number, c: number) => {
    const ref = String.fromCharCode(65 + c) + (r + 1);
    if (v === null) return "";
    if (typeof v === "number") return `<c r="${ref}"><v>${v}</v></c>`;
    const esc = v.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    if (opts.shared === false) return `<c r="${ref}" t="inlineStr"><is><t>${esc}</t></is></c>`;
    shared.push(esc);
    return `<c r="${ref}" t="s"><v>${shared.length - 1}</v></c>`;
  };
  const sheet = `<?xml version="1.0"?><worksheet><sheetData>${rows
    .map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join("")}</row>`)
    .join("")}</sheetData></worksheet>`;
  const sheets = [
    ...(opts.hiddenFirst ? [`<sheet name="Hidden" sheetId="1" state="hidden" r:id="rId9"/>`] : []),
    `<sheet name="${opts.sheetName ?? "Sheet1"}" sheetId="2" r:id="rId1"/>`,
    ...(opts.extraSheet ? [`<sheet name="Other" sheetId="3" r:id="rId2"/>`] : []),
  ];
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8("<Types/>"),
    "xl/workbook.xml": strToU8(`<?xml version="1.0"?><workbook xmlns:r="x"><sheets>${sheets.join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/><Relationship Id="rId9" Target="worksheets/sheet9.xml"/></Relationships>`
    ),
    "xl/worksheets/sheet1.xml": strToU8(sheet),
    "xl/worksheets/sheet2.xml": strToU8(`<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>other</t></is></c></row></sheetData></worksheet>`),
    "xl/worksheets/sheet9.xml": strToU8(`<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>hidden</t></is></c></row></sheetData></worksheet>`),
  };
  if (opts.shared !== false) {
    files["xl/sharedStrings.xml"] = strToU8(`<sst>${shared.map((t) => `<si><t>${t}</t></si>`).join("")}</sst>`);
  }
  return zipSync(files);
}

describe("reading a list from an Excel file", () => {
  const rows = [
    ["Name", "Company", "Greeting name", "Phone", "Email"],
    ["Dr. Rajesh Kumar Sharma", "Sharma & Sons", "Rajesh", 9876543210, "raj@sharma.in"],
    [null, null, null, null, null],
    ["Aryan Kapoor", "Kapoor <Pumps>", null, null, null],
  ];

  it("reads shared and inline strings, numbers as typed, and the text of & and <", () => {
    for (const shared of [true, false]) {
      const r = readSheetRows(xlsx(rows, { shared }), "buyers.xlsx");
      assert.equal(r.kind, "xlsx");
      assert.equal(r.rows.length, 3, "the blank row is dropped");
      assert.deepEqual(r.rows[1], ["Dr. Rajesh Kumar Sharma", "Sharma & Sons", "Rajesh", "9876543210", "raj@sharma.in"]);
      assert.equal(r.rows[2]![1], "Kapoor <Pumps>");
    }
  });

  it("goes through the same reading as a pasted list", () => {
    const p = parseHiRows(readSheetRows(xlsx(rows), "buyers.xlsx").rows);
    assert.equal(p.header, true);
    assert.deepEqual(p.people.map((x) => x.name), ["Dr. Rajesh Kumar Sharma", "Aryan Kapoor"]);
    assert.equal(p.people[0]!.greeting, "Rajesh");
    assert.equal(p.people[0]!.phone, "9876543210");
    assert.equal(p.people[0]!.company, "Sharma & Sons");
  });

  it("keeps columns where they are when a cell is empty, and reads the first visible sheet", () => {
    const r = readSheetRows(
      xlsx([["Email", null, "Name"], ["a@b.co", null, "Sneha Rao"]], { extraSheet: true, hiddenFirst: true }),
      "x.xlsx"
    );
    assert.deepEqual(r.rows[1], ["a@b.co", "", "Sneha Rao"]);
    assert.equal(r.sheet, "Sheet1");
    assert.equal(r.otherSheets, 1, "it says there is another sheet that was not read");
  });

  it("explains what to do for files it cannot read, instead of reading garbage", () => {
    assert.throws(() => readSheetRows(Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0), "old.xls"), (e) => e instanceof SheetError && /\.xlsx/.test(e.message));
    assert.throws(() => readSheetRows(strToU8("not a zip"), "broken.xlsx"), SheetError);
    assert.throws(() => readSheetRows(strToU8("a"), "list.numbers"), /Numbers/);
    assert.throws(() => readSheetRows(strToU8("a"), "macro.xlsm"), /macros/);
    assert.throws(() => readSheetRows(new Uint8Array(MAX_FILE_BYTES + 1), "big.csv"), /8 MB/);
  });
});

describe("reading a list from a CSV file", () => {
  it("handles quotes, commas and line breaks inside cells, and all the usual separators", () => {
    assert.deepEqual(parseCsv('Name,Company\n"Sharma, Rajesh","He said ""hi"""\n"Two\nlines",x'), [
      ["Name", "Company"],
      ["Sharma, Rajesh", 'He said "hi"'],
      ["Two\nlines", "x"],
    ]);
    assert.deepEqual(parseCsv("Name;Company\r\nAryan;Acme\r\n"), [["Name", "Company"], ["Aryan", "Acme"]]);
    assert.deepEqual(parseCsv("Name\tCompany\nAryan\tAcme, Pune"), [["Name", "Company"], ["Aryan", "Acme, Pune"]]);
  });

  it("reads UTF-8 with or without a BOM, and Excel's older Windows-1252 CSV", () => {
    const bom = Uint8Array.of(0xef, 0xbb, 0xbf, ...strToU8("Name\nØrsted"));
    assert.deepEqual(readSheetRows(bom, "a.csv").rows, [["Name"], ["Ørsted"]]);
    const ansi = Uint8Array.of(...strToU8("Name\nJos"), 0xe9);
    assert.deepEqual(readSheetRows(ansi, "b.csv").rows, [["Name"], ["José"]]);
  });

  it("matches what pasting the same text gives", () => {
    const text = "Name,Company\n\"Sharma, Rajesh\",Sharma Forge\nMeera Shah,";
    assert.deepEqual(parseHiRows(parseCsv(text)).people.map((p) => p.name), ["Sharma, Rajesh", "Meera Shah"]);
    assert.equal(parseHiPeople("Aryan Kapoor, Kapoor Pumps\nMeera").people.length, 2, "pasting still works as before");
  });

  it("counts rows with no name, so the page can say they were left out", () => {
    const p = parseHiRows([["Name", "Company"], ["", "Orphan Ltd"], ["Aryan", "A"]]);
    assert.equal(p.people.length, 1);
    assert.equal(p.skipped, 1);
  });
});

describe("people sent as data", () => {
  it("are cleaned by the rules typed text goes through", () => {
    const { people, overflow } = normalizeHiPeople(
      [
        { name: " Aryan   Kapoor ", company: "A".repeat(200), greeting: "x".repeat(60), phone: "98765 43210", email: "A@B.IN" },
        { name: "" },
        { company: "no name" },
        null,
        "string",
        { name: "Meera", phone: "abc", email: "not-an-email" },
        { name: 12345 },
      ],
      2
    );
    assert.equal(people.length, 2);
    assert.equal(overflow, 1, "past the limit counts as left out");
    assert.equal(people[0]!.name, "Aryan Kapoor");
    assert.equal(people[0]!.company!.length, 80);
    assert.equal(people[0]!.greeting!.length, 24);
    assert.equal(people[0]!.phone, "9876543210");
    assert.equal(people[0]!.email, "a@b.in");
    assert.equal(people[1]!.phone, null);
    assert.equal(people[1]!.email, null);
    assert.deepEqual(normalizeHiPeople("nope"), { people: [], overflow: 0 });
  });
});

describe("placing the QR on a pamphlet", () => {
  const W = 1240;
  const H = 1754;

  it("keeps the square inside the picture and its size sane", () => {
    const c = clampPlacement({ x: 5, y: -3, size: 9 }, W, H);
    assert.ok(c.size <= MAX_SIZE && c.size >= MIN_SIZE);
    assert.ok(c.x >= 0 && c.x + c.size <= 1);
    const b = placementBox({ x: 5, y: 5, size: 0.3 }, W, H);
    assert.ok(b.x + b.side <= W && b.y + b.side <= H && b.x >= 0 && b.y >= 0);
    assert.deepEqual(clampPlacement({ x: NaN, y: NaN, size: NaN }, W, H).size, DEFAULT_PLACEMENT.size);
  });

  it("is the same square at any resolution: the preview and the print file agree", () => {
    const p = { x: 0.5, y: 0.8, size: 0.2 };
    const small = placementBox(p, 400, 566);
    const big = placementBox(p, 2480, 3508);
    assert.ok(Math.abs(small.x / 400 - big.x / 2480) < 0.01);
    assert.ok(Math.abs(small.y / 566 - big.y / 3508) < 0.01);
    assert.ok(Math.abs(small.side / 400 - big.side / 2480) < 0.01);
  });

  it("snaps to the corners with a margin, and never off the edge", () => {
    for (const corner of ["top-left", "top-right", "bottom-left", "bottom-right", "center"] as const) {
      const b = placementBox(presetPlacement(corner, 0.25, W, H), W, H);
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.side <= W && b.y + b.side <= H, corner);
    }
    const br = placementBox(presetPlacement("bottom-right", 0.2, W, H), W, H);
    assert.ok(br.x > W / 2 && br.y > H / 2);
    // a very wide banner: the square shrinks to fit the height instead of overflowing
    const wide = placementBox(presetPlacement("center", 0.5, 3000, 600), 3000, 600);
    assert.ok(wide.side <= 600);
  });

  it("warns when the code would be too small to scan, and says nothing when it is fine", () => {
    assert.match(sizeWarning({ x: 0, y: 0, size: 0.1 }, 14.8)!, /at least 2 cm/);
    assert.equal(sizeWarning({ x: 0, y: 0, size: 0.3 }, 14.8), null);
    assert.equal(sizeWarning({ x: 0, y: 0, size: 0.06 }, 0), null);
    const { square, code } = printedCm({ x: 0, y: 0, size: 0.2 }, 21, 29);
    assert.ok(code < square, "the white border is part of the square, so the dark code is smaller");
  });
});

describe("codes that are certain to be new", () => {
  it("replaces only the codes that clash, and checks again", async () => {
    let calls = 0;
    const clash = new Set<string>();
    const codes = await uniqueCodes(
      50,
      (n, taken) => makeBareCodes(n, taken),
      async (list) => {
        calls++;
        if (calls === 1) {
          // Pretend the first three already exist.
          for (const c of list.slice(0, 3)) clash.add(c.toUpperCase());
          return new Set(clash);
        }
        return new Set([...clash].filter((c) => list.map((x) => x.toUpperCase()).includes(c)));
      }
    );
    assert.equal(codes.length, 50);
    assert.equal(new Set(codes).size, 50, "no two alike");
    for (const c of clash) assert.ok(!codes.includes(c), "the clashing code is gone");
    assert.ok(calls >= 2, "the replacements were checked too");
  });

  it("gives up with an error rather than saving a clash", async () => {
    await assert.rejects(
      uniqueCodes(3, (n, t) => makeBareCodes(n, t), async (l) => new Set(l.map((c) => c.toUpperCase())), 3),
      /unused codes/
    );
  });
});

describe("reading a long list from the database in parallel", () => {
  it("returns rows in the same order as one chunk after another, and never more than four at once", async () => {
    const values = Array.from({ length: CHUNK * 9 + 5 }, (_, i) => `v${i}`);
    let inflight = 0;
    let peak = 0;
    const r = await inChunks<{ v: string }>(values, async (slice, from, to) => {
      inflight++;
      peak = Math.max(peak, inflight);
      await new Promise((res) => setTimeout(res, Math.random() * 8));
      inflight--;
      return { data: from === 0 ? slice.slice(0, to - from + 1).map((v) => ({ v })) : [], error: null };
    });
    assert.equal(r.error, null);
    assert.deepEqual(r.rows.map((x) => x.v), values, "order is the order of the chunks, however they finished");
    assert.ok(peak > 1 && peak <= 4, `peak ${peak}`);
  });

  it("stops and reports the first error", async () => {
    const values = Array.from({ length: CHUNK * 6 }, (_, i) => `v${i}`);
    const r = await inChunks<{ v: string }>(values, async (slice, from) => {
      if (slice[0] === "v" + CHUNK * 2) return { data: null, error: { message: "boom" } };
      return { data: from === 0 ? slice.map((v) => ({ v })) : [], error: null };
    });
    assert.equal(r.error?.message, "boom");
  });
});
