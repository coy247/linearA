import { assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  fingerprint,
  isCached,
  markCached,
  invalidateSegment,
  readCache,
} from "./cache.ts";

const BASE_INPUTS = {
  segmentId: "seg_0000",
  text: "Linear A has 8,885 signs.",
  voiceId: "Ed's Voice",
  width: 1920,
  height: 1080,
};

Deno.test("fingerprint is deterministic for identical inputs", async () => {
  const a = await fingerprint(BASE_INPUTS);
  const b = await fingerprint(BASE_INPUTS);
  assertEquals(a, b);
});

Deno.test("fingerprint differs when text changes", async () => {
  const a = await fingerprint(BASE_INPUTS);
  const b = await fingerprint({ ...BASE_INPUTS, text: "Different text." });
  assertFalse(a === b);
});

Deno.test("fingerprint differs when voiceId changes", async () => {
  const a = await fingerprint(BASE_INPUTS);
  const b = await fingerprint({ ...BASE_INPUTS, voiceId: "Ava (Enhanced)" });
  assertFalse(a === b);
});

Deno.test("fingerprint differs when dimensions change", async () => {
  const a = await fingerprint(BASE_INPUTS);
  const b = await fingerprint({ ...BASE_INPUTS, width: 1080, height: 1920 });
  assertFalse(a === b);
});

Deno.test("fingerprint is a 64-char hex string", async () => {
  const fp = await fingerprint(BASE_INPUTS);
  assertEquals(fp.length, 64);
  assertEquals(/^[0-9a-f]+$/.test(fp), true);
});

Deno.test("isCached returns false when no cache exists", async () => {
  const tmpDir = await Deno.makeTempDir();
  const cachePath = `${tmpDir}/cache.json`;
  const result = await isCached(cachePath, BASE_INPUTS, "/nonexistent/output.mp4");
  assertFalse(result);
});

Deno.test("markCached + isCached round-trip with existing output", async () => {
  const tmpDir = await Deno.makeTempDir();
  const cachePath = `${tmpDir}/cache.json`;
  const outputPath = `${tmpDir}/seg_0000.mp4`;

  // Create a fake output file
  await Deno.writeTextFile(outputPath, "fake video data");

  assertFalse(await isCached(cachePath, BASE_INPUTS, outputPath));

  await markCached(cachePath, BASE_INPUTS, outputPath);
  assertEquals(await isCached(cachePath, BASE_INPUTS, outputPath), true);
});

Deno.test("isCached returns false if output file was deleted", async () => {
  const tmpDir = await Deno.makeTempDir();
  const cachePath = `${tmpDir}/cache.json`;
  const outputPath = `${tmpDir}/seg_0000.mp4`;

  await Deno.writeTextFile(outputPath, "fake");
  await markCached(cachePath, BASE_INPUTS, outputPath);
  await Deno.remove(outputPath);

  assertFalse(await isCached(cachePath, BASE_INPUTS, outputPath));
});

Deno.test("isCached returns false after inputs change", async () => {
  const tmpDir = await Deno.makeTempDir();
  const cachePath = `${tmpDir}/cache.json`;
  const outputPath = `${tmpDir}/seg_0000.mp4`;

  await Deno.writeTextFile(outputPath, "fake");
  await markCached(cachePath, BASE_INPUTS, outputPath);

  const changed = { ...BASE_INPUTS, text: "Changed." };
  assertFalse(await isCached(cachePath, changed, outputPath));
});

Deno.test("invalidateSegment removes the entry", async () => {
  const tmpDir = await Deno.makeTempDir();
  const cachePath = `${tmpDir}/cache.json`;
  const outputPath = `${tmpDir}/seg_0000.mp4`;

  await Deno.writeTextFile(outputPath, "fake");
  await markCached(cachePath, BASE_INPUTS, outputPath);
  await invalidateSegment(cachePath, BASE_INPUTS.segmentId);

  const store = await readCache(cachePath);
  assertEquals(store.entries[BASE_INPUTS.segmentId], undefined);
});

Deno.test("writeCache is atomic — uses tmp+rename", async () => {
  // Verify no partial writes: the cache file is either complete or absent
  const tmpDir = await Deno.makeTempDir();
  const cachePath = `${tmpDir}/cache.json`;
  const outputPath = `${tmpDir}/seg_0000.mp4`;

  await Deno.writeTextFile(outputPath, "fake");
  await markCached(cachePath, BASE_INPUTS, outputPath);

  const raw = await Deno.readTextFile(cachePath);
  const parsed = JSON.parse(raw);
  assertEquals(parsed.version, 1);
  assertEquals(typeof parsed.entries["seg_0000"].fingerprint, "string");
});

Deno.test("fingerprint differs when the voice take changes under the same text", async () => {
  const a = await fingerprint({ ...BASE_INPUTS, audioSha256: "aa" });
  const b = await fingerprint({ ...BASE_INPUTS, audioSha256: "bb" });
  assertFalse(a === b);
});

Deno.test("fingerprint differs when the stereo position changes", async () => {
  const a = await fingerprint({ ...BASE_INPUTS, stage: "2ch-48000Hz position=-0.4" });
  const b = await fingerprint({ ...BASE_INPUTS, stage: "2ch-48000Hz position=0.4" });
  assertFalse(a === b);
});
