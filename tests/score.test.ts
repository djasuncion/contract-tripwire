import { describe, expect, test } from "vitest";
import { DEV_MARKS, HOLDOUT_MARKS, scoreRun, type Graded } from "../src/core/score.ts";
import type { Expected } from "../src/core/types.ts";

const kase = (decisionId: string, kind: Expected["kind"], docId: string, section: string, more: Partial<Expected> = {}): Expected => ({
  decisionId,
  kind,
  trap: kind === "lookalike" ? 8 : kind === "ambiguous" ? 9 : 1,
  docId,
  section,
  quote: "a quote long enough to count",
  why: "test",
  ...more,
});

const hit = (decisionId: string, docId: string, section: string, label: Graded["label"] = "TRIPPED", more: Partial<Graded> = {}): Graded => ({
  decisionId,
  docId,
  section,
  label,
  quoteOk: true,
  ...more,
});

const expected = [
  kase("d1", "conflict", "msa", "4.1"),
  kase("d1", "conflict", "sow", "2", { altSections: [{ docId: "msa", section: "7" }], deadline: "2026-11-01", trap: 3 }),
  kase("d2", "lookalike", "nda", "3"),
  kase("d2", "ambiguous", "msa", "9"),
];

describe("matching", () => {
  test("a TRIPPED finding at the case's place is found", () => {
    const s = scoreRun(expected, [hit("d1", "msa", "4.1")], 0, DEV_MARKS);
    expect(s.found).toBe(1);
    expect(s.cases[0]?.result).toBe("found");
  });
  test("the decision must match too", () => {
    const s = scoreRun(expected, [hit("d2", "msa", "4.1")], 0, DEV_MARKS);
    expect(s.found).toBe(0);
    expect(s.falseAlarms).toBe(1);
  });
  test("an alternative section counts, and section labels do not matter", () => {
    const s = scoreRun(expected, [hit("d1", "msa", "Section 7.", "TRIPPED", { deadline: "2026-11-01" })], 0, DEV_MARKS);
    expect(s.cases[1]?.result).toBe("found");
    expect(s.deadlines).toEqual({ expected: 1, correct: 1 });
  });
  test("a finding citing an amendment matches a case listed at the amendment", () => {
    const s = scoreRun([kase("d1", "conflict", "amend1", "2")], [hit("d1", "amend1", "2")], 0, DEV_MARKS);
    expect(s.found).toBe(1);
  });
  test("one finding matches at most one case", () => {
    const two = [kase("d1", "conflict", "msa", "4.1"), kase("d1", "conflict", "msa", "4.1", { trap: 2 })];
    expect(scoreRun(two, [hit("d1", "msa", "4.1")], 0, DEV_MARKS).found).toBe(1);
  });
  test("matching finds the assignment that covers the most cases", () => {
    const cases = [kase("d1", "conflict", "a", "1", { altSections: [{ docId: "b", section: "1" }] }), kase("d1", "conflict", "a", "1")];
    expect(scoreRun(cases, [hit("d1", "a", "1"), hit("d1", "b", "1")], 0, DEV_MARKS).found).toBe(2);
  });
  test("duplicates count once and TRIPPED wins", () => {
    const s = scoreRun(expected, [hit("d1", "msa", "4.1", "UNSURE"), hit("d1", "msa", "4.1"), hit("d1", "msa", "4.1")], 0, DEV_MARKS);
    expect(s.found).toBe(1);
    expect(s.falseAlarms).toBe(0);
    expect(s.unneededUnsure).toBe(0);
  });
  test("a second TRIPPED place of an already found case is not a false alarm", () => {
    const s = scoreRun(expected, [hit("d1", "sow", "2"), hit("d1", "msa", "7")], 0, DEV_MARKS);
    expect(s.falseAlarms).toBe(0);
  });
});

