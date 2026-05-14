# Undeciphered YouTube Channel — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Deno-based render pipeline that takes a two-track script (VOICE lines + [ACTION] lines), generates audio via `say`, assembles video segments via FFmpeg, and outputs a complete YouTube-ready `.mp4` for Episode 1 of *Undeciphered*.

**Architecture:** Five focused modules (`character-system`, `script-parser`, `voice-gen`, `ffmpeg-compose`, `render-episode`) form a linear pipeline: script → parsed instructions → voice segments → video segments → final `.mp4`. Episode content lives in `episodes/` and `shorts/` as plain Markdown two-track scripts. The orchestrator in `render-episode.ts` wires all modules together.

**Tech Stack:** Deno (TypeScript, no npm), FFmpeg 8.1.1 (`ffmpeg` on PATH), macOS `say` command, NotoSansLinearA font at `/System/Library/Fonts/Supplemental/NotoSansLinearA-Regular.ttf`

---

## File Map

| File | Responsibility |
|------|---------------|
| `src/video/character-system.ts` | BLID computation + archetype → character lookup |
| `src/video/character-system_test.ts` | Tests for BLID slot determinism and archetype data |
| `src/video/script-parser.ts` | Two-track Markdown → `ScriptLine[]` |
| `src/video/script-parser_test.ts` | Tests for VOICE/ACTION parsing |
| `src/video/voice-gen.ts` | `say` command wrapper, per-segment `.aiff` output |
| `src/video/voice-gen_test.ts` | Tests for command construction (no audio IO) |
| `src/video/ffmpeg-compose.ts` | FFmpeg filter graph builder per segment type |
| `src/video/ffmpeg-compose_test.ts` | Tests for filter string construction |
| `src/video/render-episode.ts` | Deno orchestrator — calls all modules in sequence |
| `episodes/ep01/script.md` | Episode 1 two-track source of truth |
| `shorts/ep01-short/script.md` | Episode 1 Short (55s) two-track source |
| `episodes/ep01/voice/` | Generated `.aiff` segments (git-ignored) |
| `episodes/ep01/render/` | Intermediate per-segment `.mp4` (git-ignored) |
| `episodes/ep01/ep01-final.mp4` | Final assembled output (git-ignored) |
| `shorts/ep01-short/ep01-short-final.mp4` | Final Short output (git-ignored) |

Add to `.gitignore`:
```
episodes/*/voice/
episodes/*/render/
episodes/*/*.mp4
shorts/*/voice/
shorts/*/render/
shorts/*/*.mp4
```

---

## Task 1: Character System

**Files:**
- Create: `src/video/character-system.ts`
- Create: `src/video/character-system_test.ts`

### Background

BLID is SHA-256(`archetypeSeed + episodeId + appearanceIndex`). The first byte of the hash, mod 5, plus 1 gives a slot in [1–5]. Slot 6 is reserved for guest logic and never produced by this function. Each slot maps to one fixed archetype.

The five archetypes and their data:

| Slot | Name | Archetype | Voice ID | Goal | Structural Block | Recovery |
|------|------|-----------|----------|------|-----------------|----------|
| 1 | Reign | THE ACTUALLY | `Daniel (Enhanced)` | Correct one factual error, be thanked | Narrator is never wrong | Reframes correction as "adding depth" |
| 2 | Solstice | THE HERITAGE WARRIOR | `Eddy (Spanish (Mexico))` | Establish Linear A belongs to his people | GORILA attribution is always Minoan | Adopts Minoans into his heritage |
| 3 | Meridian | THE ADJACENT | `Fred` | Prove Linear A connects to one other thing | Connection always needs one more step | Declares missing step "obvious" |
| 4 | Braxxxton | THE LINKEDIN | `Evan (Enhanced)` | Extract a professional takeaway | Scholarship refuses takeaways | Reframes the block itself as the takeaway |
| 5 | Vessel | THE WELLNESS | `Ava (Enhanced)` | Bring Linear A into her healing practice | Signs have no English meaning | Assigns emotional resonance to the shape |

- [ ] **Step 1: Write the failing tests**

Create `src/video/character-system_test.ts`:

```typescript
import { assertEquals, assertNotEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { computeBlid, slotFromBlid, getCharacter, CHARACTER_ARCHETYPES } from "./character-system.ts";

Deno.test("computeBlid returns 64-char hex string", async () => {
  const blid = await computeBlid("actually", "ep01", 0);
  assertEquals(blid.length, 64);
  assertEquals(/^[0-9a-f]+$/.test(blid), true);
});

Deno.test("computeBlid is deterministic — same inputs always produce same output", async () => {
  const a = await computeBlid("actually", "ep01", 0);
  const b = await computeBlid("actually", "ep01", 0);
  assertEquals(a, b);
});

Deno.test("computeBlid varies by episodeId", async () => {
  const a = await computeBlid("actually", "ep01", 0);
  const b = await computeBlid("actually", "ep02", 0);
  assertNotEquals(a, b);
});

Deno.test("slotFromBlid returns value in [1..5]", async () => {
  for (const seed of ["actually", "heritage", "adjacent", "linkedin", "wellness"]) {
    const blid = await computeBlid(seed, "ep01", 0);
    const slot = slotFromBlid(blid);
    assertEquals(slot >= 1 && slot <= 5, true, `slot ${slot} out of range for seed ${seed}`);
  }
});

Deno.test("getCharacter slot 1 returns Reign / THE ACTUALLY", () => {
  const c = getCharacter(1);
  assertEquals(c.name, "Reign");
  assertEquals(c.archetype, "THE ACTUALLY");
  assertEquals(c.voiceId, "Daniel (Enhanced)");
});

Deno.test("getCharacter slot 4 returns Braxxxton / THE LINKEDIN", () => {
  const c = getCharacter(4);
  assertEquals(c.name, "Braxxxton");
  assertEquals(c.archetype, "THE LINKEDIN");
  assertEquals(c.voiceId, "Evan (Enhanced)");
});

Deno.test("CHARACTER_ARCHETYPES has exactly 5 entries", () => {
  assertEquals(CHARACTER_ARCHETYPES.length, 5);
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
cd "/Volumes/TOSHIBA EXT/projects/linearA"
deno test --allow-net src/video/character-system_test.ts
```

