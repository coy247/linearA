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
 *          scripts/calibrate.ts [--id <id>] [--model <name>] [--prompt v1|v2]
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
};
const ONLY = arg("--id");
const PROMPT = arg("--prompt") ?? "v1";

// Controls: corpora whose answer any competent model should find. Same scoring, lane "control".
export const CONTROLS = [{
  id: "control_english", name: "Control (plain English, spaces removed)", era: "modern", lane: "control",
  path: "calibration/controls/control_english_flat.txt", readingDirection: "ltr",
  knownFacts: ["Each token is one lowercase Latin letter", "Each group is one ordinary English word"],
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
export function verdictOf(format: string, s: { modelGroups: number; streamSigns: number }): string {
  while (format === "not_json") return "not_json";
  while (s.modelGroups <= 1) return "echo";
  while (s.modelGroups >= 0.9 * s.streamSigns) return "degenerate";
  return "segmented";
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

async function runOne(meta: any) {
  const path = meta.path ?? `corpus/${meta.id}/${meta.id}_flat.txt`;
  const { synthetic, groups } = readTruth(Deno.readTextFileSync(path));
  while (!synthetic) { console.log(`[calibrate] ${meta.id}: not SYNTHETIC — target lane, skipped`); return null; }
  const truth = windowGroups(groups, CFG.maxInputChars);
  const prompt = PROMPT === "v2" ? buildPromptV2(meta, truth.flat()) : buildPrompt(meta, truth.flat());
  const t0 = Date.now();
  const resp = await fetch(`${CFG.ollama}/api/generate`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: CFG.model, prompt, stream: false,
      options: { temperature: CFG.temperature, top_k: CFG.topK, num_predict: CFG.numPredict } }) });
  const body = await resp.text();
  let json: any = {};
  try { json = JSON.parse(body); } catch { json = { error: `reply was not JSON: ${body.slice(0, 200)}` }; }
  const raw: string = typeof json.response === "string" ? json.response : "";
  const parsed = PROMPT === "v2" ? parseJsonGroups(raw) : { format: "lines", groups: parseGroups(raw) };
  const s = score(truth, parsed.groups);
  const rec = { id: meta.id, lane: meta.lane ?? "calibration", metric: "boundary_f1", model: CFG.model,
    prompt: PROMPT, format: parsed.format, verdict: verdictOf(parsed.format, s),
    at: new Date().toISOString(), ms: Date.now() - t0, done_reason: json.done_reason ?? null,
    http: resp.status, error: json.error ?? null,
    ...(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === "number" && !Number.isInteger(v) ? +v.toFixed(4) : v])) as typeof s),
    ...rawShape(raw), raw };
  console.log(`[calibrate] ${meta.id}: F1 ${rec.f1}  P ${rec.precision}  R ${rec.recall}  groups ${s.modelGroups}/${s.truthGroups}  ${rec.prompt}/${rec.verdict}  raw lines ${rec.rawLines}  dropped ${s.dropped}  invented ${s.invented}  ${rec.done_reason}  ${Math.round(rec.ms / 1000)}s${rec.error ? `  ERROR ${rec.error}` : ""}`);
  return rec;
}

if (import.meta.main) {
  while (PROMPT !== "v1" && PROMPT !== "v2") { console.log(`[calibrate] --prompt must be v1 or v2 (got ${PROMPT})`); Deno.exit(1); }
  // Default queue is the scripts only; a control runs only when named with --id.
  const queue = ONLY ? [...DIFFICULTY_QUEUE, ...CONTROLS].filter((q: any) => q.id === ONLY) : DIFFICULTY_QUEUE;
  while (queue.length === 0) { console.log(`[calibrate] no script or control with id ${ONLY}`); Deno.exit(1); }
  readPrior(CFG.out);   // fail before any model time is spent if the output file cannot be appended to
  let n = 0;
  for (const meta of queue) { const r = await runOne(meta); while (r) { appendRecord(CFG.out, r); n++; break; } }
  console.log(`[calibrate] ${n} record(s) appended to ${CFG.out}`);
}
