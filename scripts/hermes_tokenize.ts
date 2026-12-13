/**
 * hermes_tokenize.ts — Hermes-guided sign segmentation via Ollama.
 *
 * Given raw corpus text and optional cross-language context (from _matrix.json),
 * calls the local Hermes model to propose sign group boundaries.
 * Returns structured sign groups ready for decipher_universal analysis.
 *
 * The model never touches the scoring math — it only proposes segmentations.
 * All scoring is deterministic in decipher_universal.ts.
 */

const OLLAMA_BASE = "http://localhost:11434";

export interface HermesTokenizeInput {
  rawText:         string;        // raw corpus (any delimiter style)
  corpusId:        string;
  scriptName:      string;
  era:             string;
  readingDirection: string;
  knownFacts:      string[];      // confirmed structural facts (e.g. "numerical signs at end")
  crossLanguageContext?: string;  // JSON summary from _matrix.json (optional)
  model?:          string;        // default: hermes-local:latest
  maxInputChars?:  number;        // corpus slice size (default 8000; use lower for flat streams)
  flatStream?:     boolean;       // true = continuous dot-stream; false = pre-segmented lines
  mergeMode?:      boolean;       // true = merge adjacent pre-segmented lines into 15-25 sign units
}

export interface HermesTokenizeOutput {
  signGroups:      string[][];    // proposed segmentation
  confidence:      number;        // 0–1, self-reported by model
  reasoning:       string;        // model's boundary rationale
  model:           string;
  tokensGenerated: number;
  durationMs:      number;
}

// ── Build the segmentation prompt ─────────────────────────────────────────────

function buildPrompt(input: HermesTokenizeInput): string {
  const crossCtx = input.crossLanguageContext
    ? `\nCross-language structural context (from analyzed scripts — use as priors):\n${input.crossLanguageContext}\n`
    : "";

  const facts = input.knownFacts.length > 0
    ? `\nConfirmed structural facts:\n${input.knownFacts.map(f => `- ${f}`).join("\n")}\n`
    : "";

  const slice = input.rawText.slice(0, input.maxInputChars ?? 8000);
  const lineCount = slice.split("\n").filter(l => l.trim() && !l.startsWith("#") && !l.startsWith(";")).length;

  if (input.mergeMode) {
    return `You are a structural linguist analyzing the undeciphered script: ${input.scriptName} (${input.era}).
Reading direction: ${input.readingDirection}.
${facts}${crossCtx}
TASK: The corpus below contains pre-segmented tablet entries (one per line). Merge adjacent entries into larger administrative units of 15-25 signs each.
Signs within a group are separated by periods (.). Groups are separated by newlines.

Rules:
1. Preserve every sign token exactly — do not invent, discard, or alter any LA### token
2. Merge whole adjacent lines together — do not split any existing line mid-sequence
3. Each merged group should total 15-25 signs (count the tokens between periods)
4. DO NOT use backticks, code blocks, markdown, or commentary of any kind
5. Start immediately with the first merged group — NO preamble
6. After all merged groups, add: CONFIDENCE=0.75 REASONING=reason

Pre-segmented corpus (merge adjacent lines into 15-25 sign units):
${slice}`;
  }

  if (input.flatStream) {
    return `You are a structural linguist analyzing the undeciphered script: ${input.scriptName} (${input.era}).
Reading direction: ${input.readingDirection}.
${facts}${crossCtx}
TASK: The input below is a continuous stream of individual sign tokens separated by periods (.).
Each token (e.g. LA001, LA034) represents exactly ONE glyph.
Segment this stream into sign groups by inserting newlines at group boundaries.

Rules:
1. Preserve every token — do not discard anything
2. Each group should contain 8-15 signs; tablet entries average 4-7 signs but administrative headers span multiple entries
3. Do NOT split at every 4 signs — look for structural openers (signs that appear at beginnings) to start new groups
4. DO NOT use backticks, code blocks, markdown, or commentary of any kind
5. Start immediately with the first sign group — NO preamble
6. After all groups, add: CONFIDENCE=0.75 REASONING=reason

Input stream:
${slice}`;
  }

  return `You are a structural linguist analyzing the undeciphered script: ${input.scriptName} (${input.era}).
Reading direction: ${input.readingDirection}.
${facts}${crossCtx}
TASK: Segment the raw corpus below into sign groups.
Each sign group is a logical unit (like a word or administrative entry).
Signs within a group are separated by periods (.).
Groups are separated by newlines.

Rules:
1. Preserve every sign token from the corpus exactly — do not discard, invent, or alter anything
2. Apply your knowledge of ${input.scriptName} sign boundaries
3. Groups should average 3–7 signs (administrative scripts tend shorter)
4. Boustrophedon scripts: preserve original sequence, do not reverse lines
5. Output ONLY the segmented corpus — no commentary, no markdown, no backticks

After the last group, output exactly these two lines:
CONFIDENCE=0.80
REASONING=one sentence about your boundary criterion

Raw corpus:
${slice}`;
}

