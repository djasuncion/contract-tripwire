import { AlignmentType, Document, Packer, PageBreak, Paragraph, TextRun } from "docx";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import type { DocSource } from "./model.ts";

const PAGE = { width: 612, height: 792, margin: 72 };
const SIZE = 11;

/** Layout knobs, so tests can vary spacing and page furniture the way other generators do. */
export type PdfLayout = { leading: number; paragraphGap: number; footer: "page-of" | "dash" | "number" | "text" | "none"; hangingIndent: number };

const DEFAULT_LAYOUT: PdfLayout = { leading: 14, paragraphGap: 8, footer: "page-of", hangingIndent: 0 };

function wrap(text: string, font: PDFFont, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, SIZE) > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** A text PDF with a running header and "Page n of m" footer on every page. */
export async function writePdf(doc: DocSource, options: Partial<PdfLayout> = {}): Promise<Uint8Array> {
  const layout = { ...DEFAULT_LAYOUT, ...options };
  const pdf = await PDFDocument.create();
  pdf.setTitle(doc.title);
  pdf.setCreator("Contract Tripwire demo data");
  pdf.setProducer("Contract Tripwire demo data");
  pdf.setCreationDate(new Date("2026-01-01T00:00:00Z"));
  pdf.setModificationDate(new Date("2026-01-01T00:00:00Z"));
  const regular = await pdf.embedFont(StandardFonts.TimesRoman);
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const width = PAGE.width - 2 * PAGE.margin;
  const pages: PDFPage[] = [];
  let page = pdf.addPage([PAGE.width, PAGE.height]);
  pages.push(page);
  let y = PAGE.height - PAGE.margin;

  const newPage = () => {
    page = pdf.addPage([PAGE.width, PAGE.height]);
    pages.push(page);
    y = PAGE.height - PAGE.margin;
  };
  // A paragraph of "\f" starts a new page; a "\n" inside a paragraph forces a line break.
  const paragraph = (text: string, font: PDFFont, indent = 0) => {
    if (text === "\f") return newPage();
    const lines = text.split("\n").flatMap((part) => wrap(part, font, width - indent - layout.hangingIndent));
    lines.forEach((line, i) => {
      if (y < PAGE.margin + layout.leading) newPage();
      page.drawText(line, { x: PAGE.margin + indent + (i > 0 ? layout.hangingIndent : 0), y, size: SIZE, font });
      y -= layout.leading;
    });
    y -= layout.paragraphGap;
  };

  paragraph(doc.title, bold);
  for (const line of doc.preamble) paragraph(line, regular);
  for (const section of doc.sections) {
    const depth = section.number.split(".").length - 1;
    if (section.heading) paragraph(`${section.number} ${section.heading}`, bold, depth * 18);
    section.paragraphs.forEach((text, i) => {
      const lead = !section.heading && i === 0 ? `${section.number} ` : "";
      paragraph(`${lead}${text}`, regular, depth * 18);
    });
  }

  pages.forEach((p, i) => {
    (doc.header ?? "").split("\n").filter(Boolean).forEach((line, k) => p.drawText(line, { x: PAGE.margin, y: PAGE.height - 34 - k * 10, size: 9, font: regular }));
    const footers = { "page-of": `Page ${i + 1} of ${pages.length}`, dash: `- ${i + 1} -`, number: `${i + 1}`, text: `Harrow MSA | ${i + 1}`, none: "" };
    const footer = footers[layout.footer];
    if (footer) p.drawText(footer, { x: PAGE.width / 2 - 24, y: 36, size: 9, font: regular });
  });
  return pdf.save({ useObjectStreams: false });
}

const FIXED_TIME = new Date("2026-01-01T00:00:00Z");

/** Word stamps the current time into the file; fix it so the same source gives the same bytes. */
function reproducible(docx: Uint8Array): Uint8Array {
  const files = unzipSync(docx);
  const core = files["docProps/core.xml"];
  if (core) {
    const stamp = FIXED_TIME.toISOString().replace(/\.\d+Z$/, "Z");
    files["docProps/core.xml"] = strToU8(strFromU8(core).replace(/(<dcterms:(?:created|modified)[^>]*>)[^<]*/g, `$1${stamp}`));
  }
  const sorted = Object.fromEntries(Object.keys(files).sort().map((name) => [name, [files[name] as Uint8Array, { mtime: FIXED_TIME }] as const]));
  return zipSync(sorted as Parameters<typeof zipSync>[0]);
}

/** Text runs, with a "\n" as a manual line break. */
function runs(text: string): TextRun[] {
  return text.split("\n").map((part, i) => new TextRun({ text: part, ...(i > 0 ? { break: 1 } : {}) }));
}

/** A Word file with typed numbers, not automatic numbering. */
export async function writeDocx(doc: DocSource): Promise<Uint8Array> {
  const children: Paragraph[] = [
    new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: doc.title, bold: true, size: 28 })] }),
    ...doc.preamble.map((text) => new Paragraph({ children: runs(text) })),
  ];
  for (const section of doc.sections) {
    const indent = { left: (section.number.split(".").length - 1) * 360 };
    if (section.heading) {
      children.push(new Paragraph({ indent, children: [new TextRun({ text: `${section.number} ${section.heading}`, bold: true })] }));
    }
    section.paragraphs.forEach((text, i) => {
      const lead = !section.heading && i === 0 ? `${section.number} ` : "";
      if (text === "\f") children.push(new Paragraph({ children: [new PageBreak()] }));
      else children.push(new Paragraph({ indent, children: runs(`${lead}${text}`) }));
    });
  }
  const built = new Document({
    creator: "Contract Tripwire demo data",
    title: doc.title,
    sections: [{ children }],
  });
  return reproducible(new Uint8Array(await Packer.toBuffer(built)));
}

export function writeDoc(doc: DocSource): Promise<Uint8Array> {
  return doc.format === "pdf" ? writePdf(doc) : writeDocx(doc);
}
