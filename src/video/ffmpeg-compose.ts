export const NOTO_LINEAR_A_FONT =
  "/System/Library/Fonts/Supplemental/NotoSansLinearA-Regular.ttf";

export const TITLE_FONT =
  "/Volumes/Macintosh NVMe/edgarzaro/Library/Fonts/JetBrainsMonoNerdFont-Regular.ttf";

import {
  llPointSize,
  LOWER_THIRD_HEIGHT_RATIO,
  LOWER_THIRD_BOTTOM_MARGIN,
  HORIZONTAL_PAD_RATIO,
  SIGN_DISPLAY_SECS,
  TITLE_CARD_SECS,
} from "./layout.ts";
import { SILENCE_SOURCE, stageAudioArgs } from "./stage.ts";

const BG_COLOR      = "0x1a1008";
const BG_HEX        = "#1a1008";
const TEXT_COLOR    = "0xf5efe0";
const TEXT_HEX      = "#f5efe0";
const SIGN_COLOR    = "0x2a6b8a";
const SIGN_HEX      = "#2a6b8a";
const ACCENT_HEX    = "#c44b2b";   // terracotta — character lower-third bar
const ACCENT_MUTED  = "#7a2d1a";   // darker terracotta for name sub-label

interface VideoDimensions {
  width: number;
  height: number;
}

export interface AudioOverBlackOpts extends VideoDimensions {
  audioPath: string;
  position: number;  // stereo position of the speaker, -1 (left) to +1 (right); see stage.ts
  outputPath: string;
}

export function buildAudioOverBlack(opts: AudioOverBlackOpts): string[] {
  return [
    "-f", "lavfi",
    "-i", `color=c=${BG_COLOR}:size=${opts.width}x${opts.height}:rate=30`,
    "-i", opts.audioPath,
    "-shortest",
    "-c:v", "libx264",
    "-c:a", "aac",
    ...stageAudioArgs(opts.position),
    "-pix_fmt", "yuv420p",
    opts.outputPath,
  ];
}

// Character archetype labels — shown in lower-third under the name
const ARCHETYPES: Record<string, string> = {
  "NARRATOR":   "",
  "REIGN":      "THE ACTUALLY",
  "SOLSTICE":   "THE HERITAGE WARRIOR",
  "MERIDIAN":   "THE ADJACENT",
  "BRAXXXTON":  "THE LINKEDIN",
  "VESSEL":     "THE WELLNESS",
  // Name card only: no archetype label has been written for these two yet.
  "MELISSA":    "",
  "BARNABY":    "",
};

export interface VoiceSegmentOpts extends VideoDimensions {
  speaker: string;   // character name, e.g. "REIGN" or "NARRATOR"
  audioPath: string;
  position: number;  // stereo position of the speaker, -1 (left) to +1 (right); see stage.ts
  outputPath: string;
}

/**
 * Render a voice segment: background + lower-third name card for non-narrator,
 * plain background for narrator. Uses magick to bake the frame, then ffmpeg loop.
 */
export async function renderVoiceSegment(opts: VoiceSegmentOpts): Promise<void> {
  const pngPath = opts.outputPath.replace(/\.mp4$/, "_frame.png");
  const archetype = ARCHETYPES[opts.speaker.toUpperCase()];
  const isCharacter = opts.speaker.toUpperCase() !== "NARRATOR" && archetype !== undefined;

  const magickArgs = [
    "-size", `${opts.width}x${opts.height}`,
    `xc:${BG_HEX}`,
  ];

  if (isCharacter) {
    const barH    = Math.round(opts.height * LOWER_THIRD_HEIGHT_RATIO);
    const barY    = opts.height - barH - Math.round(opts.height * LOWER_THIRD_BOTTOM_MARGIN);
    const nameSize = llPointSize(3, opts.height);
    const roleSize = llPointSize(2, opts.height);
    const padX    = Math.round(opts.width * HORIZONTAL_PAD_RATIO);

    // Terracotta bar
    magickArgs.push(
      "-fill", ACCENT_HEX,
      "-draw", `rectangle 0,${barY} ${opts.width},${barY + barH}`,
    );
    // Character name
    magickArgs.push(
      "-font", TITLE_FONT,
      "-pointsize", String(nameSize),
      "-fill", TEXT_HEX,
      "-gravity", "None",
      "-annotate", `+${padX}+${barY + Math.round(barH * 0.38)}`, opts.speaker.toUpperCase(),
    );
    // Archetype label
    if (archetype) {
      magickArgs.push(
        "-pointsize", String(roleSize),
        "-fill", TEXT_HEX,
        "-annotate", `+${padX}+${barY + Math.round(barH * 0.72)}`, archetype,
      );
    }
  }

  magickArgs.push(pngPath);
  await runMagick(magickArgs);

  // Get audio duration to set video length
  const probe = new Deno.Command("ffprobe", {
    args: ["-v", "error", "-show_entries", "format=duration",
           "-of", "default=noprint_wrappers=1:nokey=1", opts.audioPath],
  });
  const { stdout } = await probe.output();
  const duration = parseFloat(new TextDecoder().decode(stdout).trim()) || 3;

  await runFfmpeg([
    "-loop", "1", "-i", pngPath,
    "-i", opts.audioPath,
    "-t", String(duration),
    "-c:v", "libx264", "-c:a", "aac", ...stageAudioArgs(opts.position),
    "-pix_fmt", "yuv420p", "-vf", "fps=30",
    "-shortest",
    opts.outputPath,
  ]);
  await Deno.remove(pngPath).catch(() => {});
}

