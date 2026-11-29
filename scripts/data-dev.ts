import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { devDecisions, devExpected } from "./data/dev-answers.ts";
import { devDocs } from "./data/dev-docs.ts";
import { writeDoc } from "./docgen/write.ts";
import { repoRoot } from "./run-dirs.ts";

const root = resolve(repoRoot, "data/dev");
const docs = join(root, "docs");
mkdirSync(docs, { recursive: true });
for (const name of readdirSync(docs)) rmSync(join(docs, name));
for (const doc of devDocs) writeFileSync(join(docs, `${doc.docId}.${doc.format}`), await writeDoc(doc));
writeFileSync(join(root, "decisions.json"), `${JSON.stringify(devDecisions, null, 2)}\n`);
writeFileSync(join(root, "expected.json"), `${JSON.stringify(devExpected, null, 2)}\n`);
console.log(`data/dev: ${devDocs.length} documents, ${devDecisions.length} decisions, ${devExpected.length} expected cases`);
