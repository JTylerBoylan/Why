import { describe, expect, it } from "vitest";
import { exactKey, inferFrame, normalizeText } from "../lib/dedup/normalize";
import { splitShape } from "../lib/dedup";
import { llm } from "../lib/llm";
import { splitClaimsOutput } from "../lib/llm/prompts/split-claims.schema";

describe("normalize", () => {
  it("trims, fixes casing and punctuation, removes filler", () => {
    expect(normalizeText("  well, basically hot rock rises ")).toBe("Hot rock rises.");
    expect(normalizeText("hot rock is , basically, less dense")).toBe("Hot rock is less dense.");
    expect(normalizeText("The sky is blue")).toBe("The sky is blue.");
    expect(normalizeText("Is it?")).toBe("Is it?");
  });

  it("keeps meaning-bearing words", () => {
    expect(normalizeText("most swans are not white")).toBe("Most swans are not white.");
  });

  it("exact keys ignore case and final punctuation", () => {
    expect(exactKey("The sky is blue.")).toBe(exactKey("the sky is blue"));
  });

  it("infers frames", () => {
    expect(inferFrame("According to Abrahamic tradition, God created life.")).toBe("Abrahamic tradition");
    expect(inferFrame("God created life.")).toBeNull();
  });
});

describe("split", () => {
  it("splits 'X, so Y' into two linked claims (mock provider)", async () => {
    const out = await llm.generate("split-claims", { text: "Hot rock is less dense, so it floats upward" }, splitClaimsOutput);
    expect(out.claims).toHaveLength(2);
    expect(out.links).toEqual([{ cause: 0, effect: 1 }]);
  });

  it("uses the seed fixture for a compound seed item", async () => {
    const out = await llm.generate("split-claims", { text: "Hotter rock is less dense and rises." }, splitClaimsOutput);
    expect(out.claims).toEqual(["Hotter rock is less dense than cooler rock.", "Less dense rock rises."]);
  });

  it("finds the claim nearest the effect and the claim the next Why? asks about", () => {
    // claims: [less dense, rises], less dense → rises
    expect(splitShape(2, [{ cause: 0, effect: 1 }])).toEqual({ top: [1], focus: 0 });
    // unlinked conjunction: both explain the effect; the last is asked about next
    expect(splitShape(2, [])).toEqual({ top: [0, 1], focus: 1 });
  });
});
