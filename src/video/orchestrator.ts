/**
 * Episode orchestrator — voice gen → FFmpeg compose → concat.
 *
 * Usage:
 *   deno run --allow-read --allow-write --allow-run src/video/orchestrator.ts \
 *     --script episodes/ep01/script.md \
 *     --out    episodes/ep01/output.mp4 \
 *     [--width 1920] [--height 1080]    # default: 1920×1080 landscape
 *     [--dry-run]                        # print plan, skip render
 *     [--cache episodes/ep01/.render-cache.json]
 *
 * YouTube Shorts (9:16): --width 1080 --height 1920
 */

import { parseScript }           from "./script-parser.ts";
import { generateAll, sha256Hex } from "./voice-gen.ts";
import { AUDIO_FORMAT_ID, loadStage, positionOf, speakersWithoutPosition } from "./stage.ts";
import { SIGN_DISPLAY_SECS, TITLE_CARD_SECS } from "./layout.ts";
import type { VoiceLine }        from "./script-parser.ts";
import {
  buildAudioOverBlack,
  renderVoiceSegment,
  renderTitleCard,
  renderSignDisplay,
  buildSilence,
  writeConcatList,
  concatCmd,
  runFfmpeg,
}                                 from "./ffmpeg-compose.ts";
import { isCached, markCached }  from "./cache.ts";

// ── Minimal arg parser (no std/cli needed) ────────────────────────────────────

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        out[key] = true;
      } else {
        out[key] = next;
        i++;
      }
    }
  }
  return out;
}

function dirOf(p: string): string {
  const idx = p.lastIndexOf("/");
  return idx > 0 ? p.slice(0, idx) : ".";
}

function join(...parts: string[]): string {
  return parts.join("/").replace(/\/+/g, "/");
}

// ── CLI ───────────────────────────────────────────────────────────────────────

const args   = parseArgs(Deno.args);
const SCRIPT = args.script as string | undefined;
const OUT    = args.out    as string | undefined;
const WIDTH  = parseInt((args.width  as string) ?? "1920", 10);
const HEIGHT = parseInt((args.height as string) ?? "1080", 10);
const DRY    = Boolean(args["dry-run"]);

if (!SCRIPT || !OUT) {
  console.error("Usage: orchestrator.ts --script <path> --out <path> [--width N] [--height N] [--dry-run]");
  Deno.exit(1);
}

const WORK_DIR   = dirOf(SCRIPT);
const CACHE_PATH = (args.cache as string) ?? join(WORK_DIR, ".render-cache.json");
const AUDIO_DIR  = join(WORK_DIR, "audio");
const SEG_DIR    = join(WORK_DIR, "segments");
const LIST_PATH  = join(WORK_DIR, "concat.txt");

await Deno.mkdir(AUDIO_DIR, { recursive: true });
await Deno.mkdir(SEG_DIR,   { recursive: true });
await Deno.mkdir(dirOf(OUT), { recursive: true });

// ── Parse script ──────────────────────────────────────────────────────────────

const markdown = await Deno.readTextFile(SCRIPT);
const lines    = parseScript(markdown);

type SegKind = "voice" | "sign" | "title" | "silence" | "visual-note";

interface Segment {
  id:        string;
  kind:      SegKind;
  text?:     string;
  sign?:     string;
  speaker?:  string;   // character name (Reign, Solstice, …) or "NARRATOR"
  voiceId?:  string;   // macOS voice ID passed to `say`
  durSecs?:  number;
  audioPath: string;
  vidPath:   string;
}

const segments: Segment[] = [];

for (const line of lines) {
  const id       = `seg_${String(segments.length).padStart(4, "0")}`;
  const audioPath = join(AUDIO_DIR, `${id}.wav`);
  const vidPath   = join(SEG_DIR,   `${id}.mp4`);

  if (line.type === "voice") {
    const v = line as VoiceLine;
    segments.push({ id, kind: "voice", text: v.text, speaker: v.speaker, voiceId: v.voiceId, audioPath, vidPath });
  } else {
    const instr = line.instruction;
    const upper = instr.toUpperCase();

    if (upper.startsWith("DISPLAY SIGN")) {
      const sign = instr.match(/DISPLAY SIGN\s+(.+)/i)?.[1]?.trim() ?? "𐝫";
      segments.push({ id, kind: "sign", sign, durSecs: SIGN_DISPLAY_SECS, audioPath, vidPath });
    } else if (upper.startsWith("TITLE CARD")) {
      const text = instr.match(/TITLE CARD[:\s]+(.+)/i)?.[1]?.trim() ?? "";
      segments.push({ id, kind: "title", text, durSecs: TITLE_CARD_SECS, audioPath, vidPath });
    } else if (upper.startsWith("PAUSE") || upper.startsWith("SILENCE")) {
      const secs = parseFloat(instr.match(/(\d+(?:\.\d+)?)/)?.[1] ?? "1");
      segments.push({ id, kind: "silence", durSecs: secs, audioPath, vidPath });
    } else {
      // Visual direction / b-roll / Remotion cue — not rendered yet, but logged in plan
      segments.push({ id, kind: "visual-note", text: instr, audioPath, vidPath });
    }
  }
}