describe("rows of the score table", () => {
  test("found and missed; a conflict marked only UNSURE is a miss", () => {
    const s = scoreRun(expected, [hit("d1", "msa", "4.1", "UNSURE")], 0, DEV_MARKS);
    expect(s).toMatchObject({ found: 0, missed: 2, missedAsUnsure: 1 });
    expect(s.cases.map((c) => c.result)).toEqual(["unsure", "missed", "no flag", "no flag"]);
  });
  test("false alarms include lookalikes and anything off the list, not ambiguous cases", () => {
    const s = scoreRun(expected, [hit("d2", "nda", "3"), hit("d3", "x", "1"), hit("d2", "msa", "9")], 0, DEV_MARKS);
    expect(s.falseAlarms).toBe(2);
    expect(s.lookalikesFlagged).toBe(1);
    expect(s.ambiguous).toEqual({ tripped: 1, unsure: 0, none: 0 });
    expect(s.falseAlarmFindings).toEqual([
      { decisionId: "d2", key: "nda#3" },
      { decisionId: "d3", key: "x#1" },
    ]);
  });
  test("unneeded unsure is UNSURE on a lookalike or off the list", () => {
    const s = scoreRun(expected, [hit("d2", "nda", "3", "UNSURE"), hit("d3", "x", "1", "UNSURE"), hit("d2", "msa", "9", "UNSURE")], 0, DEV_MARKS);
    expect(s.unneededUnsure).toBe(2);
    expect(s.ambiguous.unsure).toBe(1);
    expect(s.cases[2]?.result).toBe("unsure");
  });
  test("quotes must all be located", () => {
    const s = scoreRun(expected, [hit("d1", "msa", "4.1", "TRIPPED", { quoteOk: false })], 0, DEV_MARKS);
    expect(s.quotes).toEqual({ shown: 1, located: 0 });
    expect(s.checks.find((c) => c.name === "Quotes")?.pass).toBe(false);
  });
  test.each([
    [undefined, false],
    ["2026-11-02", false],
    ["2026-11-01", true],
  ])("deadline shown %s is right: %s", (deadline, ok) => {
    const s = scoreRun(expected, [hit("d1", "sow", "2", "TRIPPED", deadline ? { deadline } : {})], 0, DEV_MARKS);
    expect(s.deadlines.correct === 1).toBe(ok);
  });
  test("two different dates on one place are wrong", () => {
    const findings = [hit("d1", "sow", "2", "TRIPPED", { deadline: "2026-11-01" }), hit("d1", "sow", "2", "TRIPPED", { deadline: "2026-12-01" })];
    expect(scoreRun(expected, findings, 0, DEV_MARKS).deadlines.correct).toBe(0);
  });
  test("an UNSURE duplicate's date does not count once a TRIPPED one exists", () => {
    const findings = [hit("d1", "sow", "2", "UNSURE", { deadline: "2026-12-01" }), hit("d1", "sow", "2", "TRIPPED", { deadline: "2026-11-01" })];
    expect(scoreRun(expected, findings, 0, DEV_MARKS).deadlines.correct).toBe(1);
  });
  test("rejected findings are counted and results are given by trap type", () => {
    const s = scoreRun(expected, [hit("d1", "msa", "4.1")], 3, DEV_MARKS);
    expect(s.rejected).toBe(3);
    expect(s.byTrap).toEqual([
      { trap: 1, cases: 1, found: 1, missed: 0, lookalikesFlagged: 0 },
      { trap: 3, cases: 1, found: 0, missed: 1, lookalikesFlagged: 0 },
      { trap: 8, cases: 1, found: 0, missed: 0, lookalikesFlagged: 0 },
      { trap: 9, cases: 1, found: 0, missed: 0, lookalikesFlagged: 0 },
    ]);
  });
});

describe("pass marks", () => {
  const conflicts = (n: number) => Array.from({ length: n }, (_, i) => kase("d", "conflict", "c", String(i + 1)));
  const lookalikes = (n: number) => Array.from({ length: n }, (_, i) => kase("d", "lookalike", "l", String(i + 1)));
  const trips = (doc: string, n: number, label: Graded["label"] = "TRIPPED") =>
    Array.from({ length: n }, (_, i) => hit("d", doc, String(i + 1), label));

  test("dev needs 85% found, rounded up", () => {
    expect(scoreRun(conflicts(14), trips("c", 12), 0, DEV_MARKS).pass).toBe(true);
    expect(scoreRun(conflicts(14), trips("c", 11), 0, DEV_MARKS).pass).toBe(false);
  });
  test("holdout needs 21 found", () => {
    expect(scoreRun(conflicts(24), trips("c", 21), 0, HOLDOUT_MARKS).pass).toBe(true);
    expect(scoreRun(conflicts(24), trips("c", 20), 0, HOLDOUT_MARKS).pass).toBe(false);
  });
  test.each([
    ["false alarms", DEV_MARKS, trips("x", 2), trips("x", 3)],
    ["false alarms", HOLDOUT_MARKS, trips("x", 3), trips("x", 4)],
    ["lookalikes", DEV_MARKS, trips("l", 1), trips("l", 2)],
    ["unneeded unsure", DEV_MARKS, trips("x", 4, "UNSURE"), trips("x", 5, "UNSURE")],
    ["unneeded unsure", HOLDOUT_MARKS, trips("x", 6, "UNSURE"), trips("x", 7, "UNSURE")],
  ])("%s: the mark passes and one more fails", (_name, marks, ok, tooMany) => {
    const cases = [...conflicts(1), ...lookalikes(8)];
    const all = [hit("d", "c", "1")];
    expect(scoreRun(cases, [...all, ...ok], 0, { ...marks, minFound: { count: 1 } }).pass).toBe(true);
    expect(scoreRun(cases, [...all, ...tooMany], 0, { ...marks, minFound: { count: 1 } }).pass).toBe(false);
  });
  test("calling everything unsure cannot pass", () => {
    expect(scoreRun([...conflicts(14), ...lookalikes(5)], [...trips("c", 14, "UNSURE"), ...trips("l", 5, "UNSURE")], 0, DEV_MARKS).pass).toBe(false);
  });
});
