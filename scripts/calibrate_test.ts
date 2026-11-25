// deno test --allow-read --allow-env=K_MODEL,K_OLLAMA,K_CAL_OUT scripts/calibrate_test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { buildPromptV2, CONTROLS, parseJsonGroups, readTruth, score, verdictOf } from "./calibrate.ts";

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
