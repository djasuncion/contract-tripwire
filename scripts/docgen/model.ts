/** Source of one generated document. Every clause sits under its own typed number. */
export type DocSection = { number: string; heading?: string; paragraphs: string[] };

export type DocSource = {
  docId: string;
  format: "pdf" | "docx";
  title: string;
  /** Unnumbered lines under the title, such as the parties. */
  preamble: string[];
  sections: DocSection[];
  /** Repeated on every page; checks that extraction drops running headers and footers. */
  header?: string;
};

/** The text a section should extract to, in reading order. */
export function sectionText(section: DocSection): string {
  return [section.heading, ...section.paragraphs].filter((p) => p && p !== "\f").join("\n");
}
