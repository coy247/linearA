import { assertEquals, assertNotEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { computeBlid, slotFromBlid, getCharacter, CHARACTER_ARCHETYPES } from "./character-system.ts";

Deno.test("computeBlid returns 64-char hex string", async () => {
  const blid = await computeBlid("actually", "ep01", 0);
  assertEquals(blid.length, 64);
  assertEquals(/^[0-9a-f]+$/.test(blid), true);
});

Deno.test("computeBlid is deterministic — same inputs always produce same output", async () => {
  const a = await computeBlid("actually", "ep01", 0);
  const b = await computeBlid("actually", "ep01", 0);
  assertEquals(a, b);
});

Deno.test("computeBlid varies by episodeId", async () => {
  const a = await computeBlid("actually", "ep01", 0);
  const b = await computeBlid("actually", "ep02", 0);
  assertNotEquals(a, b);
});

Deno.test("slotFromBlid returns value in [1..5]", async () => {
  for (const seed of ["actually", "heritage", "adjacent", "linkedin", "wellness"]) {
    const blid = await computeBlid(seed, "ep01", 0);
    const slot = slotFromBlid(blid);
    assertEquals(slot >= 1 && slot <= 5, true, `slot ${slot} out of range for seed ${seed}`);
  }
});

Deno.test("getCharacter slot 1 returns Reign / THE ACTUALLY", () => {
  const c = getCharacter(1);
  assertEquals(c.name, "Reign");
  assertEquals(c.archetype, "THE ACTUALLY");
  assertEquals(c.voiceId, "Daniel (Enhanced)");
});

Deno.test("getCharacter slot 4 returns Braxxxton / THE LINKEDIN", () => {
  const c = getCharacter(4);
  assertEquals(c.name, "Braxxxton");
  assertEquals(c.archetype, "THE LINKEDIN");
  assertEquals(c.voiceId, "Evan (Enhanced)");
});

Deno.test("CHARACTER_ARCHETYPES has exactly 5 entries", () => {
  assertEquals(CHARACTER_ARCHETYPES.length, 5);
});
