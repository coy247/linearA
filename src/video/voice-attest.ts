/**
 * Records Ed's declaration of the voice he rendered one character's lines with.
 * Run it once per character.
 *
 *   deno task voice:attest --script episodes/ep01/script.md --speaker REIGN --voice "<voice as the app shows it>" --settings-match
 *
 * --speaker         the character, as the script parser names it (NARRATOR, REIGN, ...).
 * --voice           the voice's name or ID, typed as the app shows it. It must equal that character's voice.
 * --settings-match  present: the app's settings equal that character's settings, everything else at default.
 *
 * Writes <segmentId>.md next to each of that character's <segmentId>.wav that has none.
 * Never overwrites a sidecar.
 */
import { parseArgs } from "https://deno.land/std@0.224.0/cli/parse_args.ts";
import { parseScript, type VoiceLine } from "./script-parser.ts";
import { attest, loadVoiceConfig } from "./voice-gen.ts";

if (import.meta.main) {
  const args = parseArgs(Deno.args, { string: ["script", "speaker", "voice"], boolean: ["settings-match"] });
  if (!args.script || !args.speaker || !args.voice) {
    console.error('Usage: voice-attest.ts --script <path> --speaker <CHARACTER> --voice "<voice as the app shows it>" --settings-match');
    Deno.exit(1);
  }
  const script: string = args.script;
  const speaker: string = args.speaker;
  const voice: string = args.voice;
  const scriptText = await Deno.readTextFile(script);
  const voiceLines = parseScript(scriptText).filter((l) => l.type === "voice") as VoiceLine[];
  const audioDir = `${script.split("/").slice(0, -1).join("/") || "."}/audio`;
  const result = await (async () => {
    const cfg = await loadVoiceConfig();
    return await attest(voiceLines, audioDir, cfg, {
      speaker,
      declaredVoice: voice,
      ...(args["settings-match"] ? { settingsMatch: true as const } : {}),
      scriptPath: script,
      scriptText,
      now: new Date(),
    });
  })().catch((e: Error) => {
    console.error(`[voice:attest] refused: ${e.message}`);
    Deno.exit(1);
  });
  for (const id of result.written) console.log(`attested  ${id}`);
  for (const s of result.skipped) console.log(`skipped   ${s.segmentId}  (${s.reason})`);
  console.log(`${speaker}: ${result.written.length} attested, ${result.skipped.length} skipped, of ${result.written.length + result.skipped.length} lines`);
}
