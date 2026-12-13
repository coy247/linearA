import { assertEquals, assertRejects, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  attest,
  canonicalSettings,
  generateAll,
  loadVoiceConfig,
  parseSidecar,
  REQUEST_SHEET,
  sha256Hex,
  type VoiceConfig,
} from "./voice-gen.ts";
import type { VoiceLine } from "./script-parser.ts";

// The voice names below are test values. They are not the project's voices or Xero Dade's.
const CFG: VoiceConfig = {
  app: "voiceStudio",
  voices: {
    NARRATOR: { voice: "test-voice-A", settings: { speed: "0.95", stability: "40" } },
    REIGN: { voice: "test-voice-B", settings: {} },
  },
};
const UNLISTED_VOICE = "test-voice-C";
const SCRIPT_PATH = "episodes/test/script.md";
const SCRIPT_TEXT = "VOICE (Narrator): One.\nREIGN (Reign): Two.\nVOICE (Narrator): Three.\n";
const NOW = new Date("2026-12-13T00:00:00.000Z");

const line = (segmentId: string, speaker: string, text: string): VoiceLine => ({
  type: "voice",
  speaker,
  voiceId: `${speaker} label`,
  text,
  segmentId,
});
const LINES = [line("seg_0000", "NARRATOR", "One."), line("seg_0002", "REIGN", "Two."), line("seg_0003", "NARRATOR", "Three.")];
const BYTES: Record<string, number[]> = { seg_0000: [1, 2, 3], seg_0002: [4, 5, 6], seg_0003: [7, 8, 9] };

async function workspace(cfg: unknown = CFG): Promise<{ dir: string; cfgPath: string }> {
  const root = await Deno.makeTempDir();
  const dir = `${root}/audio`;
  await Deno.mkdir(dir);
  const cfgPath = `${root}/voice.json`;
  await Deno.writeTextFile(cfgPath, JSON.stringify(cfg));
  return { dir, cfgPath };
}
const render = (dir: string, id: string, bytes: number[] = BYTES[id]) => Deno.writeFile(`${dir}/${id}.wav`, new Uint8Array(bytes));
const renderAll = async (dir: string) => { for (const l of LINES) await render(dir, l.segmentId); };
const declare = (speaker: string, voice: string, settingsMatch = true) => ({
  speaker,
  declaredVoice: voice,
  ...(settingsMatch ? { settingsMatch: true as const } : {}),
  scriptPath: SCRIPT_PATH,
  scriptText: SCRIPT_TEXT,
  now: NOW,
});
const names = async (dir: string) => (await Array.fromAsync(Deno.readDir(dir))).map((e) => e.name).sort();
const sidecars = async (dir: string) => (await names(dir)).filter((n) => n.startsWith("seg_") && n.endsWith(".md"));

Deno.test("a config with no voices blocks rendering and names the missing given", async () => {
  const { dir, cfgPath } = await workspace({ app: "voiceStudio" });
  const err = await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);
  assertStringIncludes(err.message, "V3 (voices, one per character)");
  assertEquals(await names(dir), []);
});

Deno.test("a character entry with no voice or no settings is named; empty settings are a given; a missing file blocks", async () => {
  const { cfgPath } = await workspace({ app: "voiceStudio", voices: { NARRATOR: { voice: "test-voice-A", settings: {} }, REIGN: { voice: "" }, VESSEL: { voice: "test-voice-C", settings: { speed: 1 } } } });
  const err = await assertRejects(() => loadVoiceConfig(cfgPath), Error);
  assertStringIncludes(err.message, "V3 (voice for REIGN)");
  assertStringIncludes(err.message, "V4 (settings for REIGN)");
  assertStringIncludes(err.message, 'V4 (setting "speed" for VESSEL must be a string');
  assertEquals(err.message.includes("NARRATOR"), false);
  const absent = await assertRejects(() => loadVoiceConfig(`${cfgPath}.absent`), Error);
  assertStringIncludes(absent.message, "not found");
});

Deno.test("a character who speaks in the script and has no voice blocks rendering, and nothing is written", async () => {
  const { dir, cfgPath } = await workspace({ app: "voiceStudio", voices: { NARRATOR: CFG.voices.NARRATOR } });
  await renderAll(dir);
  const before = await names(dir);
  const err = await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);
  assertStringIncludes(err.message, "for: REIGN.");
  assertEquals(await names(dir), before);
});

