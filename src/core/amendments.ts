import { findDates, parseIso } from "./dates.ts";
import { clauseKey, locateQuote, sectionId } from "./quotes.ts";
import type { Clause, Operation } from "./types.ts";

export type Amendment = { docId: string; operations: Operation[] };

export type Dropped = { docId: string; operation: Operation; reason: string };

export type InForce = {
  clauses: Map<string, Clause>;
  dropped: Dropped[];
  /** Documents whose findings can only be UNSURE, with the reason. */
  tainted: Map<string, string>;
};

type Checked = { docId: string; op: Operation };

function problem(clauses: Map<string, Clause>, docId: string, op: Operation, text: string): string | null {
  const source = clauses.get(clauseKey(docId, op.section));
  if (!source || !locateQuote(source.text, op.quote).ok) return "amendment quote not found";
  if (op.kind !== "add" && !clauses.has(clauseKey(op.targetDocId, op.targetSection))) {
    const prefix = `${clauseKey(op.targetDocId, op.targetSection)}.`;
    if (![...clauses.keys()].some((key) => key.startsWith(prefix))) return "amended section not found";
  }
  if (![...clauses.values()].some((c) => c.docId === op.targetDocId)) return "amended document not found";
  if (!parseIso(op.effectiveDate) || !findDates(text).has(op.effectiveDate)) return "effective date not found";
  return null;
}

/** Section 7 covers 7 and everything under it. */
function covers(section: string, other: string): boolean {
  return other === section || other.startsWith(`${section}.`);
}

export function clausesInForce(all: Clause[], amendments: Amendment[], asOf: string): InForce {
  const clauses = new Map(all.map((c) => [clauseKey(c.docId, c.section), c]));
  const dropped: Dropped[] = [];
  const checked: Checked[] = [];
  for (const { docId, operations } of amendments) {
    const text = all.filter((c) => c.docId === docId).map((c) => c.text).join(" ");
    for (const op of operations) {
      const reason = problem(clauses, docId, op, text);
      if (reason) dropped.push({ docId, operation: op, reason });
      else checked.push({ docId, op });
    }
  }

  const inForce = new Map(clauses);
  const active = checked.filter(({ op }) => op.effectiveDate <= asOf);
  for (const { docId } of amendments) {
    const own = checked.filter((c) => c.docId === docId);
    const started = own.some((c) => c.op.effectiveDate <= asOf);
    for (const clause of all.filter((c) => c.docId === docId)) {
      const ops = own.filter((c) => sectionId(c.op.section) === clause.section);
      const live = ops.length > 0 ? ops.some((c) => c.op.effectiveDate <= asOf) : started || own.length === 0;
      if (!live) inForce.delete(clauseKey(docId, clause.section));
    }
  }
  for (const { op } of active.filter((c) => c.op.kind !== "add")) {
    const target = sectionId(op.targetSection);
    for (const [key, clause] of clauses) {
      if (clause.docId === op.targetDocId && covers(target, clause.section)) inForce.delete(key);
    }
  }
  for (const { docId, section } of all) {
    const ops = active.filter((c) => c.docId === docId && sectionId(c.op.section) === section && c.op.kind !== "delete");
    const allReplaced = ops.length > 0 && ops.every((earlier) => isReplacedLater(earlier, active));
    const hasLiveDelete = active.some(
      (c) => c.docId === docId && sectionId(c.op.section) === section && c.op.kind === "delete",
    );
    if (allReplaced && !hasLiveDelete) inForce.delete(clauseKey(docId, section));
  }

  const tainted = new Map<string, string>();
  const known = new Set(all.map((c) => c.docId));
  for (const { docId, operation, reason } of dropped) {
    const why = `An amendment to this contract could not be verified: ${reason} (${docId}).`;
    const targets = known.has(operation.targetDocId) ? [operation.targetDocId] : [...known];
    for (const target of [...targets, docId]) tainted.set(target, why);
  }
  for (const { docId, operations } of amendments) {
    if (operations.length === 0) tainted.set(docId, `No change in this amendment could be read (${docId}).`);
  }
  for (const a of active) {
    const clash = active.find(
      (b) =>
        !(b.docId === a.docId && sectionId(b.op.section) === sectionId(a.op.section)) &&
        a.op.kind !== "add" &&
        b.op.kind !== "add" &&
        b.op.effectiveDate === a.op.effectiveDate &&
        b.op.targetDocId === a.op.targetDocId &&
        covers(sectionId(b.op.targetSection), sectionId(a.op.targetSection)),
    );
    if (clash) {
      const why = `Two changes to section ${sectionId(a.op.targetSection)} take effect on the same day.`;
      for (const doc of [a.op.targetDocId, a.docId, clash.docId]) tainted.set(doc, why);
    }
  }
  for (const { docId, op } of checked) {
    const why = tainted.get(op.targetDocId);
    if (why) tainted.set(docId, why);
  }
  return { clauses: inForce, dropped, tainted };
}

function isReplacedLater(earlier: Checked, active: Checked[]): boolean {
  return active.some(
    (later) =>
      later.op.kind !== "add" &&
      later.op.effectiveDate > earlier.op.effectiveDate &&
      later.op.targetDocId === earlier.op.targetDocId &&
      covers(sectionId(later.op.targetSection), sectionId(earlier.op.targetSection)),
  );
}
