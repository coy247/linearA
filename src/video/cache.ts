/**
 * Segment cache — fingerprint-based skip-if-unchanged.
 *
 * Each rendered segment gets a fingerprint: SHA-256 of all inputs that affect
 * its output (script text, voice ID, action instruction, dimensions, the voice
 * take's own hash, and the audio format and stereo position). If the
 * fingerprint matches the stored one and the output file exists, the segment
 * is skipped. This cuts ~60% of render cost on episode re-runs.
 */

// Uses globalThis.crypto (Web Crypto API, available natively in Deno)

export interface SegmentInputs {
  segmentId: string;
  text: string;
  voiceId: string;
  action?: string;
  width: number;
  height: number;
  audioSha256?: string;  // hash of the voice take; a re-rendered take is a new segment
  stage?: string;        // audio format, and for a voice its stereo position
}

export interface CacheEntry {
  fingerprint: string;
  outputPath: string;
  createdAt: string;
}

export interface CacheStore {
  version: 1;
  entries: Record<string, CacheEntry>;
}

export async function fingerprint(inputs: SegmentInputs): Promise<string> {
  const canonical = JSON.stringify({
    text: inputs.text,
    voiceId: inputs.voiceId,
    action: inputs.action ?? "",
    width: inputs.width,
    height: inputs.height,
    audioSha256: inputs.audioSha256 ?? "",
    stage: inputs.stage ?? "",
  });
  const buf = new TextEncoder().encode(canonical);
  const hash = await globalThis.crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function readCache(cachePath: string): Promise<CacheStore> {
  try {
    const raw = await Deno.readTextFile(cachePath);
    return JSON.parse(raw) as CacheStore;
  } catch {
    return { version: 1, entries: {} };
  }
}

export async function writeCache(cachePath: string, store: CacheStore): Promise<void> {
  const tmp = cachePath + ".tmp";
  await Deno.writeTextFile(tmp, JSON.stringify(store, null, 2));
  await Deno.rename(tmp, cachePath);
}

export async function isCached(
  cachePath: string,
  inputs: SegmentInputs,
  outputPath: string,
): Promise<boolean> {
  const store = await readCache(cachePath);
  const entry = store.entries[inputs.segmentId];
  if (!entry) return false;

  const fp = await fingerprint(inputs);
  if (entry.fingerprint !== fp) return false;

  try {
    await Deno.stat(outputPath);
    return true;
  } catch {
    return false;
  }
}

export async function markCached(
  cachePath: string,
  inputs: SegmentInputs,
  outputPath: string,
): Promise<void> {
  const store = await readCache(cachePath);
  const fp = await fingerprint(inputs);
  store.entries[inputs.segmentId] = {
    fingerprint: fp,
    outputPath,
    createdAt: new Date().toISOString(),
  };
  await writeCache(cachePath, store);
}

export async function invalidateSegment(cachePath: string, segmentId: string): Promise<void> {
  const store = await readCache(cachePath);
  delete store.entries[segmentId];
  await writeCache(cachePath, store);
}
