"use client";

import { previewUrl } from "@/lib/scenePreview";
import ScenePreviewImg from "@/components/ScenePreviewImg";
import { useEntitlements } from "@/lib/useEntitlements";
import { ROLLOUT } from "@/lib/entitlements";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase, publicUrl, publicUrlIn } from "@/lib/supabase";
import type { Hotspot, HotspotAction, Scene, Tour } from "@/lib/types";
import { resolveHotspotFx } from "@/lib/types";
import PanoramaViewer from "@/components/panorama/PanoramaViewer";
import FlatViewer from "@/components/panorama/FlatViewer";
import MenuOverlay from "@/components/viewer/MenuOverlay";
import { playHotspotSound } from "@/lib/soundEffects";
import { useAutoTour } from "@/lib/useAutoTour";
import { dividerUnitKey, hiddenByCollapse, isDivider, unitKey } from "@/lib/units";
import { Ruler } from "lucide-react";
import { loadOfflineTour } from "@/lib/offlineTourData";
import MeasureTool from "@/components/viewer/MeasureTool";
import { trackEvent, getSessionId } from "@/lib/analytics";
import {
  startPresentationSession,
  savePresentationRecording,
} from "@/lib/presentationSession";
import {
  startRecording,
  isRecordingSupported,
  type ActiveRecorder,
} from "@/lib/presentationRecorder";
import {
  recordStop,
  markTrailingCaptured,
  requestVerdict,
  TRAILING_SECONDS,
} from "@/lib/recordingStops";
import { TranslationProvider, useT } from "@/lib/TranslationContext";
import SubtitleOverlay from "@/components/viewer/SubtitleOverlay";
import ViewerPill from "@/components/viewer/ViewerPill";
import PremiumInfoCard from "@/components/viewer/PremiumInfoCard";
import TitleChip from "@/components/viewer/TitleChip";
import ViewerLogoBadge from "@/components/viewer/ViewerLogoBadge";
import CompanyBrand from "@/components/viewer/CompanyBrand";
import { normalizeCompanyText } from "@/lib/headerFonts";

type Props = {
  tour: Tour;
  scenes: Scene[];
  hideControls?: boolean;
  autoplay?: boolean;
  /** Scene id to open on first mount. Falls back to scenes[0] when
   *  not supplied or not found in the scene list. Used by cross-tour
   *  nav hotspots that pass `?scene=…` in the URL. */
  initialSceneId?: string | null;
};

/** Per-scene audio chip — floats near the bottom-right control pill and
 *  only renders when the active scene has an ambient clip.
 *    single click  = mute / unmute the audio
 *    double click  = play / pause the audio
 *  Uses a click-then-wait pattern to distinguish the two intents. */
function SceneAudioChip({
  muted,
  paused,
  onMuteToggle,
  onPlayPauseToggle,
}: {
  muted: boolean;
  paused: boolean;
  onMuteToggle: () => void;
  onPlayPauseToggle: () => void;
}) {
  const clickTimer = useRef<number | null>(null);
  function handleClick() {
    if (clickTimer.current) {
      window.clearTimeout(clickTimer.current);
      clickTimer.current = null;
      onPlayPauseToggle();
    } else {
      clickTimer.current = window.setTimeout(() => {
        clickTimer.current = null;
        onMuteToggle();
      }, 240);
    }
  }
  const label = paused
    ? "Audio paused · double-click to play"
    : muted
      ? "Audio muted · click to unmute"
      : "Audio on · click to mute, double-click to pause";
  const iconColor = paused
    ? "text-vpv-navy"
    : muted
      ? "text-vpv-muted"
      : "text-vpv-blue";
  return (
    <button
      onClick={handleClick}
      title={label}
      aria-label={label}
      className="absolute bottom-24 right-4 z-30 w-12 h-12 rounded-full grid place-items-center bg-white/85 hover:bg-white border border-white/70 backdrop-blur-xl shadow-[0_10px_30px_-10px_rgba(11,61,145,0.4)] hover:scale-105 transition-transform"
    >
      {paused ? (
        // paused → show a play icon (audio is halted)
        <span className="grid place-items-center">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="currentColor"
            className={iconColor}
          >
            <path d="M8 5v14l11-7z" />
          </svg>
        </span>
      ) : muted ? (
        // muted → speaker with a slash
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={iconColor}
        >
          <polygon
            points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"
            fill="currentColor"
          />
          <line x1="23" y1="9" x2="17" y2="15" />
          <line x1="17" y1="9" x2="23" y2="15" />
        </svg>
      ) : (
        // playing → speaker with sound waves
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={iconColor}
        >
          <polygon
            points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"
            fill="currentColor"
          />
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
        </svg>
      )}
    </button>
  );
}

/** Recording indicator — small pulsing red dot that expands to
 *  "Recording" on hover. Shown while the org's auto-record is capturing. */
function RecordingDot() {
  return (
    <div
      className="group flex items-center gap-1.5 rounded-full bg-white/85 backdrop-blur-xl border border-white/70 text-[11px] font-medium text-rose-600 shadow-[0_8px_22px_-10px_rgba(11,61,145,0.35)] overflow-hidden transition-all duration-300"
      style={{ height: 36 }}
      title="This session is being recorded"
    >
      <span className="w-9 h-9 grid place-items-center shrink-0">
        <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
      </span>
      <span className="max-w-0 group-hover:max-w-[120px] group-hover:pr-3 whitespace-nowrap transition-all duration-300 -ml-1">
        Recording
      </span>
    </div>
  );
}

/** The recording indicator plus the rep's Stop control. During the
 *  trailing window (after Stop is confirmed) the Stop button is replaced
 *  by a countdown so the rep can see the recording is still running and
 *  why. See /terms#recording-ai. */
