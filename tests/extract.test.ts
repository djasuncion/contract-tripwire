import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { locateQuote, normalize, toClauses } from "../src/core/quotes.ts";
import { extractFile } from "../src/extract/extract.ts";
import { ExtractError, follows, toBlocks } from "../src/extract/sections.ts";
import { sectionText, type DocSource } from "../scripts/docgen/model.ts";
import { writeDoc } from "../scripts/docgen/write.ts";
import { scratch } from "./scratch.ts";

const dir = mkdtempSync(join(scratch(), "extract-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const long = Array.from({ length: 90 }, (_, i) => `Sentence ${i + 1} of the long clause keeps going for a while.`).join(" ");

const source = (format: DocSource["format"]): DocSource => ({
  docId: `sample-${format}`,
  format,
  title: "Master Services Agreement",
  header: "Demo data. Invented companies.",
  preamble: ["Between Harrow Digital Ltd (the Agency) and Wexley Foods Inc (the Client)."],
  sections: [
    { number: "1", heading: "Definitions", paragraphs: [] },
    { number: "1.1", paragraphs: ["“Services” means the work described in each statement of work — nothing more."] },
    { number: "2", heading: "Term", paragraphs: ["This Agreement starts on 1 March 2026 and runs for 24 months, then renews for", "successive 12 month terms unless either party gives notice."] },
    { number: "2.1", paragraphs: [`The renewal notice must be given at least 60 days before the end of the term. ${long}`] },
    { number: "2.2", paragraphs: ["The Agency shall not subcontract any Services without the prior written consent of the Client."] },
    { number: "3", heading: "Fees", paragraphs: ["Fees shall not exceed US$25,000 per statement of work."] },
    { number: "4", paragraphs: ["30 days is a period; this clause has no heading and starts with its number."] },
  ],
});

describe.each(["pdf", "docx"] as const)("%s", (format) => {
  test("text and sections match the source", async () => {
    const doc = source(format);
    const path = join(dir, `${doc.docId}.${format}`);
    writeFileSync(path, await writeDoc(doc));
    const blocks = await extractFile(path);
    const clauses = toClauses(blocks);
    expect(clauses.map((c) => c.section)).toEqual(["0", "1", "1.1", "2", "2.1", "2.2", "3", "4"]);
    for (const section of doc.sections) {
      const clause = clauses.find((c) => c.section === section.number);
      expect(clause?.text).toBe(normalize(sectionText(section)));
    }
    expect(clauses[0]?.text).toBe(normalize(`${doc.title}\n${doc.preamble.join("\n")}`));
    expect(clauses.some((c) => c.text.includes("Page 1") || c.text.includes("Demo data."))).toBe(false);
    if (format === "pdf") {
      expect(new Set(blocks.map((b) => b.page))).toEqual(new Set([1, 2]));
    } else expect(blocks.every((b) => b.page === null)).toBe(true);
    expect(locateQuote(clauses.find((c) => c.section === "2.2")?.text ?? "", "shall not subcontract any Services").ok).toBe(true);
  });
});

test("only PDF and DOCX are read", async () => {
  const path = join(dir, "notes.txt");
  writeFileSync(path, "1 Hello");
  await expect(extractFile(path)).rejects.toThrow(ExtractError);
});

describe("sections", () => {
  test.each([
    [null, "1", true],
    [null, "1.1", true],
    [null, "7", false],
    ["1", "2", true],
    ["1", "1.1", true],
    ["1.1", "1.2", true],
    ["1.2", "2", true],
    ["1.2", "2.1", true],
    ["1.2.3", "1.3", true],
    ["5", "7", true],
    ["5", "30", false],
    ["2", "2", false],
    ["2.1", "2.1", false],
    ["2.1", "1", false],
    ["2", "2.5", false],
    ["2", "3.4", false],
  ] as const)("%s then %s: %s", (previous, next, ok) => {
    expect(follows(previous, next)).toBe(ok);
  });
  test("a wrapped line that starts with a number stays in its clause", () => {
    const blocks = toBlocks("d", [
      { text: "1 The notice period is", page: 1 },
      { text: "30 days from receipt.", page: 1 },
      { text: "2 Next clause.", page: 1 },
    ]);
    expect(blocks.map((b) => [b.section, b.text])).toEqual([
      ["1", "The notice period is"],
      ["1", "30 days from receipt."],
      ["2", "Next clause."],
    ]);
  });
  test("a number on its own line heads the next paragraph", () => {
    expect(toBlocks("d", [{ text: "1.", page: null }, { text: "Body.", page: null }]).map((b) => b.section)).toEqual(["1"]);
  });
  test("a document with no text or no numbers fails clearly", () => {
    expect(() => toBlocks("d", [{ text: "  ", page: 1 }])).toThrow("no usable text");
    expect(() => toBlocks("d", [{ text: "Just words.", page: 1 }])).toThrow("no section numbers");
  });
});

test("a one-page PDF drops its page footer", async () => {
  const doc: DocSource = { docId: "short", format: "pdf", title: "Short Letter", preamble: [], sections: [{ number: "1", paragraphs: ["Only one clause here, and it is short."] }] };
  const path = join(dir, "short.pdf");
  writeFileSync(path, await writeDoc(doc));
  const clauses = toClauses(await extractFile(path));
  expect(clauses.map((c) => [c.section, c.text])).toEqual([
    ["0", "Short Letter"],
    ["1", "Only one clause here, and it is short."],
  ]);
});
