// Step 2 of dedup: trim, fix casing and punctuation, remove filler. Keeps the
// meaning word for word; never paraphrases.

const LEADING_FILLER = /^(?:well|so|basically|actually|honestly|essentially|um+|uh+|okay|ok|i mean|you know|i think that|i think)\b[,]?\s+/i;
const BRACKETED_FILLER = /,\s*(?:basically|actually|honestly|essentially|you know|i mean)\s*,/gi;
const INLINE_FILLER = /\s+basically\s+/gi;

export function normalizeText(input: string): string {
  let t = input
    .normalize("NFKC")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();

  // Strip filler; repeat for stacked fillers ("Well, basically, ...").
  for (let i = 0; i < 4; i++) {
    const next = t.replace(LEADING_FILLER, "");
    if (next === t) break;
    t = next;
  }
  t = t.replace(BRACKETED_FILLER, " ").replace(INLINE_FILLER, " ").replace(/\s{2,}/g, " ");

  // Punctuation spacing.
  t = t
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([,;:])(?=\S)/g, "$1 ")
    .replace(/\.{2,}$/, ".")
    .trim();
  // Undo the comma spacing inside numbers like 1,000.
  t = t.replace(/(\d), (\d{3})\b/g, "$1,$2");

  if (!t) return t;
  t = t.charAt(0).toUpperCase() + t.slice(1);
  if (!/[.!?]["')\]]?$/.test(t)) t += ".";
  return t;
}

/** Key for exact matching: case- and trailing-punctuation-insensitive. */
export function exactKey(text: string): string {
  return normalizeText(text)
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .trim();
}

const FRAME = /^according to ([^,]+),\s*/i;

/** "According to Abrahamic tradition, ..." → "Abrahamic tradition". */
export function inferFrame(text: string): string | null {
  const m = text.match(FRAME);
  return m ? m[1].trim() : null;
}
