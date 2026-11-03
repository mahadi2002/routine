// Fills in the course lists and trimester plans of the older BSCSE batches from the CSE department's curriculum
// PDFs, which the owner's spreadsheet (scripts/import_uiu_data.py) doesn't cover. Run it after that script:
//
//   node scripts/import-cse-curricula.mjs
//
// Each PDF is checked before anything is written: its trimester subtotals must add up to the credits its degree
// requirements state. The PDFs' course sequences sometimes still print a course's older code; those are matched to
// the course list by title and given the list's code.
import { readFileSync, writeFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const BATCHES = [
  ['spring-2023-to-spring-2026', 'https://cse.uiu.ac.bd/wp-content/uploads/sites/3/2025/08/BSCSE-Curriculum-UIU-1.pdf'],
  ['spring-2021-to-fall-2022', 'https://cse.uiu.ac.bd/wp-content/uploads/sites/3/2026/09/BSCSE_Curriculum-211.pdf'],
  ['fall-2018-to-fall-2020', 'https://cse.uiu.ac.bd/wp-content/uploads/sites/3/2025/08/BSCSE-20.9.18-from-183.pdf'],
];
const FILE = new URL('../data/uiu/courses/cse.json', import.meta.url);

const COURSE = /^(\d+)\s+([A-Z]{2,5}\s?\d{4}[A-Z]?)\s+(.+?)\s+(\d+(?:\.\d+)?)$/;
const clean = (s) => s.replace(/\s+/g, ' ').trim();
const code = (s) => s.replace(/^([A-Z]+)(\d)/, '$1 $2');
// "CSI 341 Articial Intelligence" (an old code and a typo in the 2018 PDF) → "artificial intelligence".
const titleKey = (t) => t.replace(/^[A-Z]{3} \d{3} /, '').toLowerCase().replace('articial', 'artificial').replace(/[^a-z]/g, '');

async function text(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const doc = await getDocument({ data: new Uint8Array(await res.arrayBuffer()), useSystemFonts: true }).promise;
  let out = '';
  for (let p = 1; p <= doc.numPages; p++) {
    let lastY = null;
    for (const it of (await (await doc.getPage(p)).getTextContent()).items) {
      const y = Math.round(it.transform[5]);
      out += (lastY !== null && Math.abs(y - lastY) > 3 ? '\n' : ' ') + it.str;
      lastY = y;
    }
    out += '\n';
  }
  return out;
}

function lines(txt) {
  const raw = txt.split('\n').map(clean).filter((l) => l && !/^BSCSE Curriculum|^Pa$|^ge\d+$|^\d+ of \d+/.test(l));
  const out = [];
  for (const l of raw) {
    const prev = out.at(-1);
    // A title wrapped onto the next line: "Labora-" / "tory", or a numbered row missing its credits.
    if (prev && /-$/.test(prev) && /^[a-z]/.test(l)) out[out.length - 1] = prev.slice(0, -1) + l;
    else if (prev && /^\d+\s+[A-Z]{2,5}\s?\d{4}/.test(prev) && !COURSE.test(prev) && !/^\d+\s/.test(l) && !/^\(/.test(l) && !/^Subtotal/.test(l)) out[out.length - 1] = `${prev} ${l}`;
    else out.push(l);
  }
  return out;
}

function parse(txt) {
  const ls = lines(txt);
  const total = Number(/Completion of ([\d.]+) credit/.exec(ls.join('\n'))?.[1]);
  const start = ls.findIndex((l, i) => l === 'List of Courses' && i > 20);
  const end = ls.findIndex((l, i) => i > start && /Summary of Courses|Course Equivalence|Equivalent Course/i.test(l));
  const courses = [];
  let main = '';
  let sub = '';
  for (const l of ls.slice(start + 1, end)) {
    const h = /^\(([A-I])\)\s*(.+)$/.exec(l);
    if (h) {
      sub = '';
      main = `(${h[1]}) ${h[2]}`.replace(/\s+(Programming|Hardware|Software|Systems)$/, (_, a) => ((sub = a), ''));
      continue;
    }
    const c = COURSE.exec(l);
    if (c) {
      if (!courses.some((x) => x.code === code(c[2])))
        courses.push({ code: code(c[2]), title: clean(c[3]), kind: /Laboratory|\bLab\b/i.test(c[3]) ? 'lab' : 'theory', credits: Number(c[4]), category: sub ? `${main} – ${sub}` : main });
      continue;
    }
    if (/credits?\)|^[A-Z][A-Za-z &,]+$/.test(l) && l !== 'List of Courses') sub = l;
  }
  const byTitle = new Map(courses.map((c) => [titleKey(c.title), c]));
  const listed = new Set(courses.map((c) => c.code));
  const plan = [];
  let term = null;
  let sum = 0;
  for (const l of ls.slice(ls.findIndex((x, i) => x === 'Course Sequence' && i > end) + 1)) {
    if (/^Course Contents$|^Language Courses$/.test(l)) break;
    const t = /^Trimester (\d+)$/.exec(l);
    if (t) {
      plan.push((term = { term: Number(t[1]), courses: [] }));
      continue;
    }
    const s = /^Subtotal ([\d.]+)/.exec(l);
    if (s) sum += Number(s[1]);
    if (!term || s || /^Sl\. No\./.test(l)) continue;
    const c = COURSE.exec(l);
    if (c) {
      const printed = code(c[2]);
      const match = listed.has(printed) ? undefined : byTitle.get(titleKey(c[3]));
      term.courses.push({ title: match?.title ?? clean(c[3]).replace(/^[A-Z]{3} \d{3} /, ''), code: match?.code ?? printed });
      continue;
    }
    // Placeholders: "GED OPT1 General Education Optional-I", "CSE **** Elective - I".
    const e = /^\d+\s+(.+?)\s+\d+(?:\.\d+)?$/.exec(l);
    if (e) term.courses.push({ title: clean(e[1].replace(/^(GED OPT\s?[I\d]+|CSE \*+)\s+/, '')) });
  }
  if (!total || Math.abs(sum - total) > 0.01) throw new Error(`trimester subtotals ${sum} ≠ stated degree credits ${total}`);
  if (plan.length !== 12) throw new Error(`expected 12 trimesters, found ${plan.length}`);
  return { courses, plan };
}

const file = JSON.parse(readFileSync(FILE, 'utf8'));
for (const [id, url] of BATCHES) {
  const { courses, plan } = parse(await text(url));
  const batch = file.curricula.find((c) => c.id === id);
  if (!batch) throw new Error(`no batch ${id} in cse.json`);
  batch.courses = courses;
  batch.plan = plan;
  console.log(`${id}: ${courses.length} courses, ${plan.length} trimesters`);
}
writeFileSync(FILE, JSON.stringify(file, null, 1) + '\n');
