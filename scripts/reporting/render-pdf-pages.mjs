// Renders every page of every sample PDF to PNG for visual QA (pdfjs + @napi-rs/canvas).
// Usage: node scripts/reporting/render-pdf-pages.mjs <samplesDir> <outDir> [scale]
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const [dir, out, scaleArg] = process.argv.slice(2);
const scale = Number(scaleArg || 1.3);
fs.mkdirSync(out, { recursive: true });
const summary = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.pdf')).sort()) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(path.join(dir, f))), verbosity: 0, standardFontDataUrl: `${path.resolve('node_modules/pdfjs-dist/standard_fonts')}/` }).promise;
  const pages = Math.min(doc.numPages, Number(process.env.MAX_PAGES || 999));
  for (let p = 1; p <= pages; p += 1) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale });
    const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    fs.writeFileSync(path.join(out, `${f.replace(/\.pdf$/, '')}_p${String(p).padStart(3, '0')}.png`), canvas.toBuffer('image/png'));
  }
  summary.push({ file: f, pages: doc.numPages, rendered: pages, size: `${Math.round(doc._pdfInfo ? 0 : 0)}` });
}
console.log(JSON.stringify(summary.map((s) => `${s.file}:${s.pages}`)));
