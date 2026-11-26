// deno test --allow-read --allow-env=K_MODEL,K_OLLAMA,K_CAL_OUT scripts/calibrate_test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { baselines, buildPromptV2, buildPromptV3, CONTROLS, evaluate, EXAMPLE_GROUPS, parseJsonGroups, readTruth, rescore, score, splitExamples, verdictOf, windowGroups } from "./calibrate.ts";

const truth = [["t", "h", "e"], ["c", "a", "t"], ["s", "a", "t"]];
const stream = truth.flat();
const judge = (raw: string) => { const p = parseJsonGroups(raw); const s = score(truth, p.groups); return { ...s, verdict: verdictOf(p.format, s) }; };

Deno.test("a correct JSON answer scores F1 1 and is 'segmented'", () => {
  const r = judge('["t.h.e","c.a.t","s.a.t"]');
  assertEquals([r.f1, r.verdict, r.modelGroups], [1, "segmented", 3]);
});
Deno.test("arrays of tokens and fenced JSON are accepted", () => {
  assertEquals(judge('```json\n[["t","h","e"],["c","a","t"],["s","a","t"]]\n```').f1, 1);
});
Deno.test("an echo of the stream is not_json, with no groups and F1 0", () => {
  const r = judge(stream.join("."));
  assertEquals([r.verdict, r.modelGroups, r.f1], ["not_json", 0, 0]);
});
Deno.test("an echo wrapped as a one-element array is 'echo'", () => {
  const r = judge(JSON.stringify([stream.join(".")]));
  assertEquals([r.verdict, r.f1], ["echo", 0]);
});
Deno.test("one token per group is 'degenerate', not 'segmented'", () => {
  assertEquals(judge(JSON.stringify(stream)).verdict, "degenerate");
});
Deno.test("control corpus is readable, tagged, and its example words are not leaked by the prompt", () => {
  const c = CONTROLS[0];
  const { synthetic, groups } = readTruth(Deno.readTextFileSync(c.path));
  assertEquals(synthetic, true);
  assertEquals(groups.every(g => g.every(t => /^[a-z]$/.test(t))), true);
  const words = new Set(groups.map(g => g.join("")));
  assertEquals(["cat", "sat"].some(w => words.has(w)), false);
  assertEquals(buildPromptV2(c, groups.flat()).endsWith("Output:"), true);
});

Deno.test("lift is 0 or below for the naive cuts themselves, and positive for the right answer", () => {
  const t = [["a", "b", "c"], ["d", "e"], ["f", "g", "h", "i"], ["j"], ["k", "l", "m"]];
  const s = t.flat();
  assertEquals(evaluate("v2", t, JSON.stringify(t.map(g => g.join(".")))).lift > 0, true);
  assertEquals(evaluate("v2", t, JSON.stringify(s)).lift <= 0, true);                       // a cut after every sign
  const b = baselines(t); const pairs: string[] = []; for (let i = 0; i < s.length; i += b.baseFixedK) pairs.push(s.slice(i, i + b.baseFixedK).join("."));
  assertEquals(evaluate("v2", t, JSON.stringify(pairs)).lift <= 0, true);                   // the best fixed-length cut
});
Deno.test("v3 examples are held out of the scored stream and appear in the prompt", () => {
  const all = windowGroups(readTruth(Deno.readTextFileSync("corpus/byblos_syllabary/byblos_syllabary_flat.txt")).groups, 8000);
  const { examples, truth } = splitExamples(all, "v3");
  assertEquals([examples.flat().length, truth.length], [EXAMPLE_GROUPS, all.length - EXAMPLE_GROUPS]);
  assertEquals(truth[0], all[EXAMPLE_GROUPS]);
  const prompt = buildPromptV3({ name: "x", era: "y", readingDirection: "rtl", knownFacts: [] }, truth.flat(), examples);
  assertEquals(prompt.includes(JSON.stringify(examples[0].map(g => g.join(".")))), true);
  assertEquals(prompt.split("Input stream: ").pop()!.startsWith(truth.flat().slice(0, 5).join(".")), true);
  assertEquals(splitExamples(all, "v2").truth.length, all.length);
});
Deno.test("rescore adds lift without changing stored fields, and skips what it cannot reproduce", () => {
  const stored = JSON.parse(Deno.readTextFileSync("data/scores/calibration.json")) as any[];
  const { records, added } = rescore(stored, CONTROLS.concat([{ id: "byblos_syllabary" } as any, { id: "rongorongo" } as any, { id: "proto_elamite" } as any, { id: "cretan_hieroglyphic" } as any, { id: "indus_valley" } as any]), 8000);
  assertEquals(records.length, stored.length);
  records.forEach((r, i) => { for (const k of Object.keys(stored[i])) assertEquals(r[k], stored[i][k]); });
  const withRaw = stored.filter(r => typeof r.raw === "string" && !r.error).length;
  assertEquals(added <= withRaw, true);
  const bad = rescore([{ ...stored.find(r => typeof r.raw === "string"), f1: 0.999, lift: undefined }], [{ id: stored.find(r => typeof r.raw === "string").id, path: undefined } as any].map(m => CONTROLS.find(c => c.id === m.id) ?? m), 8000);
  assertEquals(bad.added, 0);
});

Deno.test("a few huge groups against many true groups is 'echo', not 'segmented'", () => {
  assertEquals(verdictOf("json", { modelGroups: 2, streamSigns: 677, truthGroups: 190 }), "echo");
  assertEquals(verdictOf("json", { modelGroups: 94, streamSigns: 563, truthGroups: 108 }), "segmented");
});
