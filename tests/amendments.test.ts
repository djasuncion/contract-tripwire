import { describe, expect, test } from "vitest";
import { clausesInForce } from "../src/core/amendments.ts";
import type { Clause, Operation } from "../src/core/types.ts";

const clause = (docId: string, section: string, text: string): Clause => ({ docId, section, page: null, text });

const all = [
  clause("msa", "1", "Definitions apply to this agreement."),
  clause("msa", "7", "Subcontracting."),
  clause("msa", "7.1", "The Agency shall not subcontract the Services."),
  clause("msa", "7.2", "The Agency remains liable for its personnel."),
  clause("amend1", "1", "This amendment takes effect on 1 March 2026."),
  clause("amend1", "2", "Section 7.1 is replaced: The Agency may subcontract design work."),
  clause("amend2", "1", "This amendment takes effect on 1 June 2026."),
  clause("amend2", "2", "Section 7.1 is replaced: The Agency may subcontract nothing at all."),
];

const replace: Operation = {
  kind: "replace",
  targetDocId: "msa",
  targetSection: "7.1",
  effectiveDate: "2026-03-01",
  section: "2",
  quote: "Section 7.1 is replaced: The Agency may subcontract design work.",
};
const later: Operation = { ...replace, effectiveDate: "2026-06-01", quote: "The Agency may subcontract nothing at all." };

const keys = (operations: Operation[], asOf: string, more: Operation[] = []) => [
  ...clausesInForce(all, [{ docId: "amend1", operations }, { docId: "amend2", operations: more }], asOf).clauses.keys(),
];

describe("effective dates", () => {
  test("before the date, the old clause stands and the amendment is not in force", () => {
    const found = keys([replace], "2026-02-28");
    expect(found).toContain("msa#7.1");
    expect(found).not.toContain("amend1#1");
    expect(found).not.toContain("amend1#2");
  });
  test("on the date, the amendment replaces the clause and nothing else", () => {
    const found = keys([replace], "2026-03-01");
    expect(found).not.toContain("msa#7.1");
    expect(found).toEqual(expect.arrayContaining(["msa#1", "msa#7", "msa#7.2", "amend1#1", "amend1#2"]));
  });
  test("delete removes a section with everything under it, only from the date", () => {
    const op: Operation = { ...replace, kind: "delete", targetSection: "7" };
    expect(keys([op], "2026-02-28")).toEqual(expect.arrayContaining(["msa#7", "msa#7.1", "msa#7.2"]));
    const after = keys([op], "2026-03-01");
    expect(after.filter((k) => k.startsWith("msa"))).toEqual(["msa#1"]);
  });
  test("add keeps the original and adds the amendment clause from the date", () => {
    const op: Operation = { ...replace, kind: "add", targetSection: "7.3" };
    expect(keys([op], "2026-02-28")).not.toContain("amend1#2");
    expect(keys([op], "2026-03-01")).toEqual(expect.arrayContaining(["msa#7.1", "amend1#2"]));
  });
  test("a later replacement supersedes an earlier one", () => {
    expect(keys([replace], "2026-05-31", [later])).toContain("amend1#2");
    const found = keys([replace], "2026-06-01", [later]);
    expect(found).not.toContain("amend1#2");
    expect(found).toContain("amend2#2");
  });
});

describe("failed checks", () => {
  test.each([
    ["amendment quote not found", { quote: "The Agency may subcontract everything." }],
    ["amendment quote not found", { section: "9" }],
    ["amended section not found", { targetSection: "12" }],
    ["amended document not found", { kind: "add", targetDocId: "nope" }],
    ["effective date not found", { effectiveDate: "2026-03-02" }],
    ["effective date not found", { effectiveDate: "soon" }],
  ] as [string, Partial<Operation>][])("%s", (reason, change) => {
    const result = clausesInForce(all, [{ docId: "amend1", operations: [{ ...replace, ...change }] }], "2026-12-31");
    expect(result.dropped.map((d) => d.reason)).toEqual([reason]);
    expect(result.tainted.has("msa")).toBe(true);
    expect(result.tainted.has("amend1")).toBe(true);
    expect(result.clauses.has("msa#7.1")).toBe(true);
  });
  test("a good amendment to a tainted contract is tainted too", () => {
    const bad = { ...replace, quote: "The Agency may subcontract everything." };
    const result = clausesInForce(
      all,
      [
        { docId: "amend1", operations: [bad] },
        { docId: "amend2", operations: [later] },
      ],
      "2026-12-31",
    );
    expect(result.tainted.has("amend2")).toBe(true);
  });
  test("nothing is tainted when every operation checks out", () => {
    expect(clausesInForce(all, [{ docId: "amend1", operations: [replace] }], "2026-12-31").tainted.size).toBe(0);
  });
});

test("a whole section may be targeted through its subsections", () => {
  const withoutParent = all.filter((c) => !(c.docId === "msa" && c.section === "7"));
  const op: Operation = { ...replace, kind: "delete", targetSection: "7" };
  const result = clausesInForce(withoutParent, [{ docId: "amend1", operations: [op] }], "2026-12-31");
  expect(result.dropped).toEqual([]);
  expect([...result.clauses.keys()]).not.toContain("msa#7.1");
});

test("deleting 7.1 leaves 7.10 alone", () => {
  const more = [...all, clause("msa", "7.10", "The Agency keeps records.")];
  const op: Operation = { ...replace, kind: "delete" };
  const found = [...clausesInForce(more, [{ docId: "amend1", operations: [op] }], "2026-12-31").clauses.keys()];
  expect(found).toContain("msa#7.10");
  expect(found).not.toContain("msa#7.1");
});

test("an amendment section that deletes stays in force after a later replacement", () => {
  const del: Operation = { ...replace, kind: "delete", targetSection: "7.2", quote: "Section 7.1 is replaced" };
  const found = keys([replace, del], "2026-12-31", [later]);
  expect(found).toContain("amend1#2");
});

test("an amendment with no readable change is UNSURE", () => {
  const result = clausesInForce(all, [{ docId: "amend1", operations: [] }], "2026-01-01");
  expect(result.tainted.get("amend1")).toMatch(/No change/);
});

test("two changes to one section on the same day are UNSURE", () => {
  const same = { ...later, effectiveDate: "2026-03-01" };
  const twoDates = all.map((c) => (c.docId === "amend2" && c.section === "1" ? { ...c, text: `${c.text} Also 1 March 2026.` } : c));
  const result = clausesInForce(
    twoDates,
    [
      { docId: "amend1", operations: [replace] },
      { docId: "amend2", operations: [same] },
    ],
    "2026-12-31",
  );
  expect(result.dropped).toEqual([]);
  expect([...result.tainted.keys()].sort()).toEqual(["amend1", "amend2", "msa"]);
});

test("one amendment section repeating its own change is not a clash", () => {
  const result = clausesInForce(all, [{ docId: "amend1", operations: [replace, { ...replace }] }], "2026-12-31");
  expect(result.tainted.size).toBe(0);
});
