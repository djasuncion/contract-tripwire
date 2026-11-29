import { readdirSync } from "node:fs";
import { join } from "node:path";
import { findDates, shift } from "../../src/core/dates.ts";
import { findPeriods } from "../../src/core/numbers.ts";
import { clauseKey, locateQuote, toClauses } from "../../src/core/quotes.ts";
import type { Clause, Decision } from "../../src/core/types.ts";
import { docIdOf, extractFile } from "../../src/extract/extract.ts";
import type { DevCase } from "./dev-answers.ts";

export type SetFacts = { documents: number; clauses: Map<string, Clause>; problems: string[] };

/** Checks an answer key against the extracted documents with plain code. */
export async function checkSet(docsDir: string, decisions: Decision[], cases: DevCase[]): Promise<SetFacts> {
  const problems: string[] = [];
  const clauses = new Map<string, Clause>();
  const files = readdirSync(docsDir).filter((f) => /\.(pdf|docx)$/i.test(f));
  for (const file of files) {
    for (const c of toClauses(await extractFile(join(docsDir, file)))) clauses.set(clauseKey(c.docId, c.section), c);
  }
  const docIds = new Set(files.map(docIdOf));
  const decisionIds = new Set(decisions.map((d) => d.id));
  for (const d of decisions) {
    if (d.text.length < 10 || d.text.length > 500) problems.push(`${d.id}: decision text must be 10 to 500 characters`);
  }
  cases.forEach((c, i) => {
    const name = `case ${i + 1} (${c.decisionId} ${c.docId} ${c.section})`;
    if (!decisionIds.has(c.decisionId)) problems.push(`${name}: unknown decision`);
    if (!docIds.has(c.docId)) problems.push(`${name}: unknown document`);
    for (const alt of c.altSections ?? []) if (!clauses.has(clauseKey(alt.docId, alt.section))) problems.push(`${name}: alternative ${alt.docId} ${alt.section} not found`);
    if (c.quote.length < 20 || c.quote.length > 400) problems.push(`${name}: quote must be 20 to 400 characters`);
    const clause = clauses.get(clauseKey(c.docId, c.section));
    if (!clause) problems.push(`${name}: section not found`);
    else if (!locateQuote(clause.text, c.quote).ok) problems.push(`${name}: quote does not occur exactly once in its section`);
    if (Boolean(c.deadline) !== Boolean(c.rule)) problems.push(`${name}: a deadline needs its rule and the rule its deadline`);
    if (c.deadline && c.rule) {
      const decision = decisions.find((d) => d.id === c.decisionId);
      const source = c.rule.anchorIn === "decision" ? (decision?.text ?? "") : (clause?.text ?? "");
      if (!findDates(source).has(c.rule.anchor)) problems.push(`${name}: anchor ${c.rule.anchor} is not written in the ${c.rule.anchorIn}`);
      if (!findPeriods(c.quote).some((p) => p.amount === c.rule?.amount && p.unit === c.rule.unit)) problems.push(`${name}: the period is not written in the quote`);
      const date = shift(c.rule.anchor, c.rule.amount, c.rule.unit, c.rule.direction);
      if (date !== c.deadline) problems.push(`${name}: deadline should be ${date}, not ${c.deadline}`);
    }
  });
  return { documents: files.length, clauses, problems };
}
