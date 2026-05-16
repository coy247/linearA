import type { VoiceLine } from "./script-parser.ts";

export interface VoiceSegment {
  segmentId: string;
  voiceId: string;
  text: string;
  outputPath: string;
}

const ORPHEUS_URL = "http://127.0.0.1:5005";

// Map script voiceId labels → Orpheus voice + emotion
export const VOICE_MAP: Record<string, { voice: string; emotion: string }> = {
  "Ed's Voice":               { voice: "dan",  emotion: "normal"     },
  "Daniel (Enhanced)":        { voice: "leo",  emotion: "curious"    },
  "Eddy (Spanish (Mexico))":  { voice: "leah", emotion: "frustrated" },
  "Fred":                     { voice: "zac",  emotion: "excited"    },
  "Evan (Enhanced)":          { voice: "tara", emotion: "happy"      },
  "Ava (Enhanced)":           { voice: "zoe",  emotion: "whisper"    },
};

const DEFAULT_VOICE = { voice: "dan", emotion: "normal" };

export async function generateSegment(segment: VoiceSegment): Promise<void> {
  const mapping = VOICE_MAP[segment.voiceId] ?? DEFAULT_VOICE;

  const res = await fetch(`${ORPHEUS_URL}/speak`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text:    segment.text,
      voice:   mapping.voice,
      emotion: mapping.emotion,
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Orpheus TTS failed for ${segment.segmentId}: ${err}`);
  }

  const wav = new Uint8Array(await res.arrayBuffer());
  await Deno.writeFile(segment.outputPath.replace(/\.aiff$/, ".wav"), wav);
}

export async function generateAll(
  voiceLines: VoiceLine[],
  outputDir: string,
): Promise<VoiceSegment[]> {
  // Verify server is up before starting
  try {
    const health = await fetch(`${ORPHEUS_URL}/health`);
    const { status } = await health.json();
    if (status !== "ready") {
      throw new Error("Model still loading");
    }
  } catch {
    throw new Error(
      `Orpheus TTS server not reachable at ${ORPHEUS_URL}.\n` +
      `Start it with: ! bash "/Volumes/Macintosh NVMe/edgarzaro/Orpheus-TTS/start-server.sh"`,
    );
  }

  const segments: VoiceSegment[] = voiceLines.map((line) => ({
    segmentId: line.segmentId,
    voiceId:   line.voiceId,
    text:      line.text,
    outputPath: `${outputDir}/${line.segmentId}.wav`,
  }));

  for (const segment of segments) {
    console.log(`    ${segment.segmentId}  ${VOICE_MAP[segment.voiceId]?.voice ?? "dan"}  "${segment.text.slice(0, 50)}"`);
    await generateSegment(segment);
  }

  return segments;
}
