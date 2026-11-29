import { clauseKey } from "./quotes.ts";
import type { Expected } from "./types.ts";

/** One finding after code checks, as the score sees it. */
export type Graded = {
  decisionId: string;
  docId: string;
  section: string;
  label: "TRIPPED" | "UNSURE";
  deadline?: string;
  /** False when a shown quote could not be located again in its file. */
  quoteOk: boolean;
};

export type Marks = {
  minFound: { count: number } | { share: number };
  maxFalseAlarms: number;
  maxLookalikesFlagged: number;
  maxUnneededUnsure: number;
  /** What the answer key must hold. Without it a run could pass on an empty or thin key. */
  answerKey: { exact: boolean; conflicts: number; lookalikes: number; ambiguous: number };
};

export const DEV_MARKS: Marks = {
  minFound: { share: 0.85 },
  maxFalseAlarms: 2,
  maxLookalikesFlagged: 1,
  maxUnneededUnsure: 4,
  answerKey: { exact: false, conflicts: 14, lookalikes: 5, ambiguous: 2 },
};

export const HOLDOUT_MARKS: Marks = {
  minFound: { count: 21 },
  maxFalseAlarms: 3,
  maxLookalikesFlagged: 1,
  maxUnneededUnsure: 6,
  answerKey: { exact: true, conflicts: 24, lookalikes: 8, ambiguous: 4 },
};

/** Stands for a TRIPPED finding that shows no date: a missing date is wrong. */
export const NO_DATE = "no date";

type Group = {
  decisionId: string;
  key: string;
  label: Graded["label"];
  deadlines: Set<string>;
};

export type CaseResult = {
  index: number;
  case: Expected;
  result: "found" | "unsure" | "missed" | "flagged" | "no flag";
  deadline?: { expected: string; shown: string[]; ok: boolean };
};

export type TrapRow = {
  trap: number;
  cases: number;
  found: number;
  missed: number;
  missedAsUnsure: number;
  lookalikesFlagged: number;
  ambiguousFlagged: number;
  deadlines: { expected: number; correct: number };
};

export type Score = {
  conflicts: number;
  found: number;
  missed: number;
  missedAsUnsure: number;
  falseAlarms: number;
  lookalikes: number;
  lookalikesFlagged: number;
  unneededUnsure: number;
  ambiguous: { tripped: number; unsure: number; none: number };
  quotes: { shown: number; located: number };
  deadlines: { expected: number; correct: number };
  rejected: number;
  cases: CaseResult[];
  falseAlarmFindings: { decisionId: string; key: string }[];
  unneededUnsureFindings: { decisionId: string; key: string }[];
  byTrap: TrapRow[];
  checks: { name: string; value: string; mark: string; pass: boolean }[];
  pass: boolean;
};

function places(c: Expected): string[] {
  return [clauseKey(c.docId, c.section), ...(c.altSections ?? []).map((s) => clauseKey(s.docId, s.section))];
}

function groupFindings(findings: Graded[]): Group[] {
  const groups = new Map<string, Group>();
  for (const f of findings) {
    const key = clauseKey(f.docId, f.section);
    const id = `${f.decisionId}|${key}`;
    const group = groups.get(id) ?? { decisionId: f.decisionId, key, label: "UNSURE", deadlines: new Set() };
    if (f.label === "TRIPPED" && group.label === "UNSURE") {
      group.label = "TRIPPED";
      group.deadlines.clear();
    }
    if (f.label === group.label && group.label === "TRIPPED") group.deadlines.add(f.deadline ?? NO_DATE);
    groups.set(id, group);
  }
  return [...groups.values()];
}

type Indexed = { index: number; c: Expected };

const fitsCase = (g: Group, c: Expected) => g.decisionId === c.decisionId && places(c).includes(g.key);

/**
 * Dates a found case shows: those of its own group plus those of any TRIPPED group at its places
 * that matched no case. A group matched to another case belongs to that case only.
 */
function datesFor(c: Expected, own: Group, free: Group[]): string[] {
  return [...new Set([own, ...free.filter((g) => fitsCase(g, c))].flatMap((g) => [...g.deadlines]))].sort();
}

function deadlineOk(c: Expected, dates: string[]): boolean {
  return dates.length === 1 && dates[0] === c.deadline;
}

/** Cases and groups linked through shared places, so each part can be matched on its own. */
function components(groups: Group[], cases: Indexed[]): { groups: Group[]; cases: Indexed[] }[] {
  const parts: { groups: Group[]; cases: Indexed[] }[] = [];
  const seenCase = new Set<number>();
  for (const start of cases) {
    if (seenCase.has(start.index)) continue;
    const part = { groups: [] as Group[], cases: [] as Indexed[] };
    const queue = [start];
    seenCase.add(start.index);
    while (queue.length > 0) {
      const current = queue.pop();
      if (!current) break;
      part.cases.push(current);
      for (const g of groups.filter((x) => fitsCase(x, current.c) && !part.groups.includes(x))) {
        part.groups.push(g);
        for (const other of cases.filter((o) => !seenCase.has(o.index) && fitsCase(g, o.c))) {
          seenCase.add(other.index);
          queue.push(other);
        }
      }
    }
    parts.push(part);
  }
  return parts;
}

