// Voice audio for an episode. Nothing here generates sound.
//
// The voice is rendered by Ed in voiceStudio, which has no command line or API (voice directive,
// V1 and V5). This module does the three things a program can do around that:
//   1. writes the list of lines to render and the file name each one must be saved under;
//   2. records what Ed declares he rendered them with (`attest`), one sidecar per audio file;
//   3. refuses to hand a segment to the video render unless its sidecar matches the project's
//      voice and settings, and neither the audio nor the line's text changed since.
//
// What it cannot do: hear which voice is in a file. The voice in a sidecar is Ed's declaration,
// read by him off the app's screen. The checks compare records, not sound.
import type { VoiceLine } from "./script-parser.ts";

export interface VoiceSegment {
  segmentId: string;
  voiceId: string;
  text: string;
  outputPath: string;
}

export interface VoiceConfig {
  app: string;                        // V1
  voice: string;                      // V3: the voice's name or ID as the app shows it
  settings: Record<string, string>;   // V4: only the settings changed from the app's defaults
}

export interface Attestation {
  declaredVoice: string;   // typed by Ed, as shown in the app
  settingsMatch?: true;    // present: Ed declares the app's settings equal V4
  scriptPath: string;
  scriptText: string;
  now: Date;
}

export const DEFAULT_CONFIG_PATH = decodeURIComponent(new URL("../../config/voice.json", import.meta.url).pathname);
export const AUDIO_EXT = ".wav";          // the orchestrator reads <segmentId>.wav
export const SIDECAR_EXT = ".md";
export const REQUEST_SHEET = "voice-requests.md";

const audioPathOf = (dir: string, id: string) => `${dir}/${id}${AUDIO_EXT}`;
const sidecarPathOf = (dir: string, id: string) => `${dir}/${id}${SIDECAR_EXT}`;

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function canonicalSettings(settings: Record<string, string>): string {
  return JSON.stringify(Object.keys(settings).sort().map((k) => [k, settings[k]]));
}

async function readIfPresent(path: string): Promise<Uint8Array | undefined> {
  try {
    return await Deno.readFile(path);
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return undefined;
    throw e;
  }
}

// A given that is absent blocks rendering. `settings: {}` is a given: every setting at its default.
export async function loadVoiceConfig(path: string = DEFAULT_CONFIG_PATH): Promise<VoiceConfig> {
  const raw = await readIfPresent(path);
  if (!raw) throw new Error(`Voice config not found at ${path}. Rendering is blocked.`);
  const cfg = JSON.parse(new TextDecoder().decode(raw));
  const missing: string[] = [];
  if (typeof cfg.app !== "string" || cfg.app === "") missing.push("V1 (app)");
  if (typeof cfg.voice !== "string" || cfg.voice === "") missing.push("V3 (voice)");
  if (typeof cfg.settings !== "object" || cfg.settings === null || Array.isArray(cfg.settings)) {
    missing.push("V4 (settings)");
  }
  if (missing.length > 0) {
    throw new Error(`Voice givens not set in ${path}: ${missing.join(", ")}. Rendering is blocked until Ed fills them in.`);
  }
  for (const [k, v] of Object.entries(cfg.settings)) {
    if (typeof v !== "string") throw new Error(`Voice setting "${k}" in ${path} must be written as a string, exactly as the app shows it.`);
  }
  return { app: cfg.app, voice: cfg.voice, settings: cfg.settings };
}

export function requestSheet(voiceLines: VoiceLine[], outputDir: string, cfg: VoiceConfig): string {
  const settings = Object.keys(cfg.settings).sort().map((k) => `- ${k}: ${cfg.settings[k]}`);
  return [
    "# Voice lines to render",
    "",
    `App: ${cfg.app}`,
    `Voice: ${cfg.voice}`,
    "Settings changed from the app's defaults (every other setting stays at its default):",
    ...(settings.length > 0 ? settings : ["- none"]),
    "",
    `Save each line into ${outputDir} under the file name shown.`,
    "",
    ...voiceLines.flatMap((l) => [`## ${l.segmentId}${AUDIO_EXT}`, `Speaker: ${l.speaker}`, "", l.text, ""]),
  ].join("\n");
}

export function sidecarText(fields: Record<string, string>): string {
  return Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join("\n") + "\n";
}

