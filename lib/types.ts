import type { CompanyText } from "@/lib/headerFonts";

export type Visibility = "private" | "unlisted" | "public";

/** Which animation the public viewer plays when switching between scenes.
 *  Set per-tour in the editor's Photo tab. */
export type TransitionEffect =
  | "street_view"
  | "fade"
  | "zoom"
  | "slide"
  | "instant"
  /** Cinematic tunnel-through-the-hotspot zoom. Used automatically for
   *  nav-hotspot clicks and auto-tour advance regardless of the tour's
   *  default setting — but can also be set as the default here. */
  | "warp"
  /** Exact duplicate of the warp fly-through PLUS an animated motion blur.
   *  Kept separate so plain "warp" is never touched — if the blur ever
   *  misbehaves, revert the tour to "warp". */
  | "warp_blur"
  /** Organic cross-fade with a subtle drift + blur. Used automatically
   *  for menu / scene-strip clicks. Also selectable as a tour default. */
  | "dissolve";

export type Folder = {
  id: string;
  name: string;
  /** SHA-256 hash of the password, or null if the folder is open. */
  password_hash: string | null;
  created_at: string;
};

export type Tour = {
  id: string;
  title: string;
  description: string | null;
  /** Optional folder membership. null/undefined = "Unfiled". */
  folder_id?: string | null;
  /** Which organization this tour is assigned to. null = unassigned
   *  (only visible in the owner's editor + admin panel). Owner sets
   *  this via /admin/tours. */
  org_id?: string | null;
  cover_scene_id: string | null;
  /** Legacy — kept in sync with visibility for backward compat. Use visibility. */
  published: boolean;
  /** Access mode: private (nobody), unlisted (link-only, optional password), public. */
  visibility: Visibility;
  /** Optional password for unlisted access. */
  unlisted_password: string | null;
  /** When true, panorama is rendered with BackSide (mirror-image world).
   *  When false, sphere is x-flipped so text and signs read correctly. */
  mirrored: boolean;
  /** Optional storage path for a user-uploaded dashboard thumbnail. */
  thumbnail_path: string | null;

  /** Corner-docked scene-index menu. */
  menu_enabled: boolean;
  menu_position: MenuPosition;
  menu_size: number;      // px, size of the icon button
  menu_opacity: number;   // 0..1, resting opacity when the menu is closed
  /** 0.2..0.95, how solid the open menu panel's frosted-glass fill is
   *  (lower = more see-through). Null = the standard look. */
  menu_panel_opacity?: number | null;
  /** Thumbnail size in the scene-index menu / pinned rail.
   *  "sm" = 40px, "md" = 60px, "lg" = 84px. Text scales with it. */
  menu_thumb_size?: "sm" | "md" | "lg";

  /** Optional full-width translucent header strip in the viewer.
   *  Carries the VPV logo (left) + the tour's company logo (center)
   *  + the tour/org title chip (right). Persisted per-tour. */
  top_strip_enabled?: boolean;
  /** Storage path for the tour's company / brand logo shown in the
   *  header strip (uploaded via the editor's Photo tab). */
  company_logo_path?: string | null;
  /** Company logo size in the presenter's header strip, as a % of the
   *  default height. 100 = 30px, 50 = 15px, 200 = 60px. Null = 100. */
  company_logo_size_pct?: number | null;
  /** Optional line of text beside the company logo (a name or slogan) with
   *  its font, weight, style, size and colour. See lib/headerFonts.ts. */
  company_logo_text?: CompanyText | null;

  /** Nadir patch — circular image at the south pole of every scene. */
  nadir_image_path: string | null;
  nadir_size: number;    // percent of viewport height (default 25)

  /** Auto-tour (walkthrough). */
  auto_tour_enabled: boolean;
  auto_tour_interval: number;   // default seconds per scene (used when a scene has no override)
  auto_tour_rotate: boolean;    // slow 360° camera rotation while playing
  auto_tour_rotate_speed: number; // 0.5..6 — higher = faster
  auto_tour_loop: boolean;      // restart from scene 1 after the last scene

  /** Tour-wide ambient audio. When set, this overrides per-scene ambient
   *  audio and plays continuously across scene switches without resetting. */
  ambient_audio_url: string | null;
  ambient_audio_volume: number;
  /** Optional trim on the tour-wide clip (seconds). */
  ambient_audio_trim_start?: number | null;
  ambient_audio_trim_end?: number | null;

  /** Which animation plays when the viewer navigates between scenes. */
  transition_effect: TransitionEffect;

  /** Hotspot micro-interactions (cinema-grade polish). Each is an
   *  independent on/off, applied tour-wide in the public viewer. All
   *  default ON. Persisted as individual boolean columns so the
   *  self-healing save can add them lazily. */
  fx_breathing?: boolean;      // slow breathing pulse on idle hotspots
  fx_hover_magnify?: boolean;  // marker scales up on hover
  fx_ripple?: boolean;         // expanding ripple on hover / click
  fx_hover_card?: boolean;     // nav / video preview card on hover
  fx_hover_card_scale?: number; // 0.5–2, size of the hover preview card
  fx_idle_spin?: boolean;      // slow showcase auto-rotate after inactivity

  // Languages and subtitles are NOT columns of this table. They live in the language
  // service (Cloudflare D1) and are read through lib/language/client.ts and useT().

  created_at: string;
  updated_at: string;
};

