import { describe, expect, test } from "vitest";
import { locateQuote, normalize, pageOf, plain, sectionId, SOFT, toClauses } from "../src/core/quotes.ts";
import type { Block } from "../src/core/types.ts";

const text = "The Agency shall not subcontract any Services without the Client's prior written consent.";

describe("normalize", () => {
  test("unifies Unicode form, spaces, quotes and dashes", () => {
    expect(normalize("“A”  ‘b’ —\n\tc ﬁ")).toBe("\"A\" 'b' - c fi");
  });
  test("marks line-end hyphens", () => {
    expect(normalize("sub-\ncontract")).toBe(`sub${SOFT}contract`);
    expect(plain(normalize("sub-\ncontract"))).toBe("subcontract");
  });
  test("keeps case and wording", () => {
    expect(normalize("Shall NOT")).toBe("Shall NOT");
  });
});

describe("locateQuote", () => {
  test("finds an exact quote and its position", () => {
    const at = locateQuote(text, "shall not subcontract any Services");
    expect(at.ok && text.slice(at.start, at.end)).toBe("shall not subcontract any Services");
  });
  test("accepts typographic differences only", () => {
    expect(locateQuote(text, "the Client’s  prior\nwritten consent").ok).toBe(true);
  });
  test.each([
    "shall subcontract any Services",
    "shall not subcontract the Services",
    "shall not subcontract any services",
    "shall not subcontract ... written consent",
    "",
  ])("rejects an altered quote: %s", (quote) => {
    expect(locateQuote(text, quote)).toEqual({ ok: false, reason: "not_found" });
  });
  test("rejects a quote that occurs twice", () => {
    expect(locateQuote(`${text} ${text}`, "prior written consent")).toEqual({ ok: false, reason: "ambiguous" });
  });
  test("overlapping repeats are ambiguous", () => {
    expect(locateQuote("aaa", "aa")).toEqual({ ok: false, reason: "ambiguous" });
  });
  test("a line-end hyphen may be a real one or not", () => {
    const raw = "a non-\nsolicitation and sub-\ncontracting rule";
    expect(locateQuote(raw, "non-solicitation and subcontracting").ok).toBe(true);
    expect(locateQuote(normalize(raw), "nonsolicitation and sub-contracting").ok).toBe(true);
    expect(locateQuote(normalize(raw), "non solicitation").ok).toBe(false);
  });
});

test("section ids ignore labels and a trailing dot", () => {
  expect(["7.2", "Section 7.2", "7.2.", "§ 7.2"].map(sectionId)).toEqual(["7.2", "7.2", "7.2", "7.2"]);
});

const blocks: Block[] = [
  { docId: "a", blockId: "a-1", section: "1", page: 1, text: "First paragraph of one." },
  { docId: "a", blockId: "a-2", section: "1", page: 2, text: "Second paragraph of one." },
  { docId: "a", blockId: "a-3", section: "2", page: 2, text: "Two." },
];

test("clauses join blocks of one section and no others", () => {
  const clauses = toClauses(blocks);
  expect(clauses.map((c) => [c.section, c.page])).toEqual([["1", 1], ["2", 2]]);
  expect(locateQuote(clauses[0]?.text ?? "", "of one. Second paragraph").ok).toBe(true);
  expect(locateQuote(clauses[1]?.text ?? "", "Second paragraph").ok).toBe(false);
});

test("the page is the one where the quote starts", () => {
  const clause = toClauses(blocks)[0];
  if (!clause) throw new Error("no clause");
  expect(pageOf(blocks, clause, clause.text.indexOf("First"))).toBe(1);
  expect(pageOf(blocks, clause, clause.text.indexOf("Second"))).toBe(2);
});

test("clause sections are stored as plain ids", () => {
  const labelled: Block[] = [{ docId: "a", blockId: "a-1", section: "Section 7.2.", page: null, text: "Text." }];
  expect(toClauses(labelled)[0]?.section).toBe("7.2");
});