export function parseSidecar(text: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const row of text.split("\n")) {
    const at = row.indexOf(": ");
    if (at > 0) fields[row.slice(0, at)] = row.slice(at + 2);
  }
  return fields;
}

// Returns why a segment may not be used, or undefined when it may.
export async function verifySegment(line: VoiceLine, outputDir: string, cfg: VoiceConfig): Promise<string | undefined> {
  const audio = await readIfPresent(audioPathOf(outputDir, line.segmentId));
  if (!audio) return "not rendered";
  const sidecar = await readIfPresent(sidecarPathOf(outputDir, line.segmentId));
  if (!sidecar) return "rendered, not attested";
  const f = parseSidecar(new TextDecoder().decode(sidecar));
  if (f.app !== cfg.app) return `sidecar app is "${f.app}", not "${cfg.app}"`;
  if (f.voice !== cfg.voice) return `sidecar voice is "${f.voice}", not this project's voice`;
  if (f.settings !== canonicalSettings(cfg.settings)) return "sidecar settings differ from V4";
  if (f.text_sha256 !== await sha256Hex(line.text)) return "the line's text changed since it was rendered";
  if (f.audio_sha256 !== await sha256Hex(audio)) return "the audio file changed since it was attested";
  return undefined;
}

// Records Ed's declaration for every rendered line that has no sidecar yet.
// A sidecar is never overwritten: a re-render is attested only after Ed moves the old pair aside.
export async function attest(
  voiceLines: VoiceLine[],
  outputDir: string,
  cfg: VoiceConfig,
  a: Attestation,
): Promise<{ written: string[]; skipped: { segmentId: string; reason: string }[] }> {
  if (a.declaredVoice !== cfg.voice) {
    throw new Error(`Declared voice "${a.declaredVoice}" is not this project's voice (V3). Nothing was written.`);
  }
  if (!a.settingsMatch) {
    throw new Error("The settings were not declared to match V4 (--settings-match). Nothing was written.");
  }
  const scriptSha = await sha256Hex(a.scriptText);
  const written: string[] = [];
  const skipped: { segmentId: string; reason: string }[] = [];
  for (const line of voiceLines) {
    const audio = await readIfPresent(audioPathOf(outputDir, line.segmentId));
    if (!audio) { skipped.push({ segmentId: line.segmentId, reason: "not rendered" }); continue; }
    const sidecarPath = sidecarPathOf(outputDir, line.segmentId);
    if (await readIfPresent(sidecarPath)) { skipped.push({ segmentId: line.segmentId, reason: "already attested" }); continue; }
    await Deno.writeTextFile(sidecarPath, sidecarText({
      app: cfg.app,
      voice: a.declaredVoice,
      settings: canonicalSettings(cfg.settings),
      declared_by: "Ed, read from the app's screen",
      script: a.scriptPath,
      script_sha256: scriptSha,
      segment: line.segmentId,
      text_sha256: await sha256Hex(line.text),
      audio: `${line.segmentId}${AUDIO_EXT}`,
      audio_sha256: await sha256Hex(audio),
      attested_utc: a.now.toISOString(),
    }), { createNew: true });
    written.push(line.segmentId);
  }
  return { written, skipped };
}

// Called by the orchestrator before any video segment is rendered.
export async function generateAll(
  voiceLines: VoiceLine[],
  outputDir: string,
  configPath: string = DEFAULT_CONFIG_PATH,
): Promise<VoiceSegment[]> {
  const cfg = await loadVoiceConfig(configPath);
  await Deno.writeTextFile(`${outputDir}/${REQUEST_SHEET}`, requestSheet(voiceLines, outputDir, cfg));

  const notReady: string[] = [];
  for (const line of voiceLines) {
    const reason = await verifySegment(line, outputDir, cfg);
    if (reason) notReady.push(`  ${line.segmentId}: ${reason}`);
  }
  if (notReady.length > 0) {
    throw new Error(
      `${notReady.length} of ${voiceLines.length} voice segments are not ready:\n${notReady.join("\n")}\n` +
      `The lines and file names are in ${outputDir}/${REQUEST_SHEET}. Render them in ${cfg.app}, then run:\n` +
      `  deno task voice:attest --script <script.md> --voice "<voice as the app shows it>" --settings-match`,
    );
  }

  return voiceLines.map((line) => ({
    segmentId: line.segmentId,
    voiceId: line.voiceId,
    text: line.text,
    outputPath: audioPathOf(outputDir, line.segmentId),
  }));
}
