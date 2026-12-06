// Shapes returned by the API, as the browser sees them.

export type StatementView = {
  id: string;
  text: string;
  domain: string | null;
  frame: string | null;
  isUlticause: boolean;
  ulticauseKind: string | null;
  status: string;
  mergedInto: string | null;
  origin: string;
};

export type Candidate = {
  index: number;
  text: string;
  branch: string;
  domain: string | null;
  frame: string | null;
  status: "established" | "leading_hypothesis" | "contested" | null;
  inGraph: boolean;
  pickCount: number;
  source: "graph" | "ai";
  claims?: string[];
  stepsToRoot: number | null;
  rootKind: string | null;
};

export type ChainSummary = {
  sessionId: string;
  userId: string;
  endReason: "ulticause" | "loop" | "quit" | null;
  ended: boolean;
  start: StatementView;
  path: (StatementView & { branch: string | null })[];
  ulticause: StatementView | null;
  depth: number;
  branchesNotTaken: { step: number; statementText: string; text: string; branch: string; pickCount: number }[];
  branchesTaken: string[];
};

export type AiStatus = {
  source: "player" | "owner" | "mock" | "off";
  freeTurnsLeft: number | null;
  freeTurnsPerDay: number;
};

export type CandidatesResponse =
  | {
      noDeeper: false;
      turnId: string | null;
      step: number;
      statement: StatementView;
      candidates: Candidate[];
      modelSaysNoDeeper?: boolean;
      aiUnavailable: boolean;
      ai: AiStatus;
    }
  | { noDeeper: true; ulticauseKind: string; statement: StatementView; summary: ChainSummary };

export type PickResponse =
  | { ended: false; edgeId: string; nextStatement: StatementView; closesCycle: boolean }
  | { ended: true; endReason: "loop"; edgeId: string; nextStatement: StatementView; closesCycle: boolean; summary: ChainSummary };

export type LinkedStatement = StatementView & {
  edgeId: string;
  branch: string | null;
  pickCount: number;
  proposalCount: number;
  flagCount: number;
  closesCycle: boolean;
};
