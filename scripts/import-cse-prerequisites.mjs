// Adds prerequisites to the BSCSE course lists (data/uiu/courses/cse.json) from the CSE department's curriculum PDFs.
// Run after scripts/import-cse-curricula.mjs:
//
//   node scripts/import-cse-prerequisites.mjs
//
// The Spring 2021 and Spring 2023 curricula print "CODE: Title … Prerequisite Course: CODE" in each course description.
// A prerequisite is kept only when it names a course in the same batch's list (an old code such as "CSI 1115" is
// dropped and reported). Not imported: the Summer 2026 curriculum prints prerequisites in a table whose columns come
// out of the PDF in the wrong order (it paired courses with the wrong prerequisites), and the 2018 PDF's text is too
// garbled to read. Those batches stay without prerequisites until a reliable source is found.
import { readFileSync, writeFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const BATCHES = [
  ['spring-2023-to-spring-2026', 'https://cse.uiu.ac.bd/wp-content/uploads/sites/3/2025/08/BSCSE-Curriculum-UIU-1.pdf'],
  ['spring-2021-to-fall-2022', 'https://cse.uiu.ac.bd/wp-content/uploads/sites/3/2026/09/BSCSE_Curriculum-211.pdf'],
];
const FILE = new URL('../data/uiu/courses/cse.json', import.meta.url);
const CODE = /[A-Z]{2,5} ?\d{4}[A-Z]?/g;
const norm = (c) => c.replace(/^([A-Z]+) ?(\d)/, '$1 $2');

async function text(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const doc = await getDocument({ data: new Uint8Array(await res.arrayBuffer()), useSystemFonts: true }).promise;
  let out = '';
  for (let p = 1; p <= doc.numPages; p++) out += (await (await doc.getPage(p)).getTextContent()).items.map((x) => x.str).join(' ') + '\n';
  return out.replace(/\s+/g, ' ');
}

/** "CSE 2215: Data Structure … Prerequisite Course: CSE 1111" in course descriptions. */
function fromDescriptions(t) {
  const out = new Map();
  const heads = [...t.matchAll(/([A-Z]{2,5} ?\d{4}[A-Z]?): /g)];
  heads.forEach((h, i) => {
    const part = t.slice(h.index, heads[i + 1]?.index ?? t.length);
    const p = /Prerequisite Courses?:?\s*((?:[A-Z]{2,5} ?\d{4}[A-Z]?[,;& ]*(?:and |or )?)+)/.exec(part);
    if (p) out.set(norm(h[1]), [...p[1].matchAll(CODE)].map((x) => norm(x[0])));
  });
  return out;
}

const file = JSON.parse(readFileSync(FILE, 'utf8'));
for (const [id, url] of BATCHES) {
  const cur = file.curricula.find((c) => c.id === id);
  if (!cur) throw new Error(`No batch ${id} in cse.json`);
  const found = fromDescriptions(await text(url));
  const known = new Set(cur.courses.map((c) => c.code));
  let added = 0;
  const dropped = [];
  for (const c of cur.courses) {
    const codes = (found.get(c.code) ?? []).filter((x) => {
      if (known.has(x) && x !== c.code) return true;
      dropped.push(`${c.code} ← ${x}`);
      return false;
    });
    if (codes.length) {
      c.prerequisites = [...new Set(codes)].join(', ');
      added++;
    }
  }
  console.log(`${id}: ${added} of ${cur.courses.length} courses have prerequisites${dropped.length ? `; dropped ${dropped.join(', ')}` : ''}`);
}
writeFileSync(FILE, JSON.stringify(file, null, 1) + '\n');