export type MenuPosition =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

export type Scene = {
  id: string;
  tour_id: string;
  name: string;
  image_path: string;
  order_index: number;
  initial_yaw: number;
  initial_pitch: number;
  /** Optional ambient audio (loops while scene is active). */
  ambient_audio_url: string | null;
  ambient_audio_volume: number; // 0..1
  /** Optional trim points on the ambient clip (seconds). */
  ambient_audio_trim_start?: number | null;
  ambient_audio_trim_end?: number | null;
  /** Per-scene duration override for auto-tour (seconds). null = use tour default. */
  auto_tour_duration: number | null;
  /** Camera control limits (radians). null = unlimited. */
  pitch_min: number | null;
  pitch_max: number | null;
  yaw_min: number | null;
  yaw_max: number | null;
  /** Horizon roll correction in radians (positive = clockwise). */
  level_correction: number;
  /** Zoom (FOV) controls. FOV in degrees. Smaller = zoomed in. */
  zoom_min_fov: number;      // how far in (30 = tight zoom-in)
  zoom_max_fov: number;      // how far out (90 = wide)
  zoom_initial_fov: number;  // the fov when the scene opens
  /** Wheel/pinch step multiplier — 1.0 default, 0.3 slow, 3 fast. */
  zoom_sensitivity: number;
  /** Per-scene thumbnail (custom or captured). Falls back to image_path. */
  thumbnail_path: string | null;
  /** Non-panoramic (flat) image — renders as a fixed plane instead of a sphere. */
  is_flat: boolean;
  /** When true, blend the equirectangular seam so the vertical stitching line
   *  vanishes into surrounding texture. */
  hide_stitching: boolean;
  /** Auto-hide the tripod / selfie-stick shadow at the south pole by painting
   *  a color-matched disc sampled from the surrounding floor. */
  hide_tripod: boolean;
  /** Diameter of the tripod cover disc, in % of viewport height (default 30). */
  tripod_size: number;

  /** Assumed camera height in metres — used by the measuring tool to project
   *  clicks onto the floor plane. Default 1.6 (typical tripod height). */
  camera_height: number;
  /** Optional grouping label for the scene index menu. Scenes with the same
   *  folder name are grouped together (with a collapsible header). */
  folder: string | null;
  /** True for a unit divider card (the white "HEAD OFFICE" picture that starts a
   *  unit). Not an area. Needs supabase/scene_units.sql; absent before it is run. */
  is_divider?: boolean;
  /** Short code that numbers the unit's scenes (HO, R&D). Set on the divider. */
  unit_code?: string | null;
  /** When the photo was taken, read from the file at upload. Groups photos
   *  shot together into units. */
  captured_at?: string | null;
  /** Short description shown under the scene name in the pinned scene rail
   *  (viewer-side). Free-text, optional. */
  description?: string | null;
  /** Per-scene colour grading (Photoshop-style). Stored as jsonb; shape
   *  matches ImageAdjustments in lib/imageAdjustments.ts. Null = original. */
  image_adjustments: import("./imageAdjustments").ImageAdjustments | null;

  created_at: string;
};

/** what the hotspot renders as */
export type HotspotType =
  | "icon"
  | "image"
  | "text"
  | "nav"
  | "info"
  | "url"
  | "video"
  | "pdf"
  | "polygon"
  | "audio"
  | "person";

/** what happens on click */
export type HotspotAction =
  | "none"
  | "nav"
  | "info_popup"
  | "url"
  | "image_popup"
  | "video_popup"
  | "pdf_popup"
  | "audio_popup";

