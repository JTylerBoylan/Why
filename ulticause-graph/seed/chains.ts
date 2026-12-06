// Seed chains from the original game (project plan, "Notes for an agent").
// Each item is explained by the next one; the last item of a finished chain is
// an ulticause. `raw` is the wording from the plan and is what the seed script
// sends through the split step. `expectedSplit` is the split we expect: the mock
// LLM returns it, and with a real model the seed script reports any difference.
// `branch` labels the edge from this item to the item before it.

export type SeedItem = {
  raw: string;
  branch?: string;
  domain: string;
  frame?: string;
  expectedSplit?: { claims: string[]; links: { cause: number; effect: number }[] };
};

export type SeedChain = {
  name: string;
  items: SeedItem[];
  ulticauseKind: "physical_axiom" | "logical_truth" | "theological" | "unknown" | null;
};

const ABRAHAMIC = "Abrahamic tradition";

export const seedChains: SeedChain[] = [
  {
    name: "1. The sky is blue (physics)",
    ulticauseKind: "physical_axiom",
    items: [
      { raw: "The sky is blue.", domain: "physics" },
      {
        raw: "Sunlight scatters off air molecules, and blue scatters most.",
        branch: "physics",
        domain: "physics",
        expectedSplit: {
          claims: [
            "Sunlight scatters off air molecules.",
            "Blue light scatters off air molecules more than other colors.",
          ],
          links: [],
        },
      },
      { raw: "Shorter wavelengths scatter more strongly off tiny particles.", branch: "physics", domain: "physics" },
      { raw: "Faster-vibrating electrons re-radiate more light.", branch: "physics", domain: "physics" },
      { raw: "Accelerating charges give off light.", branch: "physics", domain: "physics" },
      { raw: "Changes in a charge's field spread at light speed.", branch: "physics", domain: "physics" },
      { raw: "Nothing travels faster than light.", branch: "physics", domain: "physics" },
      {
        raw: "Otherwise some observers would see effects before causes.",
        branch: "physics",
        domain: "physics",
        expectedSplit: {
          claims: ["If anything traveled faster than light, some observers would see effects before causes."],
          links: [],
        },
      },
      { raw: "Moving observers disagree on the order of distant events.", branch: "physics", domain: "physics" },
      { raw: "Every observer measures the same speed of light.", branch: "physics", domain: "physics" },
      {
        raw: "The laws of physics are the same for every steadily moving observer.",
        branch: "physics",
        domain: "physics",
      },
      { raw: 'Empty space has no built-in "at rest" state.', branch: "physics", domain: "physics" },
    ],
  },
  {
    name: "2. People wear clothes (evolution → physics)",
    ulticauseKind: "physical_axiom",
    items: [
      { raw: "People wear clothes.", domain: "society" },
      { raw: "Humans lost most of their body hair.", branch: "evolution", domain: "biology" },
      {
        raw: "Less hair let ancestors sweat off heat.",
        branch: "evolution",
        domain: "biology",
        expectedSplit: { claims: ["Less body hair let human ancestors sweat off heat."], links: [] },
      },
      {
        raw: "Forests shrank into open grassland.",
        branch: "evolution",
        domain: "geology",
        expectedSplit: { claims: ["East African forests shrank into open grassland."], links: [] },
      },
      { raw: "Rising East African highlands dried the climate.", branch: "geology", domain: "geology" },
      { raw: "Hot mantle rock pushed up under East Africa.", branch: "geology", domain: "geology" },
      {
        raw: "Hotter rock is less dense and rises.",
        branch: "physics",
        domain: "physics",
        expectedSplit: {
          claims: ["Hotter rock is less dense than cooler rock.", "Less dense rock rises."],
          links: [{ cause: 0, effect: 1 }],
        },
      },
      { raw: "Heat pushes atoms farther apart.", branch: "physics", domain: "physics" },
      { raw: "Atoms resist squeezing more than stretching.", branch: "physics", domain: "physics" },
      { raw: "Electron clouds resist overlapping.", branch: "physics", domain: "physics" },
      {
        raw: "No two electrons can share a state (Pauli exclusion).",
        branch: "physics",
        domain: "physics",
      },
      {
        raw: "Electrons are fermions, whose math flips sign when swapped.",
        branch: "physics",
        domain: "physics",
        expectedSplit: {
          claims: ["Electrons are fermions.", "The math of fermions flips sign when two are swapped."],
          links: [],
        },
      },
      {
        raw: "Quantum mechanics plus relativity require this (spin-statistics theorem).",
        branch: "physics",
        domain: "physics",
        expectedSplit: {
          claims: [
            "Quantum mechanics plus relativity require fermions' math to flip sign when swapped (spin-statistics theorem).",
          ],
          links: [],
        },
      },
      {
        raw: "Otherwise cause and effect would break.",
        branch: "physics",
        domain: "physics",
        expectedSplit: {
          claims: ["Without the spin-statistics rule, cause and effect would break."],
          links: [],
        },
      },
      { raw: "Causes always come before effects.", branch: "physics", domain: "physics" },
    ],
  },
  {
    name: "3. People wear clothes (society → logic)",
    ulticauseKind: "logical_truth",
    items: [
      { raw: "People wear clothes.", domain: "society" },
      { raw: "Societies have rules about covering the body.", branch: "society", domain: "society" },
      { raw: "Covering limits sexual attention and conflict.", branch: "society", domain: "society",
        expectedSplit: { claims: ["Covering the body limits sexual attention and conflict."], links: [] } },
      { raw: "People compete for and guard partners.", branch: "evolution", domain: "biology" },
      {
        raw: "Ancestors who did had more children.",
        branch: "evolution",
        domain: "biology",
        expectedSplit: {
          claims: ["Ancestors who competed for and guarded partners had more children."],
          links: [],
        },
      },
      { raw: "Traits that lead to more children spread.", branch: "evolution", domain: "biology" },
      {
        raw: "Whatever leaves more copies becomes a bigger share.",
        branch: "logic",
        domain: "mathematics",
      },
      {
        raw: 'That is what "more" means.',
        branch: "logic",
        domain: "logic",
        expectedSplit: {
          claims: ['Leaving more copies means becoming a bigger share, by what "more" means.'],
          links: [],
        },
      },
    ],
  },
  {
    name: "4. People wear clothes (religion)",
    ulticauseKind: "theological",
    items: [
      { raw: "People wear clothes.", domain: "society" },
      {
        raw: "According to Abrahamic tradition, God wants bodies covered.",
        branch: "religion",
        domain: "theology",
        frame: ABRAHAMIC,
      },
      {
        raw: "According to Abrahamic tradition, Adam and Eve were ashamed after the forbidden fruit and God clothed them.",
        branch: "religion",
        domain: "theology",
        frame: ABRAHAMIC,
        expectedSplit: {
          // Listed so the shame (the deeper claim) comes last: the next "Why?" asks about it.
          claims: [
            "According to Abrahamic tradition, God clothed Adam and Eve.",
            "According to Abrahamic tradition, Adam and Eve were ashamed after eating the forbidden fruit.",
          ],
          links: [{ cause: 1, effect: 0 }],
        },
      },
      {
        raw: "Their disobedience cost them their innocence.",
        branch: "religion",
        domain: "theology",
        frame: ABRAHAMIC,
        expectedSplit: {
          claims: ["According to Abrahamic tradition, Adam and Eve's disobedience cost them their innocence."],
          links: [],
        },
      },
      {
        raw: "God gave humans free will.",
        branch: "religion",
        domain: "theology",
        frame: ABRAHAMIC,
        expectedSplit: { claims: ["According to Abrahamic tradition, God gave humans free will."], links: [] },
      },
      {
        raw: "Love only counts if freely chosen.",
        branch: "religion",
        domain: "theology",
        frame: ABRAHAMIC,
        expectedSplit: {
          claims: ["According to Abrahamic tradition, love only counts if freely chosen."],
          links: [],
        },
      },
      {
        raw: "Love is God's nature.",
        branch: "religion",
        domain: "theology",
        frame: ABRAHAMIC,
        expectedSplit: { claims: ["According to Abrahamic tradition, love is God's nature."], links: [] },
      },
      {
        raw: "God is the uncaused first cause.",
        branch: "religion",
        domain: "theology",
        frame: ABRAHAMIC,
        expectedSplit: {
          claims: ["According to Abrahamic tradition, God is the uncaused first cause."],
          links: [],
        },
      },
    ],
  },
  {
    name: "5. People wear clothes (status, unfinished)",
    ulticauseKind: null,
    items: [
      { raw: "People wear clothes.", domain: "society" },
      { raw: "Clothes signal identity.", branch: "society", domain: "society" },
      { raw: "Large groups need quick visual cues.", branch: "society", domain: "psychology" },
      { raw: "Treatment depends on who someone is.", branch: "society", domain: "society",
        expectedSplit: { claims: ["How people are treated depends on who they are."], links: [] } },
      { raw: "People differ in wants and abilities.", branch: "biology", domain: "biology" },
      { raw: "Each child gets a shuffled mix of genes.", branch: "biology", domain: "biology" },
      { raw: "Shuffled offspring are harder targets for germs.", branch: "evolution", domain: "biology" },
      { raw: "Germs evolve to exploit the most common host.", branch: "evolution", domain: "biology" },
      { raw: "Germs that infect common hosts leave the most copies.", branch: "evolution", domain: "biology" },
    ],
  },
];
