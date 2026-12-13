// Voice audio for an episode. Nothing here generates sound.
//
// The voices are rendered by Ed in voiceStudio, which has no command line or API (voice directive,
// V1 and V5). Each character has its own voice (V3) and its own settings (V4). This module does
// the three things a program can do around that:
//   1. writes the list of lines to render, per character, and the file name each must be saved under;
//   2. records what Ed declares he rendered a character's lines with (`attest`), one sidecar per file;
//   3. refuses to hand a segment to the video render unless its sidecar matches its character's
//      voice and settings, and neither the audio nor the line changed since.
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

export interface CharacterVoice {
  voice: string;                      // V3: the voice's name or ID as the app shows it
  settings: Record<string, string>;   // V4: only the settings changed from the app's defaults
}

export interface VoiceConfig {
  app: string;                              // V1
  voices: Record<string, CharacterVoice>;   // keyed by the script's speaker (NARRATOR, REIGN, ...)
}

export interface Attestation {
  speaker: string;         // the character whose lines Ed rendered
  declaredVoice: string;   // typed by Ed, as shown in the app
  settingsMatch?: true;    // present: Ed declares the app's settings equal that character's V4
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
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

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
  if (!isRecord(cfg.voices) || Object.keys(cfg.voices).length === 0) {
    missing.push("V3 (voices, one per character)");
  } else {
    for (const [speaker, entry] of Object.entries(cfg.voices)) {
      if (!isRecord(entry) || typeof entry.voice !== "string" || entry.voice === "") missing.push(`V3 (voice for ${speaker})`);
      if (!isRecord(entry) || !isRecord(entry.settings)) {
        missing.push(`V4 (settings for ${speaker})`);
      } else {
        for (const [k, v] of Object.entries(entry.settings)) {
          if (typeof v !== "string") missing.push(`V4 (setting "${k}" for ${speaker} must be a string, exactly as the app shows it)`);
        }
      }
    }
  }
  if (missing.length > 0) {
    throw new Error(`Voice givens not set in ${path}: ${missing.join(", ")}. Rendering is blocked until Ed fills them in.`);
  }
  return { app: cfg.app, voices: cfg.voices };
}

// Characters that speak in the script and have no voice in the config, in order of first appearance.
export function charactersWithoutVoice(voiceLines: VoiceLine[], cfg: VoiceConfig): string[] {
  return [...new Set(voiceLines.map((l) => l.speaker))].filter((s) => !Object.hasOwn(cfg.voices, s));
}