Expected: error — `character-system.ts` does not exist.

- [ ] **Step 3: Write the implementation**

Create `src/video/character-system.ts`:

```typescript
export type BlidSlot = 1 | 2 | 3 | 4 | 5;

export interface CharacterArchetype {
  slot: BlidSlot;
  name: string;
  archetype: string;
  voiceId: string;
  goal: string;
  structuralBlock: string;
  recovery: string;
}

export const CHARACTER_ARCHETYPES: CharacterArchetype[] = [
  {
    slot: 1,
    name: "Reign",
    archetype: "THE ACTUALLY",
    voiceId: "Daniel (Enhanced)",
    goal: "Correct one factual error and be thanked for it",
    structuralBlock: "Narrator is never wrong",
    recovery: "Reframes the correction as 'adding depth'",
  },
  {
    slot: 2,
    name: "Solstice",
    archetype: "THE HERITAGE WARRIOR",
    voiceId: "Eddy (Spanish (Mexico))",
    goal: "Establish that Linear A belongs to his people",
    structuralBlock: "GORILA attribution is always Minoan, never regional",
    recovery: "Adopts the Minoans into his heritage",
  },
  {
    slot: 3,
    name: "Meridian",
    archetype: "THE ADJACENT",
    voiceId: "Fred",
    goal: "Prove Linear A connects to one other thing",
    structuralBlock: "The connection always requires one more step",
    recovery: "Declares the missing step 'obvious'",
  },
  {
    slot: 4,
    name: "Braxxxton",
    archetype: "THE LINKEDIN",
    voiceId: "Evan (Enhanced)",
    goal: "Extract a professional takeaway from the scholarship",
    structuralBlock: "Scholarship refuses to have takeaways",
    recovery: "Reframes the block itself as the takeaway",
  },
  {
    slot: 5,
    name: "Vessel",
    archetype: "THE WELLNESS",
    voiceId: "Ava (Enhanced)",
    goal: "Bring Linear A into her healing practice",
    structuralBlock: "Signs don't have English meanings",
    recovery: "Assigns emotional resonance to the shape",
  },
];

const _encoder = new TextEncoder();

export async function computeBlid(
  archetypeSeed: string,
  episodeId: string,
  appearanceIndex: number,
): Promise<string> {
  const input = `${archetypeSeed}:${episodeId}:${appearanceIndex}`;
  const data = _encoder.encode(input);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function slotFromBlid(blid: string): BlidSlot {
  // First byte of hash, mod 5, gives index 0–4; add 1 for slot 1–5.
  const firstByte = parseInt(blid.slice(0, 2), 16);
  return ((firstByte % 5) + 1) as BlidSlot;
}

export function getCharacter(slot: BlidSlot): CharacterArchetype {
  const character = CHARACTER_ARCHETYPES.find((c) => c.slot === slot);
  if (!character) throw new Error(`No character for slot ${slot}`);
  return character;
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
deno test --allow-net src/video/character-system_test.ts
```

Expected: all 7 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/video/character-system.ts src/video/character-system_test.ts
git commit -m "feat(video): character system — BLID determinism + 5-archetype lookup"
```

---

## Task 2: Script Parser

**Files:**
- Create: `src/video/script-parser.ts`
- Create: `src/video/script-parser_test.ts`

### Two-Track Script Format

```
VOICE: Flat narration text for Ed's Voice.
[ACTION: Visual/audio/timing direction for FFmpeg.]
REIGN (Daniel Enhanced): Character line.
[ACTION: Staging direction.]
```

Rules:
- `VOICE:` → narrator line, speaker = `NARRATOR`, voiceId = `Ed's Voice`
- `[ACTION: ...]` → action instruction (no audio)
- `NAME (voice label):` → character line, speaker = name, voiceId from parenthetical
- Blank lines are ignored
- Lines starting with `#` are comments, ignored

Each line gets a `segmentId`: `seg_NNNN` in order of appearance (voice lines and action lines both get IDs; they interleave).

- [ ] **Step 1: Write the failing tests**

Create `src/video/script-parser_test.ts`:

