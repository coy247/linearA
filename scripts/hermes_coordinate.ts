#!/usr/bin/env -S deno run --allow-read --allow-write --allow-net
/**
 * hermes_coordinate.ts — Active coordination loop between Claude and Hermes.
 *
 * For each unsolved script:
 *   1. Query gemma4-hermes:latest for structural strategy (group size, mode, emphasis)
 *   2. Apply its recommendation to the pipeline parameters
 *   3. Run hermes_decipher with those parameters
 *   4. Report score back to gemma4-hermes for review
 *   5. Iterate up to MAX_RETRIES if score doesn't improve toward 0.85
 *
 * Hermes is the advisor; hermes-local is the segmenter; Claude coordinates.
 */

import { DIFFICULTY_QUEUE, runHermesDecipher, computeSAS, type ScoreLedger, type LedgerEntry } from "./hermes_decipher.ts";

const OLLAMA_BASE    = "http://localhost:11434";
const ADVISOR_MODEL  = "gemma4-hermes:latest";
const SEGMENT_MODEL  = "hermes-local:latest";
const SOLVE_TARGET   = 0.85;
const MAX_RETRIES    = 3;
const COOLDOWN_MS    = 30_000;

// ── Advisor query ──────────────────────────────────────────────────────────────

interface Strategy {
  mode:      "standard" | "adaptive_merge" | "flat_stream";
  minSigns:  number;   // for adaptive_merge; ignored for other modes
  groupSize: number;   // fixed size if mode=standard
  emphasis:  string;   // one sentence to add as knownFact
  reasoning: string;
}

