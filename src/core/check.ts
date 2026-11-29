import type { InForce } from "./amendments.ts";
import { deadlineDate, findDates, parseIso } from "./dates.ts";
import { findPeriods, statesAmount } from "./numbers.ts";
import { clauseKey, locateQuote, normalize, plain } from "./quotes.ts";
import type { Clause, Decision, Finding, Source } from "./types.ts";

export type Span = { start: number; end: number };

export type Rejected = { status: "rejected"; finding: Finding; reason: string };

export type Shown = {
  status: "shown";
  finding: Finding;
  label: "TRIPPED" | "UNSURE";
  /** Why the label is UNSURE, or what code withheld. Shown in the UI. */
  notes: string[];
  at: Span;
  relatedAt?: Span;
  deadline?: { date: string; passed: boolean };
  amount?: { breaks: boolean };
};

export type Checked = Rejected | Shown;

export type CheckContext = {
  /** Every clause of every document, in force or not, to tell a superseded clause from a wrong one. */
  all: Map<string, Clause>;
  inForce: InForce;
  decision: Decision;
};

export const QUOTE_MIN = 20;
export const QUOTE_MAX = 400;

function locate(source: Source, ctx: CheckContext): Span | string {
  const length = plain(normalize(source.quote)).length;
  if (length < QUOTE_MIN) return "quote too short";
  if (length > QUOTE_MAX) return "quote too long";
  const key = clauseKey(source.docId, source.section);
  const clause = ctx.inForce.clauses.get(key);
  if (!clause) return ctx.all.has(key) ? "clause not in force on the as-of date" : "section not found";
  const found = locateQuote(clause.text, source.quote);
  if (found.ok) return { start: found.start, end: found.end };
  return found.reason === "ambiguous" ? "quote occurs more than once" : "quote not found";
}

function checkDeadline(finding: Finding, ctx: CheckContext, notes: string[]): Shown["deadline"] {
  const deadline = finding.deadline;
  if (!deadline) return undefined;
  const source = deadline.anchorSource;
  const written =
    source === "decision"
      ? deadline.anchor === ctx.decision.asOf || findDates(ctx.decision.text).has(deadline.anchor)
      : findDates(ctx.inForce.clauses.get(clauseKey(source.docId, source.section))?.text ?? "").has(deadline.anchor);
  if (!parseIso(deadline.anchor) || !written) {
    notes.push("Deadline withheld: the start date is not written in its source.");
    return undefined;
  }
  if (deadline.unit === "business_days") {
    notes.push("Deadline withheld: business days are not calculated.");
    return undefined;
  }
  if (deadline.amount !== 0 && !findPeriods(finding.quote).some((p) => p.amount === deadline.amount && p.unit === deadline.unit)) {
    notes.push("Deadline withheld: the period is not written in the clause quote.");
    return undefined;
  }
  const date = deadlineDate(deadline);
  if (!date) {
    notes.push("Deadline withheld: the date could not be calculated.");
    return undefined;
  }
  return { date, passed: date < ctx.decision.asOf };
}

function checkAmount(finding: Finding, ctx: CheckContext, notes: string[]): Shown["amount"] {
  const amount = finding.amount;
  if (!amount) return undefined;
  if (!Number.isFinite(amount.limit) || !Number.isFinite(amount.value)) {
    notes.push("Amount withheld: not a number.");
    return undefined;
  }
  if (!statesAmount(finding.quote, amount.limit, amount.currency)) {
    notes.push("Amount withheld: the limit and its currency are not both written in the clause quote.");
    return undefined;
  }
  if (!statesAmount(ctx.decision.text, amount.value, amount.currency)) {
    notes.push("Amount withheld: the amount and its currency are not both written in the decision.");
    return undefined;
  }
  return { breaks: amount.limitKind === "max" ? amount.value > amount.limit : amount.value < amount.limit };
}

/** Plain-code checks on one AI finding. Never repairs a quote; anything unproven becomes UNSURE. */
export function checkFinding(finding: Finding, ctx: CheckContext): Checked {
  const at = locate(finding, ctx);
  if (typeof at === "string") return { status: "rejected", finding, reason: at };
  let relatedAt: Span | undefined;
  if (finding.related) {
    const found = locate(finding.related, ctx);
    if (typeof found === "string") return { status: "rejected", finding, reason: `related ${found}` };
    relatedAt = found;
  }
  const anchor = finding.deadline?.anchorSource;
  if (anchor && anchor !== "decision") {
    const found = locate(anchor, ctx);
    if (typeof found === "string") return { status: "rejected", finding, reason: `deadline source ${found}` };
  }

  const notes: string[] = [];
  let label: Shown["label"] = finding.verdict === "possible_conflict" ? "TRIPPED" : "UNSURE";
  const anchorDoc = anchor && anchor !== "decision" ? anchor.docId : undefined;
  for (const docId of new Set([finding.docId, finding.related?.docId, anchorDoc].filter((d) => d !== undefined))) {
    const why = ctx.inForce.tainted.get(docId);
    if (why) {
      notes.push(why);
      label = "UNSURE";
    }
  }
  const deadline = checkDeadline(finding, ctx, notes);
  if (finding.deadline && !deadline) label = "UNSURE";
  const amount = checkAmount(finding, ctx, notes);
  if (finding.amount && !amount) label = "UNSURE";
  if (amount && !amount.breaks && finding.verdict === "possible_conflict") {
    notes.push("The arithmetic does not show the limit being broken, so this is not confirmed.");
    label = "UNSURE";
  }
  return {
    status: "shown",
    finding,
    label,
    notes,
    at,
    ...(relatedAt ? { relatedAt } : {}),
    ...(deadline ? { deadline } : {}),
    ...(amount ? { amount } : {}),
  };
}