function RecordingControls({
  stoppingIn,
  onStop,
}: {
  stoppingIn: number | null;
  onStop: () => void;
}) {
  if (stoppingIn !== null) {
    return (
      <div
        className="flex items-center gap-2 rounded-full bg-amber-50/95 backdrop-blur-xl border border-amber-300 px-3 text-[11px] font-medium text-amber-800 shadow-[0_8px_22px_-10px_rgba(11,61,145,0.35)]"
        style={{ height: 36 }}
        title="Still recording for a few seconds so your MD can hear why the recording stopped"
      >
        <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse shrink-0" />
        <span className="whitespace-nowrap">
          Stopping in {stoppingIn}s
        </span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1.5">
      <RecordingDot />
      <button
        type="button"
        onClick={onStop}
        className="flex items-center gap-1.5 rounded-full bg-white/85 hover:bg-white backdrop-blur-xl border border-white/70 px-3 text-[11px] font-medium text-slate-700 shadow-[0_8px_22px_-10px_rgba(11,61,145,0.35)] transition-colors"
        style={{ height: 36 }}
        title="Stop recording this meeting"
      >
        <span className="w-2.5 h-2.5 rounded-sm bg-slate-700 shrink-0" />
        <span className="whitespace-nowrap">Stop</span>
      </button>
    </div>
  );
}

/** Map a stored language code to a BCP-47 tag for the speech engine.
 *  Indian locales bias toward -IN which the Web Speech API supports well. */
function bcpForLang(code: string): string {
  const map: Record<string, string> = {
    en: "en-IN",
    hi: "hi-IN",
    mr: "mr-IN",
    gu: "gu-IN",
    ta: "ta-IN",
    te: "te-IN",
    bn: "bn-IN",
    pa: "pa-IN",
  };
  return map[code] ?? "en-IN";
}

/** Look and motion of the bottom scene strip's tiles. Plain CSS (not
 *  Tailwind classes) because a tile has several things changing together on
 *  hover, all on one easing curve: lift, shadow, border, the name's glass,
 *  colour, and its unfolding. Only transform and opacity-like properties are
 *  animated on the tile itself; hover styles apply to mouse pointers only
 *  (a touch screen has no hover), and motion is off for people who ask
 *  their device for reduced motion. */
const STRIP_TILE_CSS = `
.vpv-tile{
  transition:transform 360ms cubic-bezier(.22,1,.36,1),box-shadow 360ms cubic-bezier(.22,1,.36,1),border-color 240ms ease;
  will-change:transform;
}
.vpv-tile-name{
  background-color:rgba(255,255,255,.55);
  color:#0B3D91;
  line-height:1.3;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  max-height:1.75em;
  -webkit-backdrop-filter:blur(10px) saturate(1.3);backdrop-filter:blur(10px) saturate(1.3);
  text-shadow:0 1px 2px rgba(255,255,255,.55);
  transition:background-color 380ms cubic-bezier(.22,1,.36,1),color 260ms ease,max-height 380ms cubic-bezier(.22,1,.36,1),backdrop-filter 380ms ease,-webkit-backdrop-filter 380ms ease;
}
.vpv-tile-name.is-active{background-color:rgba(20,104,216,.72);color:#fff;text-shadow:none}
@media (hover:hover) and (pointer:fine){
  .vpv-tile:hover,.vpv-tile:focus-visible{
    transform:translateY(-4px) scale(1.06);
    z-index:2;
    border-color:#1468D8;
    box-shadow:0 14px 26px -12px rgba(20,104,216,.65);
  }
  .vpv-tile:hover .vpv-tile-name,.vpv-tile:focus-visible .vpv-tile-name{
    display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;
    white-space:normal;overflow-wrap:anywhere;
    max-height:3.05em;
  }
  .vpv-tile:hover .vpv-tile-name:not(.is-active),.vpv-tile:focus-visible .vpv-tile-name:not(.is-active){
    background-color:rgba(255,255,255,.3);
    color:#1468D8;
    font-weight:600;
    -webkit-backdrop-filter:blur(3px) saturate(1.5) brightness(1.2);backdrop-filter:blur(3px) saturate(1.5) brightness(1.2);
    text-shadow:0 0 5px rgba(255,255,255,1),0 0 9px rgba(255,255,255,.85),0 1px 1px rgba(255,255,255,.9);
  }
}
@media (prefers-reduced-motion:reduce){
  .vpv-tile,.vpv-tile-name{transition:none}
  .vpv-tile:hover,.vpv-tile:focus-visible{transform:none}
}
`;

/**
 * Public entry — hosts the TranslationProvider so every child can
 * synchronously translate strings via useT(). We fetch hotspots for
 * the whole tour just once (for translation coverage), then hand the
 * inner player its own hotspot state as usual.
 */
export default function TourPlayer(props: Props) {
  const [tourHotspots, setTourHotspots] = useState<Hotspot[]>([]);
  useEffect(() => {
    (async () => {
      const sceneIds = props.scenes.map((s) => s.id);
      if (sceneIds.length === 0) return;
      let rows: Hotspot[] = [];
      try {
        const { data } = await supabase
          .from("hotspots")
          .select("label, info_title, info_body, pdf_name")
          .in("scene_id", sceneIds);
        rows = (data ?? []) as unknown as Hotspot[];
      } catch {
        // network error — fall through to snapshot
      }
      if (rows.length === 0) {
        const snap = loadOfflineTour(props.tour.id);
        if (snap) {
          rows = snap.hotspots.filter((h) =>
            sceneIds.includes(h.scene_id)
          ) as unknown as Hotspot[];
        }
      }
      setTourHotspots(rows);
    })();
  }, [props.scenes, props.tour.id]);

  return (
    <TranslationProvider
      tour={props.tour}
      scenes={props.scenes}
      hotspots={tourHotspots}
    >
      <TourPlayerInner {...props} />
    </TranslationProvider>
  );
}

function TourPlayerInner({
  tour,
  scenes,
  hideControls = false,
  autoplay = false,
  initialSceneId,
}: Props) {
  const { t, sourceLang, hasSubtitles } = useT();
  // The recording effect below is set up once; it reads the language when recording starts.
  const sourceLangRef = useRef(sourceLang);
  sourceLangRef.current = sourceLang;
  // Seed activeSceneId from initialSceneId when it matches a scene we
  // know about, otherwise fall back to the first scene in order.
  const resolveInitial = (list: Scene[]): string | null => {
    if (initialSceneId && list.some((s) => s.id === initialSceneId)) {
      return initialSceneId;
    }
    return list[0]?.id ?? null;
  };
  const [activeSceneId, setActiveSceneId] = useState<string | null>(() =>
    resolveInitial(scenes)
  );
  // Track whether the user (or an action) has moved past the initial
  // scene. We only auto-apply `initialSceneId` BEFORE they navigate, so
  // a late-arriving URL param can still correct the landing scene
  // without overriding a user-chosen one later.
  const userNavigatedRef = useRef(false);

  // Scenes are fetched asynchronously in the parent page, so on first mount
  // this component often receives scenes=[]. When the real list — or a
  // late `initialSceneId` from the URL — arrives, honour it (as long as
  // the user hasn't manually clicked away yet). Falls back to the first
  // scene if the id doesn't exist in this tour.
  useEffect(() => {
    if (userNavigatedRef.current || scenes.length === 0) return;
    if (
      initialSceneId &&
      scenes.some((s) => s.id === initialSceneId) &&
      activeSceneId !== initialSceneId
    ) {
      setActiveSceneId(initialSceneId);
    } else if (!activeSceneId) {
      setActiveSceneId(scenes[0].id);
    }
  }, [scenes, initialSceneId, activeSceneId]);
  const [allHotspots, setAllHotspots] = useState<Hotspot[]>([]);
  const [infoModal, setInfoModal] = useState<Hotspot | null>(null);
  // Where the info card should anchor its connector arm — the point in the
  // stage where the user clicked the hotspot (stage-relative px). Falls back
  // to stage centre if we somehow don't have a click position.
  const [cardAnchor, setCardAnchor] = useState<{ x: number; y: number } | null>(
    null
  );
  // The scene stage element + its measured size, so the premium card can
  // position itself and draw the connector line within it.
  const stageRef = useRef<HTMLDivElement | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({
    w: 0,
    h: 0,
  });
  const [videoModal, setVideoModal] = useState<Hotspot | null>(null);
  const [pdfModal, setPdfModal] = useState<Hotspot | null>(null);
  const [audioPopup, setAudioPopup] = useState<Hotspot | null>(null);
  // Cross-tour nav guard — set when a hotspot points at a tour the
  // viewer can't open. Shown as a dismissible overlay message.
  const [crossTourError, setCrossTourError] = useState<{
    tourId: string;
    reason: "not-allowed" | "not-found";
  } | null>(null);
  const router = useRouter();
  // Ref for the panorama viewer's zoom-reset function.
  const zoomResetRef = useRef<null | (() => void)>(null);
  // Measure tool state + click-capture promise handoff
  const [measureOn, setMeasureOn] = useState(false);
  // Calibrate can update a scene's camera_height at runtime. `scenes` is a
  // prop so we can't mutate it — store an override keyed by scene id.
  const [heightOverride, setHeightOverride] = useState<Record<string, number>>(
    {}
  );
  const measurePendingRef = useRef<null | ((p: {
    yaw: number;
    pitch: number;
    x: number;
    y: number;
  } | null) => void)>(null);
  const screenToYawPitchRef = useRef<null | ((
    x: number,
    y: number
  ) => { yaw: number; pitch: number } | null)>(null);
  function requestMeasurePoint() {
    return new Promise<{ yaw: number; pitch: number; x: number; y: number } | null>(
      (resolve) => {
        measurePendingRef.current = resolve;
      }
    );
  }

  // Detect the ?fullscreen=1 query flag — set when the editor opens this
  // route in a new tab. If true, we show a close button that ends the tab.
  const isFullscreenTab =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("fullscreen") === "1";
  // Don't count editor previews as real analytics events — otherwise
  // the owner's own testing inflates the numbers.
  const isEditorPreview =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("preview") === "1";
  const analyticsOn = !isEditorPreview;

  // Organization name for the title chip — one small fetch per tour.
  const [orgName, setOrgName] = useState<string | null>(null);
  useEffect(() => {
    const orgId = (tour as unknown as { org_id?: string | null }).org_id;
    if (!orgId) return;
    (async () => {
      const { data } = await supabase
        .from("organizations")
        .select("name")
        .eq("id", orgId)
        .maybeSingle();
      if (data) setOrgName((data as { name: string }).name);
    })();
  }, [tour]);

  // Session boundaries — fires once per tab lifetime.
  useEffect(() => {
    if (!analyticsOn) return;
    trackEvent(tour.id, "session_start");
    const onLeave = () => trackEvent(tour.id, "session_end");
    window.addEventListener("beforeunload", onLeave);
    return () => {
      onLeave();
      window.removeEventListener("beforeunload", onLeave);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour.id, analyticsOn]);

  // Presenter capture — GPS location on start, and (if the org enabled
  // auto-record) voice recording + live transcript for the whole session.
  // Only runs for presenter-led sessions (opened with ?presenter=<uid>).
  const [recording, setRecording] = useState(false);
  // Manual recording mode: prompt opens at the start of the session and the
  // sales rep chooses whether to record. The refs let the two buttons on the
  // popup trigger start/skip inside the effect's scope.
  const [recordingPromptOpen, setRecordingPromptOpen] = useState(false);
  const beginRecordingRef = useRef<(() => Promise<void>) | null>(null);
  const skipRecordingRef = useRef<(() => void) | null>(null);
  // Stopping a recording mid-meeting. The rep confirms on a popup, then
  // VPV keeps recording for TRAILING_SECONDS so the MD can hear what was
  // said around the stop. See /terms#recording-ai.
  const [stopPromptOpen, setStopPromptOpen] = useState(false);
  const [stoppingIn, setStoppingIn] = useState<number | null>(null);
  const confirmStopRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!analyticsOn || typeof window === "undefined") return;
    const qs = new URLSearchParams(window.location.search);
    const presenterId = qs.get("presenter");
    if (!presenterId) return; // only sales-led sessions are tracked here
    // Optional client the presenter is pitching to — comes from the
    // sales dashboard's client picker.
    const clientId = qs.get("client") || null;
    const sessionId = getSessionId();
    const orgId = (tour as unknown as { org_id?: string | null }).org_id ?? null;

    let recorder: ActiveRecorder | null = null;
    let cancelled = false;
    let saved = false;
    let autosaveTimer: number | undefined;

    const beginRecording = async () => {
      setRecordingPromptOpen(false);
      if (!isRecordingSupported()) return;
      try {
        recorder = await startRecording(bcpForLang(sourceLangRef.current));
        if (cancelled) {
          recorder.cancel();
          recorder = null;
          return;
        }
        setRecording(true);
        // Periodic autosave — a presentation tab is usually CLOSED when the
        // presenter is done, which cancels an on-close upload. So we flush
        // the audio + transcript every 20s; whatever was captured up to the
        // last flush survives even an abrupt close.
        autosaveTimer = window.setInterval(() => {
          if (!recorder) return;
          const snap = recorder.snapshot();
          if (snap.durationSec < 3) return;
          savePresentationRecording({
            sessionId,
            blob: snap.blob,
            transcript: snap.transcript,
            durationSec: snap.durationSec,
          }).catch(() => {});
        }, 20000);
      } catch {
        /* mic permission denied — silently continue without recording */
      }
    };
    const skipRecording = () => {
      setRecordingPromptOpen(false);
    };

    // The rep pressed Stop and confirmed it. We do three things, in this
    // order, because each must survive the next one failing:
    //   1. Log the stop NOW, so a closed tab still leaves the MD a record.
    //   2. Keep recording for TRAILING_SECONDS, counting down in the UI,
    //      so the MD can hear what was said around the stop.
    //   3. Finalise the recording and flag the trailing window complete.
    let trailingTimer: number | undefined;
    let countdownTimer: number | undefined;
    const confirmStop = () => {
      if (!recorder || saved) return;
      setStopPromptOpen(false);
      const offsetSec = recorder.snapshot().durationSec;
      let stopId: string | null = null;
      if (orgId && presenterId) {
        void recordStop({
          orgId,
          sessionId,
          tourId: tour.id,
          presenterId,
          clientId,
          stopOffsetSec: offsetSec,
        }).then((id) => {
          stopId = id;
        });
      }
      // Count the window down for the rep so the wait is not a mystery.
      setStoppingIn(TRAILING_SECONDS);
      countdownTimer = window.setInterval(() => {
        setStoppingIn((v) => (v === null ? null : Math.max(0, v - 1)));
      }, 1000);
      trailingTimer = window.setTimeout(() => {
        if (countdownTimer) window.clearInterval(countdownTimer);
        countdownTimer = undefined;
        setStoppingIn(null);
        void (async () => {
          // finalize() uploads the audio and the transcript. The verdict
          // pass reads that transcript, so it has to run after.
          await finalize();
          if (stopId) {
            await markTrailingCaptured(stopId, offsetSec);
            requestVerdict(stopId);
          }
        })();
      }, TRAILING_SECONDS * 1000);
    };

    beginRecordingRef.current = beginRecording;
    skipRecordingRef.current = skipRecording;
    confirmStopRef.current = confirmStop;

    (async () => {
      // 1) GPS — always, whatever the recording mode.
      startPresentationSession({
        sessionId,
        tourId: tour.id,
        orgId,
        presenterId,
        clientId,
      }).catch(() => {});

      // 2) Voice — decide between Auto and Manual modes. Meeting recording
      //    is not released yet (lib/entitlements.ts), so nothing is recorded
      //    until it is rolled out.
      if (ROLLOUT.meeting_recording.tier === "hidden") return;
      if (!orgId || !isRecordingSupported()) return;
      const { data: org } = await supabase
        .from("organizations")
        .select("recording_mode, auto_record")
        .eq("id", orgId)
        .maybeSingle();
      if (cancelled || !org) return;
      const row = org as {
        recording_mode?: "auto" | "manual" | null;
        auto_record?: boolean | null;
      };
      // recording_mode is authoritative; fall back to the legacy boolean if
      // the migration has not yet run on this database.
      const mode: "auto" | "manual" =
        row.recording_mode === "manual"
          ? "manual"
          : row.recording_mode === "auto"
            ? "auto"
            : row.auto_record
              ? "auto"
              : "manual";
      if (mode === "auto") {
        await beginRecording();
      } else {
        setRecordingPromptOpen(true);
      }
    })();

    async function finalize() {
      if (!recorder || saved) return;
      saved = true;
      if (autosaveTimer) window.clearInterval(autosaveTimer);
      const r = recorder;
      recorder = null;
      setRecording(false);
      setStoppingIn(null);
      try {
        const out = await r.stop();
        await savePresentationRecording({
          sessionId,
          blob: out.blob,
          transcript: out.transcript,
          durationSec: out.durationSec,
        });
      } catch {
        /* best-effort */
      }
    }

    // Save on tab close / navigation away.
    const onHide = () => {
      finalize();
    };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("beforeunload", onHide);
    return () => {
      cancelled = true;
      if (trailingTimer) window.clearTimeout(trailingTimer);
      if (countdownTimer) window.clearInterval(countdownTimer);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("beforeunload", onHide);
      finalize();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour.id, analyticsOn]);

  // scene_view — debounced 300ms so auto-tour rapid-fire scene switches
  // collapse into a single event per scene.
  useEffect(() => {
    if (!analyticsOn || !activeSceneId) return;
    trackEvent(
      tour.id,
      "scene_view",
      { scene_id: activeSceneId },
      300
    );
  }, [tour.id, activeSceneId, analyticsOn]);
  const [autoPlaying, setAutoPlaying] = useState(
    autoplay || (tour.auto_tour_enabled ?? false)
  );
  // Not released yet (lib/entitlements.ts): auto-play, background audio and
  // subtitles stay off for visitors until they are rolled out.
  const ent = useEntitlements();
  const autoTourOk = ent.ready && !ent.hidden("auto_tour");
  const audioOk = ent.ready && !ent.hidden("audio_narration");
  const subsOk = ent.ready && !ent.hidden("subtitles_translations");

  const active = useMemo(
    () => scenes.find((s) => s.id === activeSceneId) ?? null,
    [scenes, activeSceneId]
  );

  // Resolve tour-wide hotspot micro-interaction flags once (default all ON).
  const hotspotFx = useMemo(() => resolveHotspotFx(tour), [tour]);

  useEffect(() => {
    if (!scenes.length) return;
    const sceneIds = scenes.map((s) => s.id);
    (async () => {
      // Try Supabase first. On any failure OR empty result, fall back
      // to the offline snapshot saved by "Download for offline". This
      // is what makes info popups, video hotspots, audio hotspots and
      // every interactive marker keep working end-to-end offline.
      let rows: Hotspot[] = [];
      try {
        const { data } = await supabase
          .from("hotspots")
          .select("*")
          .in("scene_id", sceneIds);
        rows = (data ?? []) as Hotspot[];
      } catch {
        // network error — fall through to snapshot
      }
      if (rows.length === 0) {
        const snap = loadOfflineTour(tour.id);
        if (snap) {
          rows = snap.hotspots.filter((h) => sceneIds.includes(h.scene_id));
          if (rows.length > 0) {
            console.info(
              "[offline] serving hotspots from local snapshot:",
              rows.length
            );
          }
        }
      }
      setAllHotspots(rows);
    })();
  }, [scenes, tour.id]);

  // Set of scene ids the viewer actually has access to. On BASIC-plan
  // tours the parent only receives the first N scenes (the rest are
  // filtered server-side by `public_tour_scenes`), so any nav hotspot
  // pointing at a scene outside this set would silently do nothing on
  // click — confusing. We drop those hotspots entirely instead, so
  // the viewer sees nothing to click on in the first place.
  const visibleSceneIds = useMemo(
    () => new Set(scenes.map((s) => s.id)),
    [scenes]
  );

  const hotspots = useMemo(
    () =>
      allHotspots.filter((h) => {
        // Hide same-tour nav hotspots whose target isn't in the visible
        // scene list. Cross-tour nav (nav_tour_id set) still works —
        // the target is in a DIFFERENT tour and `visibleSceneIds` only
        // speaks about this one.
        if (
          h.target_scene_id &&
          !h.nav_tour_id &&
          !visibleSceneIds.has(h.target_scene_id)
        ) {
          return false;
        }
        if (h.scene_id === activeSceneId) return true;
        if (!h.is_master) return false;
        const allow = h.master_scene_ids;
        if (allow && allow.length > 0)
          return activeSceneId ? allow.includes(activeSceneId) : false;
        return true;
      }),
    [allHotspots, activeSceneId, visibleSceneIds]
  );

  // Auto-tour is paused whenever any modal is showing (info/video/pdf), so a
  // showcased hotspot's popup blocks the scene from advancing until the user
  // closes it.
  const autoTourPaused =
    !!infoModal || !!videoModal || !!pdfModal;

  useAutoTour({
    playing: autoTourOk && autoPlaying && scenes.length > 1,
    paused: autoTourPaused,
    tour,
    scenes,
    activeScene: active,
    hotspots,
    // Auto-tour advances = cinematic fly-through.
    onAdvance: (nextId) =>
      navigateTo(nextId, { cinematic: true, effectOverride: "warp" }),
    onFireHotspot: (h) => {
      onHotspotClick(h);
      const dur = Math.max(1, h.auto_tour_showcase_duration ?? 5) * 1000;
      window.setTimeout(() => {
        setInfoModal(null);
        setVideoModal(null);
        setPdfModal(null);
        setAudioPopup(null);
      }, dur);
    },
  });

  // Ambient audio — tour-level overrides scene-level, so it plays continuously
  // across scene switches.
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const isTourLevel = !!tour.ambient_audio_url;
  const ambientUrl = !audioOk
    ? null
    : isTourLevel
      ? tour.ambient_audio_url
      : active?.ambient_audio_url ?? null;
  const ambientVolume = isTourLevel
    ? tour.ambient_audio_volume ?? 0.5
    : active?.ambient_audio_volume ?? 0.5;
  const trimStart = isTourLevel
    ? (tour as any).ambient_audio_trim_start ?? 0
    : ((active as any)?.ambient_audio_trim_start ?? 0);
  const trimEnd = isTourLevel
    ? ((tour as any).ambient_audio_trim_end ?? null)
    : ((active as any)?.ambient_audio_trim_end ?? null);
  // Global mute — pauses ambient audio AND hides subtitles. Presenter
  // clicks the speaker icon to silence everything (e.g. during a live
  // walkthrough where they want to talk over the tour instead).
  const [audioMuted, setAudioMuted] = useState(false);
  // Per-scene play/pause via the scene audio icon (double-click).
  const [audioPaused, setAudioPaused] = useState(false);
  // Whether the bottom scene-thumbnail strip is hidden (toggled from the
  // pill). Kept per-tab; a fresh tab starts with the strip visible.
  const [stripHidden, setStripHidden] = useState(false);
  // True while the scene menu is docked as a rail: it already lists every
  // scene, so the bottom strip tucks away on its own (and comes back when
  // the menu is unpinned). stripHidden is the pill's separate, manual hide.
  const [menuPinned, setMenuPinned] = useState(false);
  const stripGone = stripHidden || menuPinned;
  // The header strip's real height, shared as --vpv-top-strip-h so the scene
  // menu button can sit in the middle of a tall bar (see MenuOverlay).
  const headerStripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = headerStripRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const publish = () =>
      root.style.setProperty("--vpv-top-strip-h", `${Math.round(el.getBoundingClientRect().height)}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--vpv-top-strip-h");
    };
  }, [tour.top_strip_enabled]);
  // Units folded up to their divider tile in the bottom strip (double-click a divider).
  const [foldedUnits, setFoldedUnits] = useState<Set<string>>(new Set());
  const toggleUnit = (key: string) =>
    setFoldedUnits((f) => {
      const n = new Set(f);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  const stripScenes = useMemo(() => hiddenByCollapse(scenes, foldedUnits), [scenes, foldedUnits]);
  const unitSizes = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of scenes) {
      const k = unitKey(x);
      if (k && !isDivider(x)) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [scenes]);

  // Effect 1: create/destroy the audio element only when the URL or trim
  // window changes. Trim is honoured by seeking to trim_start on load and
  // looping back to it whenever we reach trim_end.
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (!ambientUrl) return;
    const a = new Audio(ambientUrl);
    // We manage loop ourselves so we can honour a custom end-trim.
    a.loop = trimEnd == null && trimStart <= 0;
    a.volume = Math.max(0, Math.min(1, ambientVolume));
    audioRef.current = a;

    const applyStart = () => {
      if (trimStart > 0 && a.currentTime < trimStart) {
        try {
          a.currentTime = trimStart;
        } catch {}
      }
    };
    a.addEventListener("loadedmetadata", applyStart);
    a.addEventListener("canplay", applyStart);

    const onTime = () => {
      // Loop back to trim_start when we cross trim_end.
      if (trimEnd != null && a.currentTime >= trimEnd) {
        try {
          a.currentTime = trimStart || 0;
        } catch {}
      }
      window.dispatchEvent(
        new CustomEvent("factour:audio-time", {
          detail: { currentTime: a.currentTime, url: ambientUrl },
        })
      );
    };
    a.addEventListener("timeupdate", onTime);
    // If native loop kicks in (no custom end), still respect trim_start.
    a.addEventListener("ended", () => {
      try {
        a.currentTime = trimStart || 0;
        a.play().catch(() => {});
      } catch {}
    });

    a.play().catch(() => {
      /* browsers may block autoplay until user interaction — silently ignore */
    });
    return () => {
      a.removeEventListener("loadedmetadata", applyStart);
      a.removeEventListener("canplay", applyStart);
      a.removeEventListener("timeupdate", onTime);
      a.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ambientUrl, trimStart, trimEnd]);

  // Effect 2: adjust volume in place without restarting playback.
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = Math.max(0, Math.min(1, ambientVolume));
    }
  }, [ambientVolume]);

  // Effect 3: react to the global mute toggle OR the per-scene local
  // pause. Any one being true silences the clip.
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    if (audioMuted || audioPaused) {
      a.pause();
    } else {
      a.play().catch(() => {});
    }
  }, [audioMuted, audioPaused]);

  // Reset the per-scene local pause whenever the scene changes — a fresh
  // scene should start playing its clip.
  useEffect(() => {
    setAudioPaused(false);
  }, [activeSceneId]);

  // Track the stage size (for anchored card placement) and the last pointer
  // position within the stage (for the connector arm origin).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setStageSize({ w: r.width, h: r.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const onPointer = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      lastPointerRef.current = { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    el.addEventListener("pointerdown", onPointer, true);
    return () => {
      ro.disconnect();
      el.removeEventListener("pointerdown", onPointer, true);
    };
  }, []);

  // Preload immediate neighbors — any scene reachable via a nav hotspot
  // (per-scene or master) from the active scene. Cached in a Set so we
  // don't refetch. Kills the "black frame" stutter during transition.
  const preloadedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!activeSceneId) return;
    const outgoing = allHotspots.filter(
      (h) =>
        (h.scene_id === activeSceneId || h.is_master) &&
        (h.action === "nav" || h.type === "nav") &&
        h.target_scene_id
    );
    const targetIds = new Set(
      outgoing.map((h) => h.target_scene_id as string).filter(Boolean)
    );
    // Array.from() so the loop compiles under the project's TypeScript
    // target — iterating a Set directly needs ES2015+ / downlevelIteration.
    for (const id of Array.from(targetIds)) {
      if (preloadedRef.current.has(id)) continue;
      const target = scenes.find((s) => s.id === id);
      if (!target) continue;
      const img = new window.Image();
      // Same request mode as the 3D viewer's loader, so it reuses this copy.
      img.crossOrigin = "anonymous";
      img.src = publicUrl(target.image_path);
      preloadedRef.current.add(id);
    }
  }, [activeSceneId, allHotspots, scenes]);

  // ---- Scene transition (CSS snapshot overlay) ----
  //
  // Simple, no-wobble, no-WebGL-camera-fighting approach:
  //   1. On nav, grab a snapshot of the current WebGL view (returns a
  //      data-URL PNG via preserveDrawingBuffer).
  //   2. Render the snapshot as an absolute overlay above the canvas.
  //   3. Swap activeSceneId immediately — PanoramaViewer's manual
  //      texture loader keeps the old panorama visible on the main
  //      sphere until the new one loads, and the initial-view useEffect
  //      snaps the camera to the target scene's saved initial view.
  //      Everything under the overlay is invisible to the user.
  //   4. Overlay animates via CSS keyframe — scale grows past the
  //      viewport (stretch), blur ramps up (sides smear), opacity fades
  //      to 0. When it hits 0 the user sees the new scene beneath.
  //   5. onAnimationEnd → overlay unmounts.
  //
  // Cinematic mode = 850ms full stretch-and-blur for nav hotspots.
  // Quick mode    = 280ms subtle crossfade for scene strip / menu.
  //
  // The neighbor-preload effect above warms the browser HTTP cache so
  // the underlying texture swap almost always finishes before the
  // overlay reveals it. If it doesn't, the user sees old scene for a
  // beat under the fading overlay — still smoother than a hard swap.

  const aimGetterRef = useRef<null | (() => {
    yaw: number;
    pitch: number;
  } | null)>(null);
  const snapshotFnRef = useRef<null | (() => string | null)>(null);

  // In-engine WebGL transition. When set, PanoramaViewer keeps rendering
  // the CURRENT scene's sphere and mounts <SceneTransition> which loads
  // the target panorama, runs the real 3D fly-through (camera dolly +
  // FOV whip + alpha crossfade + SLERP to the target scene's initial
  // view), then fires onComplete. We swap activeSceneId only AFTER the
  // fly-through finishes, so the swap is invisible under the opaque
  // target sphere. This is the "billion-dollar" path — a genuine camera
  // move in 3D, not a flat CSS photo scale.
  const [pendingTransition, setPendingTransition] = useState<null | {
    targetSceneId: string;
    targetUrl: string;
    /** true → cinematic dolly + FOV whip (nav hotspots, auto-tour).
     *  false → quick crossfade only (menu / scene strip). */
    cinematic: boolean;
    /** true → cinematic soft-dissolve (independent of warp). Mutually
     *  exclusive with `cinematic`. */
    dissolve: boolean;
    /** true → warp fly-through PLUS animated motion blur (warp_blur mode).
     *  Only meaningful when `cinematic` is true. */
    blur: boolean;
    /** Dolly direction in radians (nav hotspot yaw/pitch). Null = no
     *  directional dolly (dollies along current forward). */
    direction: { yaw: number; pitch: number } | null;
    /** The target scene's saved initial view — the camera SLERPs here so
     *  the landing faces the new scene's "front", never a wrong
     *  intermediate angle. */
    targetAim: { yaw: number; pitch: number } | null;
    durationMs: number;
  }>(null);

  // Colour grading follows whichever scene is BECOMING visible. During an
  // in-engine transition (nav hotspot / auto-tour fly-through) the target
  // panorama is rendered inside the same canvas before activeSceneId swaps,
  // so we grade with the TARGET scene's adjustments for the duration of the
  // fly-through — otherwise a graded scene would look ungraded until the
  // swap lands (the "grading not visible in auto tour" bug). When idle it's
  // just the active scene's grade.
  const activeAdjustments = useMemo(() => {
    const target = pendingTransition
      ? scenes.find((s) => s.id === pendingTransition.targetSceneId)
      : null;
    const src = target || active;
    return (src as any)?.image_adjustments ?? null;
  }, [active, scenes, pendingTransition]);

  const inFlightRef = useRef(false);

  /** Wait for the browser to actually paint the just-committed DOM. Two
   *  rAFs = "paint has happened + one full frame elapsed". Reliable across
   *  browsers for "please show the overlay before I touch WebGL". */
  function nextPaint(): Promise<void> {
    return new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );
  }

  async function navigateTo(
    sceneId: string,
    opts: {
      /** True → cinematic fly-through (dolly + FOV whip + late SLERP).
       *  Nav-hotspot clicks + auto-tour pass this. Menu / scene-strip
       *  clicks leave it false → a quick crossfade. */
      cinematic?: boolean;
      /** Legacy — the old CSS system distinguished effects by name.
       *  Now the only meaningful split is cinematic vs quick, plus
       *  "instant" to skip animation entirely. We map the old names:
       *  "instant" → no animation; everything else → the in-engine
       *  transition, cinematic when opts.cinematic is set. */
      effectOverride?:
        | "street_view"
        | "fade"
        | "zoom"
        | "slide"
        | "instant"
        | "warp"
        | "dissolve";
      /** Dolly direction (nav hotspot yaw/pitch) so the camera flies
       *  TOWARD the hotspot the user clicked, not just straight ahead. */
      direction?: { yaw: number; pitch: number } | null;
    } = {}
  ) {
    if (sceneId === activeSceneId) return;
    if (inFlightRef.current) return;
    const target = scenes.find((s) => s.id === sceneId);
    if (!target) return;

    // Once anything moves off the landing scene, don't let a late
    // `initialSceneId` snap us back.
    userNavigatedRef.current = true;

    // Resolve effect. Explicit override wins, else the tour default.
    const effect =
      opts.effectOverride ?? tour.transition_effect ?? "warp";

    inFlightRef.current = true;

    // FLAT-SCENE PATH — the in-engine WebGL SceneTransition lives inside
    // PanoramaViewer, which is NOT mounted while a flat photo scene is on
    // screen (FlatViewer renders instead). If we kicked off a pending
    // transition here, SceneTransition would never mount, its
    // onComplete would never fire, and inFlightRef would stay stuck —
    // freezing navigation AND auto-tour. So whenever the current or the
    // target scene is flat, do a direct swap (preload first to avoid a
    // blank flash) instead of the 3D fly-through.
    const currentIsFlat = !!active?.is_flat;
    if (effect === "instant" || currentIsFlat || target.is_flat) {
      try {
        const img = new window.Image();
        img.src = publicUrl(target.image_path);
        await img.decode();
      } catch {
        /* proceed */
      }
      setActiveSceneId(sceneId);
      inFlightRef.current = false;
      return;
    }

    // Dissolve is its own cinematic mode (soft cross-dissolve, no dolly).
    // It takes priority over the warp/cinematic path when selected.
    const dissolve = effect === "dissolve";

    // Cinematic (warp/tunnel) when the caller asked for it OR when the
    // effect name is one of the "big" fly-through modes. Quick crossfade
    // otherwise. Dissolve is handled separately and disables cinematic.
    const cinematic =
      !dissolve &&
      (!!opts.cinematic ||
        effect === "warp" ||
        effect === "warp_blur" ||
        effect === "street_view" ||
        effect === "zoom");

    // warp_blur = the exact warp fly-through + an animated motion blur.
    const blur = effect === "warp_blur";

    // Kick off the in-engine transition. PanoramaViewer keeps rendering
    // the CURRENT scene while SceneTransition flies the camera into the
    // target and crossfades. We swap activeSceneId only on completion.
    setPendingTransition({
      targetSceneId: sceneId,
      targetUrl: publicUrl(target.image_path),
      cinematic,
      dissolve,
      blur,
      direction: opts.direction ?? null,
      targetAim: {
        yaw: target.initial_yaw ?? 0,
        pitch: target.initial_pitch ?? 0,
      },
      // Longer, more graceful timings. The old 1150ms cinematic felt
      // rushed once the dolly became visible; ~1.8s lets the fly-through
      // breathe like a real drone move. Dissolve is a touch quicker (~1s)
      // since there's no spatial move to sell.
      durationMs: dissolve ? 1000 : cinematic ? 1800 : 550,
    });
  }

  /** Fired by SceneTransition when the fly-through finishes. At this
   *  moment the target sphere is fully opaque with the target texture
   *  AND the camera is already at the target's initial view, so we can
   *  swap the underlying scene invisibly. We keep the transition sphere
   *  mounted for a couple hundred ms so the main sphere has time to load
   *  its own copy of the texture before we unmount the cover. */
  function handleTransitionComplete() {
    setPendingTransition((pt) => {
      if (!pt) return null;
      setActiveSceneId(pt.targetSceneId);
      // Unmount the transition cover shortly after the swap — long
      // enough for the main sphere's TextureLoader to finish (the image
      // is already in the browser HTTP cache, so this decodes fast). The
      // opaque cover hides the swap + any camera-reset snap underneath.
      window.setTimeout(() => {
        setPendingTransition(null);
        inFlightRef.current = false;
      }, 420);
      // Return the same object so the sphere stays opaque during the gap.
      return pt;
    });
  }

  function onHotspotHover(h: Hotspot) {
    // Analytics — record a meaningful hover (dwell-gated in the viewer).
    // Debounced per hotspot so re-entering the same marker repeatedly in a
    // few seconds doesn't inflate the count.
    if (analyticsOn) {
      trackEvent(
        tour.id,
        "hotspot_hover",
        { scene_id: h.scene_id, hotspot_id: h.id },
        1500
      );
    }
  }

  function onHotspotClick(h: Hotspot) {
    // Analytics — record every hotspot click regardless of action type.
    if (analyticsOn) {
      trackEvent(tour.id, "hotspot_click", {
        scene_id: h.scene_id,
        hotspot_id: h.id,
      });
    }
    // Play sound effect regardless of action
    playHotspotSound(h.sound_effect, h.sound_effect_url);

    // Polygon short-circuit — polygons project video/image ONTO the
    // traced quad. Their MediaQuad has its own click handling (unmute
    // video, fullscreen image). Never open the generic video/image
    // modal for a polygon — that opens a separate window and defeats
    // the "embedded in the scene" effect.
    if (h.type === "polygon") return;

    const action = h.action && h.action !== "none" ? h.action : legacyAction(h);
    if (action === "nav" && h.target_scene_id) {
      // Cross-tour nav — if the hotspot points at a scene in a
      // DIFFERENT tour, redirect to that tour's viewer rather than
      // calling navigateTo (which would silently no-op because the
      // target scene isn't in the current scene list).
      if (h.nav_tour_id && h.nav_tour_id !== tour?.id) {
        (async () => {
          const { data, error } = await supabase
            .from("tours")
            .select("id")
            .eq("id", h.nav_tour_id!)
            .maybeSingle();
          if (error || !data) {
            setCrossTourError({
              tourId: h.nav_tour_id!,
              reason: error ? "not-allowed" : "not-found",
            });
            return;
          }
          router.push(
            `/tour/${h.nav_tour_id}?scene=${encodeURIComponent(h.target_scene_id!)}`
          );
        })();
        return;
      }
      // Same-tour nav → cinematic fly-through. The camera dollies TOWARD
      // the hotspot's own yaw/pitch, so it feels like walking through
      // the exact marker you clicked, then SLERPs to face the new
      // scene's front on landing.
      navigateTo(h.target_scene_id, {
        cinematic: true,
        direction: { yaw: h.yaw, pitch: h.pitch },
      });
    } else if (action === "url" && h.url) {
      window.open(h.url, "_blank");
    } else if (action === "info_popup" || action === "image_popup") {
      // Anchor the premium card's connector arm at the click point (or the
      // stage centre as a fallback).
      const p = lastPointerRef.current;
      setCardAnchor(
        p ?? { x: stageSize.w / 2, y: stageSize.h / 2 }
      );
      setInfoModal(h);
    } else if (action === "video_popup") {
      // Virtual card checkbox controls the destination:
      //   checked  → play as a floating window inside the tour (non-blocking)
      //   unchecked → open the source URL in a new browser tab (e.g. YouTube)
      if (h.video_show_thumbnail && h.video_url) {
        setVideoModal(h);
      } else if (h.video_url) {
        window.open(h.video_url, "_blank");
      } else {
        // No URL configured — fall back to the in-tour player so the
        // author sees "no video" rather than nothing happening.
        setVideoModal(h);
      }
    } else if (action === "pdf_popup") {
      setPdfModal(h);
    } else if (action === "audio_popup") {
      setAudioPopup(h);
    }
  }

  /** Run a single action on demand — used by the rows inside the premium
   *  card, so one hotspot can offer "Process Video", "Documents" and
   *  "Product Samples" side by side and each opens the right viewer. */
  function runHotspotIntent(intent: HotspotAction, h: Hotspot) {
    if (intent === "nav" && h.target_scene_id) {
      // Cross-tour navigation — nav_tour_id points at a scene in a
      // different tour. We check the viewer's access to that tour
      // client-side (RLS enforces it server-side either way); if they
      // can't read it we show an inline access-denied message rather
      // than a hard error.
      if (h.nav_tour_id && h.nav_tour_id !== tour?.id) {
        (async () => {
          const { data, error } = await supabase
            .from("tours")
            .select("id")
            .eq("id", h.nav_tour_id!)
            .maybeSingle();
          if (error || !data) {
            setCrossTourError({
              tourId: h.nav_tour_id!,
              reason: error ? "not-allowed" : "not-found",
            });
            return;
          }
          // Landing on the scene: append ?scene=… so the target tour's
          // player opens on the right scene rather than the first one.
          router.push(
            `/tour/${h.nav_tour_id}?scene=${encodeURIComponent(h.target_scene_id!)}`
          );
        })();
        return;
      }
      navigateTo(h.target_scene_id, {
        cinematic: true,
        direction: { yaw: h.yaw, pitch: h.pitch },
      });
    } else if (intent === "url" && h.url) {
      window.open(h.url, "_blank");
    } else if (intent === "video_popup") {
      if (h.video_show_thumbnail && h.video_url) setVideoModal(h);
      else if (h.video_url) window.open(h.video_url, "_blank");
      else setVideoModal(h);
    } else if (intent === "pdf_popup") {
      setPdfModal(h);
    } else if (intent === "audio_popup") {
      setAudioPopup(h);
    } else if (intent === "info_popup" || intent === "image_popup") {
      const p = lastPointerRef.current;
      setCardAnchor(p ?? { x: stageSize.w / 2, y: stageSize.h / 2 });
      setInfoModal(h);
    }
  }

  if (!active) {
    return (
      <div className="h-full grid place-items-center text-neutral-500">
        This tour has no scenes yet.
      </div>
    );
  }

  // Lookup used by hover-preview cards on nav hotspots so they can show
  // the target scene's name + thumbnail.
  const scenesLookup = useMemo(() => {
    const m = new Map<string, { name: string; thumbnailUrl: string | null }>();
    for (const s of scenes) {
      m.set(s.id, {
        name: s.name,
        thumbnailUrl: publicUrl(s.thumbnail_path ?? s.image_path) ?? null,
      });
    }
    return m;
  }, [scenes]);

  return (
    <div className="h-full w-full flex flex-col bg-black relative" ref={stageRef}>
      {/* Live-translated subtitles — attaches to whichever source
          (ambient audio, audio hotspot, video hotspot) is currently
          firing time-update events. Hidden when the presenter mutes
          audio via the speaker button below. */}
      {!audioMuted && subsOk && (
        <SubtitleOverlay />
      )}
      <div className="flex-1 relative">
        {/* Scene container — stays mounted across ALL scene changes.
            PanoramaViewer's manual texture loader keeps the old panorama
            visible until the new one finishes loading, so scene swaps
            don't Suspense-flash a black frame. Removing the key was the
            fix for the "random-angle blink" the user saw at transition
            end: previously, key={activeSceneId} destroyed the WebGL
            Canvas on scene swap and re-created it at the default pose
            for one frame before the initial-view effect settled the
            camera. Now the Canvas persists, initialYaw/initialPitch prop
            changes drive the camera reset silently. */}
        <div className="absolute inset-0">
        {active.is_flat ? (
          <FlatViewer
            imageUrl={publicUrl(active.image_path)}
            adjustments={activeAdjustments}
            hotspots={hotspots}
            hotspotFx={hotspotFx}
            scenesLookup={scenesLookup}
            onHotspotIntent={runHotspotIntent}
            onHotspotClick={onHotspotClick}
          />
        ) : (
        <PanoramaViewer
          imageUrl={publicUrl(active.image_path)}
          previewImageUrl={previewUrl(active.image_path)}
          adjustments={activeAdjustments}
          hotspotFx={hotspotFx}
          idleSpin={tour.fx_idle_spin !== false}
          hotspots={hotspots}
          onHotspotHover={onHotspotHover}
          onHotspotIntent={runHotspotIntent}
          mirrored={tour.mirrored ?? false}
          hideStitching={active.hide_stitching ?? false}
          hideTripod={active.hide_tripod ?? false}
          tripodSize={active.tripod_size ?? 30}
          scenesLookup={scenesLookup}
          nadirImageUrl={
            tour.nadir_image_path ? publicUrl(tour.nadir_image_path) : null
          }
          nadirSize={tour.nadir_size ?? 25}
          autoRotate={
            autoPlaying &&
            !autoTourPaused &&
            !pendingTransition && // never auto-rotate mid-transition —
            // it fights SceneTransition's camera writes and causes the
            // "glitch/flicker" the user reported during auto-tour swaps.
            (tour.auto_tour_rotate ?? true)
          }
          autoRotateSpeed={tour.auto_tour_rotate_speed ?? 1.5}
          pitchMin={active.pitch_min}
          pitchMax={active.pitch_max}
          yawMin={active.yaw_min}
          yawMax={active.yaw_max}
          levelCorrection={active.level_correction ?? 0}
          zoomMinFov={active.zoom_min_fov ?? 30}
          zoomMaxFov={active.zoom_max_fov ?? 90}
          zoomInitialFov={active.zoom_initial_fov ?? 75}
          zoomSensitivity={active.zoom_sensitivity ?? 1}
          onProvideZoomReset={(fn) => (zoomResetRef.current = fn)}
          onProvideScreenToYawPitch={(fn) => (screenToYawPitchRef.current = fn)}
          onProvideSnapshot={(fn) => (snapshotFnRef.current = fn)}
          onRequestAim={(g) => (aimGetterRef.current = g)}
          onHotspotClick={onHotspotClick}
          initialYaw={active.initial_yaw}
          initialPitch={active.initial_pitch}
          // Real in-engine 3D transition — a genuine camera fly-through
          // (dolly + FOV whip + crossfade + SLERP to the target scene's
          // initial view) rendered inside the WebGL scene. Only mounts
          // while a navigation is in flight.
          transitionTargetUrl={pendingTransition?.targetUrl ?? null}
          transitionCinematic={pendingTransition?.cinematic ?? false}
          transitionDissolve={pendingTransition?.dissolve ?? false}
          transitionBlur={pendingTransition?.blur ?? false}
          transitionDirection={pendingTransition?.direction ?? null}
          transitionTargetAim={pendingTransition?.targetAim ?? null}
          transitionDurationMs={pendingTransition?.durationMs ?? 1150}
          onTransitionComplete={handleTransitionComplete}
        />
        )}

        {/* Transitions are now rendered IN the WebGL scene by
            <SceneTransition> (mounted inside PanoramaViewer via the
            transition* props above) — a real 3D camera fly-through, not
            a flat CSS overlay. The old snapshot-overlay was removed. */}
        </div>

        {/* Measure tool overlay + click intercept */}
        {measureOn && !active.is_flat && (
          <div
            className="absolute inset-0 z-10"
            style={{ cursor: "crosshair" }}
            onClick={(e) => {
              const resolve = measurePendingRef.current;
              if (!resolve || !screenToYawPitchRef.current) return;
              const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
              const yp = screenToYawPitchRef.current(e.clientX, e.clientY);
              if (!yp) {
                resolve(null);
                measurePendingRef.current = null;
                return;
              }
              resolve({
                yaw: yp.yaw,
                pitch: yp.pitch,
                x: e.clientX - rect.left,
                y: e.clientY - rect.top,
              });
              measurePendingRef.current = null;
            }}
          />
        )}
        <MeasureTool
          active={measureOn && !active.is_flat}
          onClose={() => setMeasureOn(false)}
          cameraHeight={
            heightOverride[active.id] ?? active.camera_height ?? 1.6
          }
          sceneId={active.id}
          onCameraHeightChange={(h) =>
            setHeightOverride((prev) => ({ ...prev, [active.id]: h }))
          }
          requestPoint={requestMeasurePoint}
        />

        {/* Optional full-width HEADER STRIP — carries VPV logo (left),
            company logo (centre), title/recording (right). Enabled from
            the editor's Photo tab. When off, we fall back to the discreet
            top-left logo pill + top-right title cluster (original layout). */}
        {tour.top_strip_enabled ? (
          <div
            ref={headerStripRef}
            // The bar is as tall as its contents (never under 56px), so a big
            // logo or a large line of text makes the bar taller instead of
            // being squeezed to fit it.
            className="absolute top-0 left-0 right-0 z-30 min-h-[56px] py-2 flex items-center justify-between gap-3 px-4 bg-white/25 backdrop-blur-xl border-b border-white/40 shadow-[0_6px_20px_-12px_rgba(11,61,145,0.35)]"
          >
            {/* VPV logo — pushed right when the scene menu occupies the
                top-left corner. --vpv-menu-left-inset is set by
                MenuOverlay whenever the menu sits on the left; it
                smoothly transitions between the button/pinned widths. */}
            <div
              style={{
                paddingLeft: "var(--vpv-menu-left-inset, 0px)",
                transition: "padding-left 300ms cubic-bezier(0.16, 1, 0.3, 1)",
                display: "flex",
                alignItems: "center",
                flexShrink: 0,
              }}
            >
              <ViewerLogoBadge height={36} />
            </div>
            <div className="flex-1 min-w-0 grid place-items-center">
              <CompanyBrand
                // Company logos live in the "tours" bucket, not
                // "panoramas" — publicUrl() defaults to panoramas.
                logoUrl={
                  tour.company_logo_path
                    ? publicUrlIn("tours", tour.company_logo_path)
                    : null
                }
                logoPct={tour.company_logo_size_pct}
                text={normalizeCompanyText(tour.company_logo_text)}
              />
            </div>
            <div className="flex items-center gap-2">
              {recording && (
                <RecordingControls
                  stoppingIn={stoppingIn}
                  onStop={() => setStopPromptOpen(true)}
                />
              )}
              <TitleChip tourTitle={tour.title} orgName={orgName} />
            </div>
          </div>
        ) : (
          <>
            {/* Top-left: VPV brand pill — subtle, translucent. Shifts
                right when the scene menu occupies the top-left corner
                (see --vpv-menu-left-inset). */}
            <div
              className="absolute top-4 z-30"
              style={{
                left: "calc(1rem + var(--vpv-menu-left-inset, 0px))",
                transition: "left 300ms cubic-bezier(0.16, 1, 0.3, 1)",
              }}
            >
              <ViewerLogoBadge />
            </div>
            {/* Top-right cluster: recording pill + tour/org title chip. */}
            <div className="absolute top-4 right-4 z-30 flex items-center gap-2">
              {recording && (
                <RecordingControls
                  stoppingIn={stoppingIn}
                  onStop={() => setStopPromptOpen(true)}
                />
              )}
              <TitleChip tourTitle={tour.title} orgName={orgName} />
            </div>
          </>
        )}

        {/* Per-scene audio chip — only shown when the current scene has
            an ambient clip. Single click = mute/unmute, double click =
            play/pause. Sits above the bottom-right control pill. */}
        {ambientUrl && (
          <SceneAudioChip
            muted={audioMuted}
            paused={audioPaused}
            onMuteToggle={() => setAudioMuted((v) => !v)}
            onPlayPauseToggle={() => setAudioPaused((v) => !v)}
          />
        )}

        {/* Consolidated glass control pill — bottom-right. Fans out on
            hover with reset-zoom, auto-tour, language, sound, strip
            visibility, and fullscreen. */}
        <ViewerPill
          onResetZoom={() => zoomResetRef.current?.()}
          autoTour={
            scenes.length > 1 && autoTourOk
              ? {
                  playing: autoPlaying,
                  onToggle: () => setAutoPlaying((v) => !v),
                }
              : null
          }
          audio={
            ambientUrl || (subsOk && hasSubtitles)
              ? {
                  muted: audioMuted,
                  onToggle: () => setAudioMuted((v) => !v),
                }
              : null
          }
          stripVisibility={
            !hideControls && scenes.length > 1 && !menuPinned
              ? {
                  hidden: stripHidden,
                  onToggle: () => setStripHidden((v) => !v),
                }
              : null
          }
        />

        {/* Measure tool toggle — hidden for now (will be reintroduced
            when the calibration UX is finished). The MeasureTool
            component + state are intentionally left in place so we can
            unhide with a single line change. */}
        {false && !active?.is_flat && (
          <button
            onClick={() => setMeasureOn((v) => !v)}
            className={`absolute bottom-3 right-32 border text-xs px-3 py-2 rounded-full flex items-center gap-1.5 backdrop-blur-sm ${
              measureOn
                ? "bg-cyan-500 text-black border-cyan-400"
                : "bg-black/60 hover:bg-black/80 text-white border-white/20"
            }`}
            title="Measure distance on the floor"
          >
            <Ruler size={12} /> {measureOn ? "Ruler on" : "Measure"}
          </button>
        )}

        <MenuOverlay
          tour={tour}
          scenes={scenes}
          activeSceneId={activeSceneId}
          onSelectScene={(id: string) =>
            navigateTo(id, { cinematic: false })
          }
          onPinnedChange={setMenuPinned}
        />
      </div>

      {!hideControls && scenes.length > 1 && (
        /* Grid-rows trick — animates the strip's HEIGHT from 0 → auto with
           a real cubic-bezier ease. Combined with translate+opacity on the
           inner rail gives a proper "slide down + settle" premium feel
           instead of a jarring cut. */
        <div
          aria-hidden={stripGone}
          className="grid overflow-hidden"
          style={{
            gridTemplateRows: stripGone ? "0fr" : "1fr",
            transition: "grid-template-rows 380ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          <div className="min-h-0 overflow-hidden">
            <style>{STRIP_TILE_CSS}</style>
            <div
              style={{
                transform: stripGone ? "translateY(8px)" : "translateY(0)",
                opacity: stripGone ? 0 : 1,
                transition:
                  "transform 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease",
              }}
              className="h-20 bg-white/80 backdrop-blur-xl border-t border-white/60 flex items-center gap-2 px-3 overflow-x-auto panel-scroll"
            >
              {stripScenes.map((s) => {
                const divider = isDivider(s);
                const dKey = divider ? dividerUnitKey(s) : "";
                const isFolded = divider && foldedUnits.has(dKey);
                return (
                <button
                  key={s.id}
                  onClick={() => navigateTo(s.id, { cinematic: false })}
                  onDoubleClick={divider ? () => toggleUnit(dKey) : undefined}
                  aria-expanded={divider ? !isFolded : undefined}
                  data-divider={divider ? "true" : undefined}
                  className={`vpv-tile shrink-0 w-24 h-14 rounded-lg overflow-hidden border-2 relative group ${
                    activeSceneId === s.id
                      ? "is-active border-vpv-blue shadow-[0_6px_18px_-8px_rgba(20,104,216,0.6)]"
                      : "border-vpv-line"
                  }`}
                  title={divider ? `${s.name}: double-click to ${isFolded ? "show" : "hide"} this unit's scenes` : s.name}
                  tabIndex={stripGone ? -1 : 0}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {/* The small thumbnail when the scene has one; and only the
                      tiles scrolled into view load, so a 70-scene strip no
                      longer downloads 70 full panoramas on open. */}
                  <ScenePreviewImg
                    imagePath={s.image_path}
                    thumbnailPath={s.thumbnail_path}
                    alt={s.name}
                    className="w-full h-full object-cover"
                  />
                  {/* Translucent glass strip along the bottom carrying the
                      scene name. On hover (see the .vpv-tile rules above) the
                      tile lifts, the glass clears so the picture shows
                      through, the name turns blue and, if it was cut off,
                      unfolds in full: the visitor can tell at a glance which
                      scene the pointer is on. */}
                  <div
                    className={`vpv-tile-name absolute inset-x-0 bottom-0 px-1.5 py-0.5 text-[9.5px] font-medium text-center ${
                      activeSceneId === s.id ? "is-active" : ""
                    }`}
                  >
                    {s.name}
                  </div>
                  {divider && (
                    <span
                      role="button"
                      tabIndex={-1}
                      aria-label={`${isFolded ? "Show" : "Hide"} the scenes of ${s.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleUnit(dKey);
                      }}
                      className="absolute top-0.5 left-0.5 flex items-center gap-0.5 rounded bg-black/80 px-1 text-[8.5px] font-bold leading-[14px] text-white"
                    >
                      <span className={`inline-block transition-transform ${isFolded ? "" : "rotate-90"}`} aria-hidden>
                        ›
                      </span>
                      {isFolded ? `+${unitSizes.get(dKey) ?? 0}` : "Unit"}
                    </span>
                  )}
                </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Info / image popup — anchored premium glass card with a glowing
          connector arm from the clicked hotspot. */}
      {infoModal && cardAnchor && (
        <PremiumInfoCard
          hotspot={infoModal}
          anchor={cardAnchor}
          containerW={stageSize.w}
          containerH={stageSize.h}
          glow={infoModal.glow_color || infoModal.color || "#22d3ee"}
          t={t}
          scenesLookup={scenesLookup}
          onIntent={runHotspotIntent}
          onClose={() => setInfoModal(null)}
        />
      )}

      {/* Video popup */}
      {videoModal && (
        <VideoModal hotspot={videoModal} onClose={() => setVideoModal(null)} />
      )}

      {/* PDF popup */}
      {pdfModal && (
        <PdfModal hotspot={pdfModal} onClose={() => setPdfModal(null)} />
      )}

      {/* Audio / voice-note mini-player — non-modal, floats bottom-center */}
      {audioPopup && (
        <AudioPlayerPopup
          hotspot={audioPopup}
          onClose={() => setAudioPopup(null)}
        />
      )}

      {/* Cross-tour navigation blocker — shown when a nav hotspot
          points at a tour the current viewer can't open. */}
      {crossTourError && (
        <div
          className="absolute inset-0 z-50 grid place-items-center bg-black/70 backdrop-blur-sm"
          onClick={() => setCrossTourError(null)}
        >
          <div
            className="max-w-sm bg-[#0b0f16] border border-neutral-800 rounded-xl p-6 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-4xl mb-2">🔒</div>
            <div className="text-white font-semibold text-lg mb-1">
              {crossTourError.reason === "not-found"
                ? "Tour not found"
                : "Restricted"}
            </div>
            <div className="text-neutral-400 text-sm mb-4">
              {crossTourError.reason === "not-found"
                ? "The tour this hotspot links to no longer exists."
                : "This hotspot links to a tour you don't have access to. Please ask the presenter to unlock it for you."}
            </div>
            <button
              onClick={() => setCrossTourError(null)}
              className="px-4 py-2 rounded-md bg-cyan-500 text-black text-sm font-medium hover:bg-cyan-400"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Polygon fullscreen viewer is now mounted at the root layout
          (components/PolygonFullscreenViewer) so it works everywhere,
          including the editor's Preview mode which doesn't use
          TourPlayer. Nothing needed here. */}

      {/* Manual recording prompt — shown at the start of a presenter-led
          session when the organisation is set to Manual recording mode.
          The sales rep decides whether to record this meeting. VPV is not
          a party to this consent; informing participants of the recording
          is the sales rep's responsibility (see /terms#recording-ai). */}
      {recordingPromptOpen && (
        <div
          className="fixed inset-0 z-[80] grid place-items-center bg-black/55 backdrop-blur-sm px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rec-prompt-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 p-6">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 grid place-items-center">
                <span className="w-3 h-3 rounded-full bg-rose-500 animate-pulse" />
              </div>
              <h2
                id="rec-prompt-title"
                className="text-[17px] font-semibold text-slate-900"
              >
                Record this meeting?
              </h2>
            </div>
            <p className="text-[13.5px] leading-relaxed text-slate-600">
              Your organisation set recording to <strong>Manual</strong>, so
              it is your choice for this session.
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-slate-600">
              <strong>Before you tap Start,</strong> please tell everyone in
              the meeting that the conversation is being recorded for
              training and quality purposes. This is your responsibility,
              not VPV's.
            </p>
            <p className="mt-2 text-[12.5px] leading-relaxed text-slate-500">
              If you skip, your MD will see this meeting listed as{" "}
              <em>not recorded</em>, and VPV cannot provide a transcript,
              score or insights for it.
            </p>
            <div className="mt-5 flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
              <button
                type="button"
                onClick={() => skipRecordingRef.current?.()}
                className="h-10 px-4 rounded-full border border-slate-300 text-slate-700 text-[13.5px] font-medium hover:bg-slate-50"
              >
                Skip — don't record
              </button>
              <button
                type="button"
                onClick={() => {
                  void beginRecordingRef.current?.();
                }}
                className="h-10 px-5 rounded-full bg-rose-600 text-white text-[13.5px] font-semibold hover:bg-rose-700 shadow-[0_10px_26px_-10px_rgba(225,29,72,0.6)]"
              >
                Start recording
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stop-recording confirmation. Everything disclosed here is also
          written into /terms#recording-ai and /privacy#recordings-ai, and
          the rep agreed to it at sign-up. The trailing window exists so a
          legitimate stop (a client asking for it) can be told apart from
          a rep simply switching the recording off — and so a detector
          miss never reads as guilt, the MD always decides. */}
      {stopPromptOpen && (
        <div
          className="fixed inset-0 z-[82] grid place-items-center bg-black/55 backdrop-blur-sm px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stop-prompt-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 p-6">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 grid place-items-center">
                <span className="w-3 h-3 rounded-sm bg-amber-500" />
              </div>
              <h2
                id="stop-prompt-title"
                className="text-[17px] font-semibold text-slate-900"
              >
                Stop recording?
              </h2>
            </div>
            <p className="text-[13.5px] leading-relaxed text-slate-600">
              We'll keep recording for {TRAILING_SECONDS} more seconds to
              capture why you're stopping. If a client in the room asks to
              stop, that is a valid reason.
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-slate-600">
              <strong>Your MD will review this.</strong> They can see that
              you stopped, when you stopped, and can listen to the audio
              around the stop to check the reason.
            </p>
            <p className="mt-2 text-[12.5px] leading-relaxed text-slate-500">
              If our system can't tell from the audio, the stop is marked
              "could not verify" — not as a problem — and your MD decides.
            </p>
            <div className="mt-5 flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
              <button
                type="button"
                onClick={() => setStopPromptOpen(false)}
                className="h-10 px-4 rounded-full border border-slate-300 text-slate-700 text-[13.5px] font-medium hover:bg-slate-50"
              >
                Keep recording
              </button>
              <button
                type="button"
                onClick={() => confirmStopRef.current?.()}
                className="h-10 px-5 rounded-full bg-slate-900 text-white text-[13.5px] font-semibold hover:bg-slate-800"
              >
                Stop anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* --------------------------- Media popups -------------------------------- */

/** Floating in-tour video player.
 *
 *  Design change (Nov 2026): the video used to be a full-screen modal with
 *  a dark backdrop that blocked all interaction with the tour underneath.
 *  Now it's a compact, draggable, non-blocking window positioned in the
 *  lower-right by default — the panorama stays fully clickable and the
 *  visitor can keep panning / clicking other hotspots while the video plays.
 *
 *  - `card_size_pct` controls the window width as % of viewport (20-150).
 *  - Drag the header to move it around.
 *  - Header × closes; header ⛶ jumps back to the default corner. */
function VideoModal({
  hotspot,
  onClose,
}: {
  hotspot: Hotspot;
  onClose: () => void;
}) {
  const { t } = useT();
  const url = hotspot.video_url ?? "";
  const isYouTube = /youtube\.com|youtu\.be/i.test(url);
  const ytId = isYouTube ? extractYouTubeId(url) : null;
  const sizePct = Math.max(20, Math.min(150, hotspot.card_size_pct ?? 60));

  // Position — offset from bottom-right corner. Persisted per instance only.
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  function beginDrag(e: React.PointerEvent) {
    const start = pos ?? { x: 24, y: 24 };
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: start.x,
      origY: start.y,
    };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onDrag(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    // Note: origin is bottom-right → invert deltas so dragging feels natural.
    setPos({
      x: Math.max(0, d.origX - (e.clientX - d.startX)),
      y: Math.max(0, d.origY - (e.clientY - d.startY)),
    });
  }
  function endDrag(e: React.PointerEvent) {
    dragRef.current = null;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  }

  const currentPos = pos ?? { x: 24, y: 24 };

  return (
    <div
      // Container is a size-0 anchor so it doesn't intercept clicks on the
      // rest of the tour. Only the video card itself accepts pointer events.
      className="fixed inset-0 z-30 pointer-events-none"
    >
      <div
        className="absolute pointer-events-auto bg-black rounded-lg overflow-hidden shadow-2xl border border-white/10"
        style={{
          right: currentPos.x,
          bottom: currentPos.y,
          width: `${sizePct}vw`,
          maxWidth: "min(1600px, 95vw)",
        }}
      >
        {/* Draggable header */}
        <div
          onPointerDown={beginDrag}
          onPointerMove={onDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="flex items-center justify-between bg-black/85 border-b border-white/10 px-3 py-1.5 cursor-move select-none"
        >
          <div className="text-[12px] text-white/85 truncate flex-1">
            {t(hotspot.label || hotspot.info_title) || t("Video")}
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setPos(null);
              }}
              className="text-white/70 hover:text-white p-1 rounded hover:bg-white/10"
              title="Reset position"
            >
              ⛶
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className="text-white/70 hover:text-white p-1 rounded hover:bg-white/10"
              title="Close video"
            >
              ✕
            </button>
          </div>
        </div>
        <div className="aspect-video bg-black">
          {ytId ? (
            <iframe
              src={`https://www.youtube.com/embed/${ytId}?autoplay=1&rel=0`}
              className="w-full h-full"
              allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
              allowFullScreen
            />
          ) : (
            // eslint-disable-next-line jsx-a11y/media-has-caption
            <video
              src={url}
              controls
              autoPlay
              controlsList="download"
              className="w-full h-full bg-black"
              onTimeUpdate={(e) => {
                const el = e.currentTarget;
                window.dispatchEvent(
                  new CustomEvent("factour:audio-time", {
                    detail: { url, currentTime: el.currentTime },
                  })
                );
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function extractYouTubeId(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname === "youtu.be") return u.pathname.slice(1) || null;
    if (u.hostname.includes("youtube.com")) {
      if (u.pathname.startsWith("/watch")) return u.searchParams.get("v");
      const parts = u.pathname.split("/");
      const embedIdx = parts.indexOf("embed");
      if (embedIdx >= 0 && parts[embedIdx + 1]) return parts[embedIdx + 1];
    }
  } catch {
    return null;
  }
  return null;
}

/** Floating audio player. Doesn't block the panorama — visitors can still
 *  pan and click other hotspots while a voice note plays. Sits pinned to
 *  the bottom center with a slim glass card and a small close X. */
function AudioPlayerPopup({
  hotspot,
  onClose,
}: {
  hotspot: Hotspot;
  onClose: () => void;
}) {
  const { t } = useT();
  const url = hotspot.audio_url ?? "";
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
      <div className="pointer-events-auto flex items-center gap-3 bg-black/80 backdrop-blur-md border border-white/10 rounded-full pl-4 pr-2 py-2 shadow-2xl">
        <div className="text-sm text-white/90 max-w-[240px] truncate">
          {t(hotspot.label || hotspot.info_title) || t("Voice note")}
        </div>
        {url ? (
          <audio
            src={url}
            autoPlay
            controls
            className="h-8"
            onTimeUpdate={(e) => {
              const el = e.currentTarget;
              window.dispatchEvent(
                new CustomEvent("factour:audio-time", {
                  detail: { url, currentTime: el.currentTime },
                })
              );
            }}
            style={{ minWidth: 260 }}
          />
        ) : (
          <div className="text-xs text-red-300 px-2">No audio attached</div>
        )}
        <button
          onClick={onClose}
          className="ml-1 w-7 h-7 grid place-items-center rounded-full bg-white/10 hover:bg-white/20 text-white text-sm"
          aria-label="Close audio player"
        >
          ×
        </button>
      </div>
    </div>
  );
}

function legacyAction(h: Hotspot): "none" | "nav" | "info_popup" | "url" | "image_popup" | "video_popup" | "pdf_popup" | "audio_popup" {
  switch (h.type) {
    case "nav": return "nav";
    case "url": return "url";
    case "info": return "info_popup";
    case "image": return "image_popup";
    case "video": return "video_popup";
    case "pdf": return "pdf_popup";
    case "audio": return "audio_popup";
    default: return "none";
  }
}

function PdfModal({ hotspot, onClose }: { hotspot: Hotspot; onClose: () => void }) {
  return (
    <div onClick={onClose} className="fixed inset-0 z-30 bg-black/85 grid place-items-center p-6">
      <div onClick={(e) => e.stopPropagation()} className="bg-panel rounded-lg overflow-hidden shadow-2xl w-[min(1000px,90vw)] h-[85vh] relative flex flex-col">
        <div className="flex items-center justify-between bg-panel border-b border-border px-3 py-2">
          <div className="text-sm truncate">{hotspot.pdf_name || hotspot.label || "Document"}</div>
          <div className="flex items-center gap-2">
            {hotspot.pdf_url && (
              <a href={hotspot.pdf_url} download className="text-xs text-neutral-300 hover:text-white">Download</a>
            )}
            <button onClick={onClose} className="text-xs text-neutral-300 hover:text-white">✕</button>
          </div>
        </div>
        {hotspot.pdf_url ? (
          <iframe src={hotspot.pdf_url} className="flex-1 w-full bg-white" />
        ) : (
          <div className="flex-1 grid place-items-center text-neutral-400 text-sm">No document URL set.</div>
        )}
      </div>
    </div>
  );
}
