import { AlignmentType, Document, Packer, Paragraph, TextRun } from "docx";
import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import type { DocSource } from "./model.ts";

const PAGE = { width: 612, height: 792, margin: 72 };
const SIZE = 11;
const LEADING = 14;
const GAP = 8;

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
export async function writePdf(doc: DocSource): Promise<Uint8Array> {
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

  const paragraph = (text: string, font: PDFFont, indent = 0) => {
    for (const line of wrap(text, font, width - indent)) {
      if (y < PAGE.margin + LEADING) {
        page = pdf.addPage([PAGE.width, PAGE.height]);
        pages.push(page);
        y = PAGE.height - PAGE.margin;
      }
      page.drawText(line, { x: PAGE.margin + indent, y, size: SIZE, font });
      y -= LEADING;
    }
    y -= GAP;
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
    if (doc.header) p.drawText(doc.header, { x: PAGE.margin, y: PAGE.height - 40, size: 9, font: regular });
    p.drawText(`Page ${i + 1} of ${pages.length}`, { x: PAGE.width / 2 - 24, y: 36, size: 9, font: regular });
  });
  return pdf.save({ useObjectStreams: false });
}

/** A Word file with typed numbers, not automatic numbering. */
export async function writeDocx(doc: DocSource): Promise<Uint8Array> {
  const children: Paragraph[] = [
    new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: doc.title, bold: true, size: 28 })] }),
    ...doc.preamble.map((text) => new Paragraph({ children: [new TextRun(text)] })),
  ];
  for (const section of doc.sections) {
    const indent = { left: (section.number.split(".").length - 1) * 360 };
    if (section.heading) {
      children.push(new Paragraph({ indent, children: [new TextRun({ text: `${section.number} ${section.heading}`, bold: true })] }));
    }
    section.paragraphs.forEach((text, i) => {
      const lead = !section.heading && i === 0 ? `${section.number} ` : "";
      children.push(new Paragraph({ indent, children: [new TextRun(`${lead}${text}`)] }));
    });
  }
  const built = new Document({
    creator: "Contract Tripwire demo data",
    title: doc.title,
    sections: [{ children }],
  });
  return new Uint8Array(await Packer.toBuffer(built));
}

export function writeDoc(doc: DocSource): Promise<Uint8Array> {
  return doc.format === "pdf" ? writePdf(doc) : writeDocx(doc);
}
