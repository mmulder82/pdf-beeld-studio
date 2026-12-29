// Tekstherkenning (OCR) voor scans, met Tesseract. Draait in een achtergrondtaak op deze computer; er gaat
// niets naar buiten. De onderdelen (ongeveer 7 MB) staan in lib/tesseract en worden pas geladen als ze nodig zijn.
const DIR = new URL('lib/tesseract/', document.baseURI).href;
export const OCR_DPI = 300;
const MIN_CONFIDENCE = 25;   // daaronder is het meestal een vlek of een lijn

let workerPromise = null;

function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { default: Tesseract } = await import(DIR + 'tesseract.esm.min.js');
      return Tesseract.createWorker('nld', 1, {
        workerPath: DIR + 'worker.min.js',
        corePath: DIR + 'tesseract-core-simd-lstm.wasm.js',
        langPath: DIR.replace(/\/$/, ''),
        workerBlobURL: false, gzip: true, cacheMethod: 'none',
        errorHandler: (err) => console.error('Tekstherkenning', err),
      });
    })();
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

export async function stopOcr() {
  const p = workerPromise;
  workerPromise = null;
  if (p) try { await (await p).terminate(); } catch (_) { /* was al gestopt */ }
}

// Lees de tekst van een pagina. Geeft regels met woorden terug; x, y, w, h in pixels van het canvas.
// h loopt van de bovenkant van de letters tot onder de staarten, zodat een vlak de hele tekst bedekt.
export async function recognize(canvas) {
  const worker = await getWorker();
  const { data } = await worker.recognize(canvas, {}, { text: false, blocks: true });
  const lines = [];
  for (const block of data.blocks || []) for (const par of block.paragraphs) for (const line of par.lines) {
    const { x0, y0, x1, y1 } = line.baseline;
    const slope = x1 !== x0 && Math.abs((y1 - y0) / (x1 - x0)) < 0.2 ? (y1 - y0) / (x1 - x0) : 0;
    const heights = line.words.map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
    const size = heights[Math.floor(heights.length * 0.75)] || 0;
    const words = [];
    for (const w of line.words) {
      const text = w.text.trim();
      if (!text || w.confidence < MIN_CONFIDENCE) continue;
      const b = w.bbox;
      const base = y0 + slope * ((b.x0 + b.x1) / 2 - x0);
      const top = Math.min(b.y0, base - size * 0.75), bottom = Math.max(b.y1, base + size * 0.25);
      if (bottom - top > size * 3) continue;   // een lijn of kader dat als letter is gelezen
      words.push({ text, x: b.x0, y: top, w: b.x1 - b.x0, h: bottom - top });
    }
    if (words.length) lines.push(words);
  }
  return lines;
}

// Hoeveel van de pagina bestaat uit plaatjes (0 tot 1 of meer)? Zo is een scan te herkennen.
export async function imageCoverage(page, OPS) {
  const { fnArray, argsArray } = await page.getOperatorList();
  const [x0, y0, x1, y1] = page.view;
  const images = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);
  const mul = (a, b) => [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  const stack = [];
  let m = [1, 0, 0, 1, 0, 0], area = 0;
  fnArray.forEach((fn, i) => {
    const args = argsArray[i];
    if (fn === OPS.save) stack.push(m);
    else if (fn === OPS.restore) m = stack.pop() || m;
    else if (fn === OPS.transform) m = mul(m, Array.from(args[0] && args[0].length ? args[0] : args));
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(m); if (args[0]) m = mul(m, Array.from(args[0])); }
    else if (fn === OPS.paintFormXObjectEnd) m = stack.pop() || m;
    else if (images.has(fn)) area += Math.abs(m[0] * m[3] - m[1] * m[2]);
  });
  return area / Math.max(1, (x1 - x0) * (y1 - y0));
}
