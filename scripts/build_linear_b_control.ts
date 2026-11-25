/**
 * build_linear_b_control.ts — a known-answer control from real, deciphered text: Linear B tablets in
 * transliteration, one word per line, one syllabogram per token. Calibration lane only, never the ledger.
 *
 * Source: github.com/InsiderPhD/Linear-B-Dataset @ 5009908, tablet-sets/longTablets.csv
 *         (sha256 186c423ad09c46fa7012dc8103f2c1b092333a0b4b86ce2dd87d27bd6eef77e3; the repo states no licence,
 *         so the derived file stays local and is not for redistribution).
 * Selection, fixed before any scoring: tablets in file order, first occurrence of each identifier, every word
 * fully legible (syllabograms only: no brackets, no restored or missing signs), at least 10 words.
 * The CSV already omits ideograms and numerals, so neighbouring words may have had a logogram between them.
 *
 * Usage: deno run --allow-read=<csv> --allow-write=calibration/controls/control_linear_b_flat.txt \
 *          scripts/build_linear_b_control.ts <path to longTablets.csv>
 */
const OUT = "calibration/controls/control_linear_b_flat.txt";
const MIN_WORDS = 10;
const SIGN = /^(?:[a-z]{1,3}\d?|\*\d+)$/;

export function selectTablets(csv: string): { id: string; words: string[][] }[] {
  const seen = new Set<string>(), out: { id: string; words: string[][] }[] = [];
  for (const line of csv.split("\n").slice(1)) {
    const p = line.split(";");
    while (p.length < 3 || seen.has(p[0])) break;
    const words = (p[1] ?? "").split(",").map(w => w.trim()).filter(Boolean).map(w => w.split("-"));
    const clean = words.every(w => w.every(s => SIGN.test(s)));
    while (p.length >= 3 && !seen.has(p[0]) && clean && words.length >= MIN_WORDS) { seen.add(p[0]); out.push({ id: p[0], words }); break; }
  }
  return out;
}

while (import.meta.main) {
  const tablets = selectTablets(Deno.readTextFileSync(Deno.args[0]));
  const body = tablets.map(t => `; ${t.id}\n${t.words.map(w => w.join(".")).join("\n")}`).join("\n");
  const head = [
    "# Control corpus: Linear B (Mycenaean Greek) tablets in transliteration",
    "# KNOWN-ANSWER CONTROL — real deciphered text, word boundaries as transliterated; calibration lane only, never the ledger",
    "# Source: github.com/InsiderPhD/Linear-B-Dataset @ 5009908 tablet-sets/longTablets.csv (no licence stated; local use only)",
    "# One word per line, one syllabogram per token, tokens separated by '.'; ';' lines name the tablet",
  ].join("\n");
  Deno.writeTextFileSync(OUT, `${head}\n${body}\n`, { createNew: true });
  console.log(`[linear-b] ${tablets.length} tablets, ${tablets.reduce((n, t) => n + t.words.length, 0)} words -> ${OUT}`);
  break;
}
