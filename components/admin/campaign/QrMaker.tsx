/**
 * QrMaker — make the personal QR codes for ONE campaign, from inside it.
 *
 * Three short steps on one card:
 *
 *   1. WHO. Drop an Excel or CSV file (or type names). Shown back as a table
 *      so a wrong column is seen before anything is made.
 *   2. PAMPHLET, optional. Drop the pamphlet design, drag the QR to where it
 *      goes. Every person gets their own copy with their own QR on it.
 *   3. MAKE. One button creates the codes IN this campaign (so scans are
 *      tracked from the first one; there is nothing to upload back) and
 *      downloads one zip. Every file is named after its person.
 *
 * The same card also re-makes the zip for the people already here, because a
 * lost download or a reprint should never mean making new codes.
 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adminGet, adminToken, forget } from "@/lib/client/adminFetch";
import { MAX_HI_PEOPLE, parseHiPeople, parseHiRows, type HiPerson } from "@/lib/hiPeople";
import { letterUrl, qrSvg, type LetterRow } from "@/lib/hiPrint";
import { readSheetRows, SheetError } from "@/lib/sheetRows";
import {
  DEFAULT_PLACEMENT,
  MAX_SIZE,
  MIN_SIZE,
  PAPER_WIDTHS_CM,
  clampPlacement,
  presetPlacement,
  sizeWarning,
  printedCm,
  type Corner,
  type Placement,
} from "@/lib/pamphlet";
import {
  KitError,
  buildPrintKit,
  defaultFormats,
  loadDesign,
  releaseDesign,
  saveParts,
  type Design,
  type KitPart,
  type PamphletFormats,
} from "@/lib/client/printKit";
import { DEFAULT_TEXT, clampText, fillTemplate, type TextStyle } from "@/lib/pamphletText";
import { NameLineLayer, NameLinePanel, useShrunk, type LineBox, type Who } from "@/components/admin/campaign/NameLine";

type Props = {
  slug: string;
  name: string;
  /** People already in the campaign. */
  existing: number;
  /** Called after codes are created, so the campaign page refreshes its numbers. */
  onChanged: () => void;
  onShowPeople?: () => void;
};

type Parsed = { people: HiPerson[]; overflow: number; skipped: number; header: boolean };
type FileInfo = { name: string; kind: "xlsx" | "csv" | "text"; sheet: string | null; otherSheets: number };

const SAMPLE_CSV =
  "﻿Name,Company,Greeting name,Phone,Email\r\n" +
  "Dr. Rajesh Kumar Sharma,Sharma Forge,Rajesh,+91 98765 43210,rajesh@example.com\r\n" +
  "Aryan Kapoor,Kapoor Pumps,,,\r\n" +
  "Meera Shah,Shah Castings,,,\r\n";

const lettersUrl = (slug: string) => `/api/admin/marketing/people/letters?folder=${encodeURIComponent(slug)}`;

