/**
 * Checks the numbers in a model's answer against what it was given (tool results, the question, the system
 * prompt with today's date). The answer has already been streamed by then, so this can only warn: the
 * screen then says "Check these figures on the linked screen."
 */

/** Counting words the model may write as digits ("3 apps renew") without a tool saying so. */
const SMALL_COUNT = 10;

/** The numbers in a text: "₹35.5 L" -> 35.5, "1,650" -> 1650, "7 Dec 2026" -> 7 and 2026, "2026-12-07" -> 2026, 12, 7. */
export function numbersOf(text: string): number[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? [])
    .map((s) => Number(s.replace(/,/g, '')))
    .filter((n) => Number.isFinite(n));
}

/**
 * The numbers in `answer` that appear in none of `known` (tool outputs as objects or strings, the question,
 * the system prompt). Whole numbers up to 10 are allowed: the model counts list items itself.
 */
export function unknownNumbers(answer: string, known: unknown[]): number[] {
  const seen = new Set(known.flatMap((k) => numbersOf(typeof k === 'string' ? k : JSON.stringify(k ?? null))));
  const out = numbersOf(answer).filter((n) => !(Number.isInteger(n) && n >= 0 && n <= SMALL_COUNT) && !seen.has(n));
  return [...new Set(out)];
}
