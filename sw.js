// Zorgt dat de app ook zonder internet opent. Met internet komt altijd de nieuwste versie van de website;
// alleen als dat niet lukt, wordt de bewaarde kopie gebruikt. Hier staan alleen bestanden van de app zelf,
// nooit documenten van de gebruiker.
const CACHE = 'pdf-beeld-studio-app';
const BESTANDEN = [
  './',
  'app.css',
  'app.js',
  'beeld.js',
  'help-teksten.js',
  'help.js',
  'icons/app-192.png',
  'icons/app-512.png',
  'icons/app-maskable-512.png',
  'icons/apple-touch-icon.png',
  'ocr.js',
  'versie.js',
  'lib/pdf-lib/dist/pdf-lib.esm.min.js',
  'lib/pdfjs-dist/build/pdf.min.mjs',
  'lib/pdfjs-dist/build/pdf.worker.min.mjs',
  'lib/pdfjs-dist/standard_fonts/FoxitDingbats.pfb',
  'lib/pdfjs-dist/standard_fonts/FoxitFixed.pfb',
  'lib/pdfjs-dist/standard_fonts/FoxitFixedBold.pfb',
  'lib/pdfjs-dist/standard_fonts/FoxitFixedBoldItalic.pfb',
  'lib/pdfjs-dist/standard_fonts/FoxitFixedItalic.pfb',
  'lib/pdfjs-dist/standard_fonts/FoxitSerif.pfb',
  'lib/pdfjs-dist/standard_fonts/FoxitSerifBold.pfb',
  'lib/pdfjs-dist/standard_fonts/FoxitSerifBoldItalic.pfb',
  'lib/pdfjs-dist/standard_fonts/FoxitSerifItalic.pfb',
  'lib/pdfjs-dist/standard_fonts/FoxitSymbol.pfb',
  'lib/pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf',
  'lib/pdfjs-dist/standard_fonts/LiberationSans-BoldItalic.ttf',
  'lib/pdfjs-dist/standard_fonts/LiberationSans-Italic.ttf',
  'lib/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf',
  'lib/pdfjs-dist/wasm/jbig2.wasm',
  'lib/pdfjs-dist/wasm/jbig2_nowasm_fallback.js',
  'lib/pdfjs-dist/wasm/openjpeg.wasm',
  'lib/pdfjs-dist/wasm/openjpeg_nowasm_fallback.js',
  'lib/pdfjs-dist/wasm/qcms_bg.wasm',
  'manifest.webmanifest',
  'lib/tesseract/nld.traineddata.gz',
  'lib/tesseract/tesseract-core-simd-lstm.wasm.js',
  'lib/tesseract/tesseract.esm.min.js',
  'lib/tesseract/worker.min.js',
];

const zonderVersie = (url) => { const u = new URL(url); u.search = ''; u.hash = ''; return u.href; };

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(BESTANDEN.map((pad) => new Request(pad, { cache: 'no-cache' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const sleutel = zonderVersie(request.url);
    try {
      const antwoord = await fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' });
      if (antwoord.ok) event.waitUntil(cache.put(sleutel, antwoord.clone()));
      return antwoord;
    } catch (fout) {
      const bewaard = await cache.match(sleutel);
      if (bewaard) return bewaard;
      throw fout;
    }
  })());
});