export function QrMaker({ slug, name, existing, onChanged, onShowPeople }: Props) {
  const [mode, setMode] = useState<"new" | "existing">(existing > 0 ? "existing" : "new");

  // step 1
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [fileInfo, setFileInfo] = useState<FileInfo | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [dragging, setDragging] = useState(false);

  // people already in the campaign
  const [existingRows, setExistingRows] = useState<LetterRow[] | null>(null);
  const [existingError, setExistingError] = useState<string | null>(null);

  // step 2
  const [design, setDesign] = useState<Design | null>(null);
  const [designError, setDesignError] = useState<string | null>(null);
  const [placement, setPlacement] = useState<Placement>(DEFAULT_PLACEMENT);
  const [printWidth, setPrintWidth] = useState(21);
  // The personal line ("Dear {name} Ji,") and which files each pamphlet is saved as.
  const [nameOn, setNameOn] = useState(true);
  const [nameStyle, setNameStyle] = useState<TextStyle>(DEFAULT_TEXT);
  const [formats, setFormats] = useState<PamphletFormats>({ pdf: true, picture: true });
  const [pageBusy, setPageBusy] = useState(false);

  // step 3
  const [stage, setStage] = useState<null | "creating" | "building" | "saving">(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ rows: LetterRow[]; created: number; parts: KitPart[] } | null>(null);
  const abort = useRef<AbortController | null>(null);

  // The people already here: fetched when asked for, so the page opens at once.
  useEffect(() => {
    if (mode !== "existing" || existingRows || existing === 0) return;
    let live = true;
    (async () => {
      const r = await adminGet<{ ok?: boolean; rows?: LetterRow[]; message?: string }>(lettersUrl(slug));
      if (!live) return;
      if (!r.ok || !r.body.ok) setExistingError(r.body.message ?? "Could not load the people in this campaign.");
      else setExistingRows(r.body.rows ?? []);
    })();
    return () => {
      live = false;
    };
  }, [mode, existing, existingRows, slug]);

  // Free the picture's memory when this card goes away or the design is replaced.
  useEffect(() => () => releaseDesign(design), [design]);

  const readFile = useCallback(async (file: File) => {
    setFileError(null);
    setParsed(null);
    setFileInfo(null);
    setMade(null);
    try {
      const sheet = readSheetRows(new Uint8Array(await file.arrayBuffer()), file.name);
      const p = parseHiRows(sheet.rows);
      if (!p.people.length) {
        setFileError(
          sheet.rows.length
            ? "No names were found. The first row should say what each column is (Name, Company, …), with a Name column."
            : "That file is empty."
        );
        return;
      }
      setParsed(p);
      setFileInfo({ name: file.name, kind: sheet.kind, sheet: sheet.sheet, otherSheets: sheet.otherSheets });
    } catch (e) {
      setFileError(e instanceof SheetError ? e.message : "That file could not be read. Save it as .xlsx or CSV and try again.");
    }
  }, []);

  const readTyped = useCallback((value: string) => {
    setText(value);
    setMade(null);
    const p = parseHiPeople(value);
    setParsed(p.people.length ? { ...p, skipped: 0 } : null);
    setFileInfo(p.people.length ? { name: "typed list", kind: "text", sheet: null, otherSheets: 0 } : null);
  }, []);

  async function pickDesign(file: File) {
    setDesignError(null);
    setPageBusy(true);
    try {
      const d = await loadDesign(file);
      setDesign(d);
      setPlacement(presetPlacement("bottom-right", 0.2, d.width, d.height));
      setNameStyle((t) => clampText(t, d.width, d.height));
      setFormats(defaultFormats(d));
      // A PDF knows how big its page is: take that as the printed width.
      if (d.pageWidthCm && d.pageWidthCm >= 3 && d.pageWidthCm <= 200) setPrintWidth(d.pageWidthCm);
    } catch (e) {
      setDesignError(e instanceof KitError ? e.message : "That file could not be read.");
    } finally {
      setPageBusy(false);
    }
  }

  /** Use another page of the uploaded PDF as the pamphlet. */
  async function changePage(n: number) {
    if (!design || design.source !== "pdf" || n === design.page) return;
    setDesignError(null);
    setPageBusy(true);
    try {
      const d = await loadDesign(design.file, n);
      setDesign(d);
      setPlacement((p) => clampPlacement(p, d.width, d.height));
      setNameStyle((t) => clampText(t, d.width, d.height));
      if (d.pageWidthCm && d.pageWidthCm >= 3 && d.pageWidthCm <= 200) setPrintWidth(d.pageWidthCm);
    } catch (e) {
      setDesignError(e instanceof KitError ? e.message : "That page could not be read.");
    } finally {
      setPageBusy(false);
    }
  }

  const parsedPeople = parsed?.people;
  const people = useMemo(() => (mode === "new" ? parsedPeople ?? [] : []), [mode, parsedPeople]);

  // Names to try the pamphlet with. Before anyone is added there is a made-up one, so it can be designed first.
  const previewPeople = useMemo<Who[]>(() => {
    const list: Who[] =
      mode === "new" ? people.map((p) => ({ name: p.name, company: p.company })) : (existingRows ?? []).map((r) => ({ name: r.name, company: r.company }));
    return list.length ? list : [{ name: "Aryan Kapoor", company: "Kapoor Pumps" }];
  }, [mode, people, existingRows]);
  const count = mode === "new" ? people.length : existingRows?.length ?? existing;
  const busy = stage !== null;

  // The QR drawn on the preview: the first person's, so the size is realistic.
  const sampleUrl = useMemo(() => {
    const first = mode === "new" ? people[0] : existingRows?.[0];
    const code = mode === "existing" && existingRows?.[0] ? existingRows[0].code : "K7M2XQ";
    return letterUrl({ name: first?.name ?? "Aryan Kapoor", code, greeting: first?.greeting ?? null });
  }, [mode, people, existingRows]);

  async function run() {
    setError(null);
    setMade(null);
    const ctl = new AbortController();
    abort.current = ctl;
    let rows: LetterRow[] = [];
    let created = 0;
    try {
      if (mode === "new") {
        if (!people.length) return;
        setStage("creating");
        const res = await fetch("/api/admin/marketing/people", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${await adminToken()}` },
          body: JSON.stringify({ style: "hi", people, folderSlug: slug }),
        });
        const d = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          message?: string;
          rows?: (LetterRow & { url?: string })[];
        };
        if (!res.ok || !d.ok || !d.rows) {
          setError(d.message ?? "Could not create the QR codes. Nothing was saved.");
          return;
        }
        rows = d.rows.map((r) => ({
          seq: r.seq,
          name: r.name,
          company: r.company,
          code: r.code,
          greeting: r.greeting,
          phone: r.phone,
          email: r.email,
        }));
        created = rows.length;
        // The campaign now has people: its numbers and the list must be re-read.
        forget("/api/admin/marketing/folders");
        onChanged();
      } else {
        rows = existingRows ?? [];
      }

      setStage("building");
      setProgress({ done: 0, total: rows.length });
      const parts = await buildPrintKit({
        rows,
        title: name,
        design: design
          ? { design, placement, text: nameOn && nameStyle.template.trim() ? nameStyle : null, formats, printWidthCm: printWidth }
          : null,
        signal: ctl.signal,
        onProgress: (p) => setProgress({ done: p.done, total: p.total }),
      });
      setStage("saving");
      await saveParts(parts);
      setMade({ rows, created, parts });
      if (mode === "new") {
        setParsed(null);
        setFileInfo(null);
        setText("");
        setTyping(false);
      }
    } catch (e) {
      const msg = e instanceof KitError ? e.message : "Something went wrong while making the files.";
      // The codes may already exist: say so, so nobody makes them twice.
      if (created > 0) {
        setMade({ rows, created, parts: [] });
        setError(`${created} QR codes were created and are tracked. ${msg} Use “Download again” to get the files.`);
      } else setError(msg);
    } finally {
      setStage(null);
      setProgress(null);
      abort.current = null;
    }
  }

  async function again() {
    if (!made) return;
    setError(null);
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      setStage("building");
      setProgress({ done: 0, total: made.rows.length });
      const parts = await buildPrintKit({
        rows: made.rows,
        title: name,
        design: design
          ? { design, placement, text: nameOn && nameStyle.template.trim() ? nameStyle : null, formats, printWidthCm: printWidth }
          : null,
        signal: ctl.signal,
        onProgress: (p) => setProgress({ done: p.done, total: p.total }),
      });
      setStage("saving");
      await saveParts(parts);
      setMade({ ...made, parts });
    } catch (e) {
      setError(e instanceof KitError ? e.message : "Something went wrong while making the files.");
    } finally {
      setStage(null);
      setProgress(null);
      abort.current = null;
    }
  }

  const canRun = !busy && (mode === "new" ? people.length > 0 : (existingRows?.length ?? 0) > 0);
  const label = design ? "pamphlets" : "QR codes";

  return (
    <section aria-labelledby="qrm-title" className="rounded-2xl border border-vpv-line bg-white shadow-sm">
      <style>{`
        @media (prefers-reduced-motion: no-preference) {
          .qrm-rise { animation: qrm-rise .5s cubic-bezier(.22,1,.36,1) both; }
          .qrm-pop  { animation: qrm-pop .55s cubic-bezier(.22,1,.36,1) both; }
          .qrm-bar  { transition: width .25s ease-out; }
        }
        @keyframes qrm-rise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
        @keyframes qrm-pop  { from { opacity: 0; transform: scale(.6); } to { opacity: 1; transform: none; } }
      `}</style>

      <div className="h-1 rounded-t-2xl bg-vpv-grad" aria-hidden />
      <div className="p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="qrm-title" className="text-[20px] font-semibold tracking-tight text-vpv-ink">
              Create QR codes for &ldquo;{name}&rdquo;
            </h2>
            <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-vpv-muted">
              One personal QR for each person. They are made inside this campaign, so every scan, visit and
              enquiry is tracked against that person from the first one. There is nothing to upload back.
            </p>
          </div>
          {existing > 0 && (
            <div role="group" aria-label="Which people" className="inline-flex rounded-full border border-vpv-line bg-vpv-canvas p-1">
              {(
                [
                  ["existing", `The ${existing} here`],
                  ["new", "Add more people"],
                ] as const
              ).map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={mode === k}
                  disabled={busy}
                  onClick={() => {
                    setMode(k);
                    setMade(null);
                    setError(null);
                  }}
                  className={`rounded-full px-4 py-1.5 text-[13px] font-semibold transition-colors ${
                    mode === k ? "bg-white text-vpv-blue shadow-sm" : "text-slate-500 hover:text-vpv-ink"
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* ── 1. who ───────────────────────────────────────────────── */}
        <Step n={1} title="Who are they for?" done={mode === "existing" ? existing > 0 : !!parsed}>
          {mode === "existing" ? (
            <p className="text-[13.5px] text-vpv-muted">
              {existingError ? (
                <span className="text-red-700">{existingError}</span>
              ) : (
                <>
                  <strong className="text-vpv-ink">{existingRows?.length ?? existing}</strong> people already have a QR in this
                  campaign. This makes the files for them again (a reprint, or the pamphlets): no new codes.
                </>
              )}
            </p>
          ) : (
            <>
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void readFile(f);
                }}
                className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-7 text-center transition-colors focus-within:ring-2 focus-within:ring-vpv-blue/40 ${
                  dragging ? "border-vpv-blue bg-vpv-tint" : "border-vpv-line bg-vpv-canvas hover:border-vpv-blue/60"
                }`}
              >
                <input
                  type="file"
                  accept=".xlsx,.csv,.tsv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="sr-only"
                  data-testid="people-file"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void readFile(f);
                    e.target.value = "";
                  }}
                />
                <span className="text-[14.5px] font-semibold text-vpv-ink">
                  {parsed ? "Choose a different file" : "Drop an Excel or CSV file here"}
                </span>
                <span className="text-[12.5px] text-vpv-muted">
                  or <span className="font-medium text-vpv-blue underline underline-offset-2">choose a file</span> · .xlsx or .csv
                </span>
              </label>

              <p className="mt-2 text-[12.5px] leading-relaxed text-vpv-muted">
                First row = column names: <strong className="font-medium text-vpv-ink">Name</strong> (needed),{" "}
                Company, Greeting name, Phone, Email. No header row? Column 1 is the name, the rest the company.{" "}
                <button
                  type="button"
                  onClick={() => {
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(new Blob([SAMPLE_CSV], { type: "text/csv;charset=utf-8" }));
                    a.download = "vpv-people-sample.csv";
                    a.click();
                  }}
                  className="font-medium text-vpv-blue underline underline-offset-2"
                >
                  Download a sample file
                </button>
              </p>

              {fileError && (
                <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] text-red-800">
                  {fileError}
                </p>
              )}

              {parsed && fileInfo && <PeoplePreview parsed={parsed} info={fileInfo} />}

              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setTyping((v) => !v)}
                  aria-expanded={typing}
                  className="text-[12.5px] font-medium text-vpv-muted underline underline-offset-2 hover:text-vpv-ink"
                >
                  {typing ? "Hide typing" : "Or type or paste the names instead"}
                </button>
                {typing && (
                  <textarea
                    value={text}
                    onChange={(e) => readTyped(e.target.value)}
                    rows={5}
                    placeholder={"Aryan Kapoor, Kapoor Pumps\nMeera Shah, Shah Castings\nR. Kulkarni"}
                    className="mt-2 w-full rounded-xl border border-vpv-line bg-white px-3 py-2 font-mono text-[13px] outline-none focus:border-vpv-blue"
                  />
                )}
              </div>
            </>
          )}
        </Step>

        {/* ── 2. pamphlet ─────────────────────────────────────────── */}
        <Step n={2} title="Put the QR, and their name, on your pamphlet" optional done={!!design}>
          {!design ? (
            <>
              <label className="flex cursor-pointer flex-wrap items-center gap-3 rounded-xl border border-vpv-line bg-vpv-canvas px-4 py-3 focus-within:ring-2 focus-within:ring-vpv-blue/40 hover:border-vpv-blue/60">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp,.pdf,application/pdf"
                  className="sr-only"
                  data-testid="design-file"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void pickDesign(f);
                    e.target.value = "";
                  }}
                />
                <span className="rounded-full border border-vpv-blue px-4 py-1.5 text-[13px] font-semibold text-vpv-blue">
                  {pageBusy ? "Reading your design…" : "Upload pamphlet design"}
                </span>
                <span className="text-[12.5px] text-vpv-muted">
                  PDF, PNG or JPG. Skip this to get just the QR codes. The file stays on this computer.
                </span>
              </label>
              {designError && (
                <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] text-red-800">
                  {designError}
                </p>
              )}
            </>
          ) : (
            <PlacementEditor
              design={design}
              placement={placement}
              onPlacement={setPlacement}
              printWidth={printWidth}
              onPrintWidth={setPrintWidth}
              sampleUrl={sampleUrl}
              nameOn={nameOn}
              onNameOn={setNameOn}
              nameStyle={nameStyle}
              onNameStyle={setNameStyle}
              people={previewPeople}
              onPage={(n) => void changePage(n)}
              pageBusy={pageBusy}
              designError={designError}
              onRemove={() => {
                setDesign(null);
                setDesignError(null);
              }}
            />
          )}
        </Step>

        {/* ── 3. make ─────────────────────────────────────────────── */}
        <Step n={3} title="Make them" last>
          <p className="text-[13.5px] leading-relaxed text-vpv-muted">
            {mode === "new" ? (
              <>
                {count > 0 ? (
                  <>
                    Makes <strong className="text-vpv-ink">{count}</strong> new QR code{count === 1 ? "" : "s"} in this campaign
                  </>
                ) : (
                  <>Add your people above, then make their QR codes</>
                )}
              </>
            ) : (
              <>
                Makes the files for the <strong className="text-vpv-ink">{count}</strong> people already here
              </>
            )}
            {design ? " and a pamphlet for each" : ""}, in one zip. Files are named like{" "}
            <span className="font-mono text-[12.5px] text-vpv-ink">007-aryan-kapoor-K7M2XQ</span>: the place on the stack,
            their name, their code.
          </p>

          {design && (
            <fieldset className="mt-4" data-testid="formats">
              <legend className="text-[13px] font-medium text-vpv-ink">Save each pamphlet as</legend>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {(
                  [
                    ["pdf", "PDF", "one file per person, ready to print"],
                    ["picture", design.ext === "png" ? "PNG picture" : "JPG picture", "the same pamphlet as an image"],
                  ] as const
                ).map(([k, l, hint]) => {
                  const only = formats[k] && !(k === "pdf" ? formats.picture : formats.pdf);
                  return (
                    <label
                      key={k}
                      className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-[13px] ${
                        formats[k] ? "border-vpv-blue bg-vpv-tint" : "border-vpv-line bg-white hover:bg-vpv-canvas"
                      } ${only ? "cursor-not-allowed" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={formats[k]}
                        disabled={only || busy}
                        onChange={(e) => setFormats({ ...formats, [k]: e.target.checked })}
                        data-testid={`fmt-${k}`}
                        className="h-4 w-4 accent-vpv-blue"
                      />
                      <span>
                        <span className="font-semibold text-vpv-ink">{l}</span>
                        <span className="ml-1.5 text-vpv-muted">{hint}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {formats.pdf && (
                <p className="mt-1.5 text-[12px] leading-relaxed text-vpv-muted">
                  PDFs are print-quality pages (300 dpi at the printed size), so they print exactly as the preview shows. The text in
                  them is part of the picture, not selectable.
                </p>
              )}
            </fieldset>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void run()}
              disabled={!canRun}
              data-testid="make"
              className="rounded-full bg-vpv-grad px-6 py-2.5 text-[14px] font-semibold text-white shadow-sm transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {stage === "creating"
                ? "Creating QR codes…"
                : stage === "building"
                  ? `Making ${label}…`
                  : stage === "saving"
                    ? "Saving the zip…"
                    : mode === "new"
                      ? `Create QR codes${design ? " & pamphlets" : ""} (.zip)`
                      : `Download ${label} (.zip)`}
            </button>
            {stage === "building" && (
              <button
                type="button"
                onClick={() => abort.current?.abort()}
                className="rounded-full border border-vpv-line px-4 py-2 text-[13px] font-semibold text-slate-700 hover:bg-vpv-canvas"
              >
                Cancel
              </button>
            )}
          </div>

          {progress && stage === "building" && (
            <div className="mt-3 max-w-md" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
              <div className="h-2 overflow-hidden rounded-full bg-vpv-tint">
                <div
                  className="qrm-bar h-full rounded-full bg-vpv-grad"
                  style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }}
                />
              </div>
              <p className="mt-1.5 text-[12.5px] tabular-nums text-vpv-muted">
                {progress.done} of {progress.total}
              </p>
            </div>
          )}

          {error && (
            <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] text-red-800">
              {error}
            </p>
          )}

          {made && (
            <div role="status" className="qrm-rise mt-4 flex gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4" data-testid="made">
              <span
                aria-hidden
                className="qrm-pop mt-0.5 grid h-7 w-7 flex-none place-items-center rounded-full bg-emerald-600 text-white"
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path d="M2.5 7.5 5.5 10.5 11.5 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-emerald-900">
                  {made.created > 0
                    ? `${made.created} QR code${made.created === 1 ? "" : "s"} created in “${name}”. Tracking has started.`
                    : `Files made for ${made.rows.length} people.`}
                </p>
                <p className="mt-0.5 text-[13px] leading-relaxed text-emerald-900/80">
                  {made.parts.length > 1
                    ? `Saved as ${made.parts.length} zips (a big run is split so each one opens). `
                    : made.parts.length === 1
                      ? "The zip is in your Downloads. "
                      : ""}
                  Nothing to upload back: when someone scans their QR it shows up under People.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void again()}
                    className="rounded-full border border-emerald-400 bg-white px-4 py-1.5 text-[12.5px] font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    Download again
                  </button>
                  {onShowPeople && (
                    <button
                      type="button"
                      onClick={onShowPeople}
                      className="rounded-full border border-emerald-400 bg-white px-4 py-1.5 text-[12.5px] font-semibold text-emerald-900 hover:bg-emerald-100"
                    >
                      See the people
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </Step>

        <p className="mt-6 border-t border-vpv-line pt-4 text-[12.5px] text-vpv-muted">
          Already have QR codes from another tool, such as LINK-2-QR? Upload that zip from the{" "}
          <a href="/admin/marketing/folders" className="font-medium text-vpv-blue underline underline-offset-2">
            Campaigns
          </a>{" "}
          page instead.
        </p>
      </div>
    </section>
  );
}

/* ── pieces ─────────────────────────────────────────────────────────────── */

function Step({
  n,
  title,
  optional,
  done,
  last,
  children,
}: {
  n: number;
  title: string;
  optional?: boolean;
  done?: boolean;
  last?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="relative mt-6 flex gap-4">
      <div className="flex flex-col items-center">
        <span
          aria-hidden
          className={`grid h-8 w-8 flex-none place-items-center rounded-full text-[14px] font-semibold text-white transition-all ${
            done ? "bg-emerald-600 shadow-[0_0_0_5px_rgba(5,150,105,.12)]" : "bg-vpv-grad shadow-[0_0_0_5px_rgba(20,104,216,.10)]"
          }`}
        >
          {done ? (
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M2.5 7.5 5.5 10.5 11.5 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : (
            n
          )}
        </span>
        {!last && <span aria-hidden className="mt-2 w-px flex-1 bg-vpv-line" />}
      </div>
      <div className="min-w-0 flex-1 pb-1">
        <h3 className="text-[15.5px] font-semibold text-vpv-ink">
          {title}
          {optional && <span className="ml-2 rounded-full bg-vpv-tint px-2 py-0.5 align-middle text-[11px] font-semibold text-vpv-blue">Optional</span>}
        </h3>
        <div className="mt-2.5">{children}</div>
      </div>
    </div>
  );
}

function PeoplePreview({ parsed, info }: { parsed: Parsed; info: FileInfo }) {
  const dupes = useMemo(() => {
    const seen = new Set<string>();
    let n = 0;
    for (const p of parsed.people) {
      const k = `${p.name.toLowerCase()}|${(p.company ?? "").toLowerCase()}`;
      if (seen.has(k)) n++;
      else seen.add(k);
    }
    return n;
  }, [parsed]);
  const shown = parsed.people.slice(0, 5);
  return (
    <div className="qrm-rise mt-3 rounded-xl border border-vpv-line bg-white" data-testid="people-preview">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-vpv-line px-4 py-2.5">
        <p className="text-[14px] font-semibold text-vpv-ink">
          {parsed.people.length} {parsed.people.length === 1 ? "person" : "people"} found
          <span className="ml-2 text-[12.5px] font-normal text-vpv-muted">
            {info.kind === "text" ? "from what you typed" : `in ${info.name}`}
            {info.sheet && info.otherSheets > 0 ? ` (sheet “${info.sheet}”; the other ${info.otherSheets} not read)` : ""}
          </span>
        </p>
        {!parsed.header && (
          <span className="text-[12px] text-amber-800">No header row: column 1 is read as the name</span>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[12.5px]">
          <thead className="text-vpv-muted">
            <tr>
              <th className="px-4 py-1.5 font-medium">Name</th>
              <th className="px-2 py-1.5 font-medium">Company</th>
              <th className="px-2 py-1.5 font-medium">Greeted as</th>
              <th className="px-2 py-1.5 font-medium">Phone</th>
              <th className="px-2 py-1.5 font-medium">Email</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p, i) => (
              <tr key={i} className="border-t border-vpv-line/70">
                <td className="px-4 py-1.5 font-medium text-vpv-ink">{p.name}</td>
                <td className="px-2 py-1.5 text-slate-600">{p.company ?? <Dash />}</td>
                <td className="px-2 py-1.5 text-slate-600">{p.greeting ?? <span className="text-slate-400">first name</span>}</td>
                <td className="px-2 py-1.5 text-slate-600">{p.phone ?? <Dash />}</td>
                <td className="px-2 py-1.5 text-slate-600">{p.email ?? <Dash />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {parsed.people.length > shown.length && (
        <p className="border-t border-vpv-line/70 px-4 py-1.5 text-[12px] text-vpv-muted">
          …and {parsed.people.length - shown.length} more
        </p>
      )}
      {(parsed.skipped > 0 || parsed.overflow > 0 || dupes > 0) && (
        <ul className="space-y-0.5 border-t border-amber-200 bg-amber-50 px-4 py-2 text-[12.5px] text-amber-900">
          {parsed.skipped > 0 && (
            <li>
              {parsed.skipped} row{parsed.skipped === 1 ? " had" : "s had"} no name and {parsed.skipped === 1 ? "was" : "were"} left out.
            </li>
          )}
          {parsed.overflow > 0 && (
            <li>
              {parsed.overflow} more than {MAX_HI_PEOPLE.toLocaleString("en-IN")} were left out. Upload them as a second file.
            </li>
          )}
          {dupes > 0 && (
            <li>
              {dupes} name{dupes === 1 ? " appears" : "s appear"} more than once. Each still gets its own QR; delete the repeats from the file if that is not what you want.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

const Dash = () => <span className="text-slate-300">—</span>;

/** The pamphlet with a QR square, and the person's name line, that can be dragged and resized. */
function PlacementEditor({
  design,
  placement,
  onPlacement,
  printWidth,
  onPrintWidth,
  sampleUrl,
  nameOn,
  onNameOn,
  nameStyle,
  onNameStyle,
  people,
  onPage,
  pageBusy,
  designError,
  onRemove,
}: {
  design: Design;
  placement: Placement;
  onPlacement: (p: Placement) => void;
  printWidth: number;
  onPrintWidth: (n: number) => void;
  sampleUrl: string;
  nameOn: boolean;
  onNameOn: (v: boolean) => void;
  nameStyle: TextStyle;
  onNameStyle: (t: TextStyle) => void;
  people: Who[];
  onPage: (n: number) => void;
  pageBusy: boolean;
  designError: string | null;
  onRemove: () => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [who, setWho] = useState(0);
  const [lineBox, setLineBox] = useState<LineBox | null>(null);
  const shownPerson = people[Math.min(who, people.length - 1)] ?? { name: "Aryan Kapoor" };
  const lineText = fillTemplate(nameStyle.template, shownPerson);
  const shrunk = useShrunk(nameOn, nameStyle, people, design.width, design.height);
  const drag = useRef<null | { kind: "move" | "size"; px: number; py: number; start: Placement }>(null);
  const ratio = design.width / design.height;
  const qr = useMemo(() => `data:image/svg+xml;utf8,${encodeURIComponent(qrSvg(sampleUrl))}`, [sampleUrl]);
  const warn = sizeWarning(placement, printWidth);
  const cm = printedCm(placement, printWidth, 29);

  const set = (p: Placement) => onPlacement(clampPlacement(p, design.width, design.height));

  const down = (kind: "move" | "size") => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { kind, px: e.clientX, py: e.clientY, start: placement };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    const box = stage.current?.getBoundingClientRect();
    if (!d || !box || !box.width) return;
    const dx = (e.clientX - d.px) / box.width;
    const dy = (e.clientY - d.py) / box.height;
    if (d.kind === "move") set({ ...d.start, x: d.start.x + dx, y: d.start.y + dy });
    else set({ ...d.start, size: d.start.size + Math.max(dx, (dy * box.height) / box.width) });
  };
  const up = () => {
    drag.current = null;
  };
  const key = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.02 : 0.005;
    const k = e.key;
    if (k === "ArrowLeft") set({ ...placement, x: placement.x - step });
    else if (k === "ArrowRight") set({ ...placement, x: placement.x + step });
    else if (k === "ArrowUp") set({ ...placement, y: placement.y - step });
    else if (k === "ArrowDown") set({ ...placement, y: placement.y + step });
    else if (k === "+" || k === "=") set({ ...placement, size: placement.size + step });
    else if (k === "-") set({ ...placement, size: placement.size - step });
    else return;
    e.preventDefault();
  };

  const corners: [Corner, string][] = [
    ["top-left", "Top left"],
    ["top-right", "Top right"],
    ["center", "Middle"],
    ["bottom-left", "Bottom left"],
    ["bottom-right", "Bottom right"],
  ];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div>
        <div
          ref={stage}
          className="relative mx-auto touch-none select-none overflow-hidden rounded-xl border border-vpv-line bg-slate-100 shadow-sm"
          style={{ aspectRatio: `${design.width} / ${design.height}`, width: `min(100%, ${Math.round(580 * ratio)}px)` }}
          data-testid="stage"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={design.url} alt="Your pamphlet design" draggable={false} className="absolute inset-0 h-full w-full" />
          {nameOn && (
            <NameLineLayer
              width={design.width}
              height={design.height}
              style={nameStyle}
              value={lineText}
              stage={stage}
              onStyle={onNameStyle}
              onBox={setLineBox}
            />
          )}
          <div
            role="group"
            tabIndex={0}
            aria-label="QR code position. Drag it, or use the arrow keys; plus and minus change its size."
            onPointerDown={down("move")}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onKeyDown={key}
            data-testid="qr-box"
            className="absolute cursor-move rounded-[3px] shadow-[0_2px_14px_rgba(11,61,145,.35)] outline outline-2 outline-vpv-blue focus-visible:outline-4"
            style={{
              left: `${placement.x * 100}%`,
              top: `${placement.y * 100}%`,
              width: `${placement.size * 100}%`,
              aspectRatio: "1 / 1",
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="" draggable={false} className="pointer-events-none h-full w-full" />
            <span
              onPointerDown={down("size")}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              aria-hidden
              data-testid="qr-handle"
              className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-white bg-vpv-blue shadow"
            />
          </div>
        </div>
        <p className="mt-2 text-center text-[12px] text-vpv-muted" data-testid="design-info">
          {design.name} ·{" "}
          {design.source === "pdf"
            ? `PDF page ${design.page} of ${design.pages} · ${design.width.toLocaleString("en-IN")} × ${design.height.toLocaleString("en-IN")} px (${design.dpi} dpi)`
            : `${design.width.toLocaleString("en-IN")} × ${design.height.toLocaleString("en-IN")} px`}
        </p>
        {design.source === "pdf" && design.pages > 1 && (
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[12.5px] text-vpv-muted" data-testid="pdf-pages">
            <span>Use page</span>
            <button
              type="button"
              aria-label="Previous page"
              disabled={pageBusy || design.page <= 1}
              onClick={() => onPage(design.page - 1)}
              className="rounded-lg border border-vpv-line px-2.5 py-0.5 font-semibold text-slate-700 hover:bg-vpv-canvas disabled:opacity-40"
            >
              ‹
            </button>
            <span className="tabular-nums text-vpv-ink">
              {design.page} / {design.pages}
            </span>
            <button
              type="button"
              aria-label="Next page"
              disabled={pageBusy || design.page >= design.pages}
              onClick={() => onPage(design.page + 1)}
              className="rounded-lg border border-vpv-line px-2.5 py-0.5 font-semibold text-slate-700 hover:bg-vpv-canvas disabled:opacity-40"
            >
              ›
            </button>
            <span>{pageBusy ? "Reading…" : "(one page is used as the pamphlet)"}</span>
          </div>
        )}
        {designError && (
          <p role="alert" className="mt-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] text-red-800">
            {designError}
          </p>
        )}
      </div>

      <div className="space-y-4">
        <NameLinePanel
          on={nameOn}
          onOn={onNameOn}
          style={nameStyle}
          onStyle={onNameStyle}
          printWidth={printWidth}
          box={lineBox}
          people={people}
          who={who}
          onWho={setWho}
          shrunk={shrunk}
          width={design.width}
          height={design.height}
        />

        <div>
          <p className="text-[13px] font-medium text-vpv-ink">QR code: where</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {corners.map(([c, l]) => (
              <button
                key={c}
                type="button"
                onClick={() => set(presetPlacement(c, placement.size, design.width, design.height))}
                className="rounded-full border border-vpv-line px-3 py-1 text-[12.5px] font-medium text-slate-700 hover:border-vpv-blue/60 hover:bg-vpv-canvas"
              >
                {l}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[12px] text-vpv-muted">Or drag the square on the picture.</p>
        </div>

        <label className="block">
          <span className="flex items-baseline justify-between text-[13px] font-medium text-vpv-ink">
            QR size <span className="font-normal tabular-nums text-vpv-muted">{cm.code.toFixed(1)} cm on paper</span>
          </span>
          <input
            type="range"
            min={Math.round(MIN_SIZE * 100)}
            max={Math.round(MAX_SIZE * 100)}
            value={Math.round(placement.size * 100)}
            onChange={(e) => set({ ...placement, size: Number(e.target.value) / 100 })}
            className="mt-1.5 w-full accent-vpv-blue"
            aria-label="QR size"
          />
        </label>

        <div>
          <p className="text-[13px] font-medium text-vpv-ink">Printed width of the pamphlet</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {PAPER_WIDTHS_CM.map((p) => (
              <button
                key={p.label}
                type="button"
                aria-pressed={printWidth === p.cm}
                onClick={() => onPrintWidth(p.cm)}
                className={`rounded-full border px-3 py-1 text-[12.5px] font-medium ${
                  printWidth === p.cm ? "border-vpv-blue bg-vpv-tint text-vpv-blue" : "border-vpv-line text-slate-700 hover:bg-vpv-canvas"
                }`}
              >
                {p.label}
              </button>
            ))}
            <span className="inline-flex items-center gap-1 text-[12.5px] text-vpv-muted">
              <input
                type="number"
                min={3}
                max={200}
                step={0.1}
                value={printWidth}
                onChange={(e) => onPrintWidth(Number(e.target.value))}
                className="w-16 rounded-lg border border-vpv-line px-2 py-1 text-[13px] tabular-nums"
                aria-label="Printed width in centimetres"
              />
              cm
            </span>
          </div>
        </div>

        {warn ? (
          <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12.5px] leading-relaxed text-amber-900">
            {warn}
          </p>
        ) : (
          <p className="text-[12px] leading-relaxed text-vpv-muted">
            A white border is kept around each code, so it scans on any colour. Keep it at least 2 cm wide.
          </p>
        )}

        <button
          type="button"
          onClick={onRemove}
          className="text-[12.5px] font-medium text-vpv-muted underline underline-offset-2 hover:text-red-700"
        >
          Use a different design, or skip the pamphlet
        </button>
      </div>
    </div>
  );
}
