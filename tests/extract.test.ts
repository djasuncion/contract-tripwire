import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from "docx";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { afterAll, describe, expect, test } from "vitest";
import { locateQuote, normalize, toClauses } from "../src/core/quotes.ts";
import { extractFile } from "../src/extract/extract.ts";
import { ExtractError, follows, headingOf, toBlocks } from "../src/extract/sections.ts";
import { sectionText, type DocSource } from "../scripts/docgen/model.ts";
import { writeDoc, writePdf, type PdfLayout } from "../scripts/docgen/write.ts";
import { scratch } from "./scratch.ts";

const dir = mkdtempSync(join(scratch(), "extract-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const long = Array.from({ length: 90 }, (_, i) => `Sentence ${i + 1} of the long clause keeps going for a while.`).join(" ");

/** Words that fill one printed line exactly, so the next line looks wrapped. */
async function fullLine(prefix: string, indent = 18): Promise<string> {
  const font = await (await PDFDocument.create()).embedFont(StandardFonts.TimesRoman);
  let line = prefix;
  while (font.widthOfTextAtSize(`${line} filler`, 11) < 612 - 144 - indent - 2) line = `${line} filler`;
  return line;
}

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

async function roundTrip(doc: DocSource, layout: Partial<PdfLayout> = {}) {
  const path = join(dir, `${doc.docId}.${doc.format}`);
  writeFileSync(path, doc.format === "pdf" ? await writePdf(doc, layout) : await writeDoc(doc));
  const blocks = await extractFile(path);
  return { blocks, clauses: toClauses(blocks) };
}

function expectSource(doc: DocSource, clauses: { section: string; text: string }[]) {
  expect(clauses.map((c) => c.section)).toEqual(["0", ...doc.sections.map((s) => s.number)]);
  for (const section of doc.sections) {
    expect(clauses.find((c) => c.section === section.number)?.text).toBe(normalize(sectionText(section)));
  }
  expect(clauses[0]?.text).toBe(normalize([doc.title, ...doc.preamble].join("\n")));
}

describe.each(["pdf", "docx"] as const)("%s", (format) => {
  test("text and sections match the source", async () => {
    const doc = source(format);
    const { blocks, clauses } = await roundTrip(doc);
    expectSource(doc, clauses);
    expect(clauses.some((c) => c.text.includes("Page 1") || c.text.includes("Demo data."))).toBe(false);
    if (format === "pdf") expect(new Set(blocks.map((b) => b.page))).toEqual(new Set([1, 2]));
    else expect(blocks.every((b) => b.page === null)).toBe(true);
    expect(locateQuote(clauses.find((c) => c.section === "2.2")?.text ?? "", "shall not subcontract any Services").ok).toBe(true);
  });

  test("a preamble date is not a clause", async () => {
    const doc: DocSource = {
      docId: `dated-${format}`,
      format,
      title: "Statement of Work",
      preamble: ["This Agreement is dated", "2 February 2026.", "1 March 2026", "3rd of March 2026 at the latest."],
      sections: [
        { number: "1", heading: "Definitions", paragraphs: [] },
        { number: "1.1", paragraphs: ["Affiliate means any company the Client controls."] },
        { number: "2", heading: "Term", paragraphs: ["The work runs to 30 June 2026."] },
      ],
    };
    expectSource(doc, (await roundTrip(doc)).clauses);
  });

  test("a wrapped or broken line that starts with a number stays in its clause", async () => {
    const doc: DocSource = {
      docId: `wrapped-${format}`,
      format,
      title: "Subcontracting Terms",
      preamble: [],
      sections: [
        { number: "1", heading: "Notice", paragraphs: [] },
        { number: "1.1", paragraphs: [`${(await fullLine("1.1 The Agency shall give notice not less than")).slice(4)}\n2 subcontractors may be named in each notice.`] },
        { number: "1.2", paragraphs: ["Notices are in writing."] },
        { number: "2", heading: "Fees", paragraphs: ["Fees are fixed."] },
      ],
    };
    expectSource(doc, (await roundTrip(doc)).clauses);
  });
});

describe("PDF layouts from other generators", () => {
  const body = async (docId: string, hanging = 0): Promise<DocSource> => ({
    docId,
    format: "pdf",
    title: "Services Agreement",
    preamble: ["Between Harrow Digital Ltd and Wexley Foods Inc."],
    sections: [
      { number: "1", heading: "Term", paragraphs: [] },
      { number: "1.1", paragraphs: [`${(await fullLine("1.1 The Agency shall give notice not less than", 18 + hanging)).slice(4)}\n2 subcontractors may be named in each notice, and so on for a while longer.`] },
      { number: "1.2", paragraphs: ["The term runs for one year."] },
      { number: "2", heading: "Fees", paragraphs: [] },
      { number: "2.1", paragraphs: [`Fees are fixed. ${long}`] },
      { number: "2.2", paragraphs: ["Invoices are due in 30 days."] },
    ],
  });
  test.each([
    ["single spacing, no paragraph gap", { leading: 12.5, paragraphGap: 0 }],
    ["1.5 spacing, no paragraph gap", { leading: 19, paragraphGap: 0 }],
    ["double spacing, no paragraph gap", { leading: 24, paragraphGap: 0 }],
    ["hanging indent", { leading: 13, paragraphGap: 0, hangingIndent: 18 }],
    ["dash page numbers", { footer: "dash" as const }],
    ["bare page numbers", { footer: "number" as const }],
    ["bare page numbers, single spacing", { footer: "number" as const, leading: 12.5, paragraphGap: 0 }],
    ["numbered text footer", { footer: "text" as const }],
  ])("%s", async (name, layout) => {
    const doc = await body(`layout-${name.replace(/\W+/g, "-")}`, "hangingIndent" in layout ? layout.hangingIndent : 0);
    expectSource(doc, (await roundTrip(doc, layout)).clauses);
  });

  test("clause lines at the tops of pages are not mistaken for running headers", async () => {
    const doc: DocSource = {
      docId: "tops",
      format: "pdf",
      title: "Notice Terms",
      preamble: [],
      sections: [
        { number: "1", heading: "Notice", paragraphs: ["\f"] },
        { number: "1.1", paragraphs: ["The cap for Phase 1 is:", "US$25,000.", "\f"] },
        { number: "1.2", paragraphs: ["The cap for Phase 2 is:", "US$40,000.", "\f"] },
        { number: "2", heading: "Supply", paragraphs: ["\f"] },
        { number: "2.1", paragraphs: ["The Supplier shall give 30 days notice.", "\f"] },
        { number: "2.2", paragraphs: ["The Supplier shall give 90 days notice."] },
      ],
    };
    const fixed = { ...doc, sections: doc.sections.map((s) => ({ ...s, paragraphs: s.paragraphs.filter((p) => p !== "\f") })) };
    const { clauses } = await roundTrip(doc, { footer: "none" });
    expectSource(fixed, clauses);
  });

  test("a new page after a line ending in a quote or 'or' can open a clause", async () => {
    const doc: DocSource = {
      docId: "page-turn",
      format: "pdf",
      title: "Notice Terms",
      preamble: [],
      sections: [
        { number: "1", paragraphs: ['The first clause defines the notice (the "Notice.")', "\f"] },
        { number: "2", paragraphs: ["(a) keep records; or", "\f"] },
        { number: "3", paragraphs: ["Third clause."] },
      ],
    };
    const { clauses } = await roundTrip(doc);
    expect(clauses.map((c) => c.section)).toEqual(["0", "1", "2", "3"]);
  });

  test("a one-page PDF drops its page footer", async () => {
    const doc: DocSource = { docId: "short", format: "pdf", title: "Short Letter", preamble: [], sections: [{ number: "1", paragraphs: ["Only one clause here, and it is short."] }] };
    for (const footer of ["page-of", "dash"] as const) {
      const { clauses } = await roundTrip(doc, { footer });
      expect(clauses.map((c) => [c.section, c.text])).toEqual([
        ["0", "Short Letter"],
        ["1", "Only one clause here, and it is short."],
      ]);
    }
  });
});

describe("Word details", () => {
  async function docx(children: (Paragraph | Table)[], name: string) {
    const path = join(dir, `${name}.docx`);
    writeFileSync(path, new Uint8Array(await Packer.toBuffer(new Document({ sections: [{ children }] }))));
    return toClauses(await extractFile(path));
  }
  const p = (...parts: string[]) => new Paragraph({ children: parts.map((text, i) => new TextRun({ text, ...(i > 0 ? { break: 1 } : {}) })) });

  test("a manual line break keeps the words apart and can open a clause", async () => {
    const clauses = await docx([p("1 Term", "This Agreement runs for one", "year."), p("2 First clause.", "3 Second clause.")], "breaks");
    expect(clauses.map((c) => [c.section, c.text])).toEqual([
      ["1", "Term This Agreement runs for one year."],
      ["2", "First clause."],
      ["3", "Second clause."],
    ]);
  });
  test("a non-breaking space after the number counts", async () => {
    const clauses = await docx([p("1 Term of the agreement."), p("2 Fees are fixed.")], "nbsp");
    expect(clauses.map((c) => c.section)).toEqual(["1", "2"]);
  });
  test("numbers in table cells do not open clauses", async () => {
    const cell = (text: string) => new TableCell({ children: [new Paragraph(text)] });
    const row = (...cells: string[]) => new TableRow({ children: cells.map(cell) });
    const clauses = await docx(
      [p("1 Rates"), p("1.1 The rates are:"), new Table({ rows: [row("Tier", "Seats"), row("1", "5"), row("2", "10")] }), p("1.2 Rates are fixed.")],
      "table",
    );
    expect(clauses.map((c) => [c.section, c.text])).toEqual([
      ["1", "Rates"],
      ["1.1", "The rates are: Tier Seats 1 5 2 10"],
      ["1.2", "Rates are fixed."],
    ]);
  });
});

test("only PDF and DOCX are read, and a broken file names itself", async () => {
  const txt = join(dir, "notes.txt");
  writeFileSync(txt, "1 Hello");
  await expect(extractFile(txt)).rejects.toThrow(ExtractError);
  for (const name of ["broken.pdf", "broken.docx"]) {
    const path = join(dir, name);
    writeFileSync(path, "not really a document");
    await expect(extractFile(path)).rejects.toThrow(new RegExp(`${name}: could not be read`));
  }
});

describe("sections", () => {
  test.each([
    [null, "1", true],
    [null, "1.1", true],
    [null, "7", false],
    [null, "0", false],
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
  test.each(["2 February 2026.", "1 March 2026", "3rd of March", "30 days later", "2 of 3", "12%", "1 - 2", "2 business days", "5 x 3"])(
    "%s is not a clause heading",
    (text) => {
      expect(headingOf(text)).toBeNull();
    },
  );
  test.each([["1 To the extent permitted", "1"], ["2.1 Fees", "2.1"], ["3. Term", "3"], ["4", "4"]])("%s opens clause %s", (text, number) => {
    expect(headingOf(text)?.number).toBe(number);
  });
  test("a line marked as running on stays in its clause", () => {
    const blocks = toBlocks("d", [
      { text: "1 The notice period is", page: 1, canHead: true },
      { text: "2 subcontractors at most.", page: 1, canHead: false },
      { text: "2 Next clause.", page: 1, canHead: true },
    ]);
    expect(blocks.map((b) => [b.section, b.text])).toEqual([
      ["1", "The notice period is\n2 subcontractors at most."],
      ["2", "Next clause."],
    ]);
  });
  test("a number on its own line heads the next line", () => {
    const blocks = toBlocks("d", [
      { text: "1.", page: null, canHead: true },
      { text: "Body.", page: null, canHead: true },
    ]);
    expect(blocks.map((b) => [b.section, b.text])).toEqual([["1", "Body."]]);
  });
  test("a document with no text or no numbers fails clearly", () => {
    expect(() => toBlocks("d", [{ text: "  ", page: 1, canHead: true }])).toThrow("no usable text");
    expect(() => toBlocks("d", [{ text: "Just words.", page: 1, canHead: true }])).toThrow("no section numbers");
    expect(() => toBlocks("d", [{ text: "2 February 2026.", page: 1, canHead: true }])).toThrow("no section numbers");
  });
});

describe("review follow-ups", () => {
  const four: DocSource = {
    docId: "four-pages",
    format: "pdf",
    title: "Supply Terms",
    header: "Demo data. Invented companies.\nSupply Terms - Harrow Digital",
    preamble: [],
    sections: [
      { number: "1", heading: "Supply", paragraphs: [`The Supplier supplies them. ${long}`] },
      { number: "1.1", paragraphs: [`The Supplier keeps records. ${long}`] },
      { number: "1.2", paragraphs: [`The Supplier shall not subcontract. ${long}`] },
      { number: "1.3", paragraphs: ["The Supplier shall report monthly."] },
    ],
  };
  test.each([["number"], ["text"], ["page-of"]] as const)("a two-line header and %s footers on many pages leave no trace", async (footer) => {
    const { blocks, clauses } = await roundTrip({ ...four, docId: `four-${footer}` }, { footer });
    expect(new Set(blocks.map((b) => b.page)).size).toBeGreaterThan(3);
    expectSource(four, clauses);
  });
  test("a wide one-off header does not move the margin", async () => {
    const doc = await (async (): Promise<DocSource> => ({
      docId: "wide",
      format: "pdf",
      title: `Notice ${"Terms ".repeat(20)}`.trim(),
      preamble: [],
      sections: [
        { number: "1", heading: "Notice", paragraphs: [] },
        { number: "1.1", paragraphs: [`${(await fullLine("1.1 The Agency shall give notice not less than")).slice(4)}\n2 subcontractors at most may be named.`] },
        { number: "1.2", paragraphs: ["Notices are in writing."] },
        { number: "2", paragraphs: ["Fees are fixed."] },
      ],
    }))();
    expectSource(doc, (await roundTrip(doc)).clauses);
  });
  test.each(["2 Business Continuity", "2 Working Arrangements", "2 May Terminate", "2 Hours of Service", "2 Calendar of Deliverables", "2 Per Diem Rates", "2 Times for Performance", "2 March Madness Rules"])(
    "%s is a heading",
    (text) => {
      expect(headingOf(text)?.number).toBe("2");
    },
  );
  test.each(["2 May 2026", "2 May, 2026", "2 May.", "2 business days", "2 working days", "2 hours", "2 times"])("%s is not a heading", (text) => {
    expect(headingOf(text)).toBeNull();
  });
  test.each(["docx", "pdf"] as const)("capitalised unit words open clauses in %s", async (format) => {
    const doc: DocSource = {
      docId: `caps-${format}`,
      format,
      title: "Operations Schedule",
      preamble: [],
      sections: [
        { number: "1", heading: "Scope", paragraphs: ["The scope is fixed."] },
        { number: "2", heading: "Business Continuity", paragraphs: [] },
        { number: "2.1", paragraphs: ["The Agency keeps a plan."] },
        { number: "3", heading: "May Terminate", paragraphs: ["Either party may end this."] },
      ],
    };
    expectSource(doc, (await roundTrip(doc)).clauses);
  });
});

describe("numbering check after layout", () => {
  const line = (text: string, canHead = false) => ({ text, page: 1, canHead });
  test("a vetoed line whose number opens nowhere fails instead of being forced open", () => {
    expect(() => toBlocks("d", [line("1 Definitions", true), line("1.1 Services means work."), line("2 Fees", true), line("Fees are fixed.")])).toThrow(
      /"1.1 Services means work." may open clause 1.1, but runs on from the line before/,
    );
  });
  test("a full line that runs into the next clause number fails", () => {
    expect(() => toBlocks("d", [line("1.1 The Agency keeps records of every", true), line("1.2 The Supplier shall not subcontract."), line("2 Fees", true)])).toThrow(
      /may open clause 1.2/,
    );
  });
  test.each(["1.2 of the Master Agreement allows, and then only after notice.", "1.2 without the written consent of the Client.", "1.2 million in any year without approval.", "1.2 (Subcontracting) of the Master Agreement.", "1.2 Cloud without the prior written consent."])(
    "a wrapped line starting with the next unused number fails: %s",
    (text) => {
      expect(() => toBlocks("d", [line("1 Scope", true), line("1.1 The Agency may not do this except as clause", true), line(text), line("2 Fees", true)])).toThrow(/may open clause 1.2/);
    },
  );
  test("a vetoed number that is already used elsewhere stays text", () => {
    const blocks = toBlocks("d", [line("1 Notice", true), line("1.1 Give not less than", true), line("2 subcontractors at most."), line("1.2 Written.", true), line("2 Fees", true)]);
    expect(blocks.map((b) => [b.section, b.text])).toEqual([
      ["1", "Notice"],
      ["1.1", "Give not less than\n2 subcontractors at most."],
      ["1.2", "Written."],
      ["2", "Fees"],
    ]);
  });
  test("a vetoed number that would break the sequence after it stays text", () => {
    const blocks = toBlocks("d", [line("1 Notice", true), line("1.1 Give not less than", true), line("2 subcontractors at most."), line("1.2 Written.", true)]);
    expect(blocks.map((b) => b.section)).toEqual(["1", "1.1", "1.2"]);
    expect(blocks[1]?.text).toBe("Give not less than\n2 subcontractors at most.");
  });
  test("a vetoed lower-case line after the last clause stays text", () => {
    const blocks = toBlocks("d", [line("1 Notice", true), line("1.1 Give not less than", true), line("2 subcontractors at most.")]);
    expect(blocks.map((b) => b.section)).toEqual(["1", "1.1"]);
  });
  test("a vetoed clause-like line after the last clause fails clearly", () => {
    expect(() => toBlocks("d", [line("1 Notice", true), line("1.1 Give notice of every", true), line("2 Subcontractors are named.")])).toThrow(
      /"2 Subcontractors are named." may open clause 2, but runs on from the line before/,
    );
  });
  test("two lines that could open the same missing clause fail", () => {
    const lines = [
      line("1 Scope", true),
      line("1.1 The Supplier does the work described in the clause", true),
      line("1.2 Below and keeps records of it, and"),
      line("1.2 The Supplier shall not subcontract."),
      line("2 Fees", true),
    ];
    expect(() => toBlocks("d", lines)).toThrow(/1.2 Below and keeps records of it, and" may open clause 1.2/);
  });
  test("gapped numbering does not let a wrapped lower-case line open the gap", () => {
    const blocks = toBlocks("d", [line("1 Scope", true), line("1.1 The Agency may use", true), line("2 subcontractors, at any time."), line("3 Fees", true)]);
    expect(blocks.map((b) => [b.section, b.text])).toEqual([
      ["1", "Scope"],
      ["1.1", "The Agency may use\n2 subcontractors, at any time."],
      ["3", "Fees"],
    ]);
  });
  test("a clause-like line that would fill a gap fails even when layout allowed nothing", () => {
    const lines = [line("1 Scope", true), line("1.1 The Agency works.", true), line("2 subcontractors are fine and"), line("1.2 Fees are fixed.", false)];
    expect(() => toBlocks("d", lines)).toThrow(/1.2 Fees are fixed./);
  });
});

describe("text is never lost", () => {
  const repeatedBody: DocSource = {
    docId: "repeated-body",
    format: "pdf",
    title: "Liability Terms",
    preamble: [],
    sections: [
      { number: "1", paragraphs: ["The liability cap for design work is", "US$25,000.", "(a) subcontract the work; or", "Breach of this clause is a material breach.", "\f"] },
      { number: "2", paragraphs: ["The liability cap for build work is", "US$25,000.", "(a) subcontract the work; or", "Breach of this clause is a material breach.", "\f"] },
      { number: "3", paragraphs: ["The liability cap for test work is", "US$25,000.", "(a) subcontract the work; or", "Breach of this clause is a material breach."] },
    ],
  };
  test("lines repeated at the same place on every page stay in their clauses", async () => {
    const fixed = { ...repeatedBody, sections: repeatedBody.sections.map((s) => ({ ...s, paragraphs: s.paragraphs.filter((p) => p !== "\f") })) };
    expectSource(fixed, (await roundTrip(repeatedBody, { footer: "none" })).clauses);
  });
  test("a long document with no header or footer keeps every word in its clause", async () => {
    const sections = Array.from({ length: 12 }, (_, i) => [
      { number: String(i + 1), heading: `Clause ${i + 1} Heading`, paragraphs: [] },
      { number: `${i + 1}.1`, paragraphs: [`This obligation continues for the full period. ${long.slice(0, 900)}`] },
      { number: `${i + 1}.2`, paragraphs: ["The Supplier shall keep records for the full period of the Agreement."] },
    ]).flat();
    const doc: DocSource = { docId: "long-clean", format: "pdf", title: "Long Agreement", preamble: [], sections };
    const { blocks, clauses } = await roundTrip(doc, { footer: "none" });
    expect(new Set(blocks.map((b) => b.page)).size).toBeGreaterThan(3);
    expectSource(doc, clauses);
  });
});

describe("no silent loss in narrow margins or broken numbering", () => {
  async function rawPdf(name: string, pages: [number, string][][]) {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.TimesRoman);
    for (const lines of pages) {
      const page = pdf.addPage([612, 792]);
      for (const [y, text] of lines) page.drawText(text, { x: 36, y, size: 11, font });
    }
    const path = join(dir, `${name}.pdf`);
    writeFileSync(path, await pdf.save());
    return path;
  }
  test("a repeated body line in a narrow top margin fails instead of vanishing", async () => {
    const path = await rawPdf("narrow-top", [
      [[747, "1 Design needs the"], [733, "prior written consent of the Client."], [719, "Design fees are monthly."]],
      [[747, "prior written consent of the Client."], [733, "Design fees are fixed."]],
      [[747, "prior written consent of the Client."], [733, "2 Build fees are fixed."]],
    ]);
    await expect(extractFile(path)).rejects.toThrow(/prior written consent of the Client\.".*runs on from the text/);
  });
  test("a number in a narrow bottom margin fails instead of vanishing", async () => {
    const path = await rawPdf("narrow-bottom", [[[700, "1 Liability"], [62, "1.1 The liability cap in pounds is"], [48, "5000"]]]);
    await expect(extractFile(path)).rejects.toThrow(/"5000" sits in the page margin/);
  });
  test("a page number set apart in the margin is still dropped", async () => {
    const path = await rawPdf("apart", [[[700, "1 Liability"], [686, "1.1 The cap is fixed."], [36, "1"]]]);
    expect(toClauses(await extractFile(path)).map((c) => c.text)).toEqual(["Liability", "The cap is fixed."]);
  });

  async function docxLines(name: string, texts: string[]) {
    const path = join(dir, `${name}.docx`);
    const children = texts.map((t) => new Paragraph({ children: t.split("\n").map((part, i) => new TextRun({ text: part, ...(i > 0 ? { break: 1 } : {}) })) }));
    writeFileSync(path, new Uint8Array(await Packer.toBuffer(new Document({ sections: [{ children }] }))));
    return path;
  }
  test.each([
    ["jump", ["1 Scope", "The scope is set.", "2 Fees", "Fees are fixed.", "5 Subcontracting", "The Agency shall not subcontract."], /starts with 5/],
    ["skipped subsections", ["1 Scope", "1.1 The scope is set.", "1.4 The Agency shall not subcontract."], /starts with 1.4/],
    ["x.0 numbering", ["1.0 Scope", "1.1 The scope is set.", "1.2 It is fixed.", "2.0 Subcontracting", "2.1 None.", "3.0 Fees"], /starts with 2.0|starts with 1.0/],
    [
      "currency after a long break",
      [`1 Liability\n1.1 The Agency is liable for direct loss caused by its staff, its agents and its\n1.2 $25,000 is the liability cap.`],
      /1.2/,
    ],
  ])("%s fails clearly instead of misfiling", async (name, texts, error) => {
    await expect(extractFile(await docxLines(`numbering-${name.replace(/\W+/g, "-")}`, texts))).rejects.toThrow(error);
  });
  test("a wide one-off line on a short page fails instead of guessing the next clause", async () => {
    const path = await rawPdf("wide-line", [
      [
        [740, `Notice ${"Terms ".repeat(16)}`.trim()],
        [700, "1 Notice"],
        [686, "1.1 The Agency may name not more than two"],
        [672, "subcontractors at most may be engaged."],
        [658, "1.2 Fees are fixed."],
      ],
    ]);
    await expect(extractFile(path)).rejects.toThrow(/runs on from the line before/);
  });
});

describe("lower-case clauses, inner lists and wrapped references", () => {
  const p = (text: string) => new Paragraph({ children: [new TextRun(text)] });
  async function docxFile(name: string, texts: string[]) {
    const path = join(dir, `${name}.docx`);
    writeFileSync(path, new Uint8Array(await Packer.toBuffer(new Document({ sections: [{ children: texts.map(p) }] }))));
    return path;
  }
  test("lower-case numbered sub-items open their clauses", async () => {
    const path = await docxFile("lower", [
      "1 Restrictions",
      "1.1 The Agency shall not, without consent:",
      "1.1.1 subcontract any part of the Services;",
      "1.1.2 assign this Agreement; or",
      "1.1.3 hire any employee of the Client.",
      "1.2 eBay listings are excluded from the Services.",
    ]);
    expect(toClauses(await extractFile(path)).map((c) => [c.section, c.text])).toEqual([
      ["1", "Restrictions"],
      ["1.1", "The Agency shall not, without consent:"],
      ["1.1.1", "subcontract any part of the Services;"],
      ["1.1.2", "assign this Agreement; or"],
      ["1.1.3", "hire any employee of the Client."],
      ["1.2", "eBay listings are excluded from the Services."],
    ]);
  });
  test("a lower-case plain number that fits the gap fails instead of merging", () => {
    const lines = [
      { text: "1 Scope", page: 1, canHead: true },
      { text: "The scope is set.", page: 1, canHead: true },
      { text: "2 subcontracting is not allowed.", page: 1, canHead: true },
    ];
    expect(() => toBlocks("d", lines)).toThrow(/starts with 2/);
  });
  test("a numbered list inside a clause that repeats a clause number fails", async () => {
    const path = await docxFile("inner-list", ["1 Services", "1.1 The Services are:", "1. Design;", "2. Build.", "2 Fees", "2.1 Fixed."]);
    await expect(extractFile(path)).rejects.toThrow(/repeats clause|starts with/);
  });
  test("wrapped references and times stay in their clause", () => {
    const lines = [
      { text: "1 Support", page: 1, canHead: true },
      { text: "1.1 Support runs from nine in the morning until", page: 1, canHead: true },
      { text: "17.30 GMT, excluding public holidays in England.", page: 1, canHead: false },
      { text: "1.2 Disputes follow the escalation process set out in clause", page: 1, canHead: true },
      { text: "12.4 (Notices) of the Master Agreement.", page: 1, canHead: false },
    ];
    expect(toBlocks("d", lines).map((b) => b.section)).toEqual(["1", "1.1", "1.2"]);
  });
  test("an address line after the last clause stays text", async () => {
    const path = await docxFile("address", ["1 Notices", "Notices go to the Client at:", "2 Signatures", "Signed for the Client at", "12 Harbour Street, Leeds"]);
    expect(toClauses(await extractFile(path)).at(-1)?.text).toBe("Signatures Signed for the Client at 12 Harbour Street, Leeds");
  });
});