export type SoundEffect =
  | "none"
  | "click"
  | "ding"
  | "pop"
  | "whoosh"
  | "success"
  | "custom";

/** Overlay rendering mode:
 *  - billboard: 2D card that always faces the camera (default for icons/text)
 *  - surface:   flat 2D plane that hugs the sphere at the hotspot (generic wall stick)
 *  - floor:     plane rotated flat, laid on the ground (for floor-mounted objects)
 *  - wall:      plane matched to a specific wall's perspective — tunable via
 *               wall_tilt_yaw / _pitch / _roll for precise integration
 */
export type OverlayMode = "billboard" | "surface" | "floor" | "wall";

export type HotspotAnimation =
  | "none"
  | "bounce"
  | "pulse"
  | "wave"
  | "spin"
  | "shake";

export type LabelFont =
  | "sans"
  | "serif"
  | "mono"
  | "cursive"
  | "display";

export type LabelPosition = "top" | "bottom" | "left" | "right";

/** Premium overlays wrapped around a hotspot's icon. Purely cosmetic — the
 *  underlying icon / image is untouched, and click / drag / labels stay the
 *  same. Add / rename freely; the renderer treats an unknown value as "none". */
export type HotspotSkin =
  | "none"
  | "ring"        // Precision Ring — animated glowing circle
  | "core"        // Glowing Core — pulsing halo behind the icon
  | "crosshair"   // Tech Crosshair — bracketed target
  | "hexagon"     // Hex frame around the icon
  | "orbit"       // 3 dots orbiting the icon
  | "scanner"     // 4 scanner corner brackets
  // Premium Neon — reference-art "sci-fi HUD" family. Each renders as
  // crisp SVG with an intense whitish-blue bloom and the signature
  // top-right satellite arm + orbiting node.
  | "neon-hex"        // hexagon rim + gear-badge style
  | "neon-radar"      // orbital rings with satellite dots
  | "neon-crosshair"  // precision target with tick marks
  | "neon-pulse";     // concentric rings around a bright core

/** Frame shape drawn around the icon inside a skin. Circle is the classic. */
export type HotspotIconShape =
  | "circle"
  | "square"
  | "diamond"
  | "hexagon"
  | "octagon";

/** Resolved hotspot micro-interaction flags (all concrete values). */
export type HotspotFx = {
  breathing: boolean;
  hoverMagnify: boolean;
  ripple: boolean;
  hoverCard: boolean;
  hoverCardScale: number;
};

/** Resolve a tour's fx settings to concrete values (default ON, scale 1). */
export function resolveHotspotFx(tour: {
  fx_breathing?: boolean;
  fx_hover_magnify?: boolean;
  fx_ripple?: boolean;
  fx_hover_card?: boolean;
  fx_hover_card_scale?: number;
}): HotspotFx {
  return {
    breathing: tour.fx_breathing !== false,
    hoverMagnify: tour.fx_hover_magnify !== false,
    ripple: tour.fx_ripple !== false,
    hoverCard: tour.fx_hover_card !== false,
    hoverCardScale:
      typeof tour.fx_hover_card_scale === "number" &&
      tour.fx_hover_card_scale > 0
        ? tour.fx_hover_card_scale
        : 1,
  };
}