export interface SignDisplayOpts extends VideoDimensions {
  sign: string;
  audioPath: string;
  outputPath: string;
}

export function buildSignDisplay(opts: SignDisplayOpts): string[] {
  const x = `(w-text_w)/2`;
  const y = `(h-text_h)/2`;
  const drawtext =
    `drawtext=fontfile=${NOTO_LINEAR_A_FONT}:text='${opts.sign}':fontcolor=${SIGN_COLOR}:fontsize=240:x=${x}:y=${y}`;
  return [
    "-f", "lavfi",
    "-i", `color=c=${BG_COLOR}:size=${opts.width}x${opts.height}:rate=30`,
    "-i", opts.audioPath,
    "-vf", drawtext,
    "-shortest",
    "-c:v", "libx264",
    "-c:a", "aac",
    "-pix_fmt", "yuv420p",
    opts.outputPath,
  ];
}

export interface TitleCardOpts extends VideoDimensions {
  text: string;
  durationSecs: number;
  outputPath: string;
}

export function buildTitleCard(opts: TitleCardOpts): string[] {
  const x = `(w-text_w)/2`;
  const y = `(h-text_h)/2`;
  const safeText = opts.text.replace(/'/g, "\\'");
  const drawtext =
    `drawtext=fontsize=72:fontcolor=${TEXT_COLOR}:text='${safeText}':x=${x}:y=${y}`;
  return [
    "-f", "lavfi",
    "-i", `color=c=${BG_COLOR}:size=${opts.width}x${opts.height}:rate=30`,
    "-vf", drawtext,
    "-t", String(opts.durationSecs),
    "-c:v", "libx264",
    "-pix_fmt", "yuv420p",
    opts.outputPath,
  ];
}

export interface SilenceOpts extends VideoDimensions {
  durationSecs: number;
  outputPath: string;
}

export function buildSilence(opts: SilenceOpts): string[] {
  return [
    "-f", "lavfi", "-i", `color=c=${BG_COLOR}:size=${opts.width}x${opts.height}:rate=30`,
    "-f", "lavfi", "-i", SILENCE_SOURCE,
    "-t", String(opts.durationSecs),
    "-c:v", "libx264", "-c:a", "aac",
    "-pix_fmt", "yuv420p",
    opts.outputPath,
  ];
}

export interface ConcatOpts {
  segmentPaths: string[];
  listPath: string;
  outputPath: string;
}

export async function writeConcatList(opts: ConcatOpts): Promise<void> {
  const lines = opts.segmentPaths.map((p) => `file '${p}'`).join("\n");
  await Deno.writeTextFile(opts.listPath, lines + "\n");
}

export function concatCmd(opts: ConcatOpts): string[] {
  return [
    "-f", "concat",
    "-safe", "0",
    "-i", opts.listPath,
    "-c", "copy",
    opts.outputPath,
  ];
}

export async function runFfmpeg(args: string[]): Promise<void> {
  const process = new Deno.Command("ffmpeg", { args: ["-y", ...args] });
  const { code, stderr } = await process.output();
  if (code !== 0) {
    throw new Error(`ffmpeg failed: ${new TextDecoder().decode(stderr)}`);
  }
}

async function runMagick(args: string[]): Promise<void> {
  const p = new Deno.Command("magick", { args });
  const { code, stderr } = await p.output();
  if (code !== 0) {
    throw new Error(`magick failed: ${new TextDecoder().decode(stderr)}`);
  }
}

/**
 * Render a title card by: (1) magick → PNG, (2) ffmpeg loop → MP4.
 * Avoids the drawtext filter which requires libfreetype in ffmpeg.
 */
export async function renderTitleCard(opts: TitleCardOpts): Promise<void> {
  const pngPath = opts.outputPath.replace(/\.mp4$/, "_frame.png");
  await runMagick([
    "-size", `${opts.width}x${opts.height}`,
    `xc:${BG_HEX}`,
    "-font", TITLE_FONT,
    "-pointsize", String(llPointSize(4, opts.height)),
    "-fill", TEXT_HEX,
    "-gravity", "center",
    "-annotate", "0", opts.text,
    pngPath,
  ]);
  await runFfmpeg([
    "-loop", "1", "-i", pngPath,
    "-f", "lavfi", "-i", SILENCE_SOURCE,
    "-t", String(opts.durationSecs),
    "-c:v", "libx264", "-c:a", "aac", "-pix_fmt", "yuv420p", "-vf", "fps=30",
    opts.outputPath,
  ]);
  await Deno.remove(pngPath).catch(() => {});
}

/**
 * Render a Linear A sign display: (1) magick → PNG, (2) ffmpeg loop → MP4.
 */
export async function renderSignDisplay(
  opts: { sign: string; durationSecs: number; outputPath: string } & VideoDimensions,
): Promise<void> {
  const pngPath = opts.outputPath.replace(/\.mp4$/, "_frame.png");
  await runMagick([
    "-size", `${opts.width}x${opts.height}`,
    `xc:${BG_HEX}`,
    "-font", NOTO_LINEAR_A_FONT,
    "-pointsize", String(llPointSize(5, opts.height)),
    "-fill", SIGN_HEX,
    "-gravity", "center",
    "-annotate", "0", opts.sign,
    pngPath,
  ]);
  await runFfmpeg([
    "-loop", "1", "-i", pngPath,
    "-f", "lavfi", "-i", SILENCE_SOURCE,
    "-t", String(opts.durationSecs),
    "-c:v", "libx264", "-c:a", "aac", "-pix_fmt", "yuv420p", "-vf", "fps=30",
    opts.outputPath,
  ]);
  await Deno.remove(pngPath).catch(() => {});
}