// ── Print plan ────────────────────────────────────────────────────────────────

console.log(`\n▸ Episode: ${SCRIPT}  (${WIDTH}×${HEIGHT})`);
console.log(`  ${segments.length} segments  |  ${segments.filter(s => s.kind === "voice").length} voice  |  out: ${OUT}`);
if (DRY) console.log("  DRY RUN\n");

for (const s of segments) {
  const label = s.kind === "voice"
    ? `${s.speaker ?? s.voiceId}: "${(s.text ?? "").slice(0, 55)}"`
    : s.kind === "sign"         ? `SIGN ${s.sign}`
    : s.kind === "title"        ? `TITLE "${s.text}"`
    : s.kind === "visual-note"  ? `⚠ UNRENDERED: ${(s.text ?? "").slice(0, 55)}`
    : `SILENCE ${s.durSecs}s`;
  console.log(`  ${s.id}  [${s.kind.toUpperCase().padEnd(12)}]  ${label}`);
}
console.log();

// ── Stage: every speaker needs a stereo position ─────────────────────────────

const NARRATOR = "NARRATOR";
const stage = await loadStage();
const unplaced = speakersWithoutPosition(
  segments.filter(s => s.kind === "voice").map(s => s.speaker ?? NARRATOR),
  stage,
);
if (unplaced.length > 0) {
  console.error(`No stage position in config/stage.json for: ${unplaced.join(", ")}. Rendering is blocked.`);
  Deno.exit(1);
}

if (DRY) Deno.exit(0);

// ── Generate voice audio ──────────────────────────────────────────────────────

const parsedVoiceLines = lines.filter(l => l.type === "voice") as VoiceLine[];
if (parsedVoiceLines.length > 0) {
  console.log(`Generating ${parsedVoiceLines.length} voice segments...`);
  await generateAll(parsedVoiceLines, AUDIO_DIR);
}

// ── Render video segments ─────────────────────────────────────────────────────

const dims = { width: WIDTH, height: HEIGHT };
console.log(`Rendering ${segments.length} segments...`);

for (const s of segments) {
  if (s.kind === "visual-note") {
    console.log(`  ${s.id}  DEFERRED  ${(s.text ?? "").slice(0, 60)}`);
    continue;
  }

  const isVoice  = s.kind === "voice";
  const position = isVoice ? positionOf(s.speaker ?? NARRATOR, stage) : undefined;
  const cacheKey = {
    segmentId: s.id,
    text:      s.text ?? s.sign ?? String(s.durSecs),
    voiceId:   s.voiceId ?? "",
    action:    s.kind,
    ...dims,
    audioSha256: isVoice ? await sha256Hex(await Deno.readFile(s.audioPath)) : undefined,
    stage:       position === undefined ? AUDIO_FORMAT_ID : `${AUDIO_FORMAT_ID} position=${position}`,
  };

  if (await isCached(CACHE_PATH, cacheKey, s.vidPath)) {
    console.log(`  ${s.id}  SKIP (cached)`);
    continue;
  }

  console.log(`  ${s.id}  RENDER  ${s.kind}`);

  if (position !== undefined) {
    const isNarrator = (s.speaker ?? NARRATOR).toUpperCase() === NARRATOR;
    if (isNarrator) {
      await runFfmpeg(buildAudioOverBlack({ audioPath: s.audioPath, position, outputPath: s.vidPath, ...dims }));
    } else {
      await renderVoiceSegment({ speaker: s.speaker ?? NARRATOR, audioPath: s.audioPath, position, outputPath: s.vidPath, ...dims });
    }
  } else if (s.kind === "sign") {
    await renderSignDisplay({ sign: s.sign ?? "𐝫", durationSecs: s.durSecs ?? 3, outputPath: s.vidPath, ...dims });
  } else if (s.kind === "title") {
    await renderTitleCard({ text: s.text ?? "", durationSecs: s.durSecs ?? 3, outputPath: s.vidPath, ...dims });
  } else if (s.kind === "silence") {
    await runFfmpeg(buildSilence({ durationSecs: s.durSecs ?? 1, outputPath: s.vidPath, ...dims }));
  }

  await markCached(CACHE_PATH, cacheKey, s.vidPath);
}

// ── Concat ────────────────────────────────────────────────────────────────────

console.log(`\nConcatenating → ${OUT}`);
const cwd = Deno.cwd();
const absPaths = segments
  .filter(s => s.kind !== "visual-note")
  .map(s => s.vidPath.startsWith("/") ? s.vidPath : `${cwd}/${s.vidPath}`);
const absOut   = OUT.startsWith("/") ? OUT : `${cwd}/${OUT}`;
await writeConcatList({ segmentPaths: absPaths, listPath: LIST_PATH, outputPath: absOut });
await runFfmpeg(concatCmd({ segmentPaths: absPaths, listPath: LIST_PATH, outputPath: absOut }));
console.log(`\n✓  ${OUT}`);
