import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { parseScript } from "./script-parser.ts";
import type { VoiceLine, ActionLine } from "./script-parser.ts";

const SIMPLE_SCRIPT = `
VOICE: Linear A has 8,885 signs.
[ACTION: Beat. 3 seconds of silence.]
REIGN (Daniel Enhanced): Actually, that figure excludes uncertain attributions.
[ACTION: Reign adjusts lanyard.]
VOICE: The figure is 8,885.
`.trim();

Deno.test("parseScript returns correct line count", () => {
  const lines = parseScript(SIMPLE_SCRIPT);
  assertEquals(lines.length, 5);
});

Deno.test("VOICE: line parsed as narrator VoiceLine", () => {
  const lines = parseScript(SIMPLE_SCRIPT);
  const first = lines[0] as VoiceLine;
  assertEquals(first.type, "voice");
  assertEquals(first.speaker, "NARRATOR");
  assertEquals(first.voiceId, "Ed's Voice");
  assertEquals(first.text, "Linear A has 8,885 signs.");
});

Deno.test("[ACTION: ...] line parsed as ActionLine", () => {
  const lines = parseScript(SIMPLE_SCRIPT);
  const action = lines[1] as ActionLine;
  assertEquals(action.type, "action");
  assertEquals(action.instruction, "Beat. 3 seconds of silence.");
});

Deno.test("CHARACTER (voice): line parsed as VoiceLine with character speaker", () => {
  const lines = parseScript(SIMPLE_SCRIPT);
  const char = lines[2] as VoiceLine;
  assertEquals(char.type, "voice");
  assertEquals(char.speaker, "REIGN");
  assertEquals(char.voiceId, "Daniel Enhanced");
  assertEquals(char.text, "Actually, that figure excludes uncertain attributions.");
});

Deno.test("segmentIds are sequential and unique", () => {
  const lines = parseScript(SIMPLE_SCRIPT);
  const ids = lines.map((l) => l.segmentId);
  assertEquals(ids[0], "seg_0000");
  assertEquals(ids[4], "seg_0004");
  const unique = new Set(ids);
  assertEquals(unique.size, 5);
});

Deno.test("blank lines and comments are ignored", () => {
  const script = `
# This is a comment
VOICE: One line.

VOICE: Two lines.
`.trim();
  const lines = parseScript(script);
  assertEquals(lines.length, 2);
});

Deno.test("multi-word character name parses correctly", () => {
  const script = `BRAXXXTON (Evan Enhanced): The key takeaway is: embrace ambiguity.`;
  const lines = parseScript(script);
  const line = lines[0] as VoiceLine;
  assertEquals(line.speaker, "BRAXXXTON");
  assertEquals(line.voiceId, "Evan Enhanced");
  assertEquals(line.text, "The key takeaway is: embrace ambiguity.");
});