const MAX_EXHAUSTIVE = 9;

/**
 * Each group matches at most one case. Among the assignments that find the most cases, the one
 * with the most correct deadlines wins; ties go to the first in a fixed order of cases and
 * places, so the result never depends on the order of the findings.
 */
function match(groups: Group[], cases: Indexed[]): Map<number, Group> {
  const sortedGroups = [...groups].sort((a, b) => `${a.decisionId}|${a.key}`.localeCompare(`${b.decisionId}|${b.key}`));
  const owner = new Map<number, Group>();
  for (const part of components(sortedGroups, cases)) {
    const partCases = [...part.cases].sort((a, b) => a.index - b.index);
    const partGroups = sortedGroups.filter((g) => part.groups.includes(g));
    if (partCases.length > MAX_EXHAUSTIVE) {
      // Too many to try every assignment: a maximum matching by augmenting paths, in the fixed order.
      const tryGroup = (g: Group, seen: Set<number>): boolean => {
        for (const { index, c } of partCases) {
          if (!fitsCase(g, c) || seen.has(index)) continue;
          seen.add(index);
          const current = owner.get(index);
          if (!current || tryGroup(current, seen)) {
            owner.set(index, g);
            return true;
          }
        }
        return false;
      };
      for (const g of partGroups) tryGroup(g, new Set());
      continue;
    }
    let best: { found: number; dates: number; pick: (Group | null)[] } = { found: -1, dates: -1, pick: [] };
    const pick: (Group | null)[] = [];
    const walk = (i: number) => {
      if (i === partCases.length) {
        const used = pick.filter((g): g is Group => g !== null);
        const free = partGroups.filter((g) => !used.includes(g));
        const found = used.length;
        const dates = partCases.filter(({ c }, n) => {
          const own = pick[n];
          return own && c.deadline && deadlineOk(c, datesFor(c, own, free));
        }).length;
        if (found > best.found || (found === best.found && dates > best.dates)) best = { found, dates, pick: [...pick] };
        return;
      }
      const c = partCases[i]?.c;
      for (const g of partGroups) {
        if (!c || !fitsCase(g, c) || pick.includes(g)) continue;
        pick.push(g);
        walk(i + 1);
        pick.pop();
      }
      pick.push(null);
      walk(i + 1);
      pick.pop();
    };
    walk(0);
    best.pick.forEach((g, n) => {
      const kase = partCases[n];
      if (g && kase) owner.set(kase.index, g);
    });
  }
  return owner;
}

function minFoundCount(marks: Marks, conflicts: number): number {
  return "count" in marks.minFound ? marks.minFound.count : Math.ceil(marks.minFound.share * conflicts);
}

