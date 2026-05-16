import { type BlcssRule, type CSSDecl } from "./types.ts";
import { parseBij6Color, bij6ColorToCSS } from "./math/bij6_color.ts";
import { parseLightLengthSize } from "./math/light_length_size.ts";
import { parsePGTier, pgTierToCSS } from "./math/pressure_gate_zindex.ts";
import { parseFsmTransition } from "./math/fsm_transition_css.ts";

// Brick model base unit (1em = 16px). brick(N) = log(N+1) × 1.150 × BASE
const BRICK_BASE_PX = 16;

/**
 * Token substitution — applied before dispatch.
 * tick(N) and brick(N) may appear anywhere in a value string (inline or
 * standalone). Both are substituted in one pass so they can compose.
 *
 * tick(N)  → calc(N * var(--booLang-base-tick-ms, 100) * 1ms)
 *   CSS time unit derived from system tick cadence. Reads --booLang-base-tick-ms
 *   at paint time; fallback 100ms (perception minimum).
 *
 * brick(N) → log(N+1) × 1.150 × BRICK_BASE_PX px (compile-time constant)
 *   Spatial unit from the brick model. Compile-time resolution keeps CSS
 *   output static and avoids CSS log() compat issues.
 */
function substituteTokens(raw: string): { text: string; types: Set<CSSDecl["valueType"]> } {
  let result = raw;
  const types = new Set<CSSDecl["valueType"]>();

  if (result.includes("tick(")) {
    result = result.replace(/tick\s*\(\s*([\d.]+)\s*\)/g, (_, n) => {
      types.add("tick");
      return `calc(${parseFloat(n)} * var(--booLang-base-tick-ms, 100) * 1ms)`;
    });
  }

  if (result.includes("brick(")) {
    result = result.replace(/brick\s*\(\s*([\d.]+)\s*\)/g, (_, n) => {
      types.add("brick");
      const px = Math.log(parseFloat(n) + 1) * 1.150 * BRICK_BASE_PX;
      return `${px.toFixed(1)}px`;
    });
  }

  return { text: result, types };
}

function resolveValue(property: string, raw: string): { resolvedCSS: string; valueType: CSSDecl["valueType"] } {
  const t = raw.trim();

  // Inline token substitution — tick() and brick() compose within any value
  const { text: subst, types } = substituteTokens(t);
  if (types.size > 0) {
    // Dominant type for reporting; tick wins over brick if both present
    const valueType: CSSDecl["valueType"] = types.has("tick") ? "tick" : "brick";
    return { resolvedCSS: subst, valueType };
  }

  if (t.startsWith("bij6(")) {
    const isColorProp = property === "color" || property === "background" ||
                        property.endsWith("-color") || property.endsWith("-background");
    if (isColorProp) {
      const c = parseBij6Color(t);
      return { resolvedCSS: bij6ColorToCSS(c), valueType: "bij6" };
    }
    // Numeric bij6: extract first digit as integer
    const m = t.match(/bij6\s*\(\s*(\d)\s*\)/);
    if (m) return { resolvedCSS: `${Number(m[1]) * 4}px`, valueType: "bij6" };
    throw new SyntaxError(`Unrecognized bij6 form for "${property}": "${t}"`);
  }

  if (t.startsWith("ll(")) {
    return { resolvedCSS: parseLightLengthSize(t), valueType: "ll" };
  }

  if (t.startsWith("pg(")) {
    const tier = parsePGTier(t);
    return { resolvedCSS: pgTierToCSS(tier), valueType: "pg" };
  }

  if (t.startsWith("fsm(")) {
    return { resolvedCSS: parseFsmTransition(t, property === "transition" ? "all" : property), valueType: "fsm" };
  }

  // tick(N) → calc(N * var(--booLang-base-tick-ms, 100) * 1ms)
  // Resolves timing to the phase-governor base tick. tick(1)=100ms base cadence.
  const tickM = t.match(/^tick\(\s*(\d+(?:\.\d+)?)\s*\)$/);
  if (tickM) {
    const n = tickM[1];
    return { resolvedCSS: `calc(${n} * var(--booLang-base-tick-ms, 100) * 1ms)`, valueType: "tick" };
  }

  // brick(N) → log(N+1) × 1.150 × 16px — spatial unit from booLang brick model
  const brickM = t.match(/^brick\(\s*(\d+(?:\.\d+)?)\s*\)$/);
  if (brickM) {
    const n = parseFloat(brickM[1]);
    const px = (Math.log(n + 1) * 1.150 * 16).toFixed(3);
    return { resolvedCSS: `${px}px`, valueType: "brick" };
  }

  return { resolvedCSS: t, valueType: "raw" };
}

/** Parse a single "daiin property: value;" line */
function parseDecl(line: string): CSSDecl | null {
  // Accept: "daiin property: value;" or "  property: value;"
  const m = line.match(/(?:daiin\s+)?([a-z0-9-]+)\s*:\s*(.+?)\s*;?$/);
  if (!m) return null;
  const property = m[1].trim();
  const rawValue = m[2].trim();
  const { resolvedCSS, valueType } = resolveValue(property, rawValue);
  return { property, rawValue, valueType, resolvedCSS };
}

/**
 * Parse .blcss text into BlcssRule[].
 *
 * Format:
 *   chedy selector {
 *     daiin property: value;
 *   }
 * or standard CSS-like:
 *   selector {
 *     property: value;
 *   }
 */
export function parseBlcss(source: string): BlcssRule[] {
  const rules: BlcssRule[] = [];
  const lines = source.split("\n").map(l => l.trim()).filter(l => l && !l.startsWith("//"));

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    // Match "chedy selector {" or "selector {"
    const ruleStart = line.match(/^(?:chedy\s+)?(.+?)\s*\{/);
    if (!ruleStart) { i++; continue; }

    const selector = ruleStart[1].trim();
    const decls: CSSDecl[] = [];
    i++;

    while (i < lines.length && !lines[i].startsWith("}")) {
      const decl = parseDecl(lines[i]);
      if (decl) decls.push(decl);
      i++;
    }

    rules.push({ selector, decls });
    i++; // skip closing }
  }

  return rules;
}
