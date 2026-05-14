export interface VoiceLine {
  type: "voice";
  speaker: string;
  voiceId: string;
  text: string;
  segmentId: string;
}

export interface ActionLine {
  type: "action";
  instruction: string;
  segmentId: string;
}

export type ScriptLine = VoiceLine | ActionLine;

// NAME (voice label): text  — NAME can be multiple uppercase words
// Greedy .+ handles nested parens in voice IDs: Daniel (Enhanced), Eddy (Spanish (Mexico))
const CHARACTER_RE = /^([A-Z][A-Z\s]+?)\s+\((.+)\):\s*(.+)$/;
const ACTION_RE = /^\[ACTION:\s*(.+)\]$/;
const NARRATOR_RE = /^VOICE:\s*(.+)$/;

export function parseScript(markdown: string): ScriptLine[] {
  const lines = markdown.split("\n");
  const result: ScriptLine[] = [];
  let index = 0;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;

    const segmentId = `seg_${String(index).padStart(4, "0")}`;

    const actionMatch = ACTION_RE.exec(line);
    if (actionMatch) {
      result.push({ type: "action", instruction: actionMatch[1].trim(), segmentId });
      index++;
      continue;
    }

    const narratorMatch = NARRATOR_RE.exec(line);
    if (narratorMatch) {
      result.push({
        type: "voice",
        speaker: "NARRATOR",
        voiceId: "Ed's Voice",
        text: narratorMatch[1].trim(),
        segmentId,
      });
      index++;
      continue;
    }

    const charMatch = CHARACTER_RE.exec(line);
    if (charMatch) {
      result.push({
        type: "voice",
        speaker: charMatch[1].trim(),
        voiceId: charMatch[2].trim(),
        text: charMatch[3].trim(),
        segmentId,
      });
      index++;
      continue;
    }
  }

  return result;
}