export function scoreRun(expected: Expected[], findings: Graded[], rejected: number, marks: Marks): Score {
  const groups = groupFindings(findings);
  const indexed = expected.map((c, index) => ({ index, c }));
  const conflictCases = indexed.filter(({ c }) => c.kind === "conflict");
  const tripped = groups.filter((g) => g.label === "TRIPPED");
  const foundBy = match(tripped, conflictCases);
  const matched = new Set(foundBy.values());
  const free = tripped.filter((g) => !matched.has(g));
  const ambiguousCases = indexed.filter(({ c }) => c.kind === "ambiguous");

  const fits = fitsCase;
  const at = (g: Group, kinds: Expected["kind"][]) =>
    expected.some((c) => kinds.includes(c.kind) && c.decisionId === g.decisionId && places(c).includes(g.key));
  const touching = (c: Expected, label: Group["label"]) =>
    groups.some((g) => g.label === label && g.decisionId === c.decisionId && places(c).includes(g.key));

  const cases: CaseResult[] = indexed.map(({ index, c }) => {
    if (c.kind === "conflict") {
      const group = foundBy.get(index);
      if (group) {
        const shown = datesFor(c, group, free);
        const deadline = c.deadline ? { expected: c.deadline, shown, ok: deadlineOk(c, shown) } : undefined;
        return { index, case: c, result: "found", ...(deadline ? { deadline } : {}) };
      }
      return { index, case: c, result: touching(c, "UNSURE") ? "unsure" : "missed" };
    }
    if (touching(c, "TRIPPED")) return { index, case: c, result: "flagged" };
    return { index, case: c, result: touching(c, "UNSURE") ? "unsure" : "no flag" };
  });

  const falseAlarmGroups = tripped.filter((g) => !at(g, ["conflict", "ambiguous"]));
  const unneededGroups = groups.filter((g) => g.label === "UNSURE" && !at(g, ["conflict", "ambiguous"]));
  const lookalikeCases = cases.filter((r) => r.case.kind === "lookalike");
  const isFlaggedLookalike = (r: CaseResult) =>
    r.case.kind === "lookalike" && r.result === "flagged" && falseAlarmGroups.some((g) => fits(g, r.case));
  const lookalikesFlagged = lookalikeCases.filter(isFlaggedLookalike).length;
  const found = cases.filter((r) => r.result === "found").length;
  const withDeadline = cases.filter((r) => r.deadline);
  const deadlines = { expected: withDeadline.length, correct: withDeadline.filter((r) => r.deadline?.ok).length };
  const quotes = { shown: findings.length, located: findings.filter((f) => f.quoteOk).length };
  const ambiguous = {
    tripped: ambiguousCases.filter(({ index }) => cases[index]?.result === "flagged").length,
    unsure: ambiguousCases.filter(({ index }) => cases[index]?.result === "unsure").length,
    none: ambiguousCases.filter(({ index }) => cases[index]?.result === "no flag").length,
  };

  const traps = [...new Set(expected.map((c) => c.trap))].sort((a, b) => a - b);
  const byTrap = traps.map((trap) => {
    const rows = cases.filter((r) => r.case.trap === trap);
    return {
      trap,
      cases: rows.length,
      found: rows.filter((r) => r.result === "found").length,
      missed: rows.filter((r) => r.case.kind === "conflict" && r.result !== "found").length,
      missedAsUnsure: rows.filter((r) => r.case.kind === "conflict" && r.result === "unsure").length,
      lookalikesFlagged: rows.filter(isFlaggedLookalike).length,
      ambiguousFlagged: rows.filter((r) => r.case.kind === "ambiguous" && r.result === "flagged").length,
      deadlines: { expected: rows.filter((r) => r.deadline).length, correct: rows.filter((r) => r.deadline?.ok).length },
    };
  });

  const need = minFoundCount(marks, conflictCases.length);
  const key = marks.answerKey;
  const counts = { conflicts: conflictCases.length, lookalikes: lookalikeCases.length, ambiguous: ambiguousCases.length };
  const keyOk = (["conflicts", "lookalikes", "ambiguous"] as const).every((k) =>
    key.exact ? counts[k] === key[k] : counts[k] >= key[k],
  );
  const checks = [
    {
      name: "Answer key",
      value: `${counts.conflicts} conflicts, ${counts.lookalikes} lookalikes, ${counts.ambiguous} ambiguous`,
      mark: `${key.exact ? "exactly" : "at least"} ${key.conflicts}, ${key.lookalikes}, ${key.ambiguous}`,
      pass: keyOk && counts.conflicts > 0,
    },
    { name: "Found", value: `${found} of ${conflictCases.length}`, mark: `at least ${need}`, pass: found >= need },
    { name: "False alarms", value: String(falseAlarmGroups.length), mark: `at most ${marks.maxFalseAlarms}`, pass: falseAlarmGroups.length <= marks.maxFalseAlarms },
    {
      name: "Lookalikes flagged",
      value: `${lookalikesFlagged} of ${lookalikeCases.length}`,
      mark: `at most ${marks.maxLookalikesFlagged}`,
      pass: lookalikesFlagged <= marks.maxLookalikesFlagged,
    },
    { name: "Quotes", value: `${quotes.located} of ${quotes.shown}`, mark: "100%", pass: quotes.located === quotes.shown },
    { name: "Deadlines", value: `${deadlines.correct} of ${deadlines.expected}`, mark: "100%", pass: deadlines.correct === deadlines.expected },
    { name: "Unneeded unsure", value: String(unneededGroups.length), mark: `at most ${marks.maxUnneededUnsure}`, pass: unneededGroups.length <= marks.maxUnneededUnsure },
  ];

  return {
    conflicts: conflictCases.length,
    found,
    missed: conflictCases.length - found,
    missedAsUnsure: cases.filter((r) => r.result === "unsure" && r.case.kind === "conflict").length,
    falseAlarms: falseAlarmGroups.length,
    lookalikes: lookalikeCases.length,
    lookalikesFlagged,
    unneededUnsure: unneededGroups.length,
    ambiguous,
    quotes,
    deadlines,
    rejected,
    cases,
    falseAlarmFindings: falseAlarmGroups.map(({ decisionId, key }) => ({ decisionId, key })),
    unneededUnsureFindings: unneededGroups.map(({ decisionId, key }) => ({ decisionId, key })),
    byTrap,
    checks,
    pass: checks.every((c) => c.pass),
  };
}
