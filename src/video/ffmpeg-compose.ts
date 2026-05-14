export const NOTO_LINEAR_A_FONT =
  "/System/Library/Fonts/Supplemental/NotoSansLinearA-Regular.ttf";

const BG_COLOR = "0x1a1008";
const TEXT_COLOR = "0xf5efe0";
const SIGN_COLOR = "0x2a6b8a";

interface VideoDimensions {
  width: number;
  height: number;
}

export interface AudioOverBlackOpts extends VideoDimensions {
  audioPath: string;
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
    "-pix_fmt", "yuv420p",
    opts.outputPath,
  ];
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
    "-f", "lavfi",
    "-i", `color=c=${BG_COLOR}:size=${opts.width}x${opts.height}:rate=30`,
    "-t", String(opts.durationSecs),
    "-c:v", "libx264",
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