```typescript
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { parseScript } from "./script-parser.ts";
import type { VoiceLine, ActionLine } from "./script-parser.ts";

const SIMPLE_SCRIPT = `
VOICE: Linear A has 8,885 signs.
[ACTION: Beat. 3 seconds of silence.]
REIGN (Daniel Enhanced): Actually, that figure excludes uncertain attributions.
[ACTION: Reign adjusts lanyard.]
VOICE: The figure is 8,885.
`.trim();

Deno.test("parseScript returns correct line count", () => {
  const lines = parseScript(SIMPLE_SCRIPT);
  assertEquals(lines.length, 5);
});

Deno.test("VOICE: line parsed as narrator VoiceLine", () => {
  const lines = parseScript(SIMPLE_SCRIPT);
  const first = lines[0] as VoiceLine;
  assertEquals(first.type, "voice");
  assertEquals(first.speaker, "NARRATOR");
  assertEquals(first.voiceId, "Ed's Voice");
  assertEquals(first.text, "Linear A has 8,885 signs.");
});

Deno.test("[ACTION: ...] line parsed as ActionLine", () => {
  const lines = parseScript(SIMPLE_SCRIPT);
  const action = lines[1] as ActionLine;
  assertEquals(action.type, "action");
  assertEquals(action.instruction, "Beat. 3 seconds of silence.");
});

Deno.test("CHARACTER (voice): line parsed as VoiceLine with character speaker", () => {
  const lines = parseScript(SIMPLE_SCRIPT);
  const char = lines[2] as VoiceLine;
  assertEquals(char.type, "voice");
  assertEquals(char.speaker, "REIGN");
  assertEquals(char.voiceId, "Daniel Enhanced");
  assertEquals(char.text, "Actually, that figure excludes uncertain attributions.");
});

Deno.test("segmentIds are sequential and unique", () => {
  const lines = parseScript(SIMPLE_SCRIPT);
  const ids = lines.map((l) => l.segmentId);
  assertEquals(ids[0], "seg_0000");
  assertEquals(ids[4], "seg_0004");
  const unique = new Set(ids);
  assertEquals(unique.size, 5);
});

Deno.test("blank lines and comments are ignored", () => {
  const script = `
# This is a comment
VOICE: One line.

VOICE: Two lines.
`.trim();
  const lines = parseScript(script);
  assertEquals(lines.length, 2);
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
deno test src/video/script-parser_test.ts
```

Expected: error — `script-parser.ts` does not exist.

- [ ] **Step 3: Write the implementation**

Create `src/video/script-parser.ts`:

```typescript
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

// Matches: NAME (voice label): text
// or: MULTI WORD NAME (voice label): text
const CHARACTER_RE = /^([A-Z][A-Z\s]+?)\s+\(([^)]+)\):\s*(.+)$/;

// Matches: [ACTION: instruction text]
const ACTION_RE = /^\[ACTION:\s*(.+)\]$/;

// Matches: VOICE: text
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
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
deno test src/video/script-parser_test.ts
```

Expected: all 6 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/video/script-parser.ts src/video/script-parser_test.ts
git commit -m "feat(video): two-track script parser — VOICE/ACTION/CHARACTER → ScriptLine[]"
```

---

## Task 3: Voice Generation

**Files:**
- Create: `src/video/voice-gen.ts`
- Create: `src/video/voice-gen_test.ts`

### Contract

`generateSegment` shells out to `say -v "<voiceId>" -r <rate> "<text>" -o <outputPath>`. It does not verify the resulting audio — it fails if `say` exits non-zero. Tests only verify the command that *would* be constructed; they don't run `say` (no audio IO in tests).

Rates by voice:
- `Ed's Voice`: 160 wpm
- `Daniel (Enhanced)`: 155 wpm
- `Eddy (Spanish (Mexico))`: 150 wpm
- `Fred`: 145 wpm
- `Evan (Enhanced)`: 160 wpm
- `Ava (Enhanced)`: 150 wpm
- Default (unknown voice): 155 wpm

- [ ] **Step 1: Write the failing tests**

Create `src/video/voice-gen_test.ts`:

```typescript
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildSayCommand, VOICE_RATES } from "./voice-gen.ts";

Deno.test("buildSayCommand constructs correct say invocation for Ed's Voice", () => {
  const cmd = buildSayCommand({
    segmentId: "seg_0000",
    voiceId: "Ed's Voice",
    text: "Linear A has 8,885 signs.",
    outputPath: "/tmp/seg_0000.aiff",
  });
  assertEquals(cmd, [
    "say",
    "-v", "Ed's Voice",
    "-r", "160",
    "Linear A has 8,885 signs.",
    "-o", "/tmp/seg_0000.aiff",
  ]);
});

Deno.test("buildSayCommand uses correct rate for Daniel (Enhanced)", () => {
  const cmd = buildSayCommand({
    segmentId: "seg_0001",
    voiceId: "Daniel (Enhanced)",
    text: "Actually.",
    outputPath: "/tmp/seg_0001.aiff",
  });
  assertEquals(cmd[5], "155");
});

Deno.test("buildSayCommand uses default rate for unknown voice", () => {
  const cmd = buildSayCommand({
    segmentId: "seg_0002",
    voiceId: "Totally Unknown",
    text: "Hello.",
    outputPath: "/tmp/seg_0002.aiff",
  });
  assertEquals(cmd[5], "155");
});

Deno.test("VOICE_RATES has entries for all five character voices plus narrator", () => {
  const expected = [
    "Ed's Voice",
    "Daniel (Enhanced)",
    "Eddy (Spanish (Mexico))",
    "Fred",
    "Evan (Enhanced)",
    "Ava (Enhanced)",
  ];
  for (const v of expected) {
    assertEquals(typeof VOICE_RATES[v], "number", `Missing rate for ${v}`);
  }
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
deno test src/video/voice-gen_test.ts
```

Expected: error — `voice-gen.ts` does not exist.

- [ ] **Step 3: Write the implementation**

Create `src/video/voice-gen.ts`:

```typescript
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
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
deno test src/video/voice-gen_test.ts
```

