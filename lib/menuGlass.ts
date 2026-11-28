/** How solid the open scene-menu panel's frosted glass is (0 = clear, 1 = solid
 *  white). Until Nov 2026 it was fixed at 0.75, which read as a plain white box. */
export const DEFAULT_MENU_PANEL_ALPHA = 0.5;
export const MENU_PANEL_ALPHA_MIN = 0.4;
export const MENU_PANEL_ALPHA_MAX = 0.95;

/** The panel's white fill from the tour's saved setting. Anything missing or
 *  out of range falls back to / is held within the supported range, so a bad
 *  value can never make the menu invisible or unreadable. */
export function menuPanelAlpha(saved: number | null | undefined): number {
  if (typeof saved !== "number" || !Number.isFinite(saved)) return DEFAULT_MENU_PANEL_ALPHA;
  return Math.max(MENU_PANEL_ALPHA_MIN, Math.min(MENU_PANEL_ALPHA_MAX, saved));
}
