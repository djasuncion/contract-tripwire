import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, extname, join } from "node:path";
import mammoth from "mammoth";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Block } from "../core/types.ts";
import { ExtractError, toBlocks, type Paragraph } from "./sections.ts";

const STANDARD_FONTS = `${join(dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json")), "standard_fonts")}/`;

type Line = { page: number; y: number; text: string; first: boolean; last: boolean };

const PAGE_NUMBER = /^(?:page\s+)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?$/i;

/** A running header or footer: the same line, digits aside, at the top or bottom of two or more pages. */
function dropRunning(lines: Line[], pages: number): Line[] {
  const edge = lines.filter((l) => l.first || l.last);
  const shape = (l: Line) => `${l.first ? "top" : "bottom"}|${l.text.replace(/\d+/g, "#")}`;
  const counts = new Map<string, Set<number>>();
  for (const l of edge) counts.set(shape(l), (counts.get(shape(l)) ?? new Set()).add(l.page));
  return lines.filter((l) => {
    if (!(l.first || l.last)) return true;
    if (pages > 1 && (counts.get(shape(l))?.size ?? 0) >= 2) return false;
    return !(l.last && /^page\s/i.test(l.text) && PAGE_NUMBER.test(l.text));
  });
}

export async function pdfParagraphs(data: Uint8Array): Promise<Paragraph[]> {
  const task = getDocument({ data, useSystemFonts: false, standardFontDataUrl: STANDARD_FONTS });
  const pdf = await task.promise;
  try {
    const lines: Line[] = [];
    const heights: number[] = [];
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      const own: { y: number; text: string }[] = [];
      let text = "";
      let y: number | null = null;
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const lineY: number = y ?? item.transform[5] ?? 0;
        y = lineY;
        text += item.str;
        if (item.str.trim() && item.height > 0) heights.push(item.height);
        if (item.hasEOL) {
          own.push({ y: lineY, text });
          text = "";
          y = null;
        }
      }
      if (text) own.push({ y: y ?? 0, text });
      const kept = own
        .map((l) => ({ ...l, text: l.text.trim() }))
        .filter((l) => l.text)
        .sort((a, b) => b.y - a.y);
      kept.forEach((l, i) => lines.push({ page: n, y: l.y, text: l.text, first: i < 2, last: i >= kept.length - 2 }));
    }
    const body = dropRunning(lines, pdf.numPages);
    const gaps = body.slice(1).flatMap((l, i) => (l.page === body[i]?.page ? [Math.abs((body[i]?.y ?? 0) - l.y)] : []));
    const spacing = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 4)] ?? 14;
    const height = [...heights].sort((a, b) => a - b)[Math.floor(heights.length / 2)] ?? 11;
    // Splitting a paragraph too often is harmless, since a section joins its paragraphs; missing a start is not.
    const paragraphGap = Math.min(spacing * 1.3, height * 1.6);

    const paragraphs: Paragraph[] = [];
    let current: { lines: string[]; page: number } | null = null;
    body.forEach((line, i) => {
      const prev = body[i - 1];
      const start =
        !prev ||
        (prev.page === line.page ? Math.abs(prev.y - line.y) > paragraphGap : /[.;:]$/.test(prev.text));
      if (start || !current) {
        if (current) paragraphs.push({ text: current.lines.join("\n"), page: current.page });
        current = { lines: [line.text], page: line.page };
      } else current.lines.push(line.text);
    });
    if (current) {
      const last: { lines: string[]; page: number } = current;
      paragraphs.push({ text: last.lines.join("\n"), page: last.page });
    }
    return paragraphs;
  } finally {
    await task.destroy();
  }
}

export async function docxParagraphs(data: Uint8Array): Promise<Paragraph[]> {
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(data) });
  return value.split(/\n{2,}/).map((text) => ({ text, page: null }));
}

export function docIdOf(path: string): string {
  return basename(path, extname(path));
}

export async function extractFile(path: string): Promise<Block[]> {
  const data = new Uint8Array(await readFile(path));
  const ext = extname(path).toLowerCase();
  if (ext !== ".pdf" && ext !== ".docx") throw new ExtractError(`${basename(path)}: only PDF and DOCX are read`);
  const paragraphs = ext === ".pdf" ? await pdfParagraphs(data) : await docxParagraphs(data);
  return toBlocks(docIdOf(path), paragraphs);
}