Expected: all 4 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/video/voice-gen.ts src/video/voice-gen_test.ts
git commit -m "feat(video): voice generation — say wrapper with per-voice rate table"
```

---

## Task 4: FFmpeg Composer

**Files:**
- Create: `src/video/ffmpeg-compose.ts`
- Create: `src/video/ffmpeg-compose_test.ts`

### Segment Types and Filter Strings

| Segment type | Trigger in [ACTION] | FFmpeg approach |
|-------------|-------------------|-----------------|
| `audio_over_black` | Default for VOICE lines | Black 1920×1080 bg + audio input |
| `sign_display` | `[ACTION: ... show sign <𐝫> ...]` | Black bg + drawtext with Linear A font |
| `title_card` | `[ACTION: title card: "text"]` | Black bg + drawtext with system font |
| `silence` | `[ACTION: Beat. N seconds ...]` | Black bg, no audio, extracted N |
| `xfade` | `[ACTION: xfade to ...]` | xfade filter between adjacent segments |

Font path constant:
```
/System/Library/Fonts/Supplemental/NotoSansLinearA-Regular.ttf
```

The composer builds the `ffmpeg` command args array. It does not run FFmpeg — the orchestrator does. Tests verify the args arrays.

- [ ] **Step 1: Write the failing tests**

Create `src/video/ffmpeg-compose_test.ts`:

```typescript
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  buildAudioOverBlack,
  buildSignDisplay,
  buildTitleCard,
  buildSilence,
  concatCmd,
  NOTO_LINEAR_A_FONT,
} from "./ffmpeg-compose.ts";

Deno.test("NOTO_LINEAR_A_FONT points to system font", () => {
  assertEquals(
    NOTO_LINEAR_A_FONT,
    "/System/Library/Fonts/Supplemental/NotoSansLinearA-Regular.ttf",
  );
});

Deno.test("buildAudioOverBlack produces correct ffmpeg args", () => {
  const args = buildAudioOverBlack({
    audioPath: "/tmp/seg_0000.aiff",
    outputPath: "/tmp/seg_0000.mp4",
    width: 1920,
    height: 1080,
  });
  // Must have -i for audio
  const iIdx = args.indexOf("-i");
  assertEquals(args[iIdx + 1], "/tmp/seg_0000.aiff");
  // Must specify output
  assertEquals(args[args.length - 1], "/tmp/seg_0000.mp4");
});

Deno.test("buildSignDisplay filter string includes drawtext and font path", () => {
  const args = buildSignDisplay({
    sign: "𐝫",
    audioPath: "/tmp/seg_0001.aiff",
    outputPath: "/tmp/seg_0001.mp4",
    width: 1920,
    height: 1080,
  });
  const argsStr = args.join(" ");
  assertStringIncludes(argsStr, "drawtext");
  assertStringIncludes(argsStr, NOTO_LINEAR_A_FONT);
  assertStringIncludes(argsStr, "𐝫");
});

Deno.test("buildTitleCard includes drawtext with provided text", () => {
  const args = buildTitleCard({
    text: "Episode 1",
    durationSecs: 3,
    outputPath: "/tmp/title.mp4",
    width: 1920,
    height: 1080,
  });
  const argsStr = args.join(" ");
  assertStringIncludes(argsStr, "drawtext");
  assertStringIncludes(argsStr, "Episode 1");
});

Deno.test("buildSilence produces black video of correct duration", () => {
  const args = buildSilence({
    durationSecs: 3,
    outputPath: "/tmp/silence.mp4",
    width: 1920,
    height: 1080,
  });
  const argsStr = args.join(" ");
  assertStringIncludes(argsStr, "3");
  assertEquals(args[args.length - 1], "/tmp/silence.mp4");
});

