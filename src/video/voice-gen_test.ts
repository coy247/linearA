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

// The names below are test values. They are not the project's voice or Xero Dade's.
const CFG: VoiceConfig = { app: "voiceStudio", voice: "test-voice-A", settings: { speed: "0.95", stability: "40" } };
const OTHER_VOICE = "test-voice-B";
const SCRIPT_PATH = "episodes/test/script.md";
const SCRIPT_TEXT = "VOICE (Narrator): One.\nREIGN (Reign): Two.\n";
const NOW = new Date("2026-12-13T00:00:00.000Z");

const line = (segmentId: string, speaker: string, text: string): VoiceLine => ({
  type: "voice",
  speaker,
  voiceId: speaker,
  text,
  segmentId,
});
const LINES = [line("seg_0000", "VOICE", "One."), line("seg_0002", "REIGN", "Two.")];

async function workspace(cfg: unknown = CFG): Promise<{ dir: string; cfgPath: string }> {
  const root = await Deno.makeTempDir();
  const dir = `${root}/audio`;
  await Deno.mkdir(dir);
  const cfgPath = `${root}/voice.json`;
  await Deno.writeTextFile(cfgPath, JSON.stringify(cfg));
  return { dir, cfgPath };
}
const render = (dir: string, id: string, bytes: number[]) => Deno.writeFile(`${dir}/${id}.wav`, new Uint8Array(bytes));
const declare = (voice: string, settingsMatch = true) => ({
  declaredVoice: voice,
  ...(settingsMatch ? { settingsMatch: true as const } : {}),
  scriptPath: SCRIPT_PATH,
  scriptText: SCRIPT_TEXT,
  now: NOW,
});
const sidecars = async (dir: string) =>
  (await Array.fromAsync(Deno.readDir(dir))).map((e) => e.name).filter((n) => n.startsWith("seg_") && n.endsWith(".md")).sort();

Deno.test("a config with the voice and settings blank blocks rendering and names the missing givens", async () => {
  const { dir, cfgPath } = await workspace({ app: "voiceStudio" });
  const err = await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);
  assertStringIncludes(err.message, "V3 (voice)");
  assertStringIncludes(err.message, "V4 (settings)");
  assertEquals((await Array.fromAsync(Deno.readDir(dir))).length, 0);
});

Deno.test("empty settings are a given (all defaults); a missing config file blocks", async () => {
  const { cfgPath } = await workspace({ app: "voiceStudio", voice: "test-voice-A", settings: {} });
  assertEquals(await loadVoiceConfig(cfgPath), { app: "voiceStudio", voice: "test-voice-A", settings: {} });
  const err = await assertRejects(() => loadVoiceConfig(`${cfgPath}.absent`), Error);
  assertStringIncludes(err.message, "not found");
});

Deno.test("with nothing rendered, generateAll stops, lists every line, and writes the request sheet", async () => {
  const { dir, cfgPath } = await workspace();
  const err = await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);
  assertStringIncludes(err.message, "2 of 2 voice segments are not ready");
  assertStringIncludes(err.message, "seg_0000: not rendered");
  assertStringIncludes(err.message, "seg_0002: not rendered");
  const sheet = await Deno.readTextFile(`${dir}/${REQUEST_SHEET}`);
  for (const expected of ["App: voiceStudio", "Voice: test-voice-A", "- speed: 0.95", "## seg_0000.wav", "One.", "## seg_0002.wav", "Two."]) {
    assertStringIncludes(sheet, expected);
  }
});

Deno.test("a rendered file with no sidecar is not ready", async () => {
  const { dir, cfgPath } = await workspace();
  await render(dir, "seg_0000", [1, 2, 3]);
  const err = await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);
  assertStringIncludes(err.message, "seg_0000: rendered, not attested");
  assertStringIncludes(err.message, "seg_0002: not rendered");
});

Deno.test("control: declaring the project's voice passes; declaring any other voice is refused and writes nothing", async () => {
  const { dir, cfgPath } = await workspace();
  await render(dir, "seg_0000", [1, 2, 3]);
  await render(dir, "seg_0002", [4, 5, 6]);

  const refused = await assertRejects(() => attest(LINES, dir, CFG, declare(OTHER_VOICE)), Error);
  assertStringIncludes(refused.message, "is not this project's voice");
  assertEquals(await sidecars(dir), []);
  await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);

  const done = await attest(LINES, dir, CFG, declare(CFG.voice));
  assertEquals(done, { written: ["seg_0000", "seg_0002"], skipped: [] });
  assertEquals(await generateAll(LINES, dir, cfgPath), [
    { segmentId: "seg_0000", voiceId: "VOICE", text: "One.", outputPath: `${dir}/seg_0000.wav` },
    { segmentId: "seg_0002", voiceId: "REIGN", text: "Two.", outputPath: `${dir}/seg_0002.wav` },
  ]);
});