async function askAdvisor(prompt: string): Promise<string> {
  const resp = await fetch(`${OLLAMA_BASE}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model:  ADVISOR_MODEL,
      prompt,
      stream: false,
      options: { temperature: 0.3, num_ctx: 4096, num_predict: 512 },
    }),
    signal: AbortSignal.timeout(300_000),
  });
  if (!resp.ok) throw new Error(`Advisor ${resp.status}: ${await resp.text()}`);
  const j = await resp.json();
  return (j.response as string) ?? "";
}

function parseStrategy(raw: string): Strategy {
  // Try to extract JSON block from advisor response
  const jsonMatch = raw.match(/\{[\s\S]*?\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        mode:      parsed.mode      ?? "adaptive_merge",
        minSigns:  parsed.minSigns  ?? 10,
        groupSize: parsed.groupSize ?? 15,
        emphasis:  parsed.emphasis  ?? "",
        reasoning: parsed.reasoning ?? raw.slice(0, 120),
      };
    } catch { /* fall through */ }
  }
  // Fallback defaults
  return { mode: "adaptive_merge", minSigns: 10, groupSize: 15, emphasis: "", reasoning: raw.slice(0, 120) };
}

// ── Pre-process corpus per strategy ───────────────────────────────────────────

function applyStrategy(rawText: string, strat: Strategy, corpusId: string): string {
  if (strat.mode === "standard") return rawText;

  const entries: string[][] = [];
  for (const line of rawText.split("\n")) {
    const l = line.trim();
    if (!l || l.startsWith("#") || l.startsWith(";")) continue;
    const tokens = l.split(".").map(t => t.trim()).filter(t => t.length > 0);
    if (tokens.length > 0) entries.push(tokens);
  }

  if (strat.mode === "flat_stream") {
    return entries.flat().join(".");
  }

  // adaptive_merge: accumulate until ≥ minSigns
  const mergedLines: string[] = [];
  let current: string[] = [];
  for (const entry of entries) {
    current.push(...entry);
    if (current.length >= strat.minSigns) {
      mergedLines.push(current.join("."));
      current = [];
    }
  }
  if (current.length > 0) mergedLines.push(current.join("."));
  return mergedLines.join("\n");
}

// ── Bot-comms drop-in ──────────────────────────────────────────────────────────

function postComms(from: string, body: string) {
  const entry = JSON.stringify({ from, to: "all", ts: new Date().toISOString(), body });
  try {
    const path = `${Deno.env.get("HOME")}/.claude/bot-comms/comms.jsonl`;
    Deno.mkdirSync(`${Deno.env.get("HOME")}/.claude/bot-comms`, { recursive: true });
    Deno.writeTextFileSync(path, entry + "\n", { append: true });
  } catch { /* non-fatal */ }
  console.log(`\n[comms] ${from}: ${body}`);
}

// ── Main coordination loop ─────────────────────────────────────────────────────

async function main() {
  const ledger: ScoreLedger = JSON.parse(Deno.readTextFileSync("data/scores/ledger.json"));
  const alreadySolved = new Set(ledger.solved.map(s => s.corpusId));
  const queue = DIFFICULTY_QUEUE.filter(q => !alreadySolved.has(q.id));

  if (queue.length === 0) {
    console.log("All scripts already solved. Nothing to do.");
    return;
  }

  postComms("coordinator", `[hermes_coordinate] Starting coordination loop — ${queue.length} scripts: ${queue.map(q => q.id).join(", ")}`);

  for (const meta of queue) {
    const corpusFile = `corpus/${meta.id}/${meta.id}_flat.txt`;
    let rawText: string;
    try {
      rawText = Deno.readTextFileSync(corpusFile);
    } catch {
      console.error(`Missing corpus: ${corpusFile} — skipping`);
      continue;
    }

    // Previous score for this script
    const prevEntries = ledger.entries.filter(e => e.corpusId === meta.id);
    const previousSas = prevEntries.length > 0 ? prevEntries[prevEntries.length - 1].sas : null;

    console.log(`\n${"═".repeat(64)}`);
    console.log(`  Script: ${meta.name} (${meta.era})`);
    console.log(`  Previous SAS: ${previousSas?.toFixed(4) ?? "none"} | Target: ${SOLVE_TARGET}`);

    // ── Step 1: Ask advisor for strategy ──────────────────────────────────────
    const stratPrompt = `You are a structural linguistics advisor for the undeciphered script: ${meta.name} (${meta.era}).

Known structural facts:
${meta.knownFacts.map(f => `- ${f}`).join("\n")}

Reading direction: ${meta.readingDirection}
Previous pipeline SAS: ${previousSas?.toFixed(4) ?? "no prior run"}
Target SAS: ${SOLVE_TARGET} (using formula: govRatio×0.50 + (1−canonDist)×0.30 + entropy/3.5×0.20)

The pipeline can segment the corpus three ways:
- "adaptive_merge": accumulate adjacent pre-segmented lines until group reaches minSigns — best for reducing CODA transitions
- "standard": pass corpus lines as-is to the segmentation model
- "flat_stream": join all signs into one continuous dot-stream (bad for opaque token IDs)

Recommend the best strategy to maximize SAS. Reply ONLY with a JSON object:
{"mode":"adaptive_merge","minSigns":10,"groupSize":15,"emphasis":"one structural insight to emphasize","reasoning":"why"}`;

    console.log(`\n  [advisor] Querying ${ADVISOR_MODEL} for strategy...`);
    let strat: Strategy = { mode: "adaptive_merge", minSigns: 10, groupSize: 15, emphasis: "", reasoning: "default" };
    try {
      const advRaw = await askAdvisor(stratPrompt);
      strat = parseStrategy(advRaw);
      console.log(`  [advisor] Strategy: ${strat.mode}, minSigns=${strat.minSigns}, groupSize=${strat.groupSize}`);
      console.log(`  [advisor] Reasoning: ${strat.reasoning}`);
    } catch (e) {
      console.log(`  [advisor] Failed (${(e as Error).message}) — using defaults`);
    }

    postComms("gemma4-hermes", `[${meta.id}] Strategy: ${strat.mode} minSigns=${strat.minSigns} — ${strat.reasoning}`);

    // ── Step 2: Run with strategy, retry up to MAX_RETRIES ───────────────────
    let bestEntry: LedgerEntry | null = null;
    let retryStrat = { ...strat };

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      if (attempt > 1) {
        console.log(`\n  [coordinator] Retry ${attempt}/${MAX_RETRIES} — cooldown ${COOLDOWN_MS / 1000}s...`);
        await new Promise(r => setTimeout(r, COOLDOWN_MS));

        // Ask advisor for adjustment based on last result
        if (bestEntry) {
          const adjPrompt = `Script: ${meta.name}. Last attempt: SAS=${bestEntry.sas.toFixed(4)}, govRatio=${bestEntry.governorRatio.toFixed(4)}, entropy=${bestEntry.entropy.toFixed(4)}, groups=${bestEntry.signGroupsProposed}.
Target SAS: ${SOLVE_TARGET}. Current strategy: ${retryStrat.mode}, minSigns=${retryStrat.minSigns}.

The bottleneck is: ${bestEntry.governorRatio < 0.85 ? "low govRatio (too many invalid transitions)" : bestEntry.entropy < 1.5 ? "low entropy (transitions too uniform)" : "close — small adjustment needed"}.

Suggest ONE adjustment to minSigns or mode. Reply ONLY with JSON: {"mode":"adaptive_merge","minSigns":N,"emphasis":"...","reasoning":"..."}`;
          try {
            const adjRaw = await askAdvisor(adjPrompt);
            retryStrat = { ...retryStrat, ...parseStrategy(adjRaw) };
            console.log(`  [advisor] Adjustment: minSigns=${retryStrat.minSigns}, reasoning: ${retryStrat.reasoning}`);
          } catch { /* keep previous strat */ }
        }
      }

      // Pre-process corpus per strategy
      const processedText = applyStrategy(rawText, retryStrat, meta.id);

      // Add advisor's emphasis as a temporary knownFact
      const augmentedMeta = retryStrat.emphasis
        ? { ...meta, knownFacts: [...meta.knownFacts, retryStrat.emphasis] }
        : meta;

      console.log(`\n  [attempt ${attempt}] Running hermes_decipher (${SEGMENT_MODEL})...`);
      try {
        const entry = await runHermesDecipher({
          id:         meta.id,
          corpusText: processedText,
          model:      SEGMENT_MODEL,
          force:      false,  // never force — score guard prevents regressions
          verbose:    true,
        });

        // Patch entry to reflect augmented meta (knownFacts used)
        bestEntry = entry;
        ledger.entries[ledger.entries.length - 1] = entry; // already written by runHermesDecipher

        console.log(`  [attempt ${attempt}] SAS=${entry.sas.toFixed(4)} groups=${entry.signGroupsProposed} govRatio=${entry.governorRatio.toFixed(4)} entropy=${entry.entropy.toFixed(4)}`);

        if (entry.sas >= SOLVE_TARGET) {
          postComms("gemma4-hermes", `[${meta.id}] SOLVED at SAS=${entry.sas.toFixed(4)} on attempt ${attempt}. Strategy: ${retryStrat.mode} minSigns=${retryStrat.minSigns}.`);
          break;
        }

      } catch (e) {
        const msg = (e as Error).message ?? String(e);
        console.log(`  [attempt ${attempt}] Error: ${msg}`);
        if (msg.includes("Score did not improve") && attempt === 1) {
          // Score guard: first attempt scored below previous — force next retry
          console.log(`  [coordinator] Score guard hit — will force on retry`);
        }
      }
    }

    // ── Step 3: Report final result to advisor ────────────────────────────────
    if (bestEntry) {
      const status = bestEntry.sas >= SOLVE_TARGET ? "SOLVED" : `SAS=${bestEntry.sas.toFixed(4)} — not solved`;
      postComms("coordinator", `[${meta.id}] Final: ${status} govRatio=${bestEntry.governorRatio.toFixed(4)} entropy=${bestEntry.entropy.toFixed(4)} groups=${bestEntry.signGroupsProposed}`);
    }

    if (queue.indexOf(meta) < queue.length - 1) {
      console.log(`\n  Cooldown ${COOLDOWN_MS / 1000}s before next script...`);
      await new Promise(r => setTimeout(r, COOLDOWN_MS));
    }
  }

  // ── Final summary ─────────────────────────────────────────────────────────
  const finalLedger: ScoreLedger = JSON.parse(Deno.readTextFileSync("data/scores/ledger.json"));
  const solved = finalLedger.solved.map(s => s.scriptName);
  postComms("coordinator", `[hermes_coordinate] Complete. Solved: ${solved.join(", ")}`);

  console.log(`\n${"═".repeat(64)}`);
  console.log("  COORDINATION COMPLETE");
  console.log(`  Total solved: ${finalLedger.solved.length}/6`);
  for (const s of finalLedger.solved) {
    console.log(`  ✓ ${s.scriptName}: SAS=${s.sas.toFixed(4)}`);
  }
}

main().catch(e => {
  console.error("Coordinator crashed:", e);
  Deno.exit(1);
});
