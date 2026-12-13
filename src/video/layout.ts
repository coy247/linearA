/**
 * layout.ts — Video layout constants derived from booLang primitives.
 *
 * All values are named. No bare numeric literals in ffmpeg-compose.ts.
 *
 * Typography: ll(n) tiers from light_length, expressed as height-relative
 * ratios so rendered point sizes scale with resolution.
 *
 * Layout ratios: named structural constants (no booLang primitive owns
 * layout geometry — names are sufficient).
 *
 * Phase opacities: named after the four boobee phases so the video layer
 * stays semantically aligned with the CSS layer.
 *
 * Temporal: named segment duration defaults.
 */

import { fromBij6Digit } from "../../../booLang-hardening/light_length.ts";

// ── Typography — ll(n) tier → height-relative ratio ──────────────────────────
//
// Compute ImageMagick pointsize:
//   pointsize = Math.round(frameHeight * LL_VIDEO_RATIO[n])
//
// Tier semantics mirror the CSS layer (light_length_size.ts):
//   ll(0) → initial/reset     ll(1) → 1em    ll(2) → 2em
//   ll(3) → 3em               ll(4) → 4em    ll(5) → 100vw (hero)
//
// Ratios are derived from the current render targets at 1080p baseline,
// then expressed as ratios so all output resolutions scale correctly.
// ll(4) and ll(5) previously used absolute pointsizes (72, 240) that
// did not scale — this corrects that.

export const LL_VIDEO_RATIO: Record<number, number> = {
  0: 0,       // reset — no-op in video context
  1: 0.016,   // ll(1) — caption / subtitle
  2: 0.022,   // ll(2) — role / archetype label (lower-third sub-line)
  3: 0.045,   // ll(3) — character name (lower-third primary line)
  4: 0.067,   // ll(4) — title card text (was hardcoded 72pt @ 1080p)
  5: 0.222,   // ll(5) — sign display hero (was hardcoded 240pt @ 1080p)
};

/** Compute ImageMagick pointsize for a given ll tier and frame height. */
export function llPointSize(tier: number, frameHeight: number): number {
  if (tier < 0 || tier > 5) throw new RangeError(`ll tier must be 0–5, got ${tier}`);
  if (tier > 0) fromBij6Digit(tier); // validate against bij6 digit domain
  return Math.round(frameHeight * LL_VIDEO_RATIO[tier]);
}

// ── Layout ratios — named structural geometry ─────────────────────────────────

/** Lower-third bar height as a fraction of frame height. */
export const LOWER_THIRD_HEIGHT_RATIO = 0.10;

/** Gap between lower-third bar bottom and frame bottom, as fraction of height. */
export const LOWER_THIRD_BOTTOM_MARGIN = 0.06;

/** Left/right padding as a fraction of frame width. */
export const HORIZONTAL_PAD_RATIO = 0.04;

// ── Phase opacities — aligned with boobee phase model ────────────────────────
//
// Four phases: Perky (0), Buoyant (1), Gravity_Kissed (2), Southbound (3).
// Opacity descends through the phase arc — phase 0 is fully present,
// phase 3 is near-receded. Used for border, glow, and overlay alpha values.

export const PHASE_OPACITY: Record<0 | 1 | 2 | 3, number> = {
  0: 0.9,   // Perky — full presence
  1: 0.8,   // Buoyant — nominal
  2: 0.6,   // Gravity_Kissed — receding
  3: 0.5,   // Southbound — terminal
};

// ── Temporal — segment duration defaults ─────────────────────────────────────

/** Default hold duration in seconds for a sign display segment. */
export const SIGN_DISPLAY_SECS = 3;

/** Default hold duration in seconds for a title card segment. */
export const TITLE_CARD_SECS = 3;
