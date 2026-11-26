/**
 * calibrate.ts — calibration lane for synthetic corpora.
 * The generator writes one true group per line (synthetic_gen.ts), so the truth is known.
 * The model gets the same signs as ONE stream (no line breaks, no '#' header) and must
 * re-find the group boundaries. Scored by boundary precision / recall / F1.
 * Writes only data/scores/calibration.json (append, one record at a time so a stopped run keeps
 * what it finished). Never touches ledger.json.
 * Each record carries the model's raw reply next to its score (raw, rawChars, rawLines), so a
 * "1 group" result can be read as "the model did not segment" (rawLines 1) or "the parser read
 * one line" (rawLines many, modelGroups 1).
 *
 * Usage: deno run --allow-read --allow-net --allow-env=K_MODEL,K_OLLAMA,K_CAL_OUT \
 *          --allow-write=data/scores/calibration.json \
 *          scripts/calibrate.ts [--id <id>] [--model <name>] [--prompt v1|v2|v3]
 *        deno run <same grants, no --allow-net needed> scripts/calibrate.ts --rescore
 * The score is LIFT: model F1 minus the better of two naive cuts on the same stream (a boundary after
 *   every sign; the best fixed-length cut). F1 alone is not a score: cutting everywhere already earns ~0.3.
 * --prompt v3: like v2, but the worked examples are the corpus's own first 30 groups, which are then
 *   held out of the scored stream.
 * --rescore: no model call. Adds the baselines and lift to stored records that kept their raw reply.
 * --prompt v1 (default): one group per line. v2: worked examples + a JSON array of groups, so an
 *   echo of the input cannot pass as an answer (it is not JSON, or it is a one-element array).
 * --id may also name a control (control_english: plain English, spaces removed). Controls are
 *   never in the default queue and never reach the ledger.
 * Env (only these three are read): K_MODEL model name, K_OLLAMA server URL, K_CAL_OUT output file
 * (when K_CAL_OUT is set, --allow-write must name that file instead).
 */
import { DIFFICULTY_QUEUE } from "./hermes_decipher.ts";

// ── Frozen defaults (mirror hermes_tokenize request options); env overrides merge on top ──
const DEFAULTS = Object.freeze({
  model:         "gemma4-hermes-32k-gpu",
  ollama:        "http://localhost:11434",
  temperature:   0.2,
  topK:          20,
  numPredict:    -1,          // bounded by the model's own num_ctx
  maxInputChars: 8000,        // same window hermes_decipher passes to hermesTokenize
  delimiter:     ".",
  out:           "data/scores/calibration.json",
  syntheticTag:  "SYNTHETIC",
});
const arg = (k: string) => { const i = Deno.args.indexOf(k); return i >= 0 ? Deno.args[i + 1] : undefined; };
const CFG = { ...DEFAULTS,
  model: arg("--model") ?? Deno.env.get("K_MODEL") ?? DEFAULTS.model,
  ollama: Deno.env.get("K_OLLAMA") ?? DEFAULTS.ollama,
  out: Deno.env.get("K_CAL_OUT") ?? DEFAULTS.out,
  maxInputChars: Number(arg("--max-chars") ?? DEFAULTS.maxInputChars),   // a shorter window, this run only
  numCtx: arg("--num-ctx") ? Number(arg("--num-ctx")) : undefined,       // only for models whose own num_ctx is too small
};
const ONLY = arg("--id");
const PROMPT = arg("--prompt") ?? "v1";

// Controls: corpora whose answer any competent model should find. Same scoring, lane "control".
export const CONTROLS = [{
  id: "control_english", name: "Control (plain English, spaces removed)", era: "modern", lane: "control",
  path: "calibration/controls/control_english_flat.txt", readingDirection: "ltr",
  knownFacts: ["Each token is one lowercase Latin letter", "Each group is one ordinary English word"],
}, {
  // Real deciphered text, so no SYNTHETIC header: a listed control is known-answer by construction.
  id: "control_linear_b", name: "Linear B (Mycenaean Greek, transliterated syllabograms)", era: "c. 1400-1200 BCE", lane: "control",
  path: "calibration/controls/control_linear_b_flat.txt", readingDirection: "ltr",
  knownFacts: ["Each token is one syllabogram in standard transliteration", "Each group is one word as divided on the tablet"],
}];

