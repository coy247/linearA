import { assertEquals, assertThrows, assertRejects, assertAlmostEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  checkPosition, loadStage, panFilter, panGains, positionOf, speakersWithoutPosition, stageAudioArgs,
  AUDIO_FORMAT_ID, DEFAULT_STAGE_PATH, SILENCE_SOURCE,
} from "./stage.ts";

const GRID = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];

Deno.test("the centre sends the same level to both channels", () => {
  const g = panGains(0);
  assertAlmostEquals(g.left, Math.SQRT1_2, 1e-12);
  assertAlmostEquals(g.right, Math.SQRT1_2, 1e-12);
});

Deno.test("hard left and hard right are exact: the far channel is 0, never a rounding residue", () => {
  assertEquals(panGains(-1), { left: 1, right: 0 });
  assertEquals(panGains(1), { left: 0, right: 1 });
});

Deno.test("total power is the same at every position", () => {
  for (const p of GRID) {
    const g = panGains(p);
    assertAlmostEquals(g.left * g.left + g.right * g.right, 1, 1e-12);
  }
});

Deno.test("a position and its mirror swap channels", () => {
  for (const p of GRID) {
    const a = panGains(p), b = panGains(0 - p);
    assertAlmostEquals(a.left, b.right, 1e-12);
    assertAlmostEquals(a.right, b.left, 1e-12);
  }
});

Deno.test("moving right lowers the left channel and raises the right one", () => {
  for (let i = 1; i < GRID.length; i++) {
    const a = panGains(GRID[i - 1]), b = panGains(GRID[i]);
    assertEquals(b.left < a.left, true);
    assertEquals(b.right > a.right, true);
  }
});

Deno.test("the mono sum is never quieter than the voice itself", () => {
  for (const p of GRID) {
    const g = panGains(p);
    assertEquals(g.left + g.right >= 1 - 1e-12, true);
  }
});

Deno.test("the filter text is fixed for a position", () => {
  assertEquals(panFilter(0), "aformat=channel_layouts=mono,pan=stereo|c0=0.707107*c0|c1=0.707107*c0");
  assertEquals(panFilter(-1), "aformat=channel_layouts=mono,pan=stereo|c0=1.000000*c0|c1=0.000000*c0");
  assertEquals(panFilter(0.5), "aformat=channel_layouts=mono,pan=stereo|c0=0.382683*c0|c1=0.923880*c0");
});

Deno.test("segment audio arguments carry the filter, two channels and one sample rate", () => {
  assertEquals(stageAudioArgs(0), ["-af", "aformat=channel_layouts=mono,pan=stereo|c0=0.707107*c0|c1=0.707107*c0", "-ac", "2", "-ar", "48000"]);
});

Deno.test("a position off the stage is refused, not clamped", () => {
  assertThrows(() => checkPosition("REIGN", 1.2), Error, "must be from -1 to 1");
  assertThrows(() => checkPosition("REIGN", -1.0001), Error, "must be from -1 to 1");
  assertThrows(() => panGains(2), Error);
});

Deno.test("a position that is not a finite number is refused", () => {
  assertThrows(() => checkPosition("REIGN", "0.5"), Error, "must be a number");
  assertThrows(() => checkPosition("REIGN", NaN), Error, "must be a number");
  assertThrows(() => checkPosition("REIGN", null), Error, "must be a number");
  assertThrows(() => checkPosition("REIGN", Infinity), Error, "must be a number");
});

Deno.test("a speaker the stage does not name is an error, not the centre", () => {
  const stage = { positions: { REIGN: -0.4 } };
  assertEquals(positionOf("REIGN", stage), -0.4);
  assertThrows(() => positionOf("VESSEL", stage), Error, "No stage position set for VESSEL");
  assertThrows(() => positionOf("toString", stage), Error, "No stage position set for toString");
  assertEquals(speakersWithoutPosition(["REIGN", "VESSEL", "VESSEL", "MELISSA"], stage), ["VESSEL", "MELISSA"]);
});

Deno.test("the committed stage file loads and keeps the narrator in the centre under both of its names", async () => {
  const stage = await loadStage(DEFAULT_STAGE_PATH);
  assertEquals(stage.positions.VOICE, 0);
  assertEquals(stage.positions.NARRATOR, 0);
});

Deno.test("a stage file with a bad position does not load", async () => {
  const dir = await Deno.makeTempDir();
  const path = `${dir}/stage.json`;
  await Deno.writeTextFile(path, JSON.stringify({ positions: { REIGN: 3 } }));
  await assertRejects(() => loadStage(path), Error, "must be from -1 to 1");
  await Deno.writeTextFile(path, JSON.stringify({ voices: {} }));
  await assertRejects(() => loadStage(path), Error, 'no "positions" map');
});

Deno.test("silence and the format id name the same audio format as a voice segment", () => {
  assertEquals(SILENCE_SOURCE, "anullsrc=r=48000:cl=stereo");
  assertEquals(AUDIO_FORMAT_ID, "2ch-48000Hz");
});
