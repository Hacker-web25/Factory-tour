"use client";

/**
 * MenuOverlay — the scene-index menu.
 *
 * Two rendering modes:
 *   • Unpinned → corner chip + floating glass panel. Honours menu_position,
 *     menu_size, menu_opacity from the tour.
 *   • Pinned   → full-height vertical rail docked to the chosen side
 *     (left or right). Wider layout with thumbnail + name + optional
 *     description. Pinned state persists per tour in localStorage.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { MenuPosition, Scene, Tour } from "@/lib/types";
import { publicUrl } from "@/lib/supabase";
import {
  ChevronDown,
  ChevronRight,
  Folder,
  Menu,
  Pin,
  PinOff,
  X,
} from "lucide-react";
import { useT } from "@/lib/TranslationContext";
import { countAreas, groupByUnit } from "@/lib/units";
import { menuPanelAlpha } from "@/lib/menuGlass";

type ThumbSize = "sm" | "md" | "lg";

export default function MenuOverlay({
  tour,
  scenes,
  activeSceneId,
  onSelectScene,
  onPinnedChange,
}: {
  tour: Tour;
  scenes: Scene[];
  activeSceneId: string | null;
  onSelectScene: (id: string) => void;
  /** Tells the player when the menu is docked as a rail, so it can hide the
   *  bottom scene strip (the rail already lists every scene). */
  onPinnedChange?: (pinned: boolean) => void;
}) {
  const pinKey = `vpv-menu-pinned:${tour.id}`;
  const [pinned, setPinned] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(pinKey) === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(pinKey, pinned ? "1" : "0");
    } catch {}
  }, [pinned, pinKey]);

  const [open, setOpen] = useState<boolean>(pinned);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Hover opens the menu on a mouse; a tap or a click opens it on touch.
  //   - a short pause on the button opens it (so a mouse passing by does not),
  //   - it closes a moment after the pointer leaves the button AND the panel
  //     (the pause lets the pointer cross the gap between them),
  //   - a click while it is hover-open keeps it open until clicked away.
  const openedBy = useRef<"hover" | "click" | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const clearHoverTimer = () => {
    if (hoverTimer.current != null) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  };
  const canHover = () =>
    typeof window !== "undefined" &&
    !!window.matchMedia &&
    window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const hoverEnterButton = () => {
    if (pinned || !canHover()) return;
    clearHoverTimer();
    if (open) return;
    hoverTimer.current = window.setTimeout(() => {
      openedBy.current = "hover";
      setOpen(true);
    }, 90);
  };
  const hoverEnterPanel = () => {
    if (!canHover()) return;
    clearHoverTimer();
  };
  const hoverLeave = () => {
    if (!canHover()) return;
    clearHoverTimer();
    if (openedBy.current !== "hover") return;
    hoverTimer.current = window.setTimeout(() => {
      openedBy.current = null;
      setOpen(false);
    }, 380);
  };
  useEffect(() => clearHoverTimer, []);
  const closeMenu = () => {
    clearHoverTimer();
    openedBy.current = null;
    setOpen(false);
  };

  useEffect(() => {
    if (!open || pinned) return;
    function onDown(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) closeMenu();
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, pinned]);

  const enabled = tour.menu_enabled;
  // How solid the open panel's frosted glass is (the editor's "Panel glass").
  const panelAlpha = menuPanelAlpha(tour.menu_panel_opacity);
  const glassStyle = {
    backgroundColor: `rgba(255,255,255,${panelAlpha})`,
    backdropFilter: "blur(28px) saturate(1.6)",
    WebkitBackdropFilter: "blur(28px) saturate(1.6)",
  } as const;
  const size = Math.max(28, Math.min(120, tour.menu_size ?? 44));
  const opacity = Math.max(0.15, Math.min(1, tour.menu_opacity ?? 0.75));
  const pos = (tour.menu_position ?? "top-left") as MenuPosition;
  const thumbSize: ThumbSize = (tour.menu_thumb_size ?? "md") as ThumbSize;
  const side: "left" | "right" = pos.endsWith("right") ? "right" : "left";

  // Publish the menu's horizontal footprint as a CSS variable so the
  // header strip can shift the VPV logo out of the way. Only fires
  // when the menu sits on the LEFT — right-side menus don't collide
  // with the logo. Cleaned up on unmount so other pages aren't affected.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const el = document.documentElement;
    const leftInset =
      enabled && side === "left"
        ? pinned
          ? railWidth(thumbSize) + 12
          : size + 24
        : 0;
    el.style.setProperty("--vpv-menu-left-inset", `${leftInset}px`);
    return () => {
      el.style.removeProperty("--vpv-menu-left-inset");
    };
  }, [enabled, pinned, side, size, thumbSize]);

  // Tell the player whether the rail is docked, so it can tuck the bottom strip away.
  useEffect(() => {
    onPinnedChange?.(enabled && pinned);
    return () => onPinnedChange?.(false);
  }, [enabled, pinned]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!enabled) return null;

  // In a tall header strip the button sits in the middle of the bar; in the
  // standard 56px bar (or with no bar) it keeps its usual 16px from the top.
  const buttonTop = `max(16px, calc((var(--vpv-top-strip-h, 0px) - ${size}px) / 2))`;

  return (
    <div ref={wrapRef} className="select-none">
      {/* --- PINNED: full-height vertical rail --- */}
      {pinned ? (
        <aside
          className={`absolute top-0 bottom-0 z-31 flex flex-col border-white/60 shadow-[0_20px_60px_-20px_rgba(11,61,145,0.4)] ${
            side === "left" ? "left-0 border-r" : "right-0 border-l"
          }`}
          style={{ width: railWidth(thumbSize), zIndex: 31, ...glassStyle }}
        >
          <PanelHeader
            count={countAreas(scenes)}
            pinned
            onPinToggle={() => {
              setPinned(false);
              // Keep it open as a floating panel right after unpin.
              setOpen(true);
            }}
          />
          <div className="flex-1 overflow-y-auto panel-scroll p-2">
            {scenes.length === 0 ? (
              <div className="text-xs text-[#1B2533] px-2 py-3">
                No scenes yet.
              </div>
            ) : (
              <SceneList
                scenes={scenes}
                activeSceneId={activeSceneId}
                thumbSize={thumbSize}
                showDescription
                onSelect={onSelectScene}
              />
            )}
          </div>
        </aside>
      ) : (
        <>
          {/* --- UNPINNED: corner chip + floating panel --- */}
          <button
            onClick={() => {
              // A click on a menu that hover just opened keeps it open.
              if (open && openedBy.current === "hover") {
                clearHoverTimer();
                openedBy.current = "click";
                return;
              }
              if (open) closeMenu();
              else {
                openedBy.current = "click";
                setOpen(true);
              }
            }}
            onMouseEnter={hoverEnterButton}
            onMouseLeave={hoverLeave}
            aria-label={open ? "Close scene index" : "Open scene index"}
            aria-expanded={open}
            style={{
              position: "absolute",
              zIndex: 32,
              width: size,
              height: size,
              ...(pos.startsWith("top") ? { top: buttonTop } : { bottom: 16 }),
              ...(pos.endsWith("left") ? { left: 16 } : { right: 16 }),
              opacity: open ? 1 : opacity,
              transition: "opacity 200ms ease, transform 200ms ease",
            }}
            className="grid place-items-center rounded-full bg-white/85 hover:bg-white border border-white/60 backdrop-blur-xl text-vpv-navy shadow-[0_10px_30px_-10px_rgba(11,61,145,0.4)] hover:scale-105"
          >
            {open ? (
              <X size={Math.round(size * 0.42)} />
            ) : (
              <Menu size={Math.round(size * 0.42)} />
            )}
          </button>
          <div
            style={{
              position: "absolute",
              zIndex: 31,
              width: 300,
              maxHeight: "70vh",
              ...(pos.startsWith("top")
                ? { top: `calc(${buttonTop} + ${size + 8}px)` }
                : { bottom: 16 + size + 8 }),
              ...(pos.endsWith("left") ? { left: 16 } : { right: 16 }),
              transformOrigin: transformOriginFor(pos),
              transform: open ? "scale(1)" : "scale(0.92)",
              opacity: open ? 1 : 0,
              pointerEvents: open ? "auto" : "none",
              transition:
                "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease",
              ...glassStyle,
            }}
            onMouseEnter={hoverEnterPanel}
            onMouseLeave={hoverLeave}
            className="rounded-2xl border border-white/60 shadow-[0_20px_60px_-20px_rgba(11,61,145,0.4)] overflow-hidden flex flex-col"
          >
            <PanelHeader
              count={countAreas(scenes)}
              pinned={false}
              onPinToggle={() => {
                clearHoverTimer();
                openedBy.current = "click";
                setPinned(true);
                setOpen(true);
              }}
              onClose={closeMenu}
            />
            <div className="flex-1 overflow-y-auto panel-scroll p-2">
              {scenes.length === 0 ? (
                <div className="text-xs text-[#1B2533] px-2 py-3">
                  No scenes yet.
                </div>
              ) : (
                <SceneList
                  scenes={scenes}
                  activeSceneId={activeSceneId}
                  thumbSize={thumbSize}
                  showDescription={false}
                  onSelect={(id) => {
                    onSelectScene(id);
                    closeMenu();
                  }}
                />
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function railWidth(t: ThumbSize): number {
  return t === "lg" ? 320 : t === "md" ? 280 : 240;
}

function transformOriginFor(pos: MenuPosition): string {
  return `${pos.startsWith("top") ? "top" : "bottom"} ${
    pos.endsWith("left") ? "left" : "right"
  }`;
}

/* ------------------------------ Header ------------------------------- */

function PanelHeader({
  count,
  pinned,
  onPinToggle,
  onClose,
}: {
  count: number;
  pinned: boolean;
  onPinToggle: () => void;
  onClose?: () => void;
}) {
  return (
    <div className="flex items-center gap-1 px-3 py-2.5 border-b border-white/50">
      <div className="text-[11px] uppercase tracking-wider text-[#1B2533] font-semibold flex-1">
        Scenes{" "}
        <span className="text-[#1B2533]/75 ml-1 font-normal normal-case tracking-normal">
          {count}
        </span>
      </div>
      <button
        onClick={onPinToggle}
        title={pinned ? "Unpin (back to a floating panel)" : "Pin as a rail"}
        className={`w-7 h-7 grid place-items-center rounded-md transition-colors ${
          pinned
            ? "bg-vpv-blue text-white"
            : "text-[#1B2533] hover:text-vpv-navy hover:bg-vpv-tint/60"
        }`}
      >
        {pinned ? <PinOff size={13} /> : <Pin size={13} />}
      </button>
      {onClose && !pinned && (
        <button
          onClick={onClose}
          title="Close"
          className="w-7 h-7 grid place-items-center rounded-md text-[#1B2533] hover:text-vpv-navy hover:bg-vpv-tint/60"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

/* ------------ Scene list with folder grouping + thumbnails ------------ */

function SceneList({
  scenes,
  activeSceneId,
  thumbSize,
  showDescription,
  onSelect,
}: {
  scenes: Scene[];
  activeSceneId: string | null;
  thumbSize: ThumbSize;
  showDescription: boolean;
  onSelect: (id: string) => void;
}) {
  const { t } = useT();
  // One group per folder (a unit). A unit that starts with a divider card shows
  // that divider as its heading: click the heading to open the card.
  const groups = useMemo(() => groupByUnit(scenes), [scenes]);

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const toggle = (key: string) => setCollapsed((c) => ({ ...c, [key]: !c[key] }));

  return (
    <ul className="space-y-0.5">
      {groups.map((g) => {
        const isFolder = g.label !== null;
        const isCollapsed = !!collapsed[g.key];
        const divider = g.divider;
        const dividerActive = !!divider && divider.id === activeSceneId;
        return (
          <li key={g.key}>
            {isFolder && (
              <div
                className={`flex items-center rounded-lg ${
                  divider
                    ? dividerActive
                      ? "bg-vpv-blue text-white"
                      : "bg-vpv-tint/60 text-vpv-navy hover:bg-vpv-tint"
                    : "text-[#1B2533] hover:text-vpv-navy"
                }`}
                data-unit={divider ? "divider" : "folder"}
              >
                <button
                  onClick={() => toggle(g.key)}
                  className="pl-2 pr-1 py-1.5 shrink-0"
                  aria-expanded={!isCollapsed}
                  aria-label={`${isCollapsed ? "Show" : "Hide"} ${g.label}`}
                >
                  {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                </button>
                <button
                  onClick={() => (divider ? onSelect(divider.id) : toggle(g.key))}
                  title={divider ? `Open ${g.label}` : undefined}
                  className={`flex-1 min-w-0 flex items-center gap-1.5 py-1.5 pr-1 text-left uppercase tracking-wide ${
                    divider ? "text-[11.5px] font-bold" : "text-[11px]"
                  }`}
                >
                  {!divider && <Folder size={12} className="shrink-0" />}
                  <span className="leading-snug" style={{ overflowWrap: "anywhere" }}>
                    {t(g.label as string)}
                  </span>
                </button>
                <span className={`pr-2 text-[10px] ${dividerActive ? "text-white/80" : "text-[#1B2533]/80"}`}>
                  {g.scenes.length}
                </span>
              </div>
            )}
            {(!isFolder || !isCollapsed) && (
              <ul className={isFolder ? "space-y-0.5 pl-3" : "space-y-0.5"}>
                {g.scenes.map((s, i) => (
                  <li key={s.id}>
                    <SceneRow
                      scene={s}
                      index={i}
                      active={s.id === activeSceneId}
                      thumbSize={thumbSize}
                      showDescription={showDescription}
                      onClick={() => onSelect(s.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function SceneRow({
  scene: s,
  index,
  active,
  thumbSize,
  showDescription,
  onClick,
}: {
  scene: Scene;
  index: number;
  active: boolean;
  thumbSize: ThumbSize;
  showDescription: boolean;
  onClick: () => void;
}) {
  const { t } = useT();
  const thumbUrl = publicUrl(s.thumbnail_path ?? s.image_path);
  const thumb =
    thumbSize === "lg"
      ? { w: 84, h: 52 }
      : thumbSize === "md"
        ? { w: 60, h: 36 }
        : { w: 40, h: 24 };
  const nameSize =
    thumbSize === "lg" ? 14 : thumbSize === "md" ? 13 : 12;
  const descSize =
    thumbSize === "lg" ? 11.5 : thumbSize === "md" ? 10.5 : 10;
  const description = s.description?.trim();

  return (
    <button
      onClick={onClick}
      className={`w-full text-left px-2 py-2 rounded-lg flex items-start gap-2.5 transition ${
        active
          ? "bg-vpv-blue text-white font-medium shadow-[0_6px_18px_-8px_rgba(20,104,216,0.6)]"
          : "hover:bg-vpv-tint/70 text-vpv-ink"
      }`}
    >
      {thumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumbUrl}
          alt=""
          draggable={false}
          className={`object-cover rounded-md border shrink-0 ${
            active ? "border-white/40" : "border-vpv-line"
          }`}
          style={{ width: thumb.w, height: thumb.h }}
        />
      ) : (
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 mt-2 ${
            active ? "bg-white" : "bg-vpv-blue"
          }`}
        />
      )}
      <div className="min-w-0 flex-1">
        <div
          // A long name wraps onto the next line at a word boundary
          // instead of being cut off with "…".
          className="leading-snug"
          style={{
            fontSize: nameSize,
            fontWeight: active ? 600 : 500,
            overflowWrap: "anywhere",
          }}
        >
          {t(s.name) || `Scene ${index + 1}`}
        </div>
        {showDescription && description && (
          <div
            className={`mt-0.5 line-clamp-2 leading-snug ${
              active ? "text-white/85" : "text-[#1B2533]"
            }`}
            style={{ fontSize: descSize }}
          >
            {t(description)}
          </div>
        )}
      </div>
    </button>
  );
}