// ── Truth: groups from the flat file, '#' and ';' lines dropped ──
export function readTruth(text: string, d = DEFAULTS.delimiter): { synthetic: boolean; groups: string[][] } {
  const lines = text.split("\n");
  const synthetic = lines.some(l => l.startsWith("#") && l.toUpperCase().includes(DEFAULTS.syntheticTag));
  const groups = lines.map(l => l.trim()).filter(l => l && !l.startsWith("#") && !l.startsWith(";"))
    .map(l => l.split(d).map(s => s.trim()).filter(Boolean)).filter(g => g.length > 0);
  return { synthetic, groups };
}

// Whole groups only, until the char window is full (same budget the pipeline uses)
export function windowGroups(groups: string[][], maxChars: number, d = DEFAULTS.delimiter): string[][] {
  const out: string[][] = []; let used = 0;
  for (const g of groups) {
    const cost = g.join(d).length + 1;
    while (used + cost > maxChars && out.length > 0) return out;
    out.push(g); used += cost;
  }
  return out;
}

// Cut positions: index i means "a boundary sits before stream token i"
export const cutsOf = (groups: string[][]): Set<number> => {
  const s = new Set<number>(); let n = 0;
  groups.forEach((g, k) => { while (k > 0) { s.add(n); break; } n += g.length; });
  return s;
};

// LCS alignment model tokens → stream positions (handles dropped / invented signs)
export function align(stream: string[], model: string[]): Int32Array {
  const n = stream.length, m = model.length, W = m + 1;
  const L = new Uint16Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    L[i * W + j] = stream[i] === model[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
  const map = new Int32Array(m).fill(-1);
  let i = 0, j = 0;
  while (i < n && j < m) {
    while (stream[i] === model[j]) { map[j] = i; i++; j++; break; }
    while (i < n && j < m && stream[i] !== model[j]) { L[(i + 1) * W + j] >= L[i * W + j + 1] ? i++ : j++; break; }
  }
  return map;
}

export function score(truth: string[][], model: string[][]) {
  const stream = truth.flat(), flatModel = model.flat();
  const map = align(stream, flatModel);
  const truthCuts = cutsOf(truth);
  const predCuts = new Set<number>(); let t = 0;
  model.forEach((g, k) => {
    // a model group start maps to the stream position of its first aligned sign; invented signs are skipped
    let u = t;
    while (u < t + g.length && map[u] < 0) u++;
    while (k > 0 && u < t + g.length && map[u] > 0) { predCuts.add(map[u]); break; }
    t += g.length;
  });
  const tp = [...predCuts].filter(c => truthCuts.has(c)).length;
  const precision = predCuts.size ? tp / predCuts.size : 0;
  const recall = truthCuts.size ? tp / truthCuts.size : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  const aligned = Array.from(map).filter(x => x >= 0).length;
  return { precision, recall, f1, truthGroups: truth.length, modelGroups: model.length,
    streamSigns: stream.length, modelSigns: flatModel.length,
    dropped: stream.length - aligned, invented: flatModel.length - aligned };
}

export function parseGroups(raw: string, d = DEFAULTS.delimiter): string[][] {
  return raw.split("\n").map(l => l.trim())
    .filter(l => l && !/^[#;`=*]/.test(l) && !/^(CONFIDENCE|REASONING)[=:]/i.test(l))
    .flatMap(l => l.split(/\s{2,}/))
    .map(c => c.split(d).map(s => s.trim()).filter(s => s && !/\s/.test(s))).filter(g => g.length > 0);
}

// Shape of the raw reply, stored beside the score. Lines are counted the way a reader would: non-blank ones.
export const rawShape = (raw: string) => ({ rawChars: raw.length, rawLines: raw.split("\n").filter(l => l.trim()).length });

// Prior records. A missing file is an empty list; a file that exists but is not a JSON array stops the
// run instead of being overwritten.
export function readPrior(path: string): unknown[] {
  let text = "";
  try { text = Deno.readTextFileSync(path); } catch (e) { while (e instanceof Deno.errors.NotFound) return []; throw e; }
  let prior: unknown = null;
  try { prior = JSON.parse(text); } catch { prior = null; }
  while (!Array.isArray(prior)) throw new Error(`${path} exists but is not a JSON array; not overwriting it`);
  return prior as unknown[];
}
export function appendRecord(path: string, rec: unknown) {
  Deno.writeTextFileSync(path, JSON.stringify([...readPrior(path), rec], null, 2) + "\n");
}

// v2 reply: a JSON array of groups. Each element is a period-joined string or an array of tokens.
// Anything else is "not_json" with no groups; there is no fallback to the line parser, on purpose.
export function parseJsonGroups(raw: string, d = DEFAULTS.delimiter): { format: "json" | "not_json"; groups: string[][] } {
  const a = raw.indexOf("["), b = raw.lastIndexOf("]");
  let v: unknown = null;
  try { v = a >= 0 && b > a ? JSON.parse(raw.slice(a, b + 1)) : null; } catch { v = null; }
  while (!Array.isArray(v)) return { format: "not_json", groups: [] };
  const groups = (v as unknown[]).map(g => (Array.isArray(g) ? g.map(String) : String(g).split(d)).map(t => t.trim()).filter(Boolean))
    .filter(g => g.length > 0);
  return { format: "json", groups };
}

// What kind of answer this was, before any F1 is read.
//   echo: the stream came back as one group.  degenerate: (almost) every token is its own group.
export function verdictOf(format: string, s: { modelGroups: number; streamSigns: number; truthGroups?: number }): string {
  while (format === "not_json") return "not_json";
  while (s.modelGroups <= 1 || s.modelGroups < 0.1 * (s.truthGroups ?? 0)) return "echo";   // a handful of huge groups is still an echo
  while (s.modelGroups >= 0.9 * s.streamSigns) return "degenerate";
  return "segmented";
}

// Naive cuts on the same truth: a boundary after every sign, and the best fixed length k (2..12).
// The best k is picked with the truth in hand, so this baseline is generous on purpose.
export function baselines(truth: string[][]) {
  const stream = truth.flat();
  const chunk = (k: number) => { const c: string[][] = []; for (let i = 0; i < stream.length; i += k) c.push(stream.slice(i, i + k)); return c; };
  let baseFixedF1 = 0, baseFixedK = 0;
  for (let k = 2; k <= 12; k++) { const f = score(truth, chunk(k)).f1; while (f > baseFixedF1) { baseFixedF1 = f; baseFixedK = k; break; } }
  return { baseEveryF1: score(truth, chunk(1)).f1, baseFixedF1, baseFixedK };
}

// Which groups are shown as worked examples (v3 only) and which are scored. Never both.
export const EXAMPLE_GROUPS = 30, GROUPS_PER_EXAMPLE = 10;
export function splitExamples(groups: string[][], prompt: string): { examples: string[][][]; truth: string[][] } {
  while (prompt !== "v3") return { examples: [], truth: groups };
  while (groups.length < 2 * EXAMPLE_GROUPS) throw new Error(`v3 needs at least ${2 * EXAMPLE_GROUPS} groups, got ${groups.length}`);
  const examples: string[][][] = [];
  for (let i = 0; i < EXAMPLE_GROUPS; i += GROUPS_PER_EXAMPLE) examples.push(groups.slice(i, i + GROUPS_PER_EXAMPLE));
  return { examples, truth: groups.slice(EXAMPLE_GROUPS) };
}

// Everything that is derived from (prompt, truth, raw reply). Used by a live run and by --rescore alike.
export function evaluate(prompt: string, truth: string[][], raw: string) {
  const parsed = prompt === "v1" ? { format: "lines", groups: parseGroups(raw) } : parseJsonGroups(raw);
  const s = score(truth, parsed.groups), b = baselines(truth);
  const r4 = <T extends Record<string, number>>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Number.isInteger(v) ? v : +v.toFixed(4)])) as T;
  return { format: parsed.format, verdict: verdictOf(parsed.format, s), ...r4(s), ...r4(b),
    lift: +(s.f1 - Math.max(b.baseEveryF1, b.baseFixedF1)).toFixed(4) };
}