export type Hotspot = {
  id: string;
  scene_id: string;
  type: HotspotType;

  // spherical position (radians)
  yaw: number;
  pitch: number;

  // legacy display
  label: string | null;
  color: string;
  size: number;

  // icon
  icon_key: string | null;      // built-in library key
  icon_url: string | null;      // uploaded image
  icon_tint: string;            // hex, applied to built-in icons

  // appearance
  width_pct: number;            // 0-200 (percent of base)
  height_pct: number;
  link_wh: boolean;             // lock aspect
  opacity: number;              // 0-1
  rotation_deg: number;         // 2D rotation on the sprite

  // label styling
  label_color: string;
  label_size: number;           // px
  label_bold: boolean;

  // flags
  only_hover: boolean;
  shadow: boolean;

  // action
  action: HotspotAction;

  // appears in every scene of the tour at the same yaw/pitch
  is_master: boolean;
  /** When is_master and this array is non-empty, the master only appears in
   *  these scenes (allowlist). Empty/null = every scene in the tour. */
  master_scene_ids?: string[] | null;

  // subtle animation on hover
  animation: HotspotAnimation;

  /** Premium "skin" overlay wrapped around the hotspot icon.
   *  none = plain marker (current behaviour). Others add glowing rings,
   *  crosshairs, hexagon frames, orbiting dots, scanner brackets etc. */
  skin?: HotspotSkin;
  /** Neon glow colour used by every skin (defaults to `color`). */
  glow_color?: string | null;
  /** Glow strength, 0–200 (%). 0 = no glow, 100 = default, 200 = intense. */
  glow_intensity?: number | null;
  /** Frame shape wrapped around a built-in / uploaded icon. */
  icon_shape?: HotspotIconShape;
  /** Fill colour of the shape frame behind the icon (glassy backing).
   *  null = a neutral dark glass. Accepts any hex; alpha applied in CSS. */
  shape_fill_color?: string | null;
  /** Show a glowing connector line from the icon to its popup card. */
  card_connector?: boolean;
  /** Length of that connector, in px, at the default zoom. Drives the stem
   *  under the hover card and the diagonal arm on the anchored popup.
   *  null / undefined = the 20px default. Range 8–160. */
  connector_length?: number | null;

  // label typography extras
  label_font: LabelFont;
  label_bg: string | null;
  /** Where the label sits relative to the hotspot icon.
   *  "bottom" (default, matches legacy behaviour) | "top" | "left" | "right". */
  label_position?: LabelPosition;

  // type-specific payload
  target_scene_id?: string | null;
  /** For cross-tour navigation: when set, the hotspot navigates to a
   *  scene in a DIFFERENT tour. `target_scene_id` still identifies the
   *  scene, and `nav_tour_id` says which tour it lives in. Null (the
   *  default) means the target is in the current tour — the existing
   *  same-tour navigation behaviour.
   *
   *  The viewer checks the current user's access to the target tour
   *  before jumping; if they don't have permission it shows an
   *  access-denied message instead of navigating. */
  nav_tour_id?: string | null;
  info_title?: string | null;
  info_body?: string | null;
  image_url?: string | null;
  overlay_mode?: OverlayMode;
  url?: string | null;

  // video / pdf hotspots
  video_url?: string | null;
  /** Voice-note / narration audio (mp3/wav/m4a). Clicking the hotspot
   *  opens a small floating audio player over the panorama. */
  audio_url?: string | null;
  video_source?: "youtube" | "upload" | null;
  pdf_url?: string | null;
  pdf_name?: string | null;

  // click sound
  sound_effect: SoundEffect;
  sound_effect_url: string | null; // when sound_effect === "custom"

  /** Auto-tour: showcase this hotspot automatically during scene playback. */
  auto_tour_showcase: boolean;
  auto_tour_showcase_at: number; // seconds from scene start when the action fires
  auto_tour_showcase_duration: number; // seconds to leave the popup open before auto-close

  /** For flat (non-panoramic) scenes — position as fractions 0..1 across the image. */
  flat_x: number;
  flat_y: number;

  /** When false, hotspot stays the same on-screen size regardless of camera
   *  zoom (like a UI overlay). When true (default), it lives in world-space
   *  and grows when the user zooms in. */
  scale_on_zoom: boolean;

  /** Fine perspective tuning for the WALL overlay mode (radians). */
  wall_tilt_yaw: number;
  wall_tilt_pitch: number;
  wall_tilt_roll: number;

  /** Polygon hotspot — outline of an arbitrary object drawn by the user. */
  polygon_points: { yaw: number; pitch: number }[] | null;
  polygon_fill_color: string;
  polygon_stroke_color: string;
  polygon_fill_opacity: number;
  polygon_stroke_width: number;

  /** In-place video card. */
  video_show_thumbnail: boolean;
  video_thumbnail_url: string | null;

  /** Popup / player card size as % of viewport (video player, image popup).
   *  20-100. Defaults to 80 when unset. */
  card_size_pct?: number | null;
  /** Thumbnail / hover preview / inline card size as % of default. 50-300.
   *  Applies to the on-panorama VideoCard thumbnail and the hover
   *  VideoPreviewCard. Defaults to 100. */
  thumbnail_size_pct?: number | null;
  /** Hover ripple colour — overrides `color` for the on-hover ripple
   *  effect if set. Leave null to fall back to `color`. */
  ripple_color?: string | null;
  /** Hover ripple max scale, expressed as %. 100 = default (~1.8×
   *  outward). 50 = tighter, 300 = huge wave. */
  ripple_size_pct?: number | null;

  created_at: string;
};
