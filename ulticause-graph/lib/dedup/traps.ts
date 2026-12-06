// A cheap, deterministic guard for the four traps embeddings miss: quantifier,
// negation, direction and frame. It runs before any "same" decision, including
// the >= 0.95 band, because embeddings rate "All swans are white" and "Most
// swans are white" at about 0.95. It only ever says "different"; it never
// merges anything by itself.

const STOPWORDS = new Set(
  "a an the of to in on at by for with from into onto as and or but is are was were be been being it its this that these those there their they them than then so do does did has have had can could would should will may might must which who whom whose what when where why how one ones".split(
    " ",
  ),
);

const QUANTIFIERS: Record<string, string> = {
  all: "all",
  every: "all",
  each: "all",
  everything: "all",
  everyone: "all",
  always: "always",
  most: "most",
  mostly: "most",
  usually: "usually",
  generally: "usually",
  typically: "usually",
  normally: "usually",
  often: "often",
  frequently: "often",
  many: "many",
  much: "many",
  some: "some",
  sometimes: "sometimes",
  occasionally: "sometimes",
  few: "few",
  rarely: "rarely",
  seldom: "rarely",
  several: "several",
  only: "only",
  any: "any",
};

const NEGATIONS = new Set([
  "not",
  "no",
  "never",
  "none",
  "nothing",
  "nobody",
  "neither",
  "nor",
  "without",
  "cannot",
  "noone",
  "nowhere",
]);

// Pairs that reverse a comparison or a direction in time or size.
const OPPOSITES: [string, string][] = [
  ["more", "less"],
  ["more", "fewer"],
  ["faster", "slower"],
  ["higher", "lower"],
  ["larger", "smaller"],
  ["bigger", "smaller"],
  ["greater", "lesser"],
  ["before", "after"],
  ["increase", "decrease"],
  ["increases", "decreases"],
  ["rise", "fall"],
  ["rises", "falls"],
  ["hotter", "colder"],
  ["hotter", "cooler"],
  ["denser", "lighter"],
  ["longer", "shorter"],
  ["stronger", "weaker"],
  ["above", "below"],
  ["earlier", "later"],
];

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/n't\b/g, " not")
    .replace(/'s\b/g, "")
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter(Boolean);
}

export function stem(word: string): string {
  if (word.length <= 4) return word;
  return word
    .replace(/ies$/, "y")
    .replace(/(?:sses)$/, "ss")
    .replace(/(?<!s)s$/, "")
    .replace(/(?:ing|ed)$/, "")
    .replace(/e$/, "");
}

export function contentWords(text: string): string[] {
  return tokens(text)
    .filter((w) => !STOPWORDS.has(w) && !NEGATIONS.has(w) && !(w in QUANTIFIERS))
    .map(stem);
}

function frameOf(text: string): string | null {
  const m = text.trim().match(/^according to ([^,]+),/i);
  return m ? m[1].trim().toLowerCase() : null;
}

function quantifierSet(text: string): string {
  return [...new Set(tokens(text).flatMap((w) => (w in QUANTIFIERS ? [QUANTIFIERS[w]] : [])))]
    .sort()
    .join(",");
}

function negationCount(text: string): number {
  return tokens(text).filter((w) => NEGATIONS.has(w)).length;
}

export type Trap = "quantifier" | "negation" | "direction" | "frame";
export type TrapFinding = { trap: Trap; reason: string };

/** Returns the traps that make `a` and `b` different claims (empty if none found). */
export function trapDifferences(a: string, b: string): TrapFinding[] {
  const found: TrapFinding[] = [];

  const fa = frameOf(a);
  const fb = frameOf(b);
  if (fa !== fb) {
    found.push({
      trap: "frame",
      reason:
        fa && fb
          ? `A is framed by ${fa}, B by ${fb}.`
          : `${fa ? "A" : "B"} is framed ("according to ${fa ?? fb}"); the other asserts it as fact.`,
    });
  }

  const qa = quantifierSet(a);
  const qb = quantifierSet(b);
  if (qa !== qb) {
    found.push({
      trap: "quantifier",
      reason: `A says ${qa || "no quantifier"}, B says ${qb || "no quantifier"}.`,
    });
  }

  const na = negationCount(a) % 2;
  const nb = negationCount(b) % 2;
  if (na !== nb) {
    found.push({ trap: "negation", reason: `${na ? "A" : "B"} is negated and the other is not.` });
  }

  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  for (const [x, y] of OPPOSITES) {
    if ((ta.has(x) && tb.has(y) && !ta.has(y)) || (ta.has(y) && tb.has(x) && !ta.has(x))) {
      found.push({ trap: "direction", reason: `A and B differ in direction ("${x}" vs "${y}").` });
      break;
    }
  }

  // Same content words in a different order: "A explains B" vs "B explains A".
  const ca = contentWords(a);
  const cb = contentWords(b);
  if (
    !found.some((f) => f.trap === "direction") &&
    ca.length >= 2 &&
    ca.length === cb.length &&
    [...ca].sort().join(" ") === [...cb].sort().join(" ") &&
    ca.join(" ") !== cb.join(" ")
  ) {
    found.push({ trap: "direction", reason: "A and B relate the same terms in a different order." });
  }

  return found;
}

/** Jaccard overlap of stemmed content words. */
export function contentOverlap(a: string, b: string): number {
  const sa = new Set(contentWords(a));
  const sb = new Set(contentWords(b));
  if (!sa.size && !sb.size) return 1;
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter++;
  return inter / (sa.size + sb.size - inter);
}

/** Offline same-claim check used by the mock provider. */
export function sameClaimHeuristic(a: string, b: string): { same: boolean; reason: string } {
  const traps = trapDifferences(a, b);
  if (traps.length) return { same: false, reason: traps[0].reason };
  const overlap = contentOverlap(a, b);
  return overlap >= 0.8
    ? { same: true, reason: `Same content words (overlap ${overlap.toFixed(2)}).` }
    : { same: false, reason: `Different content (overlap ${overlap.toFixed(2)}).` };
}