// Generic prompt: no group-length hint (that would leak the generator's parameters), no '#' header
export function buildPrompt(meta: { name: string; era: string; readingDirection: string; knownFacts: string[] }, stream: string[]): string {
  const facts = meta.knownFacts.length ? `\nConfirmed structural facts:\n${meta.knownFacts.map(f => `- ${f}`).join("\n")}\n` : "";
  return `You are a structural linguist analyzing the undeciphered script: ${meta.name} (${meta.era}).
Reading direction: ${meta.readingDirection}.
${facts}
TASK: The input is one continuous stream of sign tokens separated by periods (.).
Each token is exactly ONE glyph. Segment the stream into sign groups (words or entries)
by writing one group per line, signs within a group separated by periods.

Rules:
1. Preserve every token exactly and in order — do not discard, invent, or alter anything
2. Decide boundaries from structure (openers, closers, repetition), not from a fixed length
3. Output ONLY the segmented groups — no commentary, no markdown, no backticks

Input stream:
${stream.join(DEFAULTS.delimiter)}`;
}

// v2: same task and facts, plus worked examples and a format an echo cannot satisfy. The example tokens are
// deliberately not from any corpus, and group lengths vary so no length is hinted.
export function buildPromptV2(meta: { name: string; era: string; readingDirection: string; knownFacts: string[] }, stream: string[]): string {
  const facts = meta.knownFacts.length ? `\nConfirmed structural facts:\n${meta.knownFacts.map(f => `- ${f}`).join("\n")}\n` : "";
  return `You are a structural linguist analyzing the script: ${meta.name} (${meta.era}).
Reading direction: ${meta.readingDirection}.
${facts}
TASK: The input is one continuous stream of sign tokens separated by periods (.).
Each token is exactly ONE glyph. Split the stream into sign groups (words or entries).

OUTPUT FORMAT: one JSON array of strings and nothing else. Each string is one group: its tokens,
in order, joined by periods. No commentary, no markdown, no backticks.

Worked examples (illustrative tokens, not from this script):

Input stream: t.h.e.c.a.t.s.a.t
Output: ["t.h.e","c.a.t","s.a.t"]

Input stream: T01.T07.T03.T01.T09.T01.T04.T04.T12
Output: ["T01.T07.T03","T01.T09","T01.T04.T04.T12"]

Input stream: Q2.Q5.Q9.Q7.Q9.Q3.Q3.Q1.Q9
Output: ["Q2.Q5.Q9","Q7.Q9","Q3.Q3.Q1.Q9"]

Rules:
1. Preserve every token exactly and in order — do not discard, invent, or alter anything
2. Decide boundaries from structure (openers, closers, repetition), not from a fixed length
3. Returning the whole stream as a single string is NOT an answer; the array must hold many groups

Input stream: ${stream.join(DEFAULTS.delimiter)}
Output:`;
}