export function requestSheet(voiceLines: VoiceLine[], outputDir: string, cfg: VoiceConfig): string {
  const speakers = [...new Set(voiceLines.map((l) => l.speaker))];
  const sections = speakers.flatMap((speaker) => {
    const entry = cfg.voices[speaker];
    const settings = Object.keys(entry.settings).sort().map((k) => `- ${k}: ${entry.settings[k]}`);
    return [
      `## ${speaker}`,
      "",
      `Voice: ${entry.voice}`,
      "Settings changed from the app's defaults (every other setting stays at its default):",
      ...(settings.length > 0 ? settings : ["- none"]),
      "",
      ...voiceLines.filter((l) => l.speaker === speaker).flatMap((l) => [`### ${l.segmentId}${AUDIO_EXT}`, "", l.text, ""]),
    ];
  });
  return [
    "# Voice lines to render",
    "",
    `App: ${cfg.app}`,
    `Save each line into ${outputDir} under the file name shown. Each character has its own voice.`,
    "",
    ...sections,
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
  if (!Object.hasOwn(cfg.voices, line.speaker)) return `no voice is set for ${line.speaker}`;
  const entry = cfg.voices[line.speaker];
  const audio = await readIfPresent(audioPathOf(outputDir, line.segmentId));
  if (!audio) return "not rendered";
  const sidecar = await readIfPresent(sidecarPathOf(outputDir, line.segmentId));
  if (!sidecar) return "rendered, not attested";
  const f = parseSidecar(new TextDecoder().decode(sidecar));
  if (f.app !== cfg.app) return `sidecar app is "${f.app}", not "${cfg.app}"`;
  if (f.speaker !== line.speaker) return `sidecar is for ${f.speaker}, but the line is spoken by ${line.speaker}`;
  if (f.voice !== entry.voice) return `sidecar voice is "${f.voice}", not ${line.speaker}'s voice`;
  if (f.settings !== canonicalSettings(entry.settings)) return `sidecar settings differ from ${line.speaker}'s V4`;
  if (f.text_sha256 !== await sha256Hex(line.text)) return "the line's text changed since it was rendered";
  if (f.audio_sha256 !== await sha256Hex(audio)) return "the audio file changed since it was attested";
  return undefined;
}

// Records Ed's declaration for one character: every rendered line of theirs that has no sidecar yet.
// A sidecar is never overwritten: a re-render is attested only after Ed moves the old pair aside.
export async function attest(
  voiceLines: VoiceLine[],
  outputDir: string,
  cfg: VoiceConfig,
  a: Attestation,
): Promise<{ written: string[]; skipped: { segmentId: string; reason: string }[] }> {
  if (!Object.hasOwn(cfg.voices, a.speaker)) {
    throw new Error(`No voice is set for "${a.speaker}" (V3). Nothing was written.`);
  }
  const entry = cfg.voices[a.speaker];
  const theirs = voiceLines.filter((l) => l.speaker === a.speaker);
  if (theirs.length === 0) {
    throw new Error(`"${a.speaker}" has no lines in ${a.scriptPath}. Nothing was written.`);
  }
  if (a.declaredVoice !== entry.voice) {
    throw new Error(`Declared voice "${a.declaredVoice}" is not ${a.speaker}'s voice (V3). Nothing was written.`);
  }
  if (!a.settingsMatch) {
    throw new Error(`The settings were not declared to match ${a.speaker}'s V4 (--settings-match). Nothing was written.`);
  }
  const scriptSha = await sha256Hex(a.scriptText);
  const written: string[] = [];
  const skipped: { segmentId: string; reason: string }[] = [];
  for (const line of theirs) {
    const audio = await readIfPresent(audioPathOf(outputDir, line.segmentId));
    if (!audio) { skipped.push({ segmentId: line.segmentId, reason: "not rendered" }); continue; }
    const sidecarPath = sidecarPathOf(outputDir, line.segmentId);
    if (await readIfPresent(sidecarPath)) { skipped.push({ segmentId: line.segmentId, reason: "already attested" }); continue; }
    await Deno.writeTextFile(sidecarPath, sidecarText({
      app: cfg.app,
      speaker: a.speaker,
      voice: a.declaredVoice,
      settings: canonicalSettings(entry.settings),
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
  const voiceless = charactersWithoutVoice(voiceLines, cfg);
  if (voiceless.length > 0) {
    throw new Error(`No voice is set in ${configPath} for: ${voiceless.join(", ")}. Rendering is blocked until Ed fills them in (V3, V4).`);
  }
  await Deno.writeTextFile(`${outputDir}/${REQUEST_SHEET}`, requestSheet(voiceLines, outputDir, cfg));

  const notReady: string[] = [];
  for (const line of voiceLines) {
    const reason = await verifySegment(line, outputDir, cfg);
    if (reason) notReady.push(`  ${line.segmentId} (${line.speaker}): ${reason}`);
  }
  if (notReady.length > 0) {
    throw new Error(
      `${notReady.length} of ${voiceLines.length} voice segments are not ready:\n${notReady.join("\n")}\n` +
      `The lines and file names are in ${outputDir}/${REQUEST_SHEET}. Render them in ${cfg.app}, then run once per character:\n` +
      `  deno task voice:attest --script <script.md> --speaker <CHARACTER> --voice "<voice as the app shows it>" --settings-match`,
    );
  }

  return voiceLines.map((line) => ({
    segmentId: line.segmentId,
    voiceId: line.voiceId,
    text: line.text,
    outputPath: audioPathOf(outputDir, line.segmentId),
  }));
}
