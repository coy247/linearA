import { assertEquals, assertRejects, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { generateAll, generateSegment, VOICE_MAP } from "./voice-gen.ts";
import type { VoiceLine } from "./script-parser.ts";

// voice-gen.ts talks to a local Orpheus server and writes a .wav. These tests replace
// fetch and Deno.writeFile, so they need neither the server nor write access.
interface Call { url: string; method: string; body: Record<string, unknown> | null }
interface Write { path: string; bytes: number[] }
type Reply = (url: string) => Response;

async function withStubs(reply: Reply, run: (calls: Call[], writes: Write[]) => Promise<void>): Promise<void> {
  const calls: Call[] = [];
  const writes: Write[] = [];
  const realFetch = globalThis.fetch;
  const realWrite = Deno.writeFile;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    return Promise.resolve(reply(url));
  }) as typeof fetch;
  Deno.writeFile = ((path: string | URL, data: Uint8Array) => {
    writes.push({ path: String(path), bytes: [...data] });
    return Promise.resolve();
  }) as typeof Deno.writeFile;
  try {
    await run(calls, writes);
  } finally {
    globalThis.fetch = realFetch;
    Deno.writeFile = realWrite;
  }
}

const WAV = new Uint8Array([82, 73, 70, 70]);
const ready: Reply = (url) =>
  url.endsWith("/health") ? Response.json({ status: "ready" }) : new Response(WAV, { status: 200 });

const line = (segmentId: string, voiceId: string, text: string): VoiceLine => ({
  type: "voice",
  speaker: voiceId,
  voiceId,
  text,
  segmentId,
});

Deno.test("VOICE_MAP has a voice and an emotion for all five character voices plus narrator", () => {
  const expected = [
    "Ed's Voice",
    "Daniel (Enhanced)",
    "Eddy (Spanish (Mexico))",
    "Fred",
    "Evan (Enhanced)",
    "Ava (Enhanced)",
  ];
  assertEquals(Object.keys(VOICE_MAP).sort(), [...expected].sort());
  for (const v of expected) {
    assertEquals(typeof VOICE_MAP[v].voice, "string", `Missing voice for ${v}`);
    assertEquals(typeof VOICE_MAP[v].emotion, "string", `Missing emotion for ${v}`);
  }
});

Deno.test("generateSegment posts the text with the mapped voice and emotion", async () => {
  await withStubs(ready, async (calls) => {
    await generateSegment({
      segmentId: "seg_0001",
      voiceId: "Daniel (Enhanced)",
      text: "Actually.",
      outputPath: "/tmp/seg_0001.wav",
    });
    assertEquals(calls, [{
      url: "http://127.0.0.1:5005/speak",
      method: "POST",
      body: { text: "Actually.", voice: "leo", emotion: "curious" },
    }]);
  });
});

Deno.test("generateSegment uses the default voice for an unknown voiceId", async () => {
  await withStubs(ready, async (calls) => {
    await generateSegment({
      segmentId: "seg_0002",
      voiceId: "Totally Unknown",
      text: "Hello.",
      outputPath: "/tmp/seg_0002.wav",
    });
    assertEquals(calls[0].body, { text: "Hello.", voice: "dan", emotion: "normal" });
  });
});

Deno.test("generateSegment writes the returned audio, renaming .aiff to .wav", async () => {
  await withStubs(ready, async (_calls, writes) => {
    await generateSegment({
      segmentId: "seg_0000",
      voiceId: "Ed's Voice",
      text: "Linear A has 8,885 signs.",
      outputPath: "/tmp/seg_0000.aiff",
    });
    assertEquals(writes, [{ path: "/tmp/seg_0000.wav", bytes: [...WAV] }]);
  });
});

Deno.test("generateSegment throws with the segment id and server text, and writes nothing, on a failed reply", async () => {
  const broken: Reply = () => new Response("model crashed", { status: 500 });
  await withStubs(broken, async (_calls, writes) => {
    const err = await assertRejects(
      () => generateSegment({ segmentId: "seg_0003", voiceId: "Fred", text: "Hi.", outputPath: "/tmp/seg_0003.wav" }),
      Error,
    );
    assertStringIncludes(err.message, "seg_0003");
    assertStringIncludes(err.message, "model crashed");
    assertEquals(writes, []);
  });
});

Deno.test("generateAll checks health once, then speaks each line in order into outputDir as .wav", async () => {
  await withStubs(ready, async (calls, writes) => {
    const segments = await generateAll(
      [line("seg_0000", "Ed's Voice", "One."), line("seg_0001", "Ava (Enhanced)", "Two.")],
      "/out/audio",
    );
    assertEquals(segments, [
      { segmentId: "seg_0000", voiceId: "Ed's Voice", text: "One.", outputPath: "/out/audio/seg_0000.wav" },
      { segmentId: "seg_0001", voiceId: "Ava (Enhanced)", text: "Two.", outputPath: "/out/audio/seg_0001.wav" },
    ]);
    assertEquals(calls.map((c) => c.url), [
      "http://127.0.0.1:5005/health",
      "http://127.0.0.1:5005/speak",
      "http://127.0.0.1:5005/speak",
    ]);
    assertEquals(calls.slice(1).map((c) => c.body), [
      { text: "One.", voice: "dan", emotion: "normal" },
      { text: "Two.", voice: "zoe", emotion: "whisper" },
    ]);
    assertEquals(writes.map((w) => w.path), ["/out/audio/seg_0000.wav", "/out/audio/seg_0001.wav"]);
  });
});

Deno.test("generateAll refuses to start, and speaks nothing, while the server is not ready", async () => {
  const loading: Reply = () => Response.json({ status: "loading" });
  await withStubs(loading, async (calls, writes) => {
    const err = await assertRejects(() => generateAll([line("seg_0000", "Ed's Voice", "One.")], "/out/audio"), Error);
    assertStringIncludes(err.message, "not reachable at http://127.0.0.1:5005");
    assertEquals(calls.map((c) => c.url), ["http://127.0.0.1:5005/health"]);
    assertEquals(writes, []);
  });
});