// ── Parse model response ───────────────────────────────────────────────────────

function parseResponse(raw: string, delimiter = "."): { signGroups: string[][], confidence: number, reasoning: string } {
  const lines = raw.split("\n");
  const groups: string[][] = [];
  let confidence = 0.7;
  let reasoning = "";

  for (const line of lines) {
    const trimmed = line.trim();
    // Handle CONFIDENCE=X REASONING=Y inline format (no angle brackets)
    if (trimmed.startsWith("CONFIDENCE=") || trimmed.startsWith("CONFIDENCE:")) {
      const confStr = trimmed.replace(/^CONFIDENCE[=:]/, "").trim();
      confidence = parseFloat(confStr) || 0.7;
      // Also extract inline REASONING= if present on same line
      const reasoningMatch = trimmed.match(/REASONING[=:]\s*(.+)/);
      if (reasoningMatch) reasoning = reasoningMatch[1].trim();
      continue;
    }
    if (trimmed.startsWith("REASONING=") || trimmed.startsWith("REASONING:")) {
      reasoning = trimmed.replace(/^REASONING[=:]/, "").trim();
      continue;
    }
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith(";") || trimmed.startsWith("`") || trimmed.startsWith("===")) continue;
    // Column collapse: models occasionally output two sign groups per line in a
    // two-column layout separated by 2+ spaces (e.g. "S1.S2  S3.S4"). Split
    // those into separate groups before sign tokenization, or a space inside a
    // split token (e.g. "S2  S3") corrupts both group boundaries.
    const cols = trimmed.split(/\s{2,}/).filter(c => c.trim().length > 0);
    for (const col of cols) {
      const signs = col.trim().split(delimiter).map(s => s.trim()).filter(s => s.length > 0 && !s.startsWith("`") && !/\s/.test(s));
      if (signs.length > 0) groups.push(signs);
    }
  }

  return { signGroups: groups, confidence: Math.min(1, Math.max(0, confidence)), reasoning };
}

// ── Ollama call ────────────────────────────────────────────────────────────────

export async function hermesTokenize(input: HermesTokenizeInput): Promise<HermesTokenizeOutput> {
  const model     = input.model ?? "hermes-local:latest";
  const prompt    = buildPrompt(input);
  const start     = Date.now();
  // Estimate output budget: ~50 tokens per corpus line + 300 overhead; prevents generation loop
  const slice     = input.rawText.slice(0, input.maxInputChars ?? 8000);
  const lineCount = slice.split("\n").filter(l => l.trim() && !l.startsWith("#") && !l.startsWith(";")).length;

  const resp = await fetch(`${OLLAMA_BASE}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      prompt,
      stream:  false,
      options: {
        temperature:    0.2,   // low temp for deterministic segmentation
        top_k:          20,
        // indus_valley: 4096 natural stop (~119 groups); linear_a pre-merged: 5800 covers ~78 groups of 15 signs
        // others: 4096 default
        num_predict:    -1,    // bounded only by the model's own num_ctx (Modelfile); capture 2026-11-24
      },
    }),
    signal: AbortSignal.timeout(1200_000),  // 20min — cold-start + up to 8192 predicted tokens at 8-12 tok/s
  });

  if (!resp.ok) {
    throw new Error(`Ollama ${resp.status}: ${await resp.text()}`);
  }

  const json        = await resp.json();
  const rawResponse = (json.response as string) ?? "";
  const durationMs  = Date.now() - start;

  const { signGroups, confidence, reasoning } = parseResponse(rawResponse);

  return {
    signGroups,
    confidence,
    reasoning,
    model,
    tokensGenerated: json.eval_count ?? 0,
    durationMs,
  };
}

// ── Speed benchmark helper ────────────────────────────────────────────────────

export function tokensPerSecond(result: HermesTokenizeOutput): number {
  if (result.durationMs === 0) return 0;
  return Math.round(result.tokensGenerated / (result.durationMs / 1000));
}