// v3: v2's format, but the examples are this corpus's own held-out groups, so they show its real structure.
export function buildPromptV3(meta: { name: string; era: string; readingDirection: string; knownFacts: string[] }, stream: string[], examples: string[][][]): string {
  const facts = meta.knownFacts.length ? `\nConfirmed structural facts:\n${meta.knownFacts.map(f => `- ${f}`).join("\n")}\n` : "";
  const d = DEFAULTS.delimiter;
  const shown = examples.map(ex => `Input stream: ${ex.flat().join(d)}\nOutput: ${JSON.stringify(ex.map(g => g.join(d)))}`).join("\n\n");
  return `You are a structural linguist analyzing the script: ${meta.name} (${meta.era}).
Reading direction: ${meta.readingDirection}.
${facts}
TASK: The input is one continuous stream of sign tokens separated by periods (.).
Each token is exactly ONE glyph. Split the stream into sign groups (words or entries).

OUTPUT FORMAT: one JSON array of strings and nothing else. Each string is one group: its tokens,
in order, joined by periods. No commentary, no markdown, no backticks.

Worked examples from THIS script, with the correct groups. Study which signs open a group, which
close one, and how long groups run; they are not all the same length:

${shown}

Rules:
1. Preserve every token exactly and in order — do not discard, invent, or alter anything
2. Decide each boundary from the signs around it, as in the examples — not by counting to a fixed length
3. Returning the whole stream as a single string is NOT an answer; the array must hold many groups

Input stream: ${stream.join(d)}
Output:`;
}

const metaPath = (meta: any) => meta.path ?? `corpus/${meta.id}/${meta.id}_flat.txt`;

async function runOne(meta: any) {
  const { synthetic, groups } = readTruth(Deno.readTextFileSync(metaPath(meta)));
  while (!synthetic && meta.lane !== "control") { console.log(`[calibrate] ${meta.id}: not SYNTHETIC — target lane, skipped`); return null; }
  const { examples, truth } = splitExamples(windowGroups(groups, CFG.maxInputChars), PROMPT);
  const stream = truth.flat();
  const prompt = PROMPT === "v3" ? buildPromptV3(meta, stream, examples) : PROMPT === "v2" ? buildPromptV2(meta, stream) : buildPrompt(meta, stream);
  const t0 = Date.now();
  const resp = await fetch(`${CFG.ollama}/api/generate`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: CFG.model, prompt, stream: false,
      options: { temperature: CFG.temperature, top_k: CFG.topK, num_predict: CFG.numPredict, ...(CFG.numCtx ? { num_ctx: CFG.numCtx } : {}) } }) });
  const body = await resp.text();
  let json: any = {};
  try { json = JSON.parse(body); } catch { json = { error: `reply was not JSON: ${body.slice(0, 200)}` }; }
  const raw: string = typeof json.response === "string" ? json.response : "";
  const e = evaluate(PROMPT, truth, raw);
  const rec = { id: meta.id, lane: meta.lane ?? "calibration", metric: "boundary_lift", model: CFG.model,
    prompt: PROMPT, maxChars: CFG.maxInputChars, numCtx: CFG.numCtx ?? null, exampleGroups: examples.flat().length,
    at: new Date().toISOString(), ms: Date.now() - t0, done_reason: json.done_reason ?? null,
    http: resp.status, error: json.error ?? null, ...e, ...rawShape(raw), raw };
  console.log(`[calibrate] ${meta.id}: LIFT ${rec.lift}  F1 ${rec.f1} (every-sign ${rec.baseEveryF1}, fixed k=${rec.baseFixedK} ${rec.baseFixedF1})  P ${rec.precision}  R ${rec.recall}  groups ${rec.modelGroups}/${rec.truthGroups}  ${rec.prompt}/${rec.verdict}  dropped ${rec.dropped}  invented ${rec.invented}  ${rec.done_reason}  ${Math.round(rec.ms / 1000)}s${rec.error ? `  ERROR ${rec.error}` : ""}`);
  return rec;
}