Deno.test("with nothing rendered, generateAll stops, lists every line, and writes the sheet grouped by character", async () => {
  const { dir, cfgPath } = await workspace();
  const err = await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);
  assertStringIncludes(err.message, "3 of 3 voice segments are not ready");
  assertStringIncludes(err.message, "seg_0000 (NARRATOR): not rendered");
  assertStringIncludes(err.message, "seg_0002 (REIGN): not rendered");
  const sheet = await Deno.readTextFile(`${dir}/${REQUEST_SHEET}`);
  const narrator = sheet.slice(sheet.indexOf("## NARRATOR"), sheet.indexOf("## REIGN"));
  const reign = sheet.slice(sheet.indexOf("## REIGN"));
  for (const expected of ["Voice: test-voice-A", "- speed: 0.95", "### seg_0000.wav", "One.", "### seg_0003.wav", "Three."]) assertStringIncludes(narrator, expected);
  for (const expected of ["Voice: test-voice-B", "- none", "### seg_0002.wav", "Two."]) assertStringIncludes(reign, expected);
  assertEquals(narrator.includes("seg_0002"), false);
  assertEquals(reign.includes("test-voice-A"), false);
});

Deno.test("a rendered file with no sidecar is not ready", async () => {
  const { dir, cfgPath } = await workspace();
  await render(dir, "seg_0000");
  const err = await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);
  assertStringIncludes(err.message, "seg_0000 (NARRATOR): rendered, not attested");
  assertStringIncludes(err.message, "seg_0002 (REIGN): not rendered");
});

Deno.test("control: a character's own voice passes; any other voice, another character's included, is refused and writes nothing", async () => {
  const { dir, cfgPath } = await workspace();
  await renderAll(dir);

  const unlisted = await assertRejects(() => attest(LINES, dir, CFG, declare("REIGN", UNLISTED_VOICE)), Error);
  assertStringIncludes(unlisted.message, "is not REIGN's voice");
  const narrators = await assertRejects(() => attest(LINES, dir, CFG, declare("REIGN", CFG.voices.NARRATOR.voice)), Error);
  assertStringIncludes(narrators.message, "is not REIGN's voice");
  assertEquals(await sidecars(dir), []);

  assertEquals(await attest(LINES, dir, CFG, declare("REIGN", "test-voice-B")), { written: ["seg_0002"], skipped: [] });
  assertEquals(await sidecars(dir), ["seg_0002.md"]);
  const partial = await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);
  assertStringIncludes(partial.message, "2 of 3 voice segments are not ready");

  assertEquals(await attest(LINES, dir, CFG, declare("NARRATOR", "test-voice-A")), { written: ["seg_0000", "seg_0003"], skipped: [] });
  assertEquals((await generateAll(LINES, dir, cfgPath)).map((s) => s.outputPath), [`${dir}/seg_0000.wav`, `${dir}/seg_0002.wav`, `${dir}/seg_0003.wav`]);
});

Deno.test("attest is refused, and writes nothing, without --settings-match, for an unknown character, or for one with no lines", async () => {
  const { dir } = await workspace();
  await renderAll(dir);
  const withVessel: VoiceConfig = { ...CFG, voices: { ...CFG.voices, VESSEL: { voice: UNLISTED_VOICE, settings: {} } } };
  for (const [cfg, declaration, reason] of [
    [CFG, declare("REIGN", "test-voice-B", false), "--settings-match"],
    [CFG, declare("MERIDIAN", "test-voice-B"), 'No voice is set for "MERIDIAN"'],
    [withVessel, declare("VESSEL", UNLISTED_VOICE), '"VESSEL" has no lines'],
  ] as const) {
    const err = await assertRejects(() => attest(LINES, dir, cfg, declaration), Error);
    assertStringIncludes(err.message, reason);
  }
  assertEquals(await sidecars(dir), []);
});

Deno.test("the sidecar records app, character, voice, settings, script and hashes", async () => {
  const { dir } = await workspace();
  await render(dir, "seg_0000");
  const result = await attest(LINES, dir, CFG, declare("NARRATOR", "test-voice-A"));
  assertEquals(result, { written: ["seg_0000"], skipped: [{ segmentId: "seg_0003", reason: "not rendered" }] });
  assertEquals(parseSidecar(await Deno.readTextFile(`${dir}/seg_0000.md`)), {
    app: "voiceStudio",
    speaker: "NARRATOR",
    voice: "test-voice-A",
    settings: canonicalSettings(CFG.voices.NARRATOR.settings),
    declared_by: "Ed, read from the app's screen",
    script: SCRIPT_PATH,
    script_sha256: await sha256Hex(SCRIPT_TEXT),
    segment: "seg_0000",
    text_sha256: await sha256Hex("One."),
    audio: "seg_0000.wav",
    audio_sha256: await sha256Hex(new Uint8Array([1, 2, 3])),
    attested_utc: "2026-12-13T00:00:00.000Z",
  });
});

