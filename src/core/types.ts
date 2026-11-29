export type Block = { docId: string; blockId: string; section: string; page: number | null; text: string };

/** `text` is normalized, so quote positions point straight into it. */
export type Clause = { docId: string; section: string; page: number | null; text: string };

export type Source = { docId: string; section: string; quote: string };

export type Unit = "days" | "months" | "business_days";

export type Deadline = {
  anchor: string;
  anchorSource: Source | "decision";
  amount: number;
  unit: Unit;
  direction: "before" | "after";
};

export type Amount = { limit: number; limitKind: "max" | "min"; currency: string; value: number };

export type Finding = Source & {
  verdict: "possible_conflict" | "not_sure";
  reason: string;
  related?: Source;
  deadline?: Deadline;
  amount?: Amount;
};

export type Operation = {
  kind: "replace" | "delete" | "add";
  targetDocId: string;
  targetSection: string;
  effectiveDate: string;
  section: string;
  quote: string;
};

export type Decision = { id: string; text: string; asOf: string };

export type Expected = {
  decisionId: string;
  kind: "conflict" | "lookalike" | "ambiguous";
  trap: number;
  docId: string;
  section: string;
  quote: string;
  altSections?: { docId: string; section: string }[];
  deadline?: string;
  why: string;
};