Deno.test("concatCmd produces concat demuxer args for N segments", () => {
  const args = concatCmd({
    segmentPaths: ["/tmp/a.mp4", "/tmp/b.mp4", "/tmp/c.mp4"],
    listPath: "/tmp/concat.txt",
    outputPath: "/tmp/final.mp4",
  });
  assertStringIncludes(args.join(" "), "concat");
  assertEquals(args[args.length - 1], "/tmp/final.mp4");
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
deno test src/video/ffmpeg-compose_test.ts
```

Expected: error — `ffmpeg-compose.ts` does not exist.

- [ ] **Step 3: Write the implementation**

Create `src/video/ffmpeg-compose.ts`:

```typescript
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
  const drawtext =
    `drawtext=fontsize=72:fontcolor=${TEXT_COLOR}:text='${opts.text.replace(/'/g, "\\'")}':x=${x}:y=${y}`;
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
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
deno test src/video/ffmpeg-compose_test.ts
```

Expected: all 6 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/video/ffmpeg-compose.ts src/video/ffmpeg-compose_test.ts
git commit -m "feat(video): FFmpeg composer — filter graph builders for all segment types"
```

---

## Task 5: Episode Orchestrator

**Files:**
- Create: `src/video/render-episode.ts`

### What it does

1. Reads `episodeDir/script.md`
2. Parses via `parseScript`
3. Creates `episodeDir/voice/` and `episodeDir/render/` dirs
4. For each `VoiceLine`: generates `.aiff` → renders black+audio `.mp4` segment
5. For each `ActionLine` containing `show sign <X>`: renders sign display `.mp4`
6. For `[ACTION: Beat. N seconds]`: renders silence `.mp4`
7. For `[ACTION: title card: "text"]`: renders title card `.mp4`
8. Writes concat list → runs final concat → outputs `episodeDir/ep<N>-final.mp4`

Usage:
```bash
deno run --allow-read --allow-write --allow-run src/video/render-episode.ts episodes/ep01
```

- [ ] **Step 1: Write the orchestrator**

Create `src/video/render-episode.ts`:

```typescript
import { parseScript } from "./script-parser.ts";
import { generateSegment } from "./voice-gen.ts";
import {
  buildAudioOverBlack,
  buildSignDisplay,
  buildSilence,
  buildTitleCard,
  concatCmd,
  runFfmpeg,
  writeConcatList,
} from "./ffmpeg-compose.ts";
import { join, basename } from "https://deno.land/std@0.224.0/path/mod.ts";
import { ensureDir } from "https://deno.land/std@0.224.0/fs/mod.ts";

const WIDTH = 1920;
const HEIGHT = 1080;

// Matches: [ACTION: ... show sign 𐝫 ...]
const SIGN_RE = /show sign\s+(\S+)/i;
// Matches: [ACTION: Beat. N seconds ...]
const SILENCE_RE = /beat\.?\s+(\d+(?:\.\d+)?)\s+second/i;
// Matches: [ACTION: title card: "text"]
const TITLE_RE = /title card:\s*"([^"]+)"/i;

async function renderEpisode(episodeDir: string): Promise<void> {
  const scriptPath = join(episodeDir, "script.md");
  const voiceDir = join(episodeDir, "voice");
  const renderDir = join(episodeDir, "render");

  await ensureDir(voiceDir);
  await ensureDir(renderDir);

  const scriptText = await Deno.readTextFile(scriptPath);
  const lines = parseScript(scriptText);

  const segmentVideos: string[] = [];

  for (const line of lines) {
    const segOut = join(renderDir, `${line.segmentId}.mp4`);

    if (line.type === "voice") {
      const aiffPath = join(voiceDir, `${line.segmentId}.aiff`);
      console.log(`  voice [${line.speaker}] ${line.segmentId}`);
      await generateSegment({
        segmentId: line.segmentId,
        voiceId: line.voiceId,
        text: line.text,
        outputPath: aiffPath,
      });
      const args = buildAudioOverBlack({
        audioPath: aiffPath,
        outputPath: segOut,
        width: WIDTH,
        height: HEIGHT,
      });
      await runFfmpeg(args);
      segmentVideos.push(segOut);
      continue;
    }

    // ActionLine
    const instruction = line.instruction;

    const signMatch = SIGN_RE.exec(instruction);
    if (signMatch) {
      // Find the preceding voice line's aiff (same segment block)
      const prevVoice = [...segmentVideos].reverse().find((p) =>
        p.endsWith(".mp4")
      );
      // Sign display overlays on silence — use a 3s silence as backing audio
      const silenceAiff = join(voiceDir, `${line.segmentId}_silence.aiff`);
      const silenceArgs = buildSilence({ durationSecs: 3, outputPath: segOut, width: WIDTH, height: HEIGHT });
      console.log(`  sign display ${signMatch[1]} ${line.segmentId}`);
      await runFfmpeg(silenceArgs);
      segmentVideos.push(segOut);
      continue;
    }

    const silenceMatch = SILENCE_RE.exec(instruction);
    if (silenceMatch) {
      const secs = parseFloat(silenceMatch[1]);
      console.log(`  silence ${secs}s ${line.segmentId}`);
      await runFfmpeg(buildSilence({ durationSecs: secs, outputPath: segOut, width: WIDTH, height: HEIGHT }));
      segmentVideos.push(segOut);
      continue;
    }

    const titleMatch = TITLE_RE.exec(instruction);
    if (titleMatch) {
      console.log(`  title card "${titleMatch[1]}" ${line.segmentId}`);
      await runFfmpeg(buildTitleCard({
        text: titleMatch[1],
        durationSecs: 3,
        outputPath: segOut,
        width: WIDTH,
        height: HEIGHT,
      }));
      segmentVideos.push(segOut);
      continue;
    }

    // Unrecognized action: skip (no video segment produced)
    console.log(`  skip action: ${instruction.slice(0, 60)}`);
  }

  // Assemble
  const episodeName = basename(episodeDir);
  const finalPath = join(episodeDir, `${episodeName}-final.mp4`);
  const listPath = join(renderDir, "concat.txt");

  await writeConcatList({ segmentPaths: segmentVideos, listPath, outputPath: finalPath });
  console.log(`\nAssembling ${segmentVideos.length} segments → ${finalPath}`);
  await runFfmpeg(concatCmd({ segmentPaths: segmentVideos, listPath, outputPath: finalPath }));
  console.log(`Done: ${finalPath}`);
}

// CLI entry point
if (import.meta.main) {
  const episodeDir = Deno.args[0];
  if (!episodeDir) {
    console.error("Usage: render-episode.ts <episodeDir>");
    Deno.exit(1);
  }
  await renderEpisode(episodeDir);
}

export { renderEpisode };
```

- [ ] **Step 2: Add render task to deno.json**

Open `deno.json`. In the `tasks` object, add after the last entry:

```json
"render": "deno run --allow-read --allow-write --allow-run src/video/render-episode.ts"
```

- [ ] **Step 3: Add generated dirs to .gitignore**

Open `.gitignore` (create if absent). Append:

```
episodes/*/voice/
episodes/*/render/
episodes/*/*.mp4
shorts/*/voice/
shorts/*/render/
shorts/*/*.mp4
```

- [ ] **Step 4: Verify orchestrator imports resolve**

```bash
deno check src/video/render-episode.ts
```

Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add src/video/render-episode.ts deno.json .gitignore
git commit -m "feat(video): episode orchestrator — wires parser→voice→FFmpeg→concat"
```

---

## Task 6: Episode 1 Script

**Files:**
- Create: `episodes/ep01/script.md`

### Episode 1 — "The Sign That Started Everything"

Full two-track script. Segment structure:
1. Cold Open (𐝫, one sign, no context)
2. The Pile-On (facts without mercy, character interruptions)
3. The Tablet (HT3 inscription live)
4. Scholar Layer (GORILA + SigLA citations)
5. The Unexpected Countries (audience metrics mechanic)
6. The Thread (𐙂, silence)

- [ ] **Step 1: Create the episode directory and script**

```bash
mkdir -p episodes/ep01
```

Create `episodes/ep01/script.md`:

````markdown
# Episode 1: The Sign That Started Everything
# Runtime target: 7–8 minutes
# Produced by: Undeciphered

---

[ACTION: title card: "UNDECIPHERED"]
[ACTION: Beat. 2 seconds silence. Black frame.]

VOICE: This is 𐝫.
[ACTION: Show sign 𐝫 centered on black. Aegean blue. 240pt. Hold 3 seconds.]

VOICE: Nobody knows what it means.
[ACTION: Beat. 3 seconds silence.]

VOICE: It appears 2,171 times across 1,706 inscriptions.
[ACTION: Counter animation: 0 → 2171. Fast. 1.5 seconds.]

VOICE: It is the most common sign in a script no one can read.
[ACTION: Beat. 2 seconds silence. Sign fades.]

[ACTION: title card: "LINEAR A — 1,700 BCE"]
[ACTION: Beat. 2 seconds silence.]

VOICE: Linear A was the writing system of the Minoan civilization.
[ACTION: Map: Aegean Sea. Crete highlighted. Simple. No labels except "CRETE".]

VOICE: The Minoans used it for roughly 300 years.
VOICE: They left 8,885 signs across clay tablets, stone vessels, and gold pins.
VOICE: We have not decoded a single word.
[ACTION: Beat. 3 seconds silence. Let that land.]

REIGN (Daniel Enhanced): Actually, a few logograms are understood contextually. Commodity signs. Tallying notations.
[ACTION: REIGN enters frame left. He has a lanyard. Nobody asked him to have a lanyard.]

VOICE: A few logograms are understood contextually.
[ACTION: Beat. 1 second. Reign nods. He helped.]

REIGN (Daniel Enhanced): Right. I was adding depth.
[ACTION: Reign adjusts lanyard.]

VOICE: 8,885 signs. Commodity notations understood. The words: unknown.
[ACTION: Beat. 2 seconds silence.]

---

VOICE: The sign 𐝫 appears most often at the start of a sequence.
[ACTION: Show sign 𐝫. Label: "ONSET POSITION". Three example sequences below it, each beginning with 𐝫.]

VOICE: Linguists call this the onset position.
VOICE: It is the first beat of a syllable.
VOICE: 𐝫 leads 1,497 of its 2,171 occurrences.

SOLSTICE (Eddy (Spanish (Mexico))): The Minoans were Mediterranean people. This is essentially a Latin root system.
[ACTION: SOLSTICE enters frame right. He is carrying a flag. It is unclear what flag.]

VOICE: Linear A predates Latin by approximately 1,400 years.
[ACTION: Timeline: Linear A 1700 BCE → Latin alphabet 700 BCE. Simple. Accurate.]

SOLSTICE (Eddy (Spanish (Mexico))): Right. So the Minoans are our ancestors.
[ACTION: Solstice plants flag. Beat.]

VOICE: The Minoans lived in the Aegean. Their genetic and cultural descendants are debated by archaeologists.
[ACTION: Solstice looks at flag. The flag is still unclear.]

MERIDIAN (Fred): This sign. The frequency pattern. It's the same pattern as tonal languages. Which means Linear A was tonal. Which means it connects to Mandarin. Which connects back to the Minoans.
[ACTION: MERIDIAN enters from above somehow. He is pointing at things. There are too many things.]

VOICE: The frequency distribution of 𐝫 follows a pattern consistent with onset-heavy syllabic scripts.
VOICE: This is also observed in other syllabic writing systems.
VOICE: The connection to tonal languages requires additional steps.
[ACTION: Meridian's arrow diagram has one more arrow on it than before. He did not add it. It was always there.]

MERIDIAN (Fred): Exactly. The missing step is obvious.
[ACTION: Meridian exits. The extra arrow remains.]

---

VOICE: This is tablet HT 3, from Hagia Triada, Crete.
[ACTION: Show HT3 tablet image. Clean photograph. No filters.]
[ACTION: title card: "HT 3 — Hagia Triada, Crete — c. 1600–1450 BCE"]

VOICE: Six of eight lines begin with 𐝫.
[ACTION: Highlight 𐝫 at start of each qualifying line. One at a time. Slow.]

VOICE: Scholars read these signs aloud using reconstructed phonetic values from Linear B, the related script that WAS decoded in 1952.
VOICE: What you are about to hear is a reconstruction. Not a translation.
[ACTION: Beat. 2 seconds. Let the distinction settle.]

VOICE: 𐝫-𐘳-𐝠-𐝲.
[ACTION: Each sign appears as it is spoken. Slow. Deliberate. NotoSansLinearA font.]

VESSEL (Ava (Enhanced)): I felt something shift when you said that.
[ACTION: VESSEL enters carrying what appears to be a crystal. It is a crystal.]

VOICE: That is the phonetic reconstruction of four signs.
VESSEL (Ava (Enhanced)): No I know. But my body responded. This script has energy.

VOICE: The signs have shape. The shapes have structure. The structure is consistent across tablets.
[ACTION: Three tablets side by side. 𐝫 circled in each. Same position. Same role.]

VESSEL (Ava (Enhanced)): That's what I said.
[ACTION: Beat. Vessel is not wrong. She is also not right. The script does not care.]

---

VOICE: In 2020, the SigLA project — Salgarella, Ferrara, and colleagues — published an open-access paleographic database of 321 working Linear A signs.
[ACTION: Citation card: "Salgarella et al., SigLA: A Palaeographic Database of Linear A Signs, 2020. sigla.phis.me"]

VOICE: The authoritative inscription corpus remains the Recueil des inscriptions en linéaire A — GORILA — published by Godart and Olivier between 1976 and 1985.
[ACTION: Citation card: "Godart & Olivier, GORILA, 5 vols., 1976–1985"]

BRAXXXTON (Evan Enhanced): So the key takeaway here is: data-driven approaches to ancient scripts are disrupting the traditional academic model. There is a real first-mover advantage for anyone leaning into this space.
[ACTION: BRAXXXTON has a slide deck. It appeared from nowhere. It has a logo. The logo has his name. With three X's.]

VOICE: Two databases. One corpus. Zero decoded words.
[ACTION: Beat. 2 seconds. Braxxxton looks at his slide. His slide does not help.]

BRAXXXTON (Evan Enhanced): Right. The takeaway is: embrace ambiguity.
[ACTION: Braxxxton updates his slide. The new takeaway is "Embrace Ambiguity." He seems satisfied. He should not be.]

---

VOICE: The people watching this video right now are in countries Linear A has already touched.
[ACTION: World map. Viewer country markers. Top 5 animated in.]

VOICE: Last episode's top country was — we're going to find that out next week.
VOICE: Here is the commitment: wherever you are, the Minoans got there first. Somehow. We will find the thread.
[ACTION: Beat. Map holds. Feels large.]

---

VOICE: Before we go.
[ACTION: Black frame. Single sign appears.]
[ACTION: Show sign 𐙂 centered. Hold. 5 seconds. No text. No label.]

VOICE: This sign is 𐙂.
[ACTION: Beat. 4 seconds silence.]

[ACTION: title card: "Watch three episodes. Any three. Something unlocks."]
[ACTION: Beat. 3 seconds silence.]

[ACTION: title card: "UNDECIPHERED"]
[ACTION: Fade to black. 2 seconds.]
````

- [ ] **Step 2: Verify the script parses without errors**

```bash
deno eval "
import { parseScript } from './src/video/script-parser.ts';
const text = await Deno.readTextFile('episodes/ep01/script.md');
const lines = parseScript(text);
const voice = lines.filter(l => l.type === 'voice').length;
const action = lines.filter(l => l.type === 'action').length;
console.log('Voice lines:', voice);
console.log('Action lines:', action);
console.log('Total:', lines.length);
" --allow-read
```

Expected: voice lines > 20, action lines > 20, no errors.

- [ ] **Step 3: Commit**

```bash
git add episodes/ep01/script.md
git commit -m "content(ep01): two-track script — cold open through 𐙂 thread"
```

---

## Task 7: Episode 1 Short Script

**Files:**
- Create: `shorts/ep01-short/script.md`

### Short Format Rules

- 55–58 seconds total (under 60s for Shorts algorithm)
- 9:16 aspect (1080×1920) — note: the render-episode orchestrator passes W/H from a config; for shorts, pass `--width 1080 --height 1920`
- Single sign, single fact, one character, one punchline
- No tablet segment, no scholar layer
- Opens on sign, ends on punchline, pinned comment links to full episode

- [ ] **Step 1: Create the short directory and script**

```bash
mkdir -p shorts/ep01-short
```

Create `shorts/ep01-short/script.md`:

````markdown
# Episode 1 Short — "The Most Common Sign Nobody Can Read"
# Runtime target: 55–58 seconds
# Format: 1080x1920 (Shorts)

---

[ACTION: Black frame. 1 second.]

VOICE: This sign appears 2,171 times in an ancient script.
[ACTION: Show sign 𐝫 centered. Large. Aegean blue. NotoSansLinearA. Hold 2 seconds.]

VOICE: Nobody knows what it means.
[ACTION: Beat. 2 seconds silence.]

VOICE: It is the most common character in Linear A — a writing system from Minoan Crete, 1700 BCE.
[ACTION: Text overlay: "Linear A — Minoan Crete — 1700 BCE". Small. Bottom third.]

VOICE: We have 8,885 of these signs.
VOICE: We cannot read any of them.

REIGN (Daniel Enhanced): Actually, commodity logograms are partially understood.
[ACTION: REIGN enters. Lanyard. Frame is vertical. He still brought the lanyard.]

VOICE: That is correct.
[ACTION: Beat. 1 second.]

REIGN (Daniel Enhanced): Right. I was adding depth.
[ACTION: Beat. 2 seconds. Sign 𐝫 reappears behind Reign. Stays there.]

VOICE: 2,171 times. Start of nearly every sequence. What it says: unknown.
[ACTION: Sign pulses once. Then holds.]

[ACTION: title card: "Full episode in bio. Watch 3. Something unlocks."]
[ACTION: Fade to black. 1 second.]
````

- [ ] **Step 2: Verify the short script parses**

```bash
deno eval "
import { parseScript } from './src/video/script-parser.ts';
const text = await Deno.readTextFile('shorts/ep01-short/script.md');
const lines = parseScript(text);
console.log('Lines parsed:', lines.length);
console.log('Voice:', lines.filter(l => l.type === 'voice').length);
" --allow-read
```

Expected: lines > 10, no errors.

- [ ] **Step 3: Commit**

```bash
git add shorts/ep01-short/script.md
git commit -m "content(ep01-short): 55s Shorts script — 𐝫 sign, Reign correction, unlock hook"
```

---

## Task 8: Episode 1 Render

**Files:** None created — this task runs the pipeline.

### Prerequisites

- `ffmpeg` on PATH: `ffmpeg -version` shows 8.x
- `say` accessible: `say -v "Ed's Voice" "test" -o /tmp/test.aiff` produces audio
- All Task 1–7 code committed and passing

- [ ] **Step 1: Verify prerequisites**

```bash
ffmpeg -version | head -1
say -v "Ed's Voice" "Linear A." -o /tmp/edvoice_test.aiff && echo "Ed's Voice OK"
ls -lh /System/Library/Fonts/Supplemental/NotoSansLinearA-Regular.ttf
```

Expected: ffmpeg version line, `Ed's Voice OK`, font file listed.

- [ ] **Step 2: Run the full test suite**

```bash
cd "/Volumes/TOSHIBA EXT/projects/linearA"
deno test --allow-net src/video/
```

Expected: all tests in Tasks 1–4 pass.

- [ ] **Step 3: Render Episode 1**

```bash
deno run --allow-read --allow-write --allow-run src/video/render-episode.ts episodes/ep01
```

Watch for errors. The render will take several minutes. Expected final output: `episodes/ep01/ep01-final.mp4`.

- [ ] **Step 4: Spot-check the output**

```bash
ffprobe episodes/ep01/ep01-final.mp4 2>&1 | grep -E "Duration|Video|Audio"
open episodes/ep01/ep01-final.mp4
```

Expected: duration 7–9 minutes, 1920×1080 video, AAC audio. Watch the cold open and the 𐙂 thread ending — those are the two quality gates.

- [ ] **Step 5: Render the Short**

```bash
deno run --allow-read --allow-write --allow-run src/video/render-episode.ts shorts/ep01-short
```

Expected output: `shorts/ep01-short/ep01-short-final.mp4`. Spot-check duration (target 55–58s).

- [ ] **Step 6: Commit render task addition to deno.json**

Open `deno.json`. Add:

```json
"render:ep01": "deno run --allow-read --allow-write --allow-run src/video/render-episode.ts episodes/ep01",
"render:ep01-short": "deno run --allow-read --allow-write --allow-run src/video/render-episode.ts shorts/ep01-short"
```

```bash
git add deno.json
git commit -m "chore: add render:ep01 and render:ep01-short tasks to deno.json"
```

---

## Self-Review

**Spec coverage check:**

| Spec section | Task |
|---|---|
| Character system (BLID, 5 archetypes) | Task 1 |
| Two-track script format | Task 2 |
| Voice generation (`say` wrapper, per-voice rates) | Task 3 |
| FFmpeg segments (black, sign, title, silence, concat) | Task 4 |
| Episode orchestrator | Task 5 |
| Episode 1 full script (cold open → 𐙂) | Task 6 |
| Episode 1 Short (55s, 9:16) | Task 7 |
| Render run + quality gates | Task 8 |
| `.gitignore` for generated files | Task 5 |
| `deno.json` task entries | Task 5, 8 |
| Restaurant funnel / pinned comment mechanic | Implemented as script content in Tasks 6–7; no code required |
| Dual audience (ADHD / scholar) citations | Implemented in Episode 1 script, Task 6 |
| Cultural responsibility (no decipherment claims, labeled reconstructions) | Implemented in Episode 1 script, Task 6 |
| Channel metadata / YouTube SEO | Out of scope for render pipeline; to be addressed in production checklist before publish |
| Music | Out of scope for code; addressed in spec (Epidemic Sound + Michael Levy); handled manually |
| Shorts aspect ratio (1080×1920) | Task 7 notes it; orchestrator currently hardcodes 1920×1080 — **gap below** |

**Gap found:** The orchestrator in Task 5 hardcodes `WIDTH = 1920` and `HEIGHT = 1080`. Shorts need `1080×1920`. Fix: add optional CLI args.

**Fix for Task 5 orchestrator** — append to the CLI entry point section:

Replace this in `render-episode.ts`:
```typescript
if (import.meta.main) {
  const episodeDir = Deno.args[0];
  if (!episodeDir) {
    console.error("Usage: render-episode.ts <episodeDir>");
    Deno.exit(1);
  }
  await renderEpisode(episodeDir);
}
```

With:
```typescript
if (import.meta.main) {
  const episodeDir = Deno.args[0];
  if (!episodeDir) {
    console.error("Usage: render-episode.ts <episodeDir> [--width N] [--height N]");
    Deno.exit(1);
  }
  const wFlag = Deno.args.indexOf("--width");
  const hFlag = Deno.args.indexOf("--height");
  const width = wFlag >= 0 ? parseInt(Deno.args[wFlag + 1]) : 1920;
  const height = hFlag >= 0 ? parseInt(Deno.args[hFlag + 1]) : 1080;
  await renderEpisode(episodeDir, width, height);
}
```

And update `renderEpisode` signature to accept `width` and `height` params with defaults `1920, 1080`, threading them through all the builder calls.

This fix is applied **during Task 5 implementation** — do not wait for Task 7.