Deno.test("attest never overwrites a sidecar", async () => {
  const { dir } = await workspace();
  await render(dir, "seg_0002");
  await attest(LINES, dir, CFG, declare("REIGN", "test-voice-B"));
  const before = await Deno.readTextFile(`${dir}/seg_0002.md`);
  await render(dir, "seg_0002", [9, 9, 9]);
  const again = await attest(LINES, dir, CFG, { ...declare("REIGN", "test-voice-B"), now: new Date("2027-01-01T00:00:00.000Z") });
  assertEquals(again, { written: [], skipped: [{ segmentId: "seg_0002", reason: "already attested" }] });
  assertEquals(await Deno.readTextFile(`${dir}/seg_0002.md`), before);
});

async function attestedWorkspace() {
  const ws = await workspace();
  await renderAll(ws.dir);
  await attest(LINES, ws.dir, CFG, declare("NARRATOR", "test-voice-A"));
  await attest(LINES, ws.dir, CFG, declare("REIGN", "test-voice-B"));
  await generateAll(LINES, ws.dir, ws.cfgPath);
  return ws;
}

Deno.test("an audio file changed after it was attested is not ready", async () => {
  const { dir, cfgPath } = await attestedWorkspace();
  await render(dir, "seg_0002", [4, 5, 7]);
  const err = await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);
  assertStringIncludes(err.message, "1 of 3 voice segments are not ready");
  assertStringIncludes(err.message, "seg_0002 (REIGN): the audio file changed since it was attested");
});

Deno.test("a line whose text changed after it was rendered is not ready", async () => {
  const { dir, cfgPath } = await attestedWorkspace();
  const edited = [LINES[0], line("seg_0002", "REIGN", "Two, actually."), LINES[2]];
  const err = await assertRejects(() => generateAll(edited, dir, cfgPath), Error);
  assertStringIncludes(err.message, "seg_0002 (REIGN): the line's text changed since it was rendered");
});

Deno.test("a line given to another character after it was rendered is not ready", async () => {
  const { dir, cfgPath } = await attestedWorkspace();
  const recast = [LINES[0], line("seg_0002", "NARRATOR", "Two."), LINES[2]];
  const err = await assertRejects(() => generateAll(recast, dir, cfgPath), Error);
  assertStringIncludes(err.message, "1 of 3 voice segments are not ready");
  assertStringIncludes(err.message, "seg_0002 (NARRATOR): sidecar is for REIGN, but the line is spoken by NARRATOR");
});

Deno.test("a sidecar naming another voice, app, settings or character is not ready", async () => {
  for (const [field, value, reason] of [
    ["voice", "test-voice-B", "not NARRATOR's voice"],
    ["app", "someOtherApp", 'not "voiceStudio"'],
    ["settings", canonicalSettings({ speed: "1.0", stability: "40" }), "sidecar settings differ from NARRATOR's V4"],
    ["speaker", "REIGN", "sidecar is for REIGN"],
  ]) {
    const { dir, cfgPath } = await attestedWorkspace();
    const path = `${dir}/seg_0000.md`;
    const fields = parseSidecar(await Deno.readTextFile(path));
    await Deno.writeTextFile(path, Object.entries({ ...fields, [field]: value }).map(([k, v]) => `${k}: ${v}`).join("\n") + "\n");
    const err = await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);
    assertStringIncludes(err.message, "1 of 3 voice segments are not ready");
    assertStringIncludes(err.message, "seg_0000 (NARRATOR): ");
    assertStringIncludes(err.message, reason);
  }
});

Deno.test("changing one character's voice in the config makes only that character's renders stop being ready", async () => {
  const { dir, cfgPath } = await attestedWorkspace();
  await Deno.writeTextFile(cfgPath, JSON.stringify({ ...CFG, voices: { ...CFG.voices, REIGN: { voice: UNLISTED_VOICE, settings: {} } } }));
  const err = await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);
  assertStringIncludes(err.message, "1 of 3 voice segments are not ready");
  assertStringIncludes(err.message, "seg_0002 (REIGN): sidecar voice is \"test-voice-B\", not REIGN's voice");
});