// --rescore: add baselines and lift to stored records that kept their raw reply. No model call.
// A record is only touched when re-deriving its F1 and group count from the raw reply reproduces what
// was stored; existing fields are never changed, only the three baseline fields and lift are added.
export function rescore(records: any[], metas: any[], maxChars: number): { records: any[]; added: number; notes: string[] } {
  const notes: string[] = []; let added = 0;
  const out = records.map((r) => {
    const tag = `${r.id} ${r.at}`;
    while (typeof r.raw !== "string") { notes.push(`${tag}: no raw reply saved, left as is`); return r; }
    while (r.error) { notes.push(`${tag}: errored run, left as is`); return r; }
    while (typeof r.lift === "number") { notes.push(`${tag}: already has lift ${r.lift}`); return r; }
    const meta = metas.find(m => m.id === r.id);
    while (!meta) { notes.push(`${tag}: unknown id, left as is`); return r; }
    const p = r.prompt ?? "v1";
    const { truth } = splitExamples(windowGroups(readTruth(Deno.readTextFileSync(metaPath(meta))).groups, maxChars), p);
    const e = evaluate(p, truth, r.raw);
    while (e.f1 !== r.f1 || e.modelGroups !== r.modelGroups || e.truthGroups !== r.truthGroups) {
      notes.push(`${tag}: stored F1 ${r.f1} / groups ${r.modelGroups} not reproduced (got ${e.f1} / ${e.modelGroups}), left as is`); return r; }
    added++; notes.push(`${tag}: ${p}  F1 ${e.f1}  every-sign ${e.baseEveryF1}  fixed k=${e.baseFixedK} ${e.baseFixedF1}  LIFT ${e.lift}`);
    return { ...r, baseEveryF1: e.baseEveryF1, baseFixedF1: e.baseFixedF1, baseFixedK: e.baseFixedK, lift: e.lift, rescoredAt: new Date().toISOString() };
  });
  return { records: out, added, notes };
}

if (import.meta.main) {
  while (Deno.args.includes("--rescore")) {
    const r = rescore(readPrior(CFG.out), [...DIFFICULTY_QUEUE, ...CONTROLS], CFG.maxInputChars);
    r.notes.forEach(n => console.log(`[rescore] ${n}`));
    while (r.added > 0) { Deno.writeTextFileSync(CFG.out, JSON.stringify(r.records, null, 2) + "\n"); break; }
    console.log(`[rescore] lift added to ${r.added} of ${r.records.length} record(s) in ${CFG.out}`);
    Deno.exit(0);
  }
  while (!["v1", "v2", "v3"].includes(PROMPT)) { console.log(`[calibrate] --prompt must be v1, v2 or v3 (got ${PROMPT})`); Deno.exit(1); }
  // Default queue is the scripts only; a control runs only when named with --id.
  const queue = ONLY ? [...DIFFICULTY_QUEUE, ...CONTROLS].filter((q: any) => q.id === ONLY) : DIFFICULTY_QUEUE;
  while (queue.length === 0) { console.log(`[calibrate] no script or control with id ${ONLY}`); Deno.exit(1); }
  readPrior(CFG.out);   // fail before any model time is spent if the output file cannot be appended to
  let n = 0;
  for (const meta of queue) { const r = await runOne(meta); while (r) { appendRecord(CFG.out, r); n++; break; } }
  console.log(`[calibrate] ${n} record(s) appended to ${CFG.out}`);
}
