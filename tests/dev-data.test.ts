import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { checkSet } from "../scripts/data/check-set.ts";
import { devCases, devDecisions, devExpected } from "../scripts/data/dev-answers.ts";
import { devDocs } from "../scripts/data/dev-docs.ts";
import { sectionText } from "../scripts/docgen/model.ts";
import { normalize } from "../src/core/quotes.ts";

const root = join(import.meta.dirname, "..", "data", "dev");
const facts = await checkSet(join(root, "docs"), devDecisions, devCases);

describe("dev set", () => {
  test("every expected answer checks out against the extracted files", () => {
    expect(facts.problems).toEqual([]);
  });
  test("the committed JSON matches the source", () => {
    expect(JSON.parse(readFileSync(join(root, "decisions.json"), "utf8"))).toEqual(devDecisions);
    expect(JSON.parse(readFileSync(join(root, "expected.json"), "utf8"))).toEqual(devExpected);
  });
  test("the committed files extract to their source text", () => {
    for (const doc of devDocs) {
      for (const section of doc.sections) {
        expect(facts.clauses.get(`${doc.docId}#${section.number}`)?.text, `${doc.docId} ${section.number}`).toBe(normalize(sectionText(section)));
      }
    }
  });
  test("sizes and counts meet the spec", () => {
    expect(facts.documents).toBe(12);
    const amendments = devDocs.filter((d) => d.docId.startsWith("amend-"));
    expect(amendments).toHaveLength(3);
    expect(devDocs.filter((d) => d.format === "pdf").length).toBeGreaterThan(0);
    expect(devDocs.filter((d) => d.format === "docx").length).toBeGreaterThan(0);
    for (const doc of devDocs) {
      const words = [doc.title, ...doc.preamble, ...doc.sections.map(sectionText)].join(" ").split(/\s+/).length;
      expect(words, doc.docId).toBeLessThanOrEqual(1500);
    }
    expect(devDecisions).toHaveLength(8);
    const count = (kind: string) => devExpected.filter((c) => c.kind === kind).length;
    expect(count("conflict")).toBeGreaterThanOrEqual(14);
    expect(count("lookalike")).toBeGreaterThanOrEqual(5);
    expect(count("ambiguous")).toBeGreaterThanOrEqual(2);
  });
  test("all nine trap types appear", () => {
    expect([...new Set(devExpected.map((c) => c.trap))].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});
