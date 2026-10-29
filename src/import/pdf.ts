import type { TextItem } from './slip';

/**
 * Reads the text of a PDF on this device with pdf.js. Nothing is uploaded: the file's bytes
 * go straight from the file picker to the parser, and only the positioned text comes back.
 */
export async function readPdfText(file: File): Promise<TextItem[]> {
  if (file.type && file.type !== 'application/pdf') throw new Error('Choose a PDF file.');
  if (file.size > 10 * 1024 * 1024) throw new Error('That PDF is larger than 10 MB.');
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    const items: TextItem[] = [];
    for (let p = 1; p <= Math.min(doc.numPages, 5); p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      for (const it of content.items) {
        if (!('str' in it) || !it.str.trim()) continue;
        const [, , , d, e, f] = it.transform as number[];
        items.push({ str: it.str, x: e!, y: f!, w: it.width, h: it.height || Math.abs(d!), page: p });
      }
      page.cleanup();
    }
    return items;
  } finally {
    await task.destroy();
  }
}
