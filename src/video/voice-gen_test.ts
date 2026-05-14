import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildSayCommand, VOICE_RATES } from "./voice-gen.ts";

Deno.test("buildSayCommand constructs correct say invocation for Ed's Voice", () => {
  const cmd = buildSayCommand({
    segmentId: "seg_0000",
    voiceId: "Ed's Voice",
    text: "Linear A has 8,885 signs.",
    outputPath: "/tmp/seg_0000.aiff",
  });
  assertEquals(cmd, [
    "say",
    "-v", "Ed's Voice",
    "-r", "160",
    "Linear A has 8,885 signs.",
    "-o", "/tmp/seg_0000.aiff",
  ]);
});

Deno.test("buildSayCommand uses correct rate for Daniel (Enhanced)", () => {
  const cmd = buildSayCommand({
    segmentId: "seg_0001",
    voiceId: "Daniel (Enhanced)",
    text: "Actually.",
    outputPath: "/tmp/seg_0001.aiff",
  });
  // cmd: ["say", "-v", voiceId, "-r", rate, text, "-o", path]
  assertEquals(cmd[4], "155");
});

Deno.test("buildSayCommand uses default rate for unknown voice", () => {
  const cmd = buildSayCommand({
    segmentId: "seg_0002",
    voiceId: "Totally Unknown",
    text: "Hello.",
    outputPath: "/tmp/seg_0002.aiff",
  });
  assertEquals(cmd[4], "155");
});

Deno.test("VOICE_RATES has entries for all five character voices plus narrator", () => {
  const expected = [
    "Ed's Voice",
    "Daniel (Enhanced)",
    "Eddy (Spanish (Mexico))",
    "Fred",
    "Evan (Enhanced)",
    "Ava (Enhanced)",
  ];
  for (const v of expected) {
    assertEquals(typeof VOICE_RATES[v], "number", `Missing rate for ${v}`);
  }
});