Deno.test("attest is refused, and writes nothing, unless the settings are declared to match", async () => {
  const { dir } = await workspace();
  await render(dir, "seg_0000", [1, 2, 3]);
  const err = await assertRejects(() => attest(LINES, dir, CFG, declare(CFG.voice, false)), Error);
  assertStringIncludes(err.message, "--settings-match");
  assertEquals(await sidecars(dir), []);
});

Deno.test("the sidecar records app, voice, settings, script and hashes", async () => {
  const { dir } = await workspace();
  await render(dir, "seg_0000", [1, 2, 3]);
  const result = await attest(LINES, dir, CFG, declare(CFG.voice));
  assertEquals(result, { written: ["seg_0000"], skipped: [{ segmentId: "seg_0002", reason: "not rendered" }] });
  assertEquals(parseSidecar(await Deno.readTextFile(`${dir}/seg_0000.md`)), {
    app: "voiceStudio",
    voice: "test-voice-A",
    settings: canonicalSettings(CFG.settings),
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
  await render(dir, "seg_0000", [1, 2, 3]);
  await attest(LINES, dir, CFG, declare(CFG.voice));
  const before = await Deno.readTextFile(`${dir}/seg_0000.md`);
  await render(dir, "seg_0000", [9, 9, 9]);
  const again = await attest(LINES, dir, CFG, { ...declare(CFG.voice), now: new Date("2027-01-01T00:00:00.000Z") });
  assertEquals(again.skipped[0], { segmentId: "seg_0000", reason: "already attested" });
  assertEquals(await Deno.readTextFile(`${dir}/seg_0000.md`), before);
});

async function attestedWorkspace() {
  const ws = await workspace();
  await render(ws.dir, "seg_0000", [1, 2, 3]);
  await render(ws.dir, "seg_0002", [4, 5, 6]);
  await attest(LINES, ws.dir, CFG, declare(CFG.voice));
  await generateAll(LINES, ws.dir, ws.cfgPath);
  return ws;
}

Deno.test("an audio file changed after it was attested is not ready", async () => {
  const { dir, cfgPath } = await attestedWorkspace();
  await render(dir, "seg_0002", [4, 5, 7]);
  const err = await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);
  assertStringIncludes(err.message, "1 of 2 voice segments are not ready");
  assertStringIncludes(err.message, "seg_0002: the audio file changed since it was attested");
});

Deno.test("a line whose text changed after it was rendered is not ready", async () => {
  const { dir, cfgPath } = await attestedWorkspace();
  const edited = [LINES[0], line("seg_0002", "REIGN", "Two, actually.")];
  const err = await assertRejects(() => generateAll(edited, dir, cfgPath), Error);
  assertStringIncludes(err.message, "seg_0002: the line's text changed since it was rendered");
});

Deno.test("a sidecar naming another voice, app or settings is not ready", async () => {
  for (const [field, value, reason] of [
    ["voice", OTHER_VOICE, "not this project's voice"],
    ["app", "someOtherApp", 'not "voiceStudio"'],
    ["settings", canonicalSettings({ speed: "1.0", stability: "40" }), "sidecar settings differ from V4"],
  ]) {
    const { dir, cfgPath } = await attestedWorkspace();
    const path = `${dir}/seg_0000.md`;
    const fields = parseSidecar(await Deno.readTextFile(path));
    await Deno.writeTextFile(path, Object.entries({ ...fields, [field]: value }).map(([k, v]) => `${k}: ${v}`).join("\n") + "\n");
    const err = await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);
    assertStringIncludes(err.message, `seg_0000: `);
    assertStringIncludes(err.message, reason);
  }
});

Deno.test("when the project's voice changes in the config, earlier renders stop being ready", async () => {
  const { dir, cfgPath } = await attestedWorkspace();
  await Deno.writeTextFile(cfgPath, JSON.stringify({ ...CFG, voice: OTHER_VOICE }));
  const err = await assertRejects(() => generateAll(LINES, dir, cfgPath), Error);
  assertStringIncludes(err.message, "2 of 2 voice segments are not ready");
});
