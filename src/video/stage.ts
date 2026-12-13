// Where each character stands in the stereo field.
//
// A position is one number from -1 (hard left) to +1 (hard right); 0 is the centre.
// The voice files stay mono and untouched: the position is applied when a segment is
// encoded, as a level difference between the two channels (amplitude panning,
// constant-power law). No delay between channels is used, so a phone that sums the
// two channels to mono gets no comb filtering.
//
// This is stereo panning, not binaural audio: it places a voice between left and
// right, with no height, depth or head-related filtering.

export interface Stage {
  positions: Record<string, number>; // keyed by the speaker name the script uses
}

export const DEFAULT_STAGE_PATH = decodeURIComponent(
  new URL("../../config/stage.json", import.meta.url).pathname,
);

export const POSITION_MIN = -1;
export const POSITION_MAX = 1;

/** Every segment of an episode is encoded with these, so the stream-copy concat is valid. */
export const AUDIO_CHANNELS = 2;
export const AUDIO_SAMPLE_RATE = 48000;

const GAIN_DECIMALS = 6;

/** A take that arrives with two channels is mixed down to one before it is placed. */
const MONO_FIRST = "aformat=channel_layouts=mono";

/** The silent audio source for segments with no voice, in the episode's audio format. */
export const SILENCE_SOURCE = `anullsrc=r=${AUDIO_SAMPLE_RATE}:cl=stereo`;

/** Names the audio format in a segment's cache fingerprint: a change of format re-renders it. */
export const AUDIO_FORMAT_ID = `${AUDIO_CHANNELS}ch-${AUDIO_SAMPLE_RATE}Hz`;

/** A position outside the stage, or not a finite number, is refused; it is never clamped. */
export function checkPosition(speaker: string, value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Stage position for ${speaker} must be a number, got ${JSON.stringify(value)}.`);
  }
  if (value < POSITION_MIN || value > POSITION_MAX) {
    throw new Error(`Stage position for ${speaker} is ${value}; it must be from ${POSITION_MIN} to ${POSITION_MAX}.`);
  }
  return value;
}

export async function loadStage(path: string = DEFAULT_STAGE_PATH): Promise<Stage> {
  const raw = JSON.parse(await Deno.readTextFile(path));
  const positions = raw?.positions;
  if (positions === null || typeof positions !== "object" || Array.isArray(positions)) {
    throw new Error(`Stage file ${path} has no "positions" map.`);
  }
  const out: Record<string, number> = {};
  for (const [speaker, value] of Object.entries(positions)) {
    out[speaker] = checkPosition(speaker, value);
  }
  return { positions: out };
}

/** Speakers that talk in the script and have no position. */
export function speakersWithoutPosition(speakers: string[], stage: Stage): string[] {
  return [...new Set(speakers)].filter((s) => !Object.hasOwn(stage.positions, s));
}

/** Position of a speaker; a speaker the stage does not name is an error, not the centre. */
export function positionOf(speaker: string, stage: Stage): number {
  if (!Object.hasOwn(stage.positions, speaker)) {
    throw new Error(`No stage position set for ${speaker}.`);
  }
  return stage.positions[speaker];
}

/**
 * Channel gains for a position, constant-power law:
 * angle = (position + 1) * pi/4, left = cos(angle), right = sin(angle).
 * left^2 + right^2 = 1 at every position; at the centre both are sqrt(1/2).
 */
export function panGains(position: number): { left: number; right: number } {
  const p = checkPosition("(position)", position);
  if (p === POSITION_MIN) return { left: 1, right: 0 };
  if (p === POSITION_MAX) return { left: 0, right: 1 };
  const angle = (p + 1) * Math.PI / 4;
  return { left: Math.cos(angle), right: Math.sin(angle) };
}

/** The ffmpeg audio filter that places a mono voice at a position. */
export function panFilter(position: number): string {
  const { left, right } = panGains(position);
  return `${MONO_FIRST},pan=stereo|c0=${left.toFixed(GAIN_DECIMALS)}*c0|c1=${right.toFixed(GAIN_DECIMALS)}*c0`;
}

/** ffmpeg arguments that give a voice segment its position and the episode's audio format. */
export function stageAudioArgs(position: number): string[] {
  return ["-af", panFilter(position), "-ac", String(AUDIO_CHANNELS), "-ar", String(AUDIO_SAMPLE_RATE)];
}
