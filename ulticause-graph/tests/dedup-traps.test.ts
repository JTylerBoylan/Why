// One test per dedup trap (quantifier, negation, direction, frame). Embeddings
// rate these pairs as near-identical, so a flagged pair must never be merged on
// similarity alone: in "route" mode the same-claim check decides, in "block"
// mode it is a different claim outright.
import { describe, expect, it } from "vitest";
import { decide, type SameCheck } from "../lib/dedup/decide";
import { sameClaimHeuristic, trapDifferences, type Trap } from "../lib/dedup/traps";

const thresholds = { same: 0.95, check: 0.85 };

function judge(verdict: boolean | "heuristic") {
  const calls: [string, string][] = [];
  const check: SameCheck = async (a, b) => {
    calls.push([a, b]);
    return verdict === "heuristic" ? sameClaimHeuristic(a, b) : { same: verdict, reason: "test judge" };
  };
  return { check, calls };
}

const traps: { trap: Trap; a: string; b: string; similarity: number }[] = [
  { trap: "quantifier", a: "All swans are white.", b: "Most swans are white.", similarity: 0.99 },
  { trap: "quantifier", a: "People always wear clothes.", b: "People usually wear clothes.", similarity: 0.97 },
  { trap: "negation", a: "Smoking causes cancer.", b: "Smoking doesn't cause cancer.", similarity: 0.98 },
  { trap: "direction", a: "Poverty causes crime.", b: "Crime causes poverty.", similarity: 0.99 },
  { trap: "direction", a: "Hot rock is less dense than cool rock.", b: "Hot rock is more dense than cool rock.", similarity: 0.98 },
  { trap: "frame", a: "God created life.", b: "According to Abrahamic tradition, God created life.", similarity: 0.96 },
  {
    trap: "frame",
    a: "According to Buddhist tradition, desire causes suffering.",
    b: "According to Stoic philosophy, desire causes suffering.",
    similarity: 0.97,
  },
];

describe("dedup traps", () => {
  for (const t of traps) {
    describe(`${t.trap}: "${t.a}" vs "${t.b}"`, () => {
      it("is flagged by the guard", () => {
        expect(trapDifferences(t.a, t.b).map((f) => f.trap)).toContain(t.trap);
      });

      it("is never merged on similarity alone: the same-claim check decides", async () => {
        const j = judge(false);
        const d = await decide(t.a, [{ statementId: "b", text: t.b, similarity: t.similarity }], j.check, thresholds, { guardMode: "route" });
        expect(j.calls).toHaveLength(1);
        expect(d.kind).toBe("new");
      });

      it("is kept apart by the offline judge", async () => {
        const d = await decide(t.a, [{ statementId: "b", text: t.b, similarity: t.similarity }], judge("heuristic").check, thresholds, { guardMode: "route" });
        expect(d.kind).toBe("new");
      });

      it("is a different claim in block mode, without asking", async () => {
        const j = judge(true);
        const d = await decide(t.a, [{ statementId: "b", text: t.b, similarity: t.similarity }], j.check, thresholds, { guardMode: "block" });
        expect(j.calls).toHaveLength(0);
        expect(d.kind).toBe("new");
      });
    });
  }

  it("lets the same-claim check overrule a false alarm (reordered paraphrase)", async () => {
    const a = "The Moon causes ocean tides.";
    const b = "Ocean tides are caused by the Moon.";
    const d = await decide(a, [{ statementId: "b", text: b, similarity: 0.97 }], judge(true).check, thresholds, { guardMode: "route" });
    expect(d.kind === "same" && d.via).toBe("llm");
  });

  it("merges a true paraphrase above the same threshold without asking", async () => {
    const j = judge(false);
    const d = await decide(
      "Shorter wavelengths scatter more strongly off tiny particles.",
      [{ statementId: "x", text: "Shorter wavelengths scatter more strongly off small particles.", similarity: 0.96 }],
      j.check,
      thresholds,
    );
    expect(d.kind === "same" && d.via).toBe("threshold");
    expect(j.calls).toHaveLength(0);
  });

  it("asks the same-claim check in the uncertain band, and respects a 'different' verdict", async () => {
    const j = judge(false);
    const d = await decide("Accelerating charges give off light.", [{ statementId: "x", text: "Accelerating charges emit light.", similarity: 0.9 }], j.check, thresholds);
    expect(j.calls).toHaveLength(1);
    expect(d.kind).toBe("new");
  });

  it("creates a new statement below the check threshold without asking", async () => {
    const j = judge(true);
    const d = await decide("Ice floats on water.", [{ statementId: "x", text: "Oil floats on water.", similarity: 0.8 }], j.check, thresholds);
    expect(j.calls).toHaveLength(0);
    expect(d.kind).toBe("new");
  });
});
