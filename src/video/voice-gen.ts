import type { VoiceLine } from "./script-parser.ts";

export interface VoiceSegment {
  segmentId: string;
  voiceId: string;
  text: string;
  outputPath: string;
}

export const VOICE_RATES: Record<string, number> = {
  "Ed's Voice": 160,
  "Daniel (Enhanced)": 155,
  "Eddy (Spanish (Mexico))": 150,
  "Fred": 145,
  "Evan (Enhanced)": 160,
  "Ava (Enhanced)": 150,
};

const DEFAULT_RATE = 155;

export function buildSayCommand(segment: VoiceSegment): string[] {
  const rate = VOICE_RATES[segment.voiceId] ?? DEFAULT_RATE;
  return [
    "say",
    "-v", segment.voiceId,
    "-r", String(rate),
    segment.text,
    "-o", segment.outputPath,
  ];
}

export async function generateSegment(segment: VoiceSegment): Promise<void> {
  const cmd = buildSayCommand(segment);
  const process = new Deno.Command(cmd[0], { args: cmd.slice(1) });
  const { code, stderr } = await process.output();
  if (code !== 0) {
    throw new Error(
      `say failed for ${segment.segmentId}: ${new TextDecoder().decode(stderr)}`,
    );
  }
}

export async function generateAll(
  voiceLines: VoiceLine[],
  outputDir: string,
): Promise<VoiceSegment[]> {
  const segments: VoiceSegment[] = voiceLines.map((line) => ({
    segmentId: line.segmentId,
    voiceId: line.voiceId,
    text: line.text,
    outputPath: `${outputDir}/${line.segmentId}.aiff`,
  }));
  for (const segment of segments) {
    await generateSegment(segment);
  }
  return segments;
}
