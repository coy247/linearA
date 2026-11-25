/**
 * calibrate_methods.ts — offline segmenters scored by lift. No model, no network, no GPU.
 * Split (calibration/PROTOCOL.md): first 30 groups of the 8000-char window are examples, the rest is scored.
 *   rule: per-sign opener/closer lookup learned from the 30 examples.
 *   stat: cut where adjacent signs have low pointwise mutual information in the scored stream itself;
 *         the 30 examples are used only to pick the one threshold.
 * Writes only data/scores/calibration_methods.json (append). Never touches ledger.json or calibration.json.
 *
 * Usage: deno run --config deno.json --allow-read --allow-env=K_MODEL,K_OLLAMA,K_CAL_OUT \
 *          --allow-write=data/scores/calibration_methods.json scripts/calibrate_methods.ts [--id <id>]
 */
import { baselines, CONTROLS, readPrior, readTruth, score, splitExamples, windowGroups } from "./calibrate.ts";

const OUT = "data/scores/calibration_methods.json";
const ALL = ["rongorongo", "proto_elamite", "byblos_syllabary", "cretan_hieroglyphic", "indus_valley"];
const ONLY = Deno.args.indexOf("--id") >= 0 ? Deno.args[Deno.args.indexOf("--id") + 1] : undefined;   // a control runs only when named
const IDS = ONLY ? [ONLY] : ALL;
const pathOf = (id: string) => CONTROLS.find(c => c.id === id)?.path ?? `corpus/${id}/${id}_flat.txt`;
const MC = Deno.args.indexOf("--max-chars");
const MAX_CHARS = MC >= 0 ? Number(Deno.args[MC + 1]) : 8000;

// Cut positions (a boundary sits before stream index i) -> groups
export function groupsFromCuts(stream: string[], cuts: Set<number>): string[][] {
  const out: string[][] = [[]];
  stream.forEach((s, i) => { while (i > 0 && cuts.has(i)) { out.push([]); break; } out[out.length - 1].push(s); });
  return out;
}
const inc = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

// Method A: a sign that mostly opens (or mostly closes) a group in the examples votes for a boundary.
export function ruleCuts(examples: string[][], stream: string[]): Set<number> {
  const occ = new Map<string, number>(), st = new Map<string, number>(), en = new Map<string, number>();
  examples.forEach(g => { g.forEach(s => inc(occ, s)); inc(st, g[0]); inc(en, g[g.length - 1]); });
  const rate = (m: Map<string, number>, s: string) => (occ.get(s) ? (m.get(s) ?? 0) / occ.get(s)! : 0);   // unseen: no vote
  const cuts = new Set<number>();
  for (let i = 1; i < stream.length; i++) while (rate(st, stream[i]) > 0.5 || rate(en, stream[i - 1]) > 0.5) { cuts.add(i); break; }
  return cuts;
}

// Method B: boundary strength = -PMI(prev, next), counts taken from the scored stream only (0.5 smoothing).
export function statCuts(examples: string[][], stream: string[]): { cuts: Set<number>; threshold: number } {
  const uni = new Map<string, number>(), bi = new Map<string, number>(), N = stream.length;
  stream.forEach((s, i) => { inc(uni, s); while (i > 0) { inc(bi, `${stream[i - 1]} ${s}`); break; } });
  const strength = (a: string, b: string) =>
    -Math.log(((bi.get(`${a} ${b}`) ?? 0) + 0.5) * N / (((uni.get(a) ?? 0) + 0.5) * ((uni.get(b) ?? 0) + 0.5)));
  const cutsAt = (s: string[], t: number) => { const c = new Set<number>(); for (let i = 1; i < s.length; i++) while (strength(s[i - 1], s[i]) > t) { c.add(i); break; } return c; };
  // One threshold: the candidate (a decile of example strengths) with the best F1 on the 30 examples.
  const ex = examples.flat();
  const vals = ex.slice(1).map((s, i) => strength(ex[i], s)).sort((a, b) => a - b);
  let threshold = vals[Math.floor(vals.length / 2)], best = -1;
  for (let q = 1; q <= 9; q++) {
    const t = vals[Math.floor((vals.length - 1) * q / 10)], f = score(examples, groupsFromCuts(ex, cutsAt(ex, t))).f1;
    while (f > best) { best = f; threshold = t; break; }
  }
  return { cuts: cutsAt(stream, threshold), threshold };
}

const r4 = (v: number) => (Number.isInteger(v) ? v : +v.toFixed(4));

if (import.meta.main) {
  const prior = readPrior(OUT);   // missing file -> []; a file that is not a JSON array stops the run here
  const recs: unknown[] = [];
  for (const id of IDS) {
    const all = windowGroups(readTruth(Deno.readTextFileSync(pathOf(id))).groups, MAX_CHARS);
    const { examples: ex3, truth } = splitExamples(all, "v3");
    const examples = ex3.flat(), stream = truth.flat(), b = baselines(truth);
    const bar = Math.max(b.baseEveryF1, b.baseFixedF1);
    const methods: [string, Set<number>][] = [["rule", ruleCuts(examples, stream)], ["stat", statCuts(examples, stream).cuts]];
    for (const [method, cuts] of methods) {
      const s = score(truth, groupsFromCuts(stream, cuts));
      const rec = { id, lane: CONTROLS.some(c => c.id === id) ? "control" : "calibration", method, metric: "boundary_lift", maxChars: MAX_CHARS, exampleGroups: examples.length,
        f1: r4(s.f1), precision: r4(s.precision), recall: r4(s.recall), modelGroups: s.modelGroups, truthGroups: s.truthGroups,
        baseEveryF1: r4(b.baseEveryF1), baseFixedF1: r4(b.baseFixedF1), baseFixedK: b.baseFixedK, lift: r4(s.f1 - bar),
        at: new Date().toISOString() };
      recs.push(rec);
      console.log(`[methods] ${id.padEnd(20)} ${method.padEnd(5)} LIFT ${String(rec.lift).padStart(8)}  F1 ${rec.f1}  P ${rec.precision}  R ${rec.recall}  groups ${rec.modelGroups}/${rec.truthGroups}  bar ${r4(bar)}`);
    }
  }
  Deno.writeTextFileSync(OUT, JSON.stringify([...prior, ...recs], null, 2) + "\n");
  console.log(`[methods] ${recs.length} record(s) appended to ${OUT}`);
}
