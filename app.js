// PDF & Beeld Studio — draait volledig in de browser; bestanden worden nergens naartoe gestuurd.
// De bibliotheken staan in ./lib op deze eigen website (geen externe servers); zie lib/VERSIES.md.
import {
  IMAGE_ACCEPT, canWriteWebp, createCropper, encodeImage, extOf, isImageFile, mimeOf, pageSize, readImage, saveExt,
  stripImageExt, unrotateRect,
} from './beeld.js?v=1.8.2';   // versie gelijk houden aan index.html
import { OCR_DPI, imageCoverage, recognize, stopOcr } from './ocr.js?v=1.8.2';

(async () => {
  'use strict';

  const PDFJS_DIR = new URL('lib/pdfjs-dist/', document.baseURI).href;
  const PDFLIB_DIR = new URL('lib/pdf-lib/', document.baseURI).href;
  const COLORS = ['#0f6cbd', '#e8590c', '#2b8a3e', '#ae3ec9', '#c2255c', '#0c8599', '#b08800', '#5f3dc4'];
  const THUMB_W = 124, THUMB_H = 156;   // kader waarin een miniatuur past
  const VIEW_SCALE = 1.35;               // px per punt in de grote weergave (max.)
  const MAX_VIEW_PIXELS = 5e6;           // bovengrens per gerenderde pagina
  const LARGE_FILE_MB = 150;             // boven deze grootte eerst waarschuwen

  const $ = (id) => document.getElementById(id);
  const els = {
    empty: $('empty'), framed: $('framed'), framedLink: $('framedLink'),
    body: document.body, fileInput: $('fileInput'), fileName: $('fileName'), docInfo: $('docInfo'),
    btnAdd: $('btnAdd'), btnRotL: $('btnRotL'), btnRotR: $('btnRotR'), btnDelete: $('btnDelete'),
    btnUndo: $('btnUndo'), btnRedo: $('btnRedo'), btnClose: $('btnClose'), btnSave: $('btnSave'), btnSaveAs: $('btnSaveAs'),
    dropzone: $('dropzone'), btnPick: $('btnPick'), loadError: $('loadError'),
    sidebar: $('sidebar'), thumbs: $('thumbs'), appendZone: $('appendZone'), legendList: $('legendList'),
    viewer: $('viewer'), pages: $('pages'), pageIndicator: $('pageIndicator'),
    dropOverlay: $('dropOverlay'), dropTitle: $('dropTitle'), dropSub: $('dropSub'),
    busy: $('busy'), busyText: $('busyText'), toasts: $('toasts'),
    btnText: $('btnText'), btnSign: $('btnSign'), sigMenu: $('sigMenu'), sigList: $('sigList'),
    btnNewSig: $('btnNewSig'), btnAddDate: $('btnAddDate'),
    sigDialog: $('sigDialog'), sigPad: $('sigPad'), btnClearPad: $('btnClearPad'),
    sigTypeInput: $('sigTypeInput'), sigTypePreview: $('sigTypePreview'),
    sigImageInput: $('sigImageInput'), sigImagePreview: $('sigImagePreview'),
    sigRemember: $('sigRemember'), sigError: $('sigError'), btnSigCancel: $('btnSigCancel'), btnSigUse: $('btnSigUse'),
    pinRow: $('pinRow'), pinFields: $('pinFields'), sigUsePin: $('sigUsePin'), sigPin: $('sigPin'), sigPin2: $('sigPin2'),
    pinDialog: $('pinDialog'), pinInput: $('pinInput'), pinError: $('pinError'), btnPinOk: $('btnPinOk'), btnPinCancel: $('btnPinCancel'),
    btnLockSigs: $('btnLockSigs'), btnReturn: $('btnReturn'),
    returnDialog: $('returnDialog'), returnName: $('returnName'), returnHint: $('returnHint'), returnSuffixes: $('returnSuffixes'),
    btnReturnOk: $('btnReturnOk'), btnReturnCancel: $('btnReturnCancel'), returnBase: $('returnBase'),
    btnSearch: $('btnSearch'), searchBar: $('searchBar'), searchInput: $('searchInput'), searchCount: $('searchCount'),
    searchNote: $('searchNote'), btnSearchPrev: $('btnSearchPrev'), btnSearchNext: $('btnSearchNext'), btnSearchClose: $('btnSearchClose'),
    btnCrop: $('btnCrop'), cropBar: $('cropBar'), cropSize: $('cropSize'), btnCropOk: $('btnCropOk'), btnCropCancel: $('btnCropCancel'),
    btnRedact: $('btnRedact'), redactBar: $('redactBar'), btnRedactDone: $('btnRedactDone'), btnRedactHits: $('btnRedactHits'),
    ocrBar: $('ocrBar'), ocrText: $('ocrText'), btnOcr: $('btnOcr'), btnOcrClose: $('btnOcrClose'), btnOcrSearch: $('btnOcrSearch'), chipOcr: $('chipOcr'), chipRedact: $('chipRedact'),
    actions: $('actions'), titleExt: $('titleExt'), returnExt: $('returnExt'), chipCrop: $('chipCrop'),
    formatDialog: $('formatDialog'), formatSelect: $('formatSelect'), btnFormatOk: $('btnFormatOk'), btnFormatCancel: $('btnFormatCancel'),
  };

  // Beveiliging: niet werken binnen een frame van een andere website (tegen clickjacking).
  if (window.top !== window.self) {
    els.empty.hidden = true;
    els.framed.hidden = false;
    els.framedLink.href = location.href;
    return;
  }

  let pdfjsLib, PDFLib;
  try {
    [pdfjsLib, PDFLib] = await Promise.all([
      import(PDFJS_DIR + 'build/pdf.min.mjs'),
      import(PDFLIB_DIR + 'dist/pdf-lib.esm.min.js'),
    ]);
  } catch (err) {
    console.error(err);
    els.loadError.hidden = false;
    els.loadError.textContent = 'De onderdelen om PDF\'s te lezen konden niet worden geladen. Vernieuw de pagina.';
    els.btnPick.disabled = true;
    return;
  }
  pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_DIR + 'build/pdf.worker.min.mjs';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scrollBehavior = reduceMotion ? 'auto' : 'smooth';

  /* ---------------- Toestand ---------------- */
  const state = {
    files: new Map(),     // id -> { id, name, color, lib, pdf, pageCount }
    entries: [],          // pagina's in huidige volgorde
    selected: new Set(),  // entry-id's
    anchor: null,         // begin van shift-selectie
    focusId: null,        // laatst aangeklikte/actieve pagina
    current: null,        // pagina die in beeld is in de grote weergave
    sourceId: null,
    sourceHandle: null,   // verwijzing naar het bronbestand op schijf (alleen Edge/Chrome)
    redactTarget: null,   // bestand waarin de gelakte versie is bewaard; daar mag Bewaar wel in terugschrijven
    imageExt: null,       // is de bron een plaatje: het bestandstype waarin we bewaren ('jpg', 'png', …), of 'pdf'
    undo: [], redo: [],
    dirty: false,
    saving: false,
    activeAnno: null,     // { e, it }: geselecteerde handtekening of tekstvak
  };
  let nextFileId = 1, nextEntryId = 1, nextAnnoId = 1;
  // Koppeling met een andere tool op dit websiteadres (zie onderaan).
  const link = { active: false, wacht: 0, sessie: null, label: '', busy: false, bron: '' };
  const byEl = new WeakMap();
  const byId = new Map();

  /* ---------------- Bestandstoegang (File System Access API, Edge/Chrome) ---------------- */
  const fileHandles = new WeakMap();   // File -> FileSystemFileHandle
  const PDF_TYPE = { description: 'PDF-document', accept: { 'application/pdf': ['.pdf'] } };
  const OPEN_TYPES = [{ description: "PDF's en plaatjes", accept: { 'application/pdf': ['.pdf'], 'image/*': IMAGE_ACCEPT } }];
  const fsAccess = (fn) => typeof window[fn] === 'function' && window.isSecureContext && window.self === window.top;

  // Eén los plaatje blijft een plaatje. Zodra er pagina's bij komen, is het document een PDF.
  const isImageDoc = () => {
    if (state.entries.length !== 1 || !state.imageExt || state.imageExt === 'pdf') return false;
    const f = state.files.get(state.entries[0].fileId);
    return !!f.image && f.root === state.sourceId;
  };
  const docExt = () => (isImageDoc() ? state.imageExt : 'pdf');
  const nameWithoutExt = (n) => sanitizeName(mimeOf(extOf(n)) || isImageFile({ name: n, type: '' }) ? stripImageExt(n) : n);
  const docName = () => (isImageDoc() ? nameWithoutExt(els.fileName.value) : sanitizeName(els.fileName.value)) || defaultName();
  const defaultName = () => (isImageDoc() ? 'Plaatje' : 'Samengevoegd');
  // Komen naam en bestandstype overeen met het bronbestand? Dan schrijft Bewaar terug naar het origineel.
  // Een gelakte versie nooit vanzelf over het origineel heen: wat gelakt is, komt niet terug.
  const hasRedactions = () => state.entries.some((e) => e.annos.some((it) => it.type === 'redact'));
  const savesToOriginal = () => !!state.sourceHandle &&
    (!hasRedactions() || state.sourceHandle === state.redactTarget) &&
    nameWithoutExt(state.sourceHandle.name) === docName() &&
    (extOf(state.sourceHandle.name) || 'pdf').toLowerCase() === docExt().toLowerCase();

  async function openPicker() {
    if (!fsAccess('showOpenFilePicker')) { els.fileInput.click(); return; }
    let handles;
    try {
      handles = await window.showOpenFilePicker({ multiple: true, types: OPEN_TYPES, id: 'pdf-samenvoegen' });
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      els.fileInput.click();
      return;
    }
    addFiles(Promise.all(handles.map(async (h) => {
      try { const f = await h.getFile(); fileHandles.set(f, h); return f; } catch (_) { return null; }
    })).then((files) => files.filter(Boolean)));
  }

  /* ---------------- Hulpfuncties ---------------- */
  const isPdf = (f) => f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const pagesWord = (n) => plural(n, 'pagina', "pagina's");
  const indexOf = (e) => state.entries.indexOf(e);
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  const markDirty = () => { state.dirty = true; updateToolbar(); refreshSearch(); };

  function sanitizeName(s) {
    return String(s || '').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 180);
  }

  function toast(message, type = 'info', action) {
    const t = document.createElement('div');
    t.className = 'toast' + (type === 'error' ? ' error' : '');
    if (type === 'error') t.setAttribute('role', 'alert');
    const span = document.createElement('span');
    span.textContent = message;
    t.append(span);
    let timer;
    const remove = () => { clearTimeout(timer); t.remove(); };
    if (action) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = action.label;
      b.addEventListener('click', () => { remove(); action.run(); });
      t.append(b);
    }
    els.toasts.append(t);
    while (els.toasts.children.length > 3) els.toasts.firstElementChild.remove();
    timer = setTimeout(remove, type === 'error' ? 9000 : 4500);
  }

  function setBusy(on, text) {
    if (text) els.busyText.textContent = text;
    els.busy.classList.toggle('show', !!on);
  }

  /* ---------------- Renderen (pdf.js) ---------------- */
  const renderQueue = [];
  let rendering = 0;
  const MAX_PARALLEL = 3;

  function schedule(e, kind) {
    renderQueue.push([e, kind]);
    pump();
  }
  function pump() {
    while (rendering < MAX_PARALLEL && renderQueue.length) {
      const [e, kind] = renderQueue.shift();
      if (!e.alive || !e.visible[kind] || e.busy[kind] || e.rendered[kind] === e.rotation) continue;
      rendering++;
      render(e, kind).finally(() => { rendering--; pump(); });
    }
  }

  async function render(e, kind) {
    if (!e.alive || !e.visible[kind] || e.busy[kind] || e.rendered[kind] === e.rotation || e.failed[kind] === e.rotation) return;
    e.busy[kind] = true;
    const rot = e.rotation;
    const holder = kind === 'thumb' ? e.thumbFrame : e.viewEl;
    try {
      const file = state.files.get(e.fileId);
      const page = await file.pdf.getPage(e.pageIndex + 1);
      // Corrigeer de verhouding als pdf.js een andere paginagrootte ziet.
      const own = page.getViewport({ scale: 1 });
      if (Math.abs(own.width - e.w) > 1 || Math.abs(own.height - e.h) > 1) {
        e.w = own.width; e.h = own.height; layoutEntry(e);
      }
      if (kind === 'view' && file.hasForm && !e.formLoaded) {
        e.formLoaded = loadFormFields(e, page);
      }
      const totalRot = (page.rotate + rot) % 360;
      const unit = page.getViewport({ scale: 1, rotation: totalRot });
      const cssW = holder.clientWidth || (kind === 'thumb' ? THUMB_W : 800);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      let scale = (cssW * dpr) / unit.width;
      if (kind === 'view') scale = Math.min(scale, Math.sqrt(MAX_VIEW_PIXELS / (unit.width * unit.height)));
      const vp = page.getViewport({ scale, rotation: totalRot });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(vp.width));
      canvas.height = Math.max(1, Math.round(vp.height));
      // Grote weergave van formulieren: velden niet in het plaatje, ze worden er als invulvelden overheen gelegd.
      const annotationMode = kind === 'view' && file.hasForm
        ? pdfjsLib.AnnotationMode.ENABLE_FORMS : pdfjsLib.AnnotationMode.ENABLE;
      await page.render({ canvas, viewport: vp, annotationMode }).promise;
      if (e.alive && rot === e.rotation && e.visible[kind]) {
        const old = holder.querySelector('canvas');
        if (old) { old.width = 0; old.height = 0; old.remove(); }
        holder.append(canvas);
        e.rendered[kind] = rot;
      } else {
        canvas.width = 0; canvas.height = 0;
      }
    } catch (err) {
      e.failed[kind] = rot;
      if (e.alive) console.warn('Renderen mislukt', err);
    } finally {
      e.busy[kind] = false;
    }
    if (e.alive && e.visible[kind] && e.rendered[kind] !== e.rotation) schedule(e, kind);
  }

  function unload(e, kind) {
    const holder = kind === 'thumb' ? e.thumbFrame : e.viewEl;
    const c = holder.querySelector('canvas');
    if (c) { c.width = 0; c.height = 0; c.remove(); }
    e.rendered[kind] = null;
  }

  function makeObserver(kind, root, margin) {
    return new IntersectionObserver((items) => {
      for (const it of items) {
        const e = byEl.get(it.target);
        if (!e) continue;
        e.visible[kind] = it.isIntersecting;
        if (it.isIntersecting) schedule(e, kind);
        else unload(e, kind);
      }
    }, { root, rootMargin: margin });
  }
  const thumbObs = makeObserver('thumb', els.sidebar, '500px 0px');
  const viewObs = makeObserver('view', els.viewer, '1400px 0px');

  // Bij een flink andere vensterbreedte de grote pagina's scherp opnieuw renderen.
  let lastViewerWidth = 0, resizeTimer = 0;
  new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const w = els.viewer.clientWidth;
      if (!w) return;
      if (lastViewerWidth && Math.abs(w - lastViewerWidth) / lastViewerWidth > 0.2) {
        for (const e of state.entries) {
          if (e.visible.view && e.rendered.view !== null) { e.rendered.view = null; schedule(e, 'view'); }
        }
      }
      lastViewerWidth = w;
    }, 250);
  }).observe(els.viewer);

  /* ---------------- Pagina's ---------------- */
  function pageDims(p) {
    let box;
    try { box = p.getCropBox(); } catch (_) { box = p.getSize(); }
    let w = Math.abs(box.width) || 612, h = Math.abs(box.height) || 792;
    const r = (((p.getRotation().angle || 0) % 360) + 360) % 360;
    if (r === 90 || r === 270) [w, h] = [h, w];
    return { w, h };
  }

  function createEntry(file, pageIndex, dims) {
    const e = {
      id: nextEntryId++, fileId: file.id, pageIndex, w: dims.w, h: dims.h, rotation: 0, alive: true,
      rendered: { thumb: null, view: null }, busy: { thumb: false, view: false },
      visible: { thumb: false, view: false }, failed: { thumb: null, view: null },
    };
    const t = document.createElement('div');
    t.className = 'thumb';
    t.id = 'thumb-' + e.id;
    t.setAttribute('role', 'option');
    t.draggable = true;
    t.title = `${file.name} — pagina ${pageIndex + 1}`;
    const frame = document.createElement('div');
    frame.className = 'thumb-frame';
    const label = document.createElement('div');
    label.className = 'thumb-label';
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = file.color;
    const num = document.createElement('span');
    num.className = 'num';
    label.append(dot, num);
    t.append(frame, label);

    const v = document.createElement('div');
    v.className = 'page';

    e.thumbEl = t; e.thumbFrame = frame; e.numEl = num; e.viewEl = v;
    // Lagen voor formuliervelden en voor handtekeningen/tekstvakken (boven het paginaplaatje).
    e.annos = []; e.annoEls = new Map(); e.formFields = null; e.fieldEls = []; e.formLoaded = false;
    e.formLayer = makeLayer('form-layer');
    e.annoLayer = makeLayer('anno-layer');
    e.thumbAnnoLayer = makeLayer('anno-layer');
    e.hitLayer = makeLayer('hit-layer');   // gemarkeerde zoekresultaten
    v.append(e.hitLayer, e.formLayer, e.annoLayer);
    frame.append(e.thumbAnnoLayer);
    byEl.set(t, e); byEl.set(v, e); byId.set(e.id, e);
    layoutEntry(e);
    thumbObs.observe(t);
    viewObs.observe(v);
    return e;
  }

  function layoutEntry(e) {
    const swap = e.rotation % 180 !== 0;
    const w = swap ? e.h : e.w, h = swap ? e.w : e.h;
    const s = Math.min(THUMB_W / w, THUMB_H / h);
    e.thumbFrame.style.width = Math.round(w * s) + 'px';
    e.thumbFrame.style.height = Math.round(h * s) + 'px';
    e.viewEl.style.width = `min(100%, ${Math.round(w * VIEW_SCALE)}px)`;
    e.viewEl.style.aspectRatio = `${w} / ${h}`;
    // px per PDF-punt: paginabreedte (100cqw) gedeeld door de breedte in punten.
    const pt = `calc(100cqw / ${Math.round(w * 1000) / 1000})`;
    for (const layer of [e.hitLayer, e.formLayer, e.annoLayer, e.thumbAnnoLayer]) layer.style.setProperty('--pt', pt);
    e.viewEl.style.setProperty('--ar', String(w / h));
    repositionAnnos(e);
    positionFields(e);
    positionHits(e);
  }

  /* ================= Ondertekenen, tekstvakken en formulieren ================= */
  // Elke pagina heeft een "basisruimte": de pagina zoals pdf.js hem zonder extra draaiing toont, in PDF-punten,
  // met (0,0) linksboven. Handtekeningen, tekstvakken en formuliervelden worden daarin bewaard, zodat ze
  // netjes meedraaien als je de pagina draait. `rot` is de draaiing van de inhoud zelf in die basisruimte.
  const INK_BLACK = '#000000', INK_BLUE = '#1a3fa6';
  const TEXT_LINE = 1.2, TEXT_BASELINE = 0.94;   // regelhoogte en basislijn (in em), gelijk aan de CSS

  const viewDims = (e) => (e.rotation % 180 ? [e.h, e.w] : [e.w, e.h]);
  const contentDims = (it) => (it.rot % 180 ? [it.h, it.w] : [it.w, it.h]);
  const ptPx = (e) => (e.viewEl.clientWidth || 1) / viewDims(e)[0];
  const ptExpr = (n) => `calc(var(--pt) * ${Math.round(n * 100) / 100})`;

  function makeLayer(cls) {
    const d = document.createElement('div');
    d.className = 'layer ' + cls;
    return d;
  }
  // basisruimte -> huidige (gedraaide) weergave, en terug
  function b2v(e, x, y) {
    switch (e.rotation) {
      case 90: return [e.h - y, x];
      case 180: return [e.w - x, e.h - y];
      case 270: return [y, e.w - x];
      default: return [x, y];
    }
  }
  function v2b(e, x, y) {
    switch (e.rotation) {
      case 90: return [y, e.h - x];
      case 180: return [e.w - x, e.h - y];
      case 270: return [e.w - y, x];
      default: return [x, y];
    }
  }
  function mapRect(fn, e, r) {
    const [x1, y1] = fn(e, r.x, r.y), [x2, y2] = fn(e, r.x + r.w, r.y + r.h);
    return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
  }

  // Zet een vak (basisruimte) op de juiste plek in de weergave; de inhoud draait mee.
  function placeBox(e, boxEl, rect, rot, inner, sizeInner) {
    const r = mapRect(b2v, e, rect);
    boxEl.style.left = ptExpr(r.x);
    boxEl.style.top = ptExpr(r.y);
    boxEl.style.width = ptExpr(r.w);
    boxEl.style.height = ptExpr(r.h);
    if (!inner) return;
    inner.style.transform = `translate(-50%, -50%) rotate(${(rot + e.rotation) % 360}deg)`;
    if (sizeInner) {
      const [cw, ch] = rot % 180 ? [rect.h, rect.w] : [rect.w, rect.h];
      inner.style.width = ptExpr(cw);
      inner.style.height = ptExpr(ch);
    }
  }

  /* ---------- Handtekeningen en tekstvakken op de pagina ---------- */
  function toolBtn(label, title, action, extraClass) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'anno-tool' + (extraClass ? ' ' + extraClass : '');
    b.textContent = label;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.dataset.action = action;
    return b;
  }

  function buildAnnoEl(e, it, interactive) {
    const box = document.createElement('div');
    box.className = `anno anno-${it.type}`;
    let inner;
    if (it.type === 'sig') {
      inner = document.createElement('img');
      inner.src = it.src;
      inner.alt = 'Handtekening';
      inner.draggable = false;
    } else if (it.type === 'text') {
      inner = document.createElement('div');
      inner.textContent = it.text;
      inner.style.fontSize = ptExpr(it.size);
      inner.style.color = it.color;
    }
    if (inner) {
      inner.className = 'anno-inner';
      box.append(inner);
    }
    if (interactive) {
      box.dataset.id = String(it.id);
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', { sig: 'Handtekening', redact: 'Gelakt vlak' }[it.type] || `Tekstvak: ${it.text}`);
      const tools = document.createElement('div');
      tools.className = 'anno-tools';
      if (it.type === 'text') {
        tools.append(
          toolBtn('A−', 'Kleinere letters', 'smaller'),
          toolBtn('A+', 'Grotere letters', 'bigger'),
          toolBtn('●', 'Andere kleur (zwart/blauw)', 'color', it.color === INK_BLUE ? '' : 'swatch-blue'),
          toolBtn('Bewerk', 'Tekst bewerken', 'edit'),
        );
      }
      tools.append(toolBtn('✕', 'Verwijderen', 'delete'));
      box.append(tools);
      if (it.type !== 'text') {
        const h = document.createElement('div');
        h.className = 'anno-handle';
        h.title = 'Sleep om groter of kleiner te maken';
        box.append(h);
      }
    }
    placeBox(e, box, it, it.rot, inner, it.type === 'sig');
    return { box, inner };
  }

  // Gelakte vlakken liggen altijd bovenop, op het scherm en in het bewaarde bestand.
  const drawOrder = (annos) => [...annos.filter((it) => it.type !== 'redact'), ...annos.filter((it) => it.type === 'redact')];

  function refreshThumbAnnos(e) {
    e.thumbAnnoLayer.replaceChildren(...drawOrder(e.annos).map((it) => buildAnnoEl(e, it, false).box));
  }

  function renderAnnos(e) {
    if (editing) finishEditing();   // eerst de getypte tekst vastleggen, anders gaat die verloren
    e.annoEls = new Map();
    const boxes = [];
    for (const it of drawOrder(e.annos)) {
      const v = buildAnnoEl(e, it, true);
      if (state.activeAnno && state.activeAnno.it === it) v.box.classList.add('active');
      e.annoEls.set(it.id, v);
      boxes.push(v.box);
    }
    e.annoLayer.replaceChildren(...boxes);
    refreshThumbAnnos(e);
  }

  function repositionAnnos(e) {
    if (!e.annoEls) return;
    for (const it of e.annos) {
      const v = e.annoEls.get(it.id);
      if (v) placeBox(e, v.box, it, it.rot, v.inner, it.type === 'sig');
    }
    refreshThumbAnnos(e);
  }

  // Meet een tekstvak na (de breedte volgt de tekst) en pas het vak aan.
  function measureText(e, it) {
    const v = e.annoEls.get(it.id);
    if (!v) return;
    const px = ptPx(e);
    const cw = Math.max(v.inner.offsetWidth / px, it.size * 0.5);
    const ch = Math.max(v.inner.offsetHeight / px, it.size * TEXT_LINE);
    [it.w, it.h] = it.rot % 180 ? [ch, cw] : [cw, ch];
    placeBox(e, v.box, it, it.rot, v.inner, false);
  }

  function setActiveAnno(e, it) {
    const prev = state.activeAnno;
    if (prev && prev.it !== it) {
      if (editing && editing.it === prev.it) finishEditing();
      const pv = prev.e.annoEls.get(prev.it.id);
      if (pv) pv.box.classList.remove('active');
    }
    state.activeAnno = it ? { e, it } : null;
    if (it) {
      const v = e.annoEls.get(it.id);
      if (v) v.box.classList.add('active');
    }
  }

  function removeAnno(e, it, withUndo = true) {
    if (withUndo) pushUndo(snapshot());
    if (editing && editing.it === it) editing = null;
    if (state.activeAnno && state.activeAnno.it === it) state.activeAnno = null;
    e.annos = e.annos.filter((x) => x !== it);
    renderAnnos(e);
    markDirty();
  }

  // De pagina waarop een nieuw item komt: de pagina die nu in beeld is.
  function placementTarget() {
    if (!els.viewer.clientHeight) {
      toast('Maak het venster breder om te ondertekenen of tekst toe te voegen.', 'error');
      return null;
    }
    updateCurrent();
    return state.current || state.entries[0] || null;
  }

  function visibleCenter(e) {
    const pr = e.viewEl.getBoundingClientRect(), vr = els.viewer.getBoundingClientRect();
    const px = pr.width / viewDims(e)[0];
    const top = Math.max(pr.top, vr.top), bottom = Math.min(pr.bottom, vr.bottom);
    const cy = top < bottom ? (top + bottom) / 2 : pr.top + pr.height / 2;
    return [pr.width / 2 / px, (cy - pr.top) / px];
  }

  // Voeg een item toe, rechtop en gecentreerd in het zichtbare deel van de pagina. cw/ch in punten.
  function addAnno(e, it, cw, ch) {
    finishEditing();
    stopRedacting();
    const [Wv, Hv] = viewDims(e);
    const [cx, cy] = visibleCenter(e);
    const w = Math.min(cw, Wv), h = Math.min(ch, Hv);
    const vr = { x: clamp(cx - w / 2, 0, Wv - w), y: clamp(cy - h / 2, 0, Hv - h), w, h };
    it.id = nextAnnoId++;
    it.rot = (360 - e.rotation) % 360;
    Object.assign(it, mapRect(v2b, e, vr));
    pushUndo(snapshot());
    e.annos.push(it);
    renderAnnos(e);
    setActiveAnno(e, it);
    markDirty();
    return it;
  }

  function addTextAnno(text) {
    const e = placementTarget();
    if (!e) return;
    const it = addAnno(e, { type: 'text', text, size: 12, color: INK_BLACK }, Math.max(40, text.length * 6.5), 12 * TEXT_LINE);
    measureText(e, it);
    refreshThumbAnnos(e);
    if (!text) startEditing(e, it, true);
  }

  function placeSignature(sig) {
    const e = placementTarget();
    if (!e) return;
    const [Wv] = viewDims(e);
    const aspect = sig.w / sig.h || 3;
    let cw = Math.min(170, Wv * 0.45), ch = cw / aspect;
    if (ch > 80) { ch = 80; cw = ch * aspect; }
    addAnno(e, { type: 'sig', src: sig.src }, cw, ch);
    toast('Sleep de handtekening naar de juiste plek. Met het bolletje rechtsonder maak je hem groter of kleiner.');
  }

  /* Tekst bewerken */
  let editing = null;   // { e, it, before }
  function startEditing(e, it, isNew) {
    const v = e.annoEls.get(it.id);
    if (!v || it.type !== 'text') return;
    setActiveAnno(e, it);
    editing = { e, it, before: isNew ? null : snapshot() };
    v.box.classList.add('editing');
    v.inner.contentEditable = 'plaintext-only';
    if (v.inner.contentEditable !== 'plaintext-only') v.inner.contentEditable = 'true';
    v.inner.dataset.placeholder = 'Typ hier…';
    v.inner.classList.toggle('empty', !it.text);
    v.inner.focus();
    const range = document.createRange();
    range.selectNodeContents(v.inner);
    if (!isNew) range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
  function finishEditing() {
    if (!editing) return;
    const { e, it, before } = editing;
    editing = null;
    const v = e.annoEls.get(it.id);
    const text = v ? v.inner.innerText.replace(/\r/g, '').replace(/\t/g, '    ').replace(/\n+$/, '') : it.text;
    if (v) {
      v.inner.contentEditable = 'false';
      v.inner.classList.remove('empty');
      v.box.classList.remove('editing');
    }
    if (!text.trim()) { removeAnno(e, it, !!before); return; }
    if (text !== it.text) {
      if (before) pushUndo(before);
      it.text = text;
      markDirty();
    }
    if (v) {
      v.inner.textContent = it.text;
      v.box.setAttribute('aria-label', `Tekstvak: ${it.text}`);
      measureText(e, it);
    }
    refreshThumbAnnos(e);
  }

  function annoTool(action, e, it) {
    if (action === 'delete') { removeAnno(e, it); return; }
    if (action === 'edit') { startEditing(e, it, false); return; }
    pushUndo(snapshot());
    const v = e.annoEls.get(it.id);
    if (action === 'smaller' || action === 'bigger') {
      it.size = clamp(Math.round(it.size * (action === 'bigger' ? 1.15 : 1 / 1.15) * 2) / 2, 6, 96);
      v.inner.style.fontSize = ptExpr(it.size);
      measureText(e, it);
    } else if (action === 'color') {
      it.color = it.color === INK_BLUE ? INK_BLACK : INK_BLUE;
      v.inner.style.color = it.color;
      v.box.querySelector('[data-action="color"]').classList.toggle('swatch-blue', it.color !== INK_BLUE);
    }
    refreshThumbAnnos(e);
    markDirty();
  }

  function nudgeAnno(e, it, dx, dy) {
    const [Wv, Hv] = viewDims(e);
    const vr = mapRect(b2v, e, it);
    pushUndo(snapshot());
    vr.x = clamp(vr.x + dx, 0, Wv - vr.w);
    vr.y = clamp(vr.y + dy, 0, Hv - vr.h);
    Object.assign(it, mapRect(v2b, e, vr));
    const v = e.annoEls.get(it.id);
    if (v) placeBox(e, v.box, it, it.rot, v.inner, it.type === 'sig');
    refreshThumbAnnos(e);
    markDirty();
  }

  const annoFromEl = (el) => {
    const boxEl = el && el.closest && el.closest('.anno');
    const pageEl = boxEl && boxEl.closest('.page');
    const e = pageEl && byEl.get(pageEl);
    const it = e && e.annos.find((x) => String(x.id) === boxEl.dataset.id);
    return it ? { e, it, boxEl } : null;
  };

  /* Slepen en schalen */
  let annoDrag = null;
  els.pages.addEventListener('pointerdown', (ev) => {
    const hit = annoFromEl(ev.target);
    if (!hit) return;
    const { e, it, boxEl } = hit;
    if (ev.target.closest('.anno-tools')) { ev.preventDefault(); return; }   // knoppen: focus houden, actie bij klik
    const onHandle = !!ev.target.closest('.anno-handle');
    if (editing && editing.it === it && !onHandle) return;                   // tijdens bewerken: cursor plaatsen
    if (ev.button !== 0) return;
    ev.preventDefault();
    const wasActive = !!state.activeAnno && state.activeAnno.it === it;
    setActiveAnno(e, it);
    annoDrag = {
      e, it, wasActive, resize: onHandle, pointerId: ev.pointerId,
      startX: ev.clientX, startY: ev.clientY, origV: mapRect(b2v, e, it), px: ptPx(e), moved: false,
    };
    try { boxEl.setPointerCapture(ev.pointerId); } catch (_) { /* geen actieve aanwijzer: slepen werkt dan via bubbling */ }
  });
  els.pages.addEventListener('pointermove', (ev) => {
    const d = annoDrag;
    if (!d || ev.pointerId !== d.pointerId) return;
    const dxp = ev.clientX - d.startX, dyp = ev.clientY - d.startY;
    if (!d.moved && Math.hypot(dxp, dyp) < 3) return;
    if (!d.moved) { d.moved = true; pushUndo(snapshot()); }
    const { e, it } = d;
    const [Wv, Hv] = viewDims(e);
    const dx = dxp / d.px, dy = dyp / d.px;
    let vr;
    if (d.resize && it.type === 'redact') {
      vr = {
        x: d.origV.x, y: d.origV.y,
        w: clamp(d.origV.w + dx, 4, Wv - d.origV.x), h: clamp(d.origV.h + dy, 4, Hv - d.origV.y),
      };
    } else if (d.resize) {
      const ratio = d.origV.h / d.origV.w;
      const w = Math.min(Math.max(24, d.origV.w + dx), Wv - d.origV.x, (Hv - d.origV.y) / ratio);
      vr = { x: d.origV.x, y: d.origV.y, w, h: w * ratio };
    } else {
      vr = {
        x: clamp(d.origV.x + dx, 0, Wv - d.origV.w), y: clamp(d.origV.y + dy, 0, Hv - d.origV.h),
        w: d.origV.w, h: d.origV.h,
      };
    }
    Object.assign(it, mapRect(v2b, e, vr));
    const v = e.annoEls.get(it.id);
    if (v) placeBox(e, v.box, it, it.rot, v.inner, it.type === 'sig');
  });
  function endAnnoDrag(ev) {
    const d = annoDrag;
    if (!d || ev.pointerId !== d.pointerId) return;
    annoDrag = null;
    if (d.moved) { refreshThumbAnnos(d.e); markDirty(); }
    else if (ev.type === 'pointerup' && d.it.type === 'text' && d.wasActive) startEditing(d.e, d.it, false);
  }
  els.pages.addEventListener('pointerup', endAnnoDrag);
  els.pages.addEventListener('pointercancel', endAnnoDrag);
  els.pages.addEventListener('dblclick', (ev) => {
    const hit = annoFromEl(ev.target);
    if (hit && hit.it.type === 'text' && !editing) startEditing(hit.e, hit.it, false);
  });
  els.pages.addEventListener('input', (ev) => {
    if (!editing || !ev.target.classList || !ev.target.classList.contains('anno-inner')) return;
    ev.target.classList.toggle('empty', !ev.target.textContent);
    measureText(editing.e, editing.it);
  });
  els.pages.addEventListener('focusout', (ev) => {
    if (!editing) return;
    const v = editing.e.annoEls.get(editing.it.id);
    if (v && ev.target === v.inner && !(ev.relatedTarget && v.box.contains(ev.relatedTarget))) finishEditing();
  });
  // Plakken in een tekstvak altijd als platte tekst: geen opmaak, afbeeldingen of links.
  els.pages.addEventListener('paste', (ev) => {
    const inner = editing && ev.target.closest && ev.target.closest('.anno-inner');
    if (!inner) return;
    ev.preventDefault();
    const text = ((ev.clipboardData && ev.clipboardData.getData('text/plain')) || '')
      .replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
    const sel = window.getSelection();
    if (!text || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    inner.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // Iets anders dan bestanden in een tekstvak slepen: niet toestaan (zou opmaak kunnen meenemen).
  els.pages.addEventListener('drop', (ev) => {
    if (editing && ev.target.closest && ev.target.closest('.anno-inner') && !hasFiles(ev)) ev.preventDefault();
  });

  /* ---------- Lakken ---------- */
  // Een gelakt vlak is een item op de pagina, net als een handtekening. Bij het bewaren wordt de hele
  // pagina een plaatje met het vlak erin getekend, zodat de tekst eronder niet meer in het bestand zit.
  let redactDraw = null;   // { e, el, pointerId, x, y, px }
  let redactExplained = false;

  function explainRedaction() {
    if (redactExplained) return;
    redactExplained = true;
    toast('Bij het bewaren wordt een gelakte pagina een plaatje. De tekst onder het zwart is dan echt weg, maar de pagina is ook niet meer doorzoekbaar.');
  }

  function startRedacting() {
    if (!state.entries.length || crop) return;
    if (!els.viewer.clientHeight) { toast('Maak het venster breder om te lakken.', 'error'); return; }
    finishEditing();
    setActiveAnno(null, null);
    closeSigMenu();
    els.body.classList.add('redacting');
    els.btnRedact.setAttribute('aria-pressed', 'true');
    els.redactBar.hidden = false;
    explainRedaction();
  }
  function stopRedacting() {
    if (redactDraw) { redactDraw.el.remove(); redactDraw = null; }
    els.body.classList.remove('redacting');
    els.btnRedact.setAttribute('aria-pressed', 'false');
    els.redactBar.hidden = true;
  }
  const isRedacting = () => els.body.classList.contains('redacting');

  // Plek van de aanwijzer op de pagina, in punten van de huidige weergave.
  function pointOnPage(e, ev) {
    const r = e.viewEl.getBoundingClientRect(), [Wv, Hv] = viewDims(e);
    return [clamp((ev.clientX - r.left) / r.width * Wv, 0, Wv), clamp((ev.clientY - r.top) / r.height * Hv, 0, Hv)];
  }
  const boxBetween = (d, x, y) => ({ x: Math.min(d.x, x), y: Math.min(d.y, y), w: Math.abs(x - d.x), h: Math.abs(y - d.y) });

  els.pages.addEventListener('pointerdown', (ev) => {
    if (!isRedacting() || ev.button !== 0 || redactDraw || ev.target.closest('.anno-redact')) return;
    const pageEl = ev.target.closest('.page'), e = pageEl && byEl.get(pageEl);
    if (!e) return;
    ev.preventDefault();
    ev.stopPropagation();
    setActiveAnno(null, null);
    const [x, y] = pointOnPage(e, ev);
    const el = document.createElement('div');
    el.className = 'redact-draw';
    pageEl.append(el);
    redactDraw = { e, el, pointerId: ev.pointerId, x, y };
    try { pageEl.setPointerCapture(ev.pointerId); } catch (_) { /* dan via bubbling */ }
  }, true);
  els.pages.addEventListener('pointermove', (ev) => {
    const d = redactDraw;
    if (!d || ev.pointerId !== d.pointerId) return;
    const b = boxBetween(d, ...pointOnPage(d.e, ev)), [Wv, Hv] = viewDims(d.e);
    d.el.style.left = `${b.x / Wv * 100}%`;
    d.el.style.top = `${b.y / Hv * 100}%`;
    d.el.style.width = `${b.w / Wv * 100}%`;
    d.el.style.height = `${b.h / Hv * 100}%`;
  });
  function endRedactDraw(ev) {
    const d = redactDraw;
    if (!d || ev.pointerId !== d.pointerId) return;
    redactDraw = null;
    d.el.remove();
    if (ev.type !== 'pointerup' || !d.e.alive) return;
    const b = boxBetween(d, ...pointOnPage(d.e, ev));
    if (b.w < 2 || b.h < 2) return;   // een klik, geen vlak
    pushUndo(snapshot());
    d.e.annos.push({ id: nextAnnoId++, type: 'redact', rot: 0, ...mapRect(v2b, d.e, b) });
    renderAnnos(d.e);
    markDirty();
  }
  els.pages.addEventListener('pointerup', endRedactDraw);
  els.pages.addEventListener('pointercancel', endRedactDraw);

  const isRedacted = (e, r) => e.annos.some((it) => it.type === 'redact' &&
    it.x <= r.x + 0.5 && it.y <= r.y + 0.5 && it.x + it.w >= r.x + r.w - 0.5 && it.y + it.h >= r.y + r.h - 0.5);

  // Alle zoekresultaten in één keer lakken, met wat ruimte eromheen.
  function redactHits() {
    if (search.busy || search.pendingFresh) return;
    const found = state.entries.filter((e) => search.hits.has(e));
    if (!found.length) return;
    finishEditing();
    pushUndo(snapshot());
    let n = 0;
    for (const e of found) {
      for (const h of search.hits.get(e)) {
        n++;
        for (const r of h.rects) {
          if (isRedacted(e, r)) continue;
          const pad = clamp(Math.min(r.w, r.h) * 0.15, 1, 4);
          const x = Math.max(0, r.x - pad), y = Math.max(0, r.y - pad / 2);
          e.annos.push({
            id: nextAnnoId++, type: 'redact', rot: 0, x, y,
            w: Math.min(e.w, r.x + r.w + pad) - x, h: Math.min(e.h, r.y + r.h + pad / 2) - y,
          });
        }
      }
      renderAnnos(e);
    }
    markDirty();
    explainRedaction();
    toast(`${plural(n, 'resultaat', 'resultaten')} gelakt. Kijk na of er niets is overgeslagen.`, 'info', { label: 'Herstel', run: undo });
  }

  /* ---------- Formuliervelden ---------- */
  async function loadFormFields(e, page) {
    let annots;
    try { annots = await page.getAnnotations({ intent: 'display' }); } catch (err) { console.warn(err); return; }
    if (!e.alive && !state.entries.includes(e)) return;
    const vp = page.getViewport({ scale: 1 });   // basisruimte
    const fields = [];
    for (const a of annots) {
      if (a.annotationType !== pdfjsLib.AnnotationType.WIDGET || !a.fieldName || a.hidden) continue;
      if (a.fieldType === 'Sig' || a.pushButton) continue;
      const [x1, y1] = vp.convertToViewportPoint(a.rect[0], a.rect[1]);
      const [x2, y2] = vp.convertToViewportPoint(a.rect[2], a.rect[3]);
      const box = { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
      if (box.w < 3 || box.h < 3) continue;
      fields.push({ a, box });
    }
    e.formFields = fields;
    renderFormFields(e);
  }

  function renderFormFields(e) {
    const rec = state.files.get(e.fileId);
    e.fieldEls = [];
    const boxes = [];
    for (const f of e.formFields || []) {
      const ctl = makeFieldControl(rec, f);
      if (!ctl) continue;
      const box = document.createElement('div');
      box.className = 'field';
      box.append(ctl);
      placeBox(e, box, f.box, 0, ctl, true);
      e.fieldEls.push({ box, ctl, f });
      boxes.push(box);
    }
    e.formLayer.replaceChildren(...boxes);
  }

  function positionFields(e) {
    for (const x of e.fieldEls || []) placeBox(e, x.box, x.f.box, 0, x.ctl, true);
  }

  function makeFieldControl(rec, f) {
    const a = f.a, name = a.fieldName;
    const cur = rec.formValues.has(name) ? rec.formValues.get(name) : a.fieldValue;
    const da = a.defaultAppearanceData && a.defaultAppearanceData.fontSize;
    const fontSize = da > 0 ? da : clamp(f.box.h * 0.62, 6, 12);
    let el;
    if (a.fieldType === 'Tx') {
      el = document.createElement(a.multiLine ? 'textarea' : 'input');
      if (!a.multiLine) el.type = 'text';
      el.value = typeof cur === 'string' ? cur : '';
      if (a.maxLen > 0) el.maxLength = a.maxLen;
      el.style.fontSize = ptExpr(fontSize);
      el.style.textAlign = ['left', 'center', 'right'][a.textAlignment] || 'left';
      el.addEventListener('input', () => setFieldValue(rec, name, el.value, el));
    } else if (a.fieldType === 'Btn' && a.checkBox) {
      el = document.createElement('input');
      el.type = 'checkbox';
      el.dataset.on = a.exportValue;
      el.checked = cur === a.exportValue;
      el.addEventListener('change', () => setFieldValue(rec, name, el.checked ? a.exportValue : 'Off', el));
    } else if (a.fieldType === 'Btn' && a.radioButton) {
      el = document.createElement('input');
      el.type = 'radio';
      el.name = `veld-${rec.id}-${name}`;
      el.value = a.buttonValue;
      el.checked = cur === a.buttonValue;
      el.addEventListener('change', () => { if (el.checked) setFieldValue(rec, name, a.buttonValue, el); });
    } else if (a.fieldType === 'Ch') {
      el = document.createElement('select');
      const vals = Array.isArray(cur) ? cur : (cur != null ? [cur] : []);
      if (a.combo) el.append(new Option('', ''));
      for (const o of a.options || []) {
        const opt = new Option(o.displayValue, o.displayValue);
        opt.selected = vals.includes(o.exportValue) || vals.includes(o.displayValue);
        el.append(opt);
      }
      el.style.fontSize = ptExpr(fontSize);
      el.addEventListener('change', () => setFieldValue(rec, name, el.value, el));
    } else {
      return null;
    }
    el.classList.add('field-ctl');
    el.disabled = !!a.readOnly;
    el.setAttribute('aria-label', a.alternativeText || name);
    if (a.alternativeText) el.title = a.alternativeText;
    if (!rec.formInputs.has(name)) rec.formInputs.set(name, new Set());
    rec.formInputs.get(name).add(el);
    return el;
  }

  // Hetzelfde veld kan op meer plekken staan: houd ze gelijk.
  function setFieldValue(rec, name, value, src) {
    rec.formValues.set(name, value);
    for (const other of rec.formInputs.get(name) || []) {
      if (other === src || !other.isConnected) continue;
      if (other.type === 'checkbox') other.checked = value === other.dataset.on;
      else if (other.type === 'radio') other.checked = other.value === value;
      else other.value = value;
    }
    markDirty();
  }

  /* ---------- Handtekeningen maken en lokaal bewaren ---------- */
  // Bewaard in localStorage van deze website, dus alleen in deze browser op dit apparaat.
  // Met een pincode of wachtwoord wordt de handtekening versleuteld bewaard:
  // AES-GCM 256 bit, met een sleutel afgeleid via PBKDF2-SHA256 (600.000 rondes, eigen salt per handtekening).
  const SIG_KEY = 'pdf-samenvoegen:handtekeningen';
  const MAX_SIGS = 8;
  const PIN_MIN = 6;
  const PBKDF2_ITER = 600000;
  const PNG_PREFIX = 'data:image/png;base64,';
  const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
  const sessionSigs = [];       // gebruikt maar niet bewaard
  const unlocked = new Map();   // id -> ontsleutelde afbeelding; alleen in het geheugen, tot het tabblad sluit
  const canEncrypt = () => !!(window.isSecureContext && window.crypto && window.crypto.subtle);

  // Strenge controle van alles wat uit de opslag komt (die kan door iets anders zijn aangepast).
  const validDim = (n) => Number.isInteger(n) && n > 0 && n <= 4000;
  const isB64 = (s, maxLen) => typeof s === 'string' && s.length > 0 && s.length <= maxLen && s.length % 4 === 0 && B64_RE.test(s);
  // Alleen echte PNG-afbeeldingen ('iVBORw0KGgo' = de vaste PNG-kop) van redelijke grootte.
  const isPngDataUrl = (s) => typeof s === 'string' && s.startsWith(PNG_PREFIX + 'iVBORw0KGgo') && isB64(s.slice(PNG_PREFIX.length), 3e6);

  function validStoredSig(s) {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !/^[a-z0-9]{4,40}$/i.test(s.id)) return false;
    if (!validDim(s.w) || !validDim(s.h)) return false;
    if (s.enc) {
      const e = s.enc;
      return !('src' in s) && e.v === 1 && Number.isInteger(e.iter) && e.iter >= 100000 && e.iter <= 5000000
        && isB64(e.salt, 24) && e.salt.length === 24 && isB64(e.iv, 16) && e.iv.length === 16 && isB64(e.data, 4.2e6);
    }
    return isPngDataUrl(s.src);
  }

  function loadSigs() {
    try {
      const list = JSON.parse(localStorage.getItem(SIG_KEY) || '[]');
      return Array.isArray(list) ? list.filter(validStoredSig).slice(0, MAX_SIGS) : [];
    } catch (_) {
      return [];
    }
  }
  function storeSigs(list) {
    try { localStorage.setItem(SIG_KEY, JSON.stringify(list.slice(0, MAX_SIGS))); return true; } catch (_) { return false; }
  }

  /* Versleuteling (Web Crypto, ingebouwd in de browser) */
  const toB64 = (u8) => {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const utf8 = (s) => new TextEncoder().encode(s);

  async function deriveKey(pin, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', utf8(pin.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
  }
  async function encryptSig(sig, pin) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(pin, salt, PBKDF2_ITER);
    // Het id wordt meegewogen, zodat versleutelde gegevens niet tussen handtekeningen kunnen worden verwisseld.
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(sig.id) }, key, utf8(sig.src)));
    return { id: sig.id, w: sig.w, h: sig.h, enc: { v: 1, iter: PBKDF2_ITER, salt: toB64(salt), iv: toB64(iv), data: toB64(data) } };
  }
  // Geeft de afbeelding terug, of null bij een verkeerde code of aangepaste gegevens.
  async function decryptSig(stored, pin) {
    try {
      const e = stored.enc;
      const key = await deriveKey(pin, fromB64(e.salt), e.iter);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(e.iv), additionalData: utf8(stored.id) }, key, fromB64(e.data));
      const src = new TextDecoder().decode(plain);
      return isPngDataUrl(src) ? src : null;
    } catch (_) {
      return null;
    }
  }

  // Laatste controle voor gebruik: is het echt een leesbare afbeelding met de opgegeven afmetingen?
  async function verifySigImage(sig) {
    if (!isPngDataUrl(sig.src)) return false;
    const img = new Image();
    img.src = sig.src;
    try { await img.decode(); } catch (_) { return false; }
    return img.naturalWidth === sig.w && img.naturalHeight === sig.h;
  }
  async function useSignature(sig) {
    if (!(await verifySigImage(sig))) {
      toast('Deze bewaarde handtekening is beschadigd of aangepast en wordt niet gebruikt. Verwijder hem en maak een nieuwe.', 'error');
      return;
    }
    placeSignature(sig);
  }

  function renderSigList() {
    const rows = [
      ...sessionSigs.map((sig) => ({ sig, saved: false, locked: false, secured: false })),
      ...loadSigs().map((s) => {
        if (!s.enc) return { sig: s, saved: true, locked: false, secured: false };
        if (unlocked.has(s.id)) return { sig: { id: s.id, w: s.w, h: s.h, src: unlocked.get(s.id) }, saved: true, locked: false, secured: true };
        return { sig: s, saved: true, locked: true, secured: true };
      }),
    ];
    els.btnLockSigs.hidden = unlocked.size === 0;
    if (!rows.length) {
      const p = document.createElement('p');
      p.className = 'menu-empty';
      p.textContent = 'Nog geen handtekening.';
      els.sigList.replaceChildren(p);
      return;
    }
    els.sigList.replaceChildren(...rows.map(({ sig, saved, locked, secured }) => {
      const row = document.createElement('div');
      row.className = 'sig-item';
      const use = document.createElement('button');
      use.type = 'button';
      use.className = 'sig-use';
      use.setAttribute('role', 'menuitem');
      if (locked) {
        use.classList.add('sig-locked');
        const t = document.createElement('span');
        t.textContent = '🔒 Beveiligde handtekening';
        const sub = document.createElement('small');
        sub.textContent = 'Klik en voer je code in';
        use.append(t, sub);
        use.setAttribute('aria-label', 'Beveiligde handtekening ontgrendelen en plaatsen');
        use.addEventListener('click', () => { closeSigMenu(); openPinDialog(sig); });
      } else {
        const img = document.createElement('img');
        img.src = sig.src;
        img.alt = '';
        use.append(img);
        use.setAttribute('aria-label', 'Plaats deze handtekening');
        if (secured) use.title = 'Beveiligd; ontgrendeld tot je dit tabblad sluit';
        use.addEventListener('click', () => { closeSigMenu(); useSignature(sig); });
      }
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'sig-del';
      del.textContent = '✕';
      del.title = saved ? 'Verwijder van dit apparaat' : 'Verwijder';
      del.setAttribute('aria-label', del.title);
      del.addEventListener('click', () => {
        if (saved) {
          if (!confirm('Deze handtekening van dit apparaat verwijderen?')) return;
          storeSigs(loadSigs().filter((s) => s.id !== sig.id));
          unlocked.delete(sig.id);
        } else {
          sessionSigs.splice(sessionSigs.indexOf(sig), 1);
        }
        renderSigList();
      });
      row.append(use, del);
      return row;
    }));
  }

  /* Pincode invoeren om een beveiligde handtekening te gebruiken */
  let pinTarget = null, pinFails = 0;
  function openPinDialog(stored) {
    if (!canEncrypt()) {
      toast('Beveiligde handtekeningen kunnen alleen via een beveiligde (https) verbinding worden geopend.', 'error');
      return;
    }
    pinTarget = stored;
    els.pinInput.value = '';
    els.pinError.hidden = true;
    els.pinDialog.showModal();
    els.pinInput.focus();
  }
  async function submitPin() {
    if (!pinTarget || els.btnPinOk.classList.contains('busy') || !els.pinInput.value) return;
    const pin = els.pinInput.value;
    const target = pinTarget;
    els.btnPinOk.classList.add('busy');
    els.btnPinOk.textContent = 'Controleren…';
    const src = await decryptSig(target, pin);
    if (!src) {
      // Na elke verkeerde poging iets langer wachten (tegen raden).
      pinFails++;
      const secs = Math.min(pinFails, 10);
      els.pinError.textContent = `Onjuiste code. Je kunt het over ${secs} ${secs === 1 ? 'seconde' : 'seconden'} opnieuw proberen.`;
      els.pinError.hidden = false;
      els.pinInput.select();
      setTimeout(() => { els.btnPinOk.classList.remove('busy'); els.btnPinOk.textContent = 'Ontgrendel'; }, secs * 1000);
      return;
    }
    pinFails = 0;
    unlocked.set(target.id, src);
    els.btnPinOk.classList.remove('busy');
    els.btnPinOk.textContent = 'Ontgrendel';
    els.pinInput.value = '';
    els.pinDialog.close();
    useSignature({ id: target.id, w: target.w, h: target.h, src });
    // Gemak: dezelfde code ook proberen op andere beveiligde handtekeningen.
    for (const s of loadSigs()) {
      if (s.enc && !unlocked.has(s.id)) {
        const other = await decryptSig(s, pin);
        if (other) unlocked.set(s.id, other);
      }
    }
  }
  els.btnPinOk.addEventListener('click', submitPin);
  els.btnPinCancel.addEventListener('click', () => els.pinDialog.close());
  els.pinDialog.addEventListener('close', () => { pinTarget = null; els.pinInput.value = ''; });
  els.pinInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); submitPin(); }
  });
  els.btnLockSigs.addEventListener('click', () => {
    unlocked.clear();
    closeSigMenu();
    toast('Beveiligde handtekeningen zijn weer vergrendeld.');
  });

  function openSigMenu() {
    renderSigList();
    els.sigMenu.hidden = false;
    els.btnSign.setAttribute('aria-expanded', 'true');
    const r = els.btnSign.getBoundingClientRect();
    const mw = els.sigMenu.offsetWidth;
    els.sigMenu.style.top = `${r.bottom + 6}px`;
    els.sigMenu.style.left = `${clamp(r.right - mw, 8, window.innerWidth - mw - 8)}px`;
    const first = els.sigMenu.querySelector('.sig-use, .menu-item');
    if (first) first.focus();
  }
  function closeSigMenu() {
    if (els.sigMenu.hidden) return;
    els.sigMenu.hidden = true;
    els.btnSign.setAttribute('aria-expanded', 'false');
  }
  els.btnSign.addEventListener('click', () => {
    if (!els.sigMenu.hidden) { closeSigMenu(); return; }
    if (!placementTarget()) return;
    if (!loadSigs().length && !sessionSigs.length) openSigDialog();
    else openSigMenu();
  });
  document.addEventListener('pointerdown', (ev) => {
    if (!els.sigMenu.hidden && !els.sigMenu.contains(ev.target) && !els.btnSign.contains(ev.target)) closeSigMenu();
  });
  els.btnNewSig.addEventListener('click', () => { closeSigMenu(); openSigDialog(); });
  els.btnAddDate.addEventListener('click', () => { closeSigMenu(); addTextAnno(new Date().toLocaleDateString('nl-NL')); });
  els.btnText.addEventListener('click', () => addTextAnno(''));

  /* Dialoog: tekenen, typen of afbeelding */
  const pad = { ctx: null, drawing: false, last: null, hasInk: false, ink: '#111111', dpr: 1 };
  let sigTab = 'draw', sigImageCanvas = null;

  function setupPad() {
    const c = els.sigPad;
    pad.dpr = Math.min(window.devicePixelRatio || 1, 3);
    c.width = Math.round(c.clientWidth * pad.dpr);
    c.height = Math.round(c.clientHeight * pad.dpr);
    pad.ctx = c.getContext('2d');
    pad.ctx.lineCap = 'round';
    pad.ctx.lineJoin = 'round';
    pad.hasInk = false;
  }
  function padPoint(ev) {
    const r = els.sigPad.getBoundingClientRect();
    return [(ev.clientX - r.left) * pad.dpr, (ev.clientY - r.top) * pad.dpr];
  }
  els.sigPad.addEventListener('pointerdown', (ev) => {
    if (!pad.ctx) setupPad();
    ev.preventDefault();
    try { els.sigPad.setPointerCapture(ev.pointerId); } catch (_) { /* negeer */ }
    pad.drawing = true;
    pad.last = padPoint(ev);
    pad.ctx.strokeStyle = pad.ink;
    pad.ctx.fillStyle = pad.ink;
    pad.ctx.beginPath();
    pad.ctx.arc(pad.last[0], pad.last[1], 1.4 * pad.dpr, 0, Math.PI * 2);
    pad.ctx.fill();
    pad.hasInk = true;
  });
  els.sigPad.addEventListener('pointermove', (ev) => {
    if (!pad.drawing) return;
    const events = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [ev];
    for (const pe of events.length ? events : [ev]) {
      const p = padPoint(pe);
      const pressure = pe.pointerType === 'pen' && pe.pressure > 0 ? pe.pressure : 0.5;
      pad.ctx.lineWidth = (1.6 + pressure * 2.2) * pad.dpr;
      const mid = [(pad.last[0] + p[0]) / 2, (pad.last[1] + p[1]) / 2];
      pad.ctx.beginPath();
      pad.ctx.moveTo(pad.last[0], pad.last[1]);
      pad.ctx.quadraticCurveTo(pad.last[0], pad.last[1], mid[0], mid[1]);
      pad.ctx.lineTo(p[0], p[1]);
      pad.ctx.stroke();
      pad.last = p;
    }
  });
  const stopPad = () => { pad.drawing = false; };
  els.sigPad.addEventListener('pointerup', stopPad);
  els.sigPad.addEventListener('pointercancel', stopPad);
  els.btnClearPad.addEventListener('click', setupPad);
  for (const b of document.querySelectorAll('.ink')) {
    b.addEventListener('click', () => {
      pad.ink = b.dataset.ink;
      for (const o of document.querySelectorAll('.ink')) o.setAttribute('aria-checked', String(o === b));
    });
  }

  function selectSigTab(name) {
    sigTab = name;
    const map = { draw: ['tabDraw', 'panelDraw'], type: ['tabType', 'panelType'], image: ['tabImage', 'panelImage'] };
    for (const [key, [tabId, panelId]] of Object.entries(map)) {
      const on = key === name;
      const tab = $(tabId);
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      $(panelId).hidden = !on;
    }
    els.sigError.hidden = true;
    if (name === 'draw' && !pad.ctx) setupPad();
    if (name === 'type') els.sigTypeInput.focus();
  }
  $('tabDraw').addEventListener('click', () => selectSigTab('draw'));
  $('tabType').addEventListener('click', () => selectSigTab('type'));
  $('tabImage').addEventListener('click', () => selectSigTab('image'));
  document.querySelector('.tabs').addEventListener('keydown', (ev) => {
    const order = ['draw', 'type', 'image'];
    const i = order.indexOf(sigTab);
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
      ev.preventDefault();
      const next = order[(i + (ev.key === 'ArrowRight' ? 1 : 2)) % 3];
      selectSigTab(next);
      $({ draw: 'tabDraw', type: 'tabType', image: 'tabImage' }[next]).focus();
    }
  });
  els.sigTypeInput.addEventListener('input', () => { els.sigTypePreview.textContent = els.sigTypeInput.value; });

  els.sigImageInput.addEventListener('change', async () => {
    const file = els.sigImageInput.files && els.sigImageInput.files[0];
    sigImageCanvas = null;
    els.sigImagePreview.replaceChildren();
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type) || file.size > 15 * 1048576) {
      showSigError('Kies een PNG- of JPG-afbeelding van maximaal 15 MB.');
      return;
    }
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * scale));
      c.height = Math.max(1, Math.round(bmp.height * scale));
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close();
      // Witte (lichte) achtergrond doorzichtig maken; zachte overgang voor nette randen.
      const img = ctx.getImageData(0, 0, c.width, c.height);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (lum >= 225) d[i + 3] = 0;
        else if (lum > 170) d[i + 3] = Math.round(d[i + 3] * (225 - lum) / 55);
      }
      ctx.putImageData(img, 0, 0);
      sigImageCanvas = c;
      const preview = document.createElement('img');
      preview.alt = 'Voorbeeld van de handtekening';
      preview.src = c.toDataURL('image/png');
      els.sigImagePreview.append(preview);
      els.sigError.hidden = true;
    } catch (err) {
      console.warn(err);
      showSigError('Deze afbeelding kon niet worden gelezen.');
    }
  });

  function showSigError(msg) {
    els.sigError.textContent = msg;
    els.sigError.hidden = false;
  }

  // Snijd lege randen weg en maak een PNG met doorzichtige achtergrond.
  function trimToPng(src) {
    const ctx = src.getContext('2d', { willReadFrequently: true });
    const { width, height } = src;
    const data = ctx.getImageData(0, 0, width, height).data;
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 8) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return null;
    const padPx = 4;
    x0 = Math.max(0, x0 - padPx); y0 = Math.max(0, y0 - padPx);
    x1 = Math.min(width - 1, x1 + padPx); y1 = Math.min(height - 1, y1 + padPx);
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const scale = Math.min(1, 1200 / w);
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(w * scale));
    out.height = Math.max(1, Math.round(h * scale));
    out.getContext('2d').drawImage(src, x0, y0, w, h, 0, 0, out.width, out.height);
    return { src: out.toDataURL('image/png'), w: out.width, h: out.height };
  }

  function typedSignatureCanvas(text) {
    const font = `72px ${getComputedStyle(els.sigTypePreview).fontFamily}`;
    const c = document.createElement('canvas');
    let ctx = c.getContext('2d');
    ctx.font = font;
    const width = Math.ceil(ctx.measureText(text).width) + 40;
    c.width = Math.min(width, 4000);
    c.height = 150;
    ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.font = font;
    ctx.fillStyle = '#111111';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 20, 75);
    return c;
  }

  function openSigDialog() {
    els.sigError.hidden = true;
    els.sigTypeInput.value = '';
    els.sigTypePreview.textContent = '';
    els.sigImageInput.value = '';
    els.sigImagePreview.replaceChildren();
    sigImageCanvas = null;
    els.sigUsePin.checked = false;
    els.sigPin.value = '';
    els.sigPin2.value = '';
    updatePinRow();
    els.sigDialog.showModal();
    pad.ctx = null;
    selectSigTab('draw');
  }

  function updatePinRow() {
    els.pinRow.hidden = !els.sigRemember.checked || !canEncrypt();
    els.pinFields.hidden = els.pinRow.hidden || !els.sigUsePin.checked;
  }
  els.sigRemember.addEventListener('change', updatePinRow);
  els.sigUsePin.addEventListener('change', () => {
    updatePinRow();
    if (els.sigUsePin.checked) els.sigPin.focus();
  });
  // Codes niet langer dan nodig in het venster laten staan.
  els.sigDialog.addEventListener('close', () => { els.sigPin.value = ''; els.sigPin2.value = ''; });

  els.btnSigCancel.addEventListener('click', () => els.sigDialog.close());
  els.btnSigUse.addEventListener('click', async () => {
    if (els.btnSigUse.classList.contains('busy')) return;
    const usePin = els.sigRemember.checked && els.sigUsePin.checked && canEncrypt();
    if (usePin) {
      if (els.sigPin.value.length < PIN_MIN) { showSigError(`Kies een code van minimaal ${PIN_MIN} tekens.`); els.sigPin.focus(); return; }
      if (els.sigPin.value !== els.sigPin2.value) { showSigError('De twee codes zijn niet hetzelfde.'); els.sigPin2.focus(); return; }
    }
    let canvas = null;
    if (sigTab === 'draw') {
      if (!pad.hasInk) { showSigError('Teken eerst je handtekening.'); return; }
      canvas = els.sigPad;
    } else if (sigTab === 'type') {
      const text = els.sigTypeInput.value.trim();
      if (!text) { showSigError('Typ eerst je naam.'); return; }
      canvas = typedSignatureCanvas(text);
    } else {
      if (!sigImageCanvas) { showSigError('Kies eerst een afbeelding.'); return; }
      canvas = sigImageCanvas;
    }
    const png = trimToPng(canvas);
    if (!png) { showSigError('Er is geen handtekening te zien.'); return; }
    const rand = toB64(crypto.getRandomValues(new Uint8Array(6))).replace(/[^a-z0-9]/gi, '');
    const sig = { id: `s${Date.now().toString(36)}${rand}`.slice(0, 40), ...png };
    if (els.sigRemember.checked) {
      let entry = sig;
      if (usePin) {
        els.btnSigUse.classList.add('busy');
        els.btnSigUse.textContent = 'Versleutelen…';
        try {
          entry = await encryptSig(sig, els.sigPin.value);
        } catch (err) {
          console.warn(err);
          showSigError('Versleutelen lukte niet. Probeer het opnieuw of bewaar zonder code.');
          return;
        } finally {
          els.btnSigUse.classList.remove('busy');
          els.btnSigUse.textContent = 'Plaats handtekening';
        }
        unlocked.set(sig.id, sig.src);   // deze sessie direct bruikbaar
      }
      if (!storeSigs([entry, ...loadSigs()])) {
        unlocked.delete(sig.id);
        sessionSigs.unshift(sig);
        toast('Bewaren op dit apparaat lukte niet (opslag vol of uitgeschakeld). De handtekening werkt wel zolang dit venster open is.', 'error');
      }
    } else {
      sessionSigs.unshift(sig);
    }
    els.sigDialog.close();
    placeSignature(sig);
  });

  /* ================= Zoeken ================= */
  // Zoekt in de tekst van de pagina's (pdf.js), in eigen tekstvakken en in formuliervelden. Hoofdletters en
  // accenten tellen niet mee. Treffers staan in de basisruimte, zodat ze meedraaien met de pagina.
  const search = {
    timer: 0,
    pendingFresh: false,   // er is getypt, maar er is nog niet gezocht
    run: 0,             // volgnummer; een nieuwere zoekopdracht stopt de vorige
    busy: false,
    hits: new Map(),    // pagina -> treffers [{ rects, els }]
    noText: 0,          // pagina's zonder doorzoekbare tekst (meestal scans)
    active: null,       // { e, i }
  };
  const OCR_ASCENT = 0.85;
  const BREAK = '\u0001';   // regeleinde na een afbreekstreepje
  const measureCtx = document.createElement('canvas').getContext('2d');

  function foldText(s) {
    return s.toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '')
      .replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u2018\u2019\u201b]/g, "'").replace(/[\u201c-\u201f]/g, '"')
      .replace(/\s+/g, ' ');
  }

  // Een woord dat aan het eind van een regel is afgebroken ("informatie-" / "beheer") wordt ook gevonden.
  function searchPattern(query) {
    const q = foldText(query).trim();
    if (!q) return null;
    const parts = [...q].map((c) => (c === '-' ? `-${BREAK}?` : c.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&')));
    return new RegExp(parts.join(`(?:-${BREAK})?`), 'g');
  }

  // Doorzoekbare tekst van één pagina, met per teken de plek waar het vandaan komt.
  function pageText(e) {
    const file = state.files.get(e.fileId);
    if (!file.textIndex) file.textIndex = new Map();
    let p = file.textIndex.get(e.pageIndex);
    if (!p) {
      p = buildPageText(file, e.pageIndex).catch((err) => {
        console.warn('Tekst lezen mislukt', err);
        return { text: '', from: [], items: [] };
      });
      file.textIndex.set(e.pageIndex, p);
    }
    return p;
  }

  async function buildPageText(file, pageIndex) {
    const page = await file.pdf.getPage(pageIndex + 1);
    const content = await page.getTextContent();
    const vp = page.getViewport({ scale: 1 });
    const unit = Math.hypot(vp.transform[0], vp.transform[1]) || 1;
    const items = [], from = [];   // from: [item, positie] per teken van text
    let text = '';
    const add = (s, item, pos) => {
      for (const c of s) {
        if (c === ' ' && (!text || text.endsWith(' ') || text.endsWith(BREAK))) continue;
        text += c;
        for (let k = 0; k < c.length; k++) from.push([item, pos]);
      }
    };
    for (const it of content.items) {
      if (typeof it.str !== 'string') continue;
      const m = pdfjsLib.Util.transform(vp.transform, it.transform);
      const style = content.styles[it.fontName] || {};
      const n = items.push({
        str: it.str, m, w: it.width * unit, rtl: it.dir === 'rtl',
        font: style.fontFamily || 'sans-serif', ascent: style.ascent > 0 ? clamp(style.ascent, 0.7, 1) : 0.85,
      }) - 1;
      let pos = 0;
      for (const c of it.str) {
        // Een zacht afbreekstreepje telt alleen aan het eind van een regel.
        if (c !== '\u00ad') add(foldText(c), n, pos);
        else if (it.hasEOL && pos === it.str.trimEnd().length - 1) add('-', n, pos);
        pos += c.length;
      }
      if (it.hasEOL) {
        if (/\p{L}-$/u.test(text)) add(BREAK, n, pos); else add(' ', n, pos);
      }
    }
    // Herkende tekst van een scan (zie Tekst herkennen)
    for (const line of (file.ocr && file.ocr.get(pageIndex)) || []) {
      if (text && !text.endsWith(' ') && !text.endsWith(BREAK)) add(' ', items.length, 0);
      line.forEach((w, i) => {
        const n = items.push(ocrItem(w)) - 1;
        let pos = 0;
        for (const c of w.text) { add(foldText(c), n, pos); pos += c.length; }
        add(i === line.length - 1 && /\p{L}-$/u.test(text) ? BREAK : ' ', n, pos);
      });
    }
    return { text, from, items };
  }

  // Een herkend woord als stuk tekst voor het zoeken: beginpunt op de basislijn en de leesrichting.
  function ocrItem(w) {
    const [cw, ch] = contentDims(w);
    const size = ch / (OCR_ASCENT + 0.22), a = w.rot * Math.PI / 180;
    const cos = Math.round(Math.cos(a)), sin = Math.round(Math.sin(a));
    const dx = -cw / 2, dy = ch / 2 - 0.22 * size;   // vanaf het midden, in de richting van de tekst
    return {
      str: w.text, w: cw, rtl: false, font: 'Helvetica, Arial, sans-serif', ascent: OCR_ASCENT,
      m: [size * cos, size * sin, size * sin, -size * cos, w.x + w.w / 2 + dx * cos - dy * sin, w.y + w.h / 2 + dx * sin + dy * cos],
    };
  }

  // Het vlak (basisruimte) van de tekens a..b van een stuk tekst.
  function itemRect(it, a, b) {
    measureCtx.font = `100px ${it.font}`;
    const width = (s) => measureCtx.measureText(s).width;
    const total = width(it.str) || 1;
    let s = (width(it.str.slice(0, a)) / total) * it.w, t = (width(it.str.slice(0, b)) / total) * it.w;
    if (it.rtl) [s, t] = [it.w - t, it.w - s];
    const [a1, b1, a2, b2, x, y] = it.m;
    const len = Math.hypot(a1, b1) || 1;
    const ux = a1 / len, uy = b1 / len;   // leesrichting; (a2, b2) wijst omhoog en is één letterhoogte lang
    const xs = [], ys = [];
    for (const along of [s, t]) {
      for (const up of [it.ascent, -0.22]) {
        xs.push(x + ux * along + a2 * up);
        ys.push(y + uy * along + b2 * up);
      }
    }
    const left = Math.min(...xs), top = Math.min(...ys);
    return { x: left, y: top, w: Math.max(...xs) - left, h: Math.max(...ys) - top };
  }

  function findInText(e, idx, pattern) {
    const hits = [];
    for (const m of idx.text.matchAll(pattern)) {
      const spans = new Map();   // item -> [begin, eind]
      for (let k = m.index; k < m.index + m[0].length; k++) {
        const [n, pos] = idx.from[k];
        const str = idx.items[n].str;
        if (pos >= str.length) continue;   // toegevoegd regeleinde
        const end = pos + String.fromCodePoint(str.codePointAt(pos)).length;
        const span = spans.get(n);
        if (span) span[1] = Math.max(span[1], end); else spans.set(n, [pos, end]);
      }
      const rects = [...spans].map(([n, [a, b]]) => itemRect(idx.items[n], a, b))
        .filter((r) => r.x < e.w && r.y < e.h && r.x + r.w > 0 && r.y + r.h > 0);   // buiten de pagina is onzichtbaar
      if (rects.length) hits.push({ rects });
    }
    return hits;
  }

  const fieldText = (ctl) => {
    if (ctl.matches('select')) return Array.from(ctl.selectedOptions, (o) => o.text).join(' ');
    return ctl.matches('textarea, input[type=text]') ? ctl.value : '';
  };

  async function searchPage(e, pattern) {
    const idx = await pageText(e);
    const file = state.files.get(e.fileId);
    if (file && file.hasForm) {
      if (!e.formLoaded) e.formLoaded = file.pdf.getPage(e.pageIndex + 1).then((page) => loadFormFields(e, page));
      try { await e.formLoaded; } catch (err) { console.warn(err); }
    }
    const has = (s) => foldText(s).search(pattern) >= 0;
    const hits = findInText(e, idx, pattern);
    for (const x of e.fieldEls) if (has(fieldText(x.ctl))) hits.push({ rects: [x.f.box] });
    for (const it of e.annos) if (it.type === 'text' && has(it.text)) hits.push({ rects: [{ x: it.x, y: it.y, w: it.w, h: it.h }] });
    return { hits: hits.filter((h) => !h.rects.every((r) => isRedacted(e, r))), noText: !idx.text.trim() };
  }

  // fresh: nieuwe zoekterm, dus naar de eerste treffer vanaf de huidige pagina springen.
  async function runSearch(fresh) {
    clearTimeout(search.timer);
    search.pendingFresh = false;
    const run = ++search.run;
    const pattern = els.searchBar.hidden ? null : searchPattern(els.searchInput.value);
    const prev = search.active;
    if (fresh || !pattern) { clearHits(); search.active = null; }
    search.busy = !!pattern;
    if (!pattern) { updateSearchUi(); return; }
    const list = state.entries;
    for (const e of [...search.hits.keys()]) if (!list.includes(e)) setHits(e, []);
    if (prev && !list.includes(prev.e)) search.active = null;
    const start = Math.max(0, indexOf(prev && list.includes(prev.e) ? prev.e : state.current || list[0]));
    let noText = 0, lastUi = 0;
    for (let k = 0; k < list.length; k++) {
      const e = list[(start + k) % list.length];
      const res = await searchPage(e, pattern);
      if (run !== search.run) return;
      if (res.noText) noText++;
      setHits(e, res.hits);
      if (search.active && search.active.e === e) {
        if (res.hits.length) search.active.i = Math.min(search.active.i, res.hits.length - 1);
        else search.active = null;
        markActiveHit();
      }
      if (fresh && !search.active && res.hits.length) activateHit(e, 0);
      if (performance.now() - lastUi > 150) { lastUi = performance.now(); updateSearchUi(); }
    }
    search.noText = noText;
    search.busy = false;
    updateSearchUi();
  }

  // Na een wijziging in de pagina's of in ingevulde tekst: opnieuw zoeken, zonder te verspringen.
  function refreshSearch() {
    if (els.searchBar.hidden || !els.searchInput.value.trim()) return;
    // Wacht er al een nieuwe zoekterm? Dan die gewoon laten starten.
    if (search.pendingFresh) return;
    clearTimeout(search.timer);
    search.timer = setTimeout(() => runSearch(false), 200);
  }

  function setHits(e, hits) {
    if (hits.length) search.hits.set(e, hits); else search.hits.delete(e);
    const boxes = [];
    for (const h of hits) {
      h.els = h.rects.map(() => {
        const d = document.createElement('div');
        d.className = 'hit';
        return d;
      });
      boxes.push(...h.els);
    }
    e.hitLayer.replaceChildren(...boxes);
    positionHits(e);
    // Aantal treffers bij de miniatuur.
    const old = e.thumbEl.querySelector('.hit-count');
    if (old) old.remove();
    if (hits.length) {
      const b = document.createElement('span');
      b.className = 'hit-count';
      b.textContent = String(hits.length);
      b.title = plural(hits.length, 'zoekresultaat', 'zoekresultaten');
      e.numEl.after(b);
    }
  }

  function positionHits(e) {
    for (const h of search.hits.get(e) || []) h.rects.forEach((r, i) => placeBox(e, h.els[i], r, 0));
  }

  function clearHits() {
    for (const e of [...search.hits.keys()]) setHits(e, []);
  }

  function markActiveHit() {
    for (const el of els.pages.querySelectorAll('.hit.active')) el.classList.remove('active');
    const h = search.active && (search.hits.get(search.active.e) || [])[search.active.i];
    if (h) for (const el of h.els) el.classList.add('active');
    return h;
  }

  function activateHit(e, i) {
    search.active = { e, i };
    const h = markActiveHit();
    updateSearchUi();
    if (!h) return;
    e.thumbEl.scrollIntoView({ block: 'nearest' });
    if (!els.viewer.clientHeight) return;   // smal scherm: alleen miniaturen
    const vr = els.viewer.getBoundingClientRect(), r = h.els[0].getBoundingClientRect();
    if (r.top >= vr.top + 70 && r.bottom <= vr.bottom - 40) return;   // al goed in beeld (onder de zoekbalk)
    const delta = r.top + r.height / 2 - (vr.top + vr.height * 0.4);
    els.viewer.scrollTo({
      top: els.viewer.scrollTop + delta,
      behavior: Math.abs(delta) > vr.height * 2 ? 'auto' : scrollBehavior,
    });
  }

  const allHits = () => state.entries.flatMap((e) => (search.hits.get(e) || []).map((_, i) => ({ e, i })));
  const activeIndex = (all) => (search.active ? all.findIndex((x) => x.e === search.active.e && x.i === search.active.i) : -1);

  function stepHit(delta) {
    if (search.pendingFresh) { runSearch(true); return; }   // Enter vlak na het typen
    const all = allHits();
    if (!all.length) return;
    const cur = activeIndex(all);
    const next = cur < 0 ? (delta > 0 ? 0 : all.length - 1) : (cur + delta + all.length) % all.length;
    activateHit(all[next].e, all[next].i);
  }

  function updateSearchUi() {
    const all = allHits();
    const term = els.searchInput.value.trim();
    const none = !!term && !search.busy && !all.length;
    let text = '';
    const cur = activeIndex(all);
    if (term && all.length) text = (cur < 0 ? `${all.length} gevonden` : `${cur + 1} van ${all.length}`) + (search.busy ? '…' : '');
    else if (term) text = search.busy ? 'Zoeken…' : 'Geen resultaten';
    if (els.searchCount.textContent !== text) els.searchCount.textContent = text;
    els.searchCount.classList.toggle('none', none);
    els.btnRedactHits.hidden = !all.length || search.busy || !els.viewer.clientHeight;
    els.btnRedactHits.textContent = all.length === 1 ? 'Lak dit resultaat' : `Lak alle ${all.length} resultaten`;
    els.btnSearchPrev.disabled = els.btnSearchNext.disabled = !all.length;
    let note = '';
    if (term && !search.busy && search.noText) {
      note = search.noText === state.entries.length
        ? 'Deze PDF bevat geen doorzoekbare tekst. Waarschijnlijk is het een scan.'
        : `${pagesWord(search.noText)} zonder doorzoekbare tekst (bijvoorbeeld een scan).`;
    }
    els.btnOcrSearch.hidden = !note || !!ocr.run;
    els.searchNote.textContent = note;
    els.searchNote.hidden = !note;
  }

  function openSearch() {
    if (!state.entries.length) return;
    closeSigMenu();
    if (els.searchBar.hidden) {
      els.searchBar.hidden = false;
      els.body.classList.add('searching');
      els.btnSearch.setAttribute('aria-expanded', 'true');
      if (els.searchInput.value.trim()) runSearch(true); else updateSearchUi();
    }
    els.searchInput.focus();
    els.searchInput.select();
  }

  function closeSearch() {
    if (els.searchBar.hidden) return;
    els.searchBar.hidden = true;
    els.body.classList.remove('searching');
    els.btnSearch.setAttribute('aria-expanded', 'false');
    runSearch(false);   // zonder zichtbare balk: treffers opruimen
  }

  /* ================= Bestanden laden ================= */
  let loadChain = Promise.resolve();
  // `list` mag een FileList, array of een Promise daarvan zijn; de volgorde van aanbieden blijft behouden.
  function addFiles(list) {
    loadChain = loadChain.then(async () => {
      const arr = Array.from((await list) || []);
      if (arr.length) await addFilesNow(arr);
    }).catch((err) => {
      console.error(err);
      toast('Er ging iets mis bij het laden.', 'error');
    });
  }

  async function addFilesNow(list) {
    stopCrop();
    let pdfs = list.filter((f) => isPdf(f) || isImageFile(f));
    if (!pdfs.length) { toast("Alleen PDF's en plaatjes (JPG, PNG, WebP) kunnen worden geopend.", 'error'); return; }
    // Zeer grote bestanden kunnen de browser laten vastlopen: eerst vragen.
    const big = pdfs.filter((f) => f.size > LARGE_FILE_MB * 1024 * 1024);
    if (big.length) {
      const names = big.map((f) => `“${f.name}” (${Math.round(f.size / 1048576)} MB)`).join(', ');
      const ok = confirm(`${names} ${big.length === 1 ? 'is' : 'zijn'} erg groot. Openen kan je browser traag maken of laten vastlopen.\n\nToch openen?`);
      if (!ok) pdfs = pdfs.filter((f) => !big.includes(f));
      if (!pdfs.length) return;
    }
    const skipped = list.length - pdfs.length;
    const wasEmpty = state.entries.length === 0;
    const before = wasEmpty ? null : snapshot();
    const added = [], errors = [];
    try {
      for (const f of pdfs) {
        setBusy(true, `“${f.name}” openen…`);
        try { added.push(...await loadFile(f)); }
        catch (err) { errors.push(err.message || String(err)); }
      }
    } finally {
      setBusy(false);
    }
    if (skipped) errors.push(`${plural(skipped, 'bestand is', 'bestanden zijn')} overgeslagen omdat het geen PDF of plaatje is.`);
    if (!added.length) { if (errors.length) toast(errors.join('\n'), 'error'); return; }

    const wasImage = isImageDoc();
    if (before) pushUndo(before);
    state.entries.push(...added);
    if (wasEmpty) {
      els.body.classList.add('has-doc');
      const first = added[0];
      state.selected = new Set([first.id]);
      state.anchor = state.focusId = first.id;
      state.dirty = pdfs.length > 1 || pastedFiles.has(pdfs[0]);
      sync();
      els.sidebar.scrollTop = 0; els.viewer.scrollTop = 0;
      els.thumbs.focus({ preventScroll: true });
    } else {
      state.selected = new Set(added.map((e) => e.id));
      state.anchor = state.focusId = added[0].id;
      state.dirty = true;
      sync();
      added[0].thumbEl.scrollIntoView({ block: 'nearest', behavior: scrollBehavior });
      scrollViewerTo(added[0]);
      const files = new Set(added.map((e) => e.fileId)).size;
      toast(`${pagesWord(added.length)}${files > 1 ? ` uit ${files} bestanden` : ''} achteraan toegevoegd${wasImage ? '. Het document is nu een PDF' : ''}`, 'info', { label: 'Herstel', run: undo });
    }
    if (errors.length) toast(errors.join('\n'), 'error');
    offerOcr();
  }

  /* ---------------- Tekst herkennen in scans ---------------- */
  // De herkende woorden staan per bestand en pagina in file.ocr (basisruimte, met de draaiing van de tekst).
  // Zoeken en lakken gebruiken ze meteen; bij het bewaren komen ze onzichtbaar over de scan te liggen.
  const MAX_OCR_PIXELS = 14e6;
  const ocr = { run: null, check: 0, dismissed: false };

  const isScan = async (e, always) => {
    const file = state.files.get(e.fileId);
    if (!file || (file.ocr && file.ocr.has(e.pageIndex))) return false;
    const { text } = await pageText(e);
    if (always) return !text.trim();
    if (file.image || text.trim().length > 80) return false;   // een stempel op een scan mag; een plaatje bieden we niet uit onszelf aan
    if (!file.scans) file.scans = new Map();
    if (!file.scans.has(e.pageIndex)) {
      file.scans.set(e.pageIndex, file.pdf.getPage(e.pageIndex + 1).then((page) => imageCoverage(page, pdfjsLib.OPS)).then((c) => c > 0.5).catch(() => false));
    }
    return file.scans.get(e.pageIndex);
  };

  async function findScans(always) {
    const found = [], seen = new Set();
    for (const e of [...state.entries]) {
      const key = `${e.fileId}/${e.pageIndex}`;
      if (seen.has(key) || e.annos.some((it) => it.type === 'redact')) continue;
      seen.add(key);
      if (await isScan(e, always) && e.alive) found.push(e);
    }
    return found;
  }

  // Na het openen op de achtergrond kijken of er scans bij zitten.
  async function offerOcr() {
    const check = ++ocr.check;
    if (ocr.run || ocr.dismissed) return;
    let scans = [];
    try { scans = await findScans(false); } catch (err) { console.warn(err); }
    if (check !== ocr.check || ocr.run) return;
    els.ocrBar.hidden = !scans.length || ocr.dismissed;
    els.ocrText.textContent = scans.length === state.entries.length && scans.length > 1
      ? 'Deze PDF is een scan. De tekst is nog niet te doorzoeken.'
      : `${scans.length === 1 ? 'Eén pagina is' : `${scans.length} pagina's zijn`} een scan. De tekst is nog niet te doorzoeken.`;
    els.btnOcr.textContent = 'Herken tekst';
  }

  async function startOcr(always = false) {
    if (ocr.run) return;
    finishEditing();
    stopCrop();
    const run = ocr.run = { stopped: false };
    els.ocrBar.hidden = false;
    els.btnOcr.textContent = 'Stop';
    els.ocrText.textContent = 'Tekst herkennen wordt voorbereid…';
    updateSearchUi();
    let done = 0, words = 0, failed = false;
    try {
      const todo = await findScans(false);
      if (always) for (const e of await findScans(true)) if (!todo.includes(e)) todo.push(e);
      for (const e of todo) {
        if (run.stopped) break;
        els.ocrText.textContent = `Tekst herkennen… pagina ${done + 1} van ${todo.length}`;
        const file = state.files.get(e.fileId);
        if (!file || !e.alive) continue;
        const lines = await ocrPage(file, e);
        if (ocr.run !== run) break;
        if (!file.ocr) file.ocr = new Map();
        file.ocr.set(e.pageIndex, lines);
        file.textIndex.delete(e.pageIndex);
        words += lines.reduce((n, l) => n + l.length, 0);
        done++;
      }
    } catch (err) {
      if (!run.stopped) { failed = true; console.error(err); }
    }
    if (ocr.run !== run) {   // het document is intussen gesloten
      if (!ocr.run) stopOcr();
      return;
    }
    ocr.run = null;
    els.ocrBar.hidden = true;
    await stopOcr();
    if (words) markDirty();
    refreshSearch();
    updateSearchUi();
    if (failed) toast('Tekst herkennen is mislukt. Controleer je internetverbinding en probeer het opnieuw.', 'error');
    else if (done && !words) toast('Er is geen tekst gevonden. Staat de pagina scheef of op zijn kop? Draai hem eerst recht.');
    else if (done) {
      toast(`Tekst herkend op ${pagesWord(done)}. ${isImageDoc() ? 'Bewaar als PDF om de tekst mee te bewaren.' : 'Na Bewaar is het bestand doorzoekbaar.'} Herkennen maakt fouten: controleer belangrijke gegevens.`);
    }
    if (run.stopped || failed) offerOcr();
  }

  // De pagina waar hij mee bezig is, maakt hij nog af.
  function cancelOcr() {
    if (!ocr.run) return;
    ocr.run.stopped = true;
    els.ocrText.textContent = 'Stoppen na deze pagina…';
  }

  // Lees één pagina zoals die nu in beeld staat, zodat een zijwaartse scan na draaien goed gaat.
  async function ocrPage(file, e) {
    const rotation = e.rotation;
    const page = await file.pdf.getPage(e.pageIndex + 1);
    const total = (page.rotate + rotation) % 360;
    const unit = page.getViewport({ scale: 1, rotation: total });
    let scale = file.image ? Math.max(file.image.w, file.image.h) / Math.max(unit.width, unit.height) : OCR_DPI / 72;
    scale = Math.min(scale, Math.sqrt(MAX_OCR_PIXELS / (unit.width * unit.height)));
    const vp = page.getViewport({ scale, rotation: total });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    await page.render({ canvas, viewport: vp }).promise;
    const existing = (await pageText(e)).items.filter((it) => it.str.trim()).map((it) => itemRect(it, 0, it.str.length));
    const lines = await recognize(canvas);
    canvas.width = canvas.height = 0;
    const at = { rotation, w: e.w, h: e.h }, rot = (360 - rotation) % 360;
    return lines.map((line) => line.map((w) => ({
      text: w.text, rot, ...mapRect(v2b, at, { x: w.x / scale, y: w.y / scale, w: w.w / scale, h: w.h / scale }),
    })).filter((w) => {   // wat al echte tekst is (een stempel), niet nog eens toevoegen
      const x = w.x + w.w / 2, y = w.y + w.h / 2;
      return !existing.some((r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h);
    })).filter((line) => line.length);
  }

  async function loadFile(file) {
    let image = null, bytes;
    if (isPdf(file)) {
      bytes = new Uint8Array(await file.arrayBuffer());
    } else {
      image = await readImage(file);
      bytes = await imageToPdf(image);
    }
    const isSource = state.sourceId == null;
    const { rec, entries } = await openPdf(file.name, bytes, image);
    if (isSource) {
      state.sourceId = rec.id;
      state.sourceHandle = fileHandles.get(file) || null;
      state.imageExt = image ? saveExt(file) : null;
      els.fileName.value = nameWithoutExt(file.name) || 'Samengevoegd';
    }
    return entries;
  }

  // Een plaatje wordt intern een PDF van één pagina, zodat draaien, tekst, ondertekenen en samenvoegen gewoon werken.
  // Het wordt altijd opnieuw gecodeerd: zo blijven weggesneden delen en verborgen gegevens (zoals de locatie) niet achter.
  async function imageToPdf(image) {
    const jpeg = image.jpeg || !image.alpha && image.w * image.h > 4e6;
    const data = await encodeImage(image, jpeg ? 'image/jpeg' : 'image/png');
    const doc = await PDFLib.PDFDocument.create();
    const img = jpeg ? await doc.embedJpg(data) : await doc.embedPng(data);
    const { w, h } = pageSize(image.w, image.h);
    doc.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
    return doc.save();
  }

  // Lees een PDF in en maak er pagina's van. `original` is het bestand waar een bijgesneden plaatje uit komt.
  async function openPdf(fileName, bytes, image = null, original = null) {
    let lib, libPages;
    try {
      lib = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
      libPages = lib.getPages();
    } catch (err) {
      const msg = String((err && (err.name + ' ' + err.message)) || '');
      if (/encrypt/i.test(msg)) throw new Error(`“${fileName}” is beveiligd (versleuteld) en kan daardoor niet worden samengevoegd.`);
      throw new Error(`“${fileName}” kon niet worden gelezen. Is het een geldig PDF-bestand?`);
    }
    const count = libPages.length;
    if (!count) throw new Error(`“${fileName}” bevat geen pagina's.`);
    let pdf;
    try {
      pdf = await pdfjsLib.getDocument({
        data: bytes.slice(),           // pdf.js neemt de buffer over; pdf-lib houdt het origineel
        useWorkerFetch: true,          // lettertypen en decoders haalt de worker van deze eigen website
        standardFontDataUrl: PDFJS_DIR + 'standard_fonts/',
        wasmUrl: PDFJS_DIR + 'wasm/',
        enableXfa: false,
      }).promise;
    } catch (err) {
      if (err && err.name === 'PasswordException') throw new Error(`“${fileName}” is met een wachtwoord beveiligd.`);
      throw new Error(`“${fileName}” kon niet worden weergegeven.`);
    }
    const id = nextFileId++;
    let hasForm = false;
    try {
      hasForm = !!lib.catalog.get(PDFLib.PDFName.of('AcroForm')) && lib.getForm().getFields().length > 0;
    } catch (_) { hasForm = false; }
    const rec = {
      id, name: fileName, color: original ? original.color : COLORS[(id - 1) % COLORS.length], image, root: original ? original.root : id, lib, pdf, pageCount: count,
      bytes, hasForm, formValues: new Map(), formInputs: new Map(),
    };
    state.files.set(id, rec);
    return { rec, entries: libPages.map((p, i) => createEntry(rec, i, pageDims(p))) };
  }

  /* ---------------- Weergave bijwerken ---------------- */
  function sync() {
    els.thumbs.replaceChildren(...state.entries.map((e) => e.thumbEl));
    els.pages.replaceChildren(...state.entries.map((e) => e.viewEl));
    state.entries.forEach((e, i) => {
      const f = state.files.get(e.fileId);
      e.numEl.textContent = String(i + 1);
      e.thumbEl.setAttribute('aria-label', `Pagina ${i + 1} – ${f.name}, pagina ${e.pageIndex + 1}`);
    });
    if (state.current && !state.entries.includes(state.current)) state.current = null;
    updateSelection();
    renderLegend();
    updateCurrent(true);
    refreshSearch();
  }

  function updateSelection() {
    for (const e of state.entries) {
      const sel = state.selected.has(e.id);
      e.thumbEl.classList.toggle('selected', sel);
      e.thumbEl.setAttribute('aria-selected', String(sel));
      e.viewEl.classList.toggle('selected', sel && state.selected.size > 1);
    }
    if (state.focusId != null && byId.get(state.focusId) && byId.get(state.focusId).alive) {
      els.thumbs.setAttribute('aria-activedescendant', 'thumb-' + state.focusId);
    } else {
      els.thumbs.removeAttribute('aria-activedescendant');
    }
    updateToolbar();
  }

  function updateToolbar() {
    const n = state.entries.length;
    const fileCount = new Set(state.entries.map((e) => e.fileId)).size;
    const sel = state.selected.size;
    const toOriginal = n > 0 && savesToOriginal();
    const imageDoc = isImageDoc();
    els.body.classList.toggle('is-image', imageDoc);
    els.titleExt.textContent = els.returnExt.textContent = '.' + docExt();
    let info = pagesWord(n);
    if (imageDoc) {
      const { w, h } = state.files.get(state.entries[0].fileId).image;
      info = pixels(...(state.entries[0].rotation % 180 ? [h, w] : [w, h]));
    }
    if (fileCount > 1) info += ` · ${fileCount} bestanden`;
    if (sel > 1) info += ` · ${sel} geselecteerd`;
    else if (toOriginal) info += ' · Bewaar werkt het origineel bij';
    els.docInfo.textContent = info;
    els.btnSaveAs.hidden = !fsAccess('showSaveFilePicker') && !imageDoc;
    els.btnSaveAs.disabled = n === 0;
    els.btnSave.title = toOriginal
      ? `Bewaar in het originele bestand “${state.sourceHandle.name}” (Ctrl/⌘+S)`
      : (imageDoc ? 'Bewaar het plaatje (Ctrl/⌘+S)' : 'Bewaar het samengevoegde PDF-bestand (Ctrl/⌘+S)');
    els.btnCrop.disabled = !cropTarget();
    els.btnCrop.title = cropTarget() || !n ? 'Snijd het plaatje bij' : 'Bijsnijden kan alleen bij een plaatje. Selecteer één pagina die van een plaatje is gemaakt.';
    els.btnRedact.disabled = n === 0;
    els.btnRotL.disabled = els.btnRotR.disabled = sel === 0;
    els.btnDelete.disabled = sel === 0 || sel >= n;
    els.btnUndo.disabled = state.undo.length === 0;
    els.btnRedo.disabled = state.redo.length === 0;
    els.btnSave.disabled = n === 0;
    document.title = n ? `${state.dirty ? '• ' : ''}${docName()}.${docExt()} – PDF & Beeld Studio` : 'PDF & Beeld Studio';
    updateLinkUi();
  }

  function renderLegend() {
    const counts = new Map();
    for (const e of state.entries) counts.set(e.fileId, (counts.get(e.fileId) || 0) + 1);
    const items = [];
    for (const f of state.files.values()) {
      const c = counts.get(f.id);
      if (!c) continue;
      const li = document.createElement('li');
      li.title = f.name;
      const dot = document.createElement('span');
      dot.className = 'dot'; dot.style.background = f.color;
      const name = document.createElement('span');
      name.className = 'lname'; name.textContent = f.name;
      li.append(dot, name);
      if (f.id === state.sourceId) {
        const b = document.createElement('span');
        b.className = 'badge'; b.textContent = 'bron';
        li.append(b);
      }
      const cnt = document.createElement('span');
      cnt.className = 'lcount'; cnt.textContent = `${c} p.`;
      li.append(cnt);
      items.push(li);
    }
    els.legendList.replaceChildren(...items);
  }

  /* ---------------- Huidige pagina in de grote weergave ---------------- */
  let scrollRaf = 0, indicatorTimer = 0;
  els.viewer.addEventListener('scroll', () => {
    if (!scrollRaf) scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; updateCurrent(); });
    els.pageIndicator.classList.add('show');
    clearTimeout(indicatorTimer);
    indicatorTimer = setTimeout(() => els.pageIndicator.classList.remove('show'), 1200);
  }, { passive: true });

  function updateCurrent(force) {
    const list = state.entries;
    if (!list.length || !els.viewer.clientHeight) return;
    const vr = els.viewer.getBoundingClientRect();
    const probe = vr.top + Math.min(vr.height * 0.35, 260);
    let lo = 0, hi = list.length - 1, ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].viewEl.getBoundingClientRect().top <= probe) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    // Helemaal onderaan gescrold: laatste pagina is de huidige.
    if (els.viewer.scrollTop + els.viewer.clientHeight >= els.viewer.scrollHeight - 2) ans = list.length - 1;
    const e = list[ans];
    if (state.current !== e || force) {
      if (state.current) state.current.thumbEl.classList.remove('current');
      state.current = e;
      e.thumbEl.classList.add('current');
    }
    els.pageIndicator.textContent = `Pagina ${ans + 1} van ${list.length}`;
  }

  function scrollViewerTo(e) {
    if (!els.viewer.clientHeight) return;
    const vr = els.viewer.getBoundingClientRect();
    const r = e.viewEl.getBoundingClientRect();
    els.viewer.scrollTo({ top: els.viewer.scrollTop + r.top - vr.top - 20, behavior: scrollBehavior });
  }

  /* ---------------- Selectie ---------------- */
  function selectOnly(e, scroll = true) {
    state.selected = new Set([e.id]);
    state.anchor = state.focusId = e.id;
    updateSelection();
    if (scroll) {
      e.thumbEl.scrollIntoView({ block: 'nearest' });
      scrollViewerTo(e);
    }
  }

  function selectRange(fromId, toId, additive) {
    const a = indexOf(byId.get(fromId)), b = indexOf(byId.get(toId));
    if (a < 0 || b < 0) return;
    const [lo, hi] = a < b ? [a, b] : [b, a];
    if (!additive) state.selected = new Set();
    for (let i = lo; i <= hi; i++) state.selected.add(state.entries[i].id);
    state.focusId = toId;
    updateSelection();
  }

  els.thumbs.addEventListener('click', (ev) => {
    const t = ev.target.closest('.thumb');
    if (!t) return;
    setActiveAnno(null, null);   // anders zou Delete een handtekening wissen in plaats van de pagina
    const e = byEl.get(t);
    const mod = ev.metaKey || ev.ctrlKey;
    if (ev.shiftKey && state.anchor != null && byId.get(state.anchor) && byId.get(state.anchor).alive) {
      selectRange(state.anchor, e.id, mod);
    } else if (mod) {
      if (state.selected.has(e.id)) state.selected.delete(e.id); else state.selected.add(e.id);
      state.anchor = state.focusId = e.id;
      updateSelection();
    } else {
      selectOnly(e);
    }
    els.thumbs.focus({ preventScroll: true });
  });

  els.pages.addEventListener('click', (ev) => {
    const tool = ev.target.closest('.anno-tool');
    if (tool) {
      const hit = annoFromEl(tool);
      if (hit) annoTool(tool.dataset.action, hit.e, hit.it);
      return;
    }
    if (!ev.target.closest('.anno')) setActiveAnno(null, null);
    if (ev.target.closest('.field')) return;
    const p = ev.target.closest('.page');
    if (!p) return;
    const e = byEl.get(p);
    state.selected = new Set([e.id]);
    state.anchor = state.focusId = e.id;
    updateSelection();
    e.thumbEl.scrollIntoView({ block: 'nearest', behavior: scrollBehavior });
  });

  /* ---------------- Bewerkingen ---------------- */
  function snapshot() {
    return {
      order: state.entries.map((e) => [e, e.rotation, e.annos.map((a) => ({ ...a }))]),
      selected: [...state.selected], anchor: state.anchor, focusId: state.focusId,
    };
  }
  function restore(s) {
    editing = null;
    state.activeAnno = null;
    for (const e of state.entries) e.alive = false;
    state.entries = s.order.map(([e, r, annos]) => {
      e.alive = true;
      if (e.rotation !== r) { e.rotation = r; afterRotate(e); }
      e.annos = annos.map((a) => ({ ...a }));
      renderAnnos(e);
      return e;
    });
    const live = new Set(state.entries.map((e) => e.id));
    state.selected = new Set(s.selected.filter((id) => live.has(id)));
    state.anchor = live.has(s.anchor) ? s.anchor : null;
    state.focusId = live.has(s.focusId) ? s.focusId : null;
    state.dirty = true;
    sync();
    const f = byId.get(state.focusId);
    if (f) f.thumbEl.scrollIntoView({ block: 'nearest' });
  }
  function pushUndo(s) {
    state.undo.push(s);
    if (state.undo.length > 100) state.undo.shift();
    state.redo.length = 0;
  }
  function undo() {
    if (!state.undo.length) return;
    state.redo.push(snapshot());
    restore(state.undo.pop());
  }
  function redo() {
    if (!state.redo.length) return;
    state.undo.push(snapshot());
    restore(state.redo.pop());
  }

  function afterRotate(e) {
    layoutEntry(e);
    unload(e, 'thumb'); unload(e, 'view');
    schedule(e, 'thumb'); schedule(e, 'view');
  }

  function rotateSelected(delta) {
    if (!state.selected.size) return;
    pushUndo(snapshot());
    for (const e of state.entries) {
      if (!state.selected.has(e.id)) continue;
      e.rotation = (e.rotation + delta + 360) % 360;
      afterRotate(e);
    }
    state.dirty = true;
    updateToolbar();
  }

  /* ---------------- Plaatje bijsnijden ---------------- */
  const pixels = (w, h) => `${w} × ${h} pixels`;
  let crop = null;   // { e, cropper } zolang het bijsnijkader open is

  // De geselecteerde pagina, als dat er één is en die van een plaatje komt.
  function cropTarget() {
    if (state.selected.size !== 1) return null;
    const e = byId.get([...state.selected][0]);
    return e && e.alive && state.files.get(e.fileId).image ? e : null;
  }

  function startCrop() {
    const e = cropTarget();
    if (!e || crop) return;
    stopRedacting();
    if (!els.viewer.clientHeight) { toast('Maak het venster breder om bij te snijden.', 'error'); return; }
    finishEditing();
    setActiveAnno(null, null);
    closeSigMenu();
    closeSearch();
    const { w, h } = state.files.get(e.fileId).image;
    const [W, H] = e.rotation % 180 ? [h, w] : [w, h];
    els.toasts.replaceChildren();   // een oude 'Herstel' hoort niet tijdens het bijsnijden
    els.body.classList.add('cropping');
    e.viewEl.classList.add('cropping');
    els.cropBar.hidden = false;
    els.actions.inert = els.sidebar.inert = true;
    crop = { e, cropper: null };
    crop.cropper = createCropper(e.viewEl, W, H, (r) => { els.cropSize.textContent = pixels(r.w, r.h); });
    scrollViewerTo(e);
  }

  function stopCrop() {
    if (!crop) return;
    crop.cropper.destroy();
    crop.e.viewEl.classList.remove('cropping');
    crop = null;
    els.body.classList.remove('cropping');
    els.cropBar.hidden = true;
    els.actions.inert = els.sidebar.inert = false;
    els.btnCrop.focus({ preventScroll: true });
  }

  async function applyCrop() {
    if (!crop || els.busy.classList.contains('show')) return;
    const { e, cropper } = crop;
    if (cropper.isFull()) { stopCrop(); return; }
    const old = state.files.get(e.fileId), img = old.image;
    const r = unrotateRect(cropper.rect, e.rotation, img.w, img.h);
    setBusy(true, 'Plaatje bijsnijden…');
    try {
      const image = { ...img, x: img.x + r.x, y: img.y + r.y, w: r.w, h: r.h };
      const { entries: [n] } = await openPdf(old.name, await imageToPdf(image), image, old);
      if (!crop || crop.e !== e) return;   // intussen gesloten
      // Tekst en handtekeningen blijven op dezelfde plek van het plaatje staan; wat buiten de uitsnede valt, vervalt.
      const unit = e.w / img.w, k = (n.w / r.w) / unit;
      n.annos = e.annos.map((a) => ({
        ...a, x: (a.x - r.x * unit) * k, y: (a.y - r.y * unit) * k, w: a.w * k, h: a.h * k, ...(a.size ? { size: a.size * k } : {}),
      })).filter((a) => a.x + a.w > 0 && a.y + a.h > 0 && a.x < n.w && a.y < n.h);
      n.rotation = e.rotation;
      stopCrop();
      pushUndo(snapshot());
      e.alive = false;
      state.entries[indexOf(e)] = n;
      state.selected = new Set([n.id]);
      state.anchor = state.focusId = n.id;
      state.dirty = true;
      layoutEntry(n);
      renderAnnos(n);
      sync();
      scrollViewerTo(n);
      toast('Bijgesneden', 'info', { label: 'Herstel', run: undo });
    } catch (err) {
      console.error(err);
      toast('Bijsnijden is mislukt: ' + ((err && err.message) || err), 'error');
    } finally {
      setBusy(false);
    }
  }

  function deleteSelected() {
    const n = state.selected.size;
    if (!n) return;
    if (n >= state.entries.length) {
      toast('Je kunt niet alle pagina\'s verwijderen. Kies “Sluiten” om opnieuw te beginnen.', 'error');
      return;
    }
    pushUndo(snapshot());
    const firstIdx = state.entries.findIndex((e) => state.selected.has(e.id));
    for (const e of state.entries) if (state.selected.has(e.id)) e.alive = false;
    state.entries = state.entries.filter((e) => !state.selected.has(e.id));
    const next = state.entries[Math.min(firstIdx, state.entries.length - 1)];
    state.selected = new Set([next.id]);
    state.anchor = state.focusId = next.id;
    state.dirty = true;
    sync();
    next.thumbEl.scrollIntoView({ block: 'nearest' });
    toast(`${pagesWord(n)} verwijderd`, 'info', { label: 'Herstel', run: undo });
  }

  // Verplaats de selectie naar invoegpositie `slot` (0…n, in de huidige volgorde).
  function moveSelectedTo(slot) {
    if (!state.selected.size) return;
    const moving = state.entries.filter((e) => state.selected.has(e.id));
    const rest = state.entries.filter((e) => !state.selected.has(e.id));
    const before = state.entries.slice(0, slot).filter((e) => state.selected.has(e.id)).length;
    const at = Math.max(0, Math.min(rest.length, slot - before));
    const next = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
    if (next.every((e, i) => e === state.entries[i])) return;
    pushUndo(snapshot());
    state.entries = next;
    state.dirty = true;
    sync();
    const f = byId.get(state.focusId);
    if (f) f.thumbEl.scrollIntoView({ block: 'nearest' });
  }

  function selectAll() {
    state.selected = new Set(state.entries.map((e) => e.id));
    updateSelection();
  }

  function closeDocument(force) {
    if (!force && state.dirty && !confirm('Je wijzigingen zijn nog niet bewaard. Toch sluiten?')) return;
    stopCrop();
    stopRedacting();
    if (ocr.run) { ocr.run.stopped = true; ocr.run = null; }
    ocr.check++;
    ocr.dismissed = false;
    els.ocrBar.hidden = true;
    for (const e of state.entries) e.alive = false;
    for (const e of byId.values()) { e.alive = false; thumbObs.unobserve(e.thumbEl); viewObs.unobserve(e.viewEl); }
    for (const f of state.files.values()) {
      try { f.pdf.loadingTask.destroy(); } catch (_) { /* negeer */ }
      if (f.image) f.image.bmp.close();
    }
    renderQueue.length = 0;
    byId.clear();
    state.files.clear();
    state.entries = [];
    state.selected = new Set();
    state.anchor = state.focusId = state.current = state.sourceId = state.sourceHandle = state.redactTarget = state.imageExt = null;
    state.activeAnno = null;
    editing = null;
    closeSigMenu();
    closeSearch();
    state.undo = []; state.redo = [];
    state.dirty = false;
    els.thumbs.replaceChildren();
    els.pages.replaceChildren();
    els.legendList.replaceChildren();
    els.fileName.value = '';
    els.body.classList.remove('has-doc');
    updateToolbar();
  }

  /* ---------------- Opslaan (pdf-lib) ---------------- */

  // Beveiliging: haal scripts en andere 'actieve' onderdelen uit de pagina's van het resultaat.
  // Gewone links (naar een webadres of naar een pagina) en standaardnavigatie blijven werken.
  // Scripts op documentniveau komen er sowieso niet in: het resultaat is een nieuw document.
  const SAFE_ACTIONS = new Set(['/GoTo', '/URI', '/Named']);

  function isSafeAction(ctx, obj, depth = 0) {
    const { PDFDict, PDFArray, PDFName } = PDFLib;
    const a = ctx.lookup(obj);
    if (depth > 20) return false;
    if (a instanceof PDFArray) {
      for (let i = 0; i < a.size(); i++) if (!isSafeAction(ctx, a.get(i), depth + 1)) return false;
      return true;
    }
    if (!(a instanceof PDFDict)) return true;
    const s = ctx.lookup(a.get(PDFName.of('S')));
    if (!s || !SAFE_ACTIONS.has(s.toString())) return false;
    const next = a.get(PDFName.of('Next'));
    return next ? isSafeAction(ctx, next, depth + 1) : true;
  }

  function stripActiveContent(doc) {
    const { PDFDict, PDFArray, PDFName } = PDFLib;
    const ctx = doc.context;
    const AA = PDFName.of('AA'), A = PDFName.of('A'), ANNOTS = PDFName.of('Annots'), PARENT = PDFName.of('Parent');
    let removed = 0;
    for (const page of doc.getPages()) {
      const node = page.node;
      if (node.has(AA)) { node.delete(AA); removed++; }   // acties bij openen/sluiten van de pagina
      const annots = ctx.lookup(node.get(ANNOTS));
      if (!(annots instanceof PDFArray)) continue;
      for (let i = 0; i < annots.size(); i++) {
        // De annotatie zelf en eventuele bovenliggende formuliervelden.
        let dict = ctx.lookup(annots.get(i));
        for (let depth = 0; dict instanceof PDFDict && depth < 20; depth++) {
          if (dict.has(AA)) { dict.delete(AA); removed++; }
          if (dict.has(A) && !isSafeAction(ctx, dict.get(A))) { dict.delete(A); removed++; }
          dict = ctx.lookup(dict.get(PARENT));
        }
      }
    }
    return removed;
  }

  // Alleen tekens die het standaardlettertype (Helvetica, WinAnsi) kent; de rest wordt een vraagteken.
  function winAnsi(font, str) {
    const set = new Set(font.getCharacterSet());
    let out = '';
    for (const ch of String(str).replace(/\t/g, '    ')) {
      const cp = ch.codePointAt(0);
      out += cp === 10 || set.has(cp) ? ch : '?';
    }
    return out;
  }

  // Ingevulde formulierwaarden in een verse kopie van het bronbestand zetten en de velden "plat" maken,
  // zodat de waarden vast in de pagina staan (en bij samenvoegen niet verloren gaan).
  async function fillForm(rec, issues) {
    const { PDFDocument, PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList, StandardFonts } = PDFLib;
    let doc, form;
    try {
      doc = await PDFDocument.load(rec.bytes, { updateMetadata: false });
      form = doc.getForm();
    } catch (err) {
      console.warn(err);
      issues.push(rec.name);
      return rec.lib;
    }
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const [name, value] of rec.formValues) {
      try {
        const field = form.getField(name);
        if (field instanceof PDFTextField) {
          const text = winAnsi(font, value || '');
          field.setText(text || undefined);
        } else if (field instanceof PDFCheckBox) {
          if (value && value !== 'Off') field.check(); else field.uncheck();
        } else if (field instanceof PDFRadioGroup) {
          if (value && value !== 'Off') field.select(value); else field.clear();
        } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
          if (value) field.select(value); else field.clear();
        }
        // Tekst- en keuzevelden opnieuw tekenen; vinkjes en keuzerondjes houden hun eigen uiterlijk.
        if (field instanceof PDFTextField || field instanceof PDFDropdown || field instanceof PDFOptionList) {
          field.defaultUpdateAppearances(font);
        }
      } catch (err) {
        console.warn('Veld kon niet worden ingevuld:', name, err);
        issues.push(name);
      }
    }
    flattenForm(form);
    return doc;
  }

  // Zoals pdf-lib's form.flatten(), maar per veld: één vreemd veld laat niet het hele formulier mislukken.
  function flattenForm(form) {
    const { pushGraphicsState, popGraphicsState, translate, drawObject } = PDFLib;
    for (const field of form.getFields()) {
      for (const widget of field.acroField.getWidgets()) {
        try {
          const page = form.findWidgetPage(widget);
          const ref = form.findWidgetAppearanceRef(field, widget);
          const key = page.node.newXObject('FlatWidget', ref);
          const r = widget.getRectangle();
          page.pushOperators(pushGraphicsState(), translate(r.x, r.y), drawObject(key), popGraphicsState());
        } catch (_) { /* veld zonder weergave: niets te tekenen */ }
      }
      try { form.removeField(field); } catch (_) { /* negeer */ }
    }
  }

  // Zet plekken in een vak (basisruimte) om naar PDF-coördinaten. p = eigen draaiing van de pagina (zonder onze extra draaiing).
  function placer(page, p, it) {
    const box = page.getCropBox();
    const x0 = box.x, y0 = box.y, W = box.width, H = box.height;
    // basisruimte (linksboven, y omlaag) -> PDF-coördinaten (linksonder, y omhoog)
    const toUser = (bx, by) => {
      switch (p) {
        case 90: return [x0 + by, y0 + bx];
        case 180: return [x0 + W - bx, y0 + by];
        case 270: return [x0 + W - by, y0 + H - bx];
        default: return [x0 + bx, y0 + H - by];
      }
    };
    const [cw, ch] = contentDims(it);
    const [cx, cy] = toUser(it.x + it.w / 2, it.y + it.h / 2);
    const theta = ((p - it.rot) % 360 + 360) % 360;   // draaiing tegen de klok in, in PDF-coördinaten
    const cos = Math.round(Math.cos(theta * Math.PI / 180)), sin = Math.round(Math.sin(theta * Math.PI / 180));
    // punt in de inhoud (linksboven, y omlaag) -> PDF-coördinaten
    const local = (lx, ly) => {
      const ux = lx - cw / 2, uy = ch / 2 - ly;
      return [cx + ux * cos - uy * sin, cy + ux * sin + uy * cos];
    };
    return { local, theta, cw, ch };
  }

  // Herkende tekst onzichtbaar over de scan leggen: te zoeken, te selecteren en voor te lezen.
  function drawOcr(page, p, lines, font) {
    const { degrees, pushGraphicsState, popGraphicsState, setTextRenderingMode, setCharacterSqueeze, TextRenderingMode } = PDFLib;
    page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible));
    for (const line of lines) {
      line.forEach((w, i) => {
        const { local, theta, cw, ch } = placer(page, p, w);
        const size = ch / (OCR_ASCENT + 0.22);
        const text = winAnsi(font, w.text);
        const width = font.widthOfTextAtSize(text, size);
        if (!width || !size) return;
        const [x, y] = local(0, ch - 0.22 * size);
        page.pushOperators(setCharacterSqueeze(100 * cw / width));   // even breed als het woord op de scan
        page.drawText(i < line.length - 1 ? text + ' ' : text, { x, y, size, font, rotate: degrees(theta) });
      });
    }
    page.pushOperators(popGraphicsState());
  }

  // Teken een handtekening of tekstvak op een pagina.
  async function drawAnno(out, page, p, it, font, images) {
    if (it.type === 'redact') return;   // zie redactPages
    const { degrees, rgb } = PDFLib;
    const { local, theta, cw, ch } = placer(page, p, it);
    if (it.type === 'sig') {
      let img = images.get(it.src);
      if (!img) { img = await out.embedPng(it.src); images.set(it.src, img); }
      const [x, y] = local(0, ch);
      page.drawImage(img, { x, y, width: cw, height: ch, rotate: degrees(theta) });
    } else {
      const n = parseInt(it.color.slice(1), 16);
      const color = rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
      it.text.split('\n').forEach((line, i) => {
        if (!line) return;
        const [x, y] = local(0, (i * TEXT_LINE + TEXT_BASELINE) * it.size);
        page.drawText(winAnsi(font, line), { x, y, size: it.size, font, color, rotate: degrees(theta) });
      });
    }
  }

  const REDACT_DPI = 200;
  const MAX_REDACT_PIXELS = 24e6;

  // Vervang elke pagina met gelakte vlakken door een plaatje van die pagina, met de vlakken erin getekend.
  // Alleen zo is zeker dat er niets van de tekst, plaatjes, links of opmerkingen onder het zwart achterblijft.
  async function redactPages(out) {
    const todo = state.entries.map((e, i) => ({ e, i, boxes: e.annos.filter((it) => it.type === 'redact') })).filter((x) => x.boxes.length);
    if (!todo.length) return;
    const { degrees } = PDFLib;
    const temp = await pdfjsLib.getDocument({
      data: await out.save(), useWorkerFetch: true,
      standardFontDataUrl: PDFJS_DIR + 'standard_fonts/', wasmUrl: PDFJS_DIR + 'wasm/', enableXfa: false,
    }).promise;
    try {
      for (const [n, { e, i, boxes }] of todo.entries()) {
        setBusy(true, `Pagina's lakken… ${n + 1} van ${todo.length}`);
        const page = await temp.getPage(i + 1);
        const rotation = (((page.rotate - e.rotation) % 360) + 360) % 360;   // de basisruimte van de vlakken
        const unit = page.getViewport({ scale: 1, rotation });
        const { image } = state.files.get(e.fileId);
        let scale = image ? image.w / unit.width : REDACT_DPI / 72;
        scale = Math.min(scale, Math.sqrt(MAX_REDACT_PIXELS / (unit.width * unit.height)));
        const vp = page.getViewport({ scale, rotation });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vp.width));
        canvas.height = Math.max(1, Math.round(vp.height));
        await page.render({ canvas, viewport: vp }).promise;
        const ctx = canvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        fillRedactions(ctx, boxes, canvas.width / e.w, canvas.height / e.h);
        const blobs = await Promise.all(['image/png', 'image/jpeg'].map((type) => new Promise((ok) => canvas.toBlob(ok, type, 0.9))));
        canvas.width = canvas.height = 0;
        if (!blobs[0] || !blobs[1]) throw new Error('de gelakte pagina kon niet worden gemaakt.');
        const png = blobs[0].size <= blobs[1].size;   // tekst wordt kleiner als PNG, een foto of scan als JPG
        const data = new Uint8Array(await blobs[png ? 0 : 1].arrayBuffer());
        const img = png ? await out.embedPng(data) : await out.embedJpg(data);
        out.removePage(i);
        const fresh = out.insertPage(i, [unit.width, unit.height]);
        fresh.drawImage(img, { x: 0, y: 0, width: unit.width, height: unit.height });
        if (e.rotation) fresh.setRotation(degrees(e.rotation));
      }
    } finally {
      temp.loadingTask.destroy();
    }
  }

  // Vlakken naar buiten afronden op hele pixels, zodat er geen randje blijft staan.
  function fillRedactions(ctx, boxes, sx, sy) {
    ctx.fillStyle = '#000';
    for (const b of boxes) {
      const x = Math.floor(b.x * sx), y = Math.floor(b.y * sy);
      ctx.fillRect(x, y, Math.ceil((b.x + b.w) * sx) - x, Math.ceil((b.y + b.h) * sy) - y);
    }
  }

  // Haal alles uit het bestand wat niet bij een pagina van het resultaat hoort. Een link naar een andere pagina
  // sleept bij het kopiëren namelijk een complete kopie van die pagina mee, ook als die is verwijderd of gelakt.
  async function dropUnused(doc) {
    const { PDFDict, PDFArray, PDFName, PDFRef, PDFStream } = PDFLib;
    await doc.flush();   // lettertypen en plaatjes die nog klaarstaan eerst wegschrijven
    const ctx = doc.context;
    const pages = new Set(doc.getPages().map((p) => p.ref));
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFDict) || pages.has(ref)) continue;
      const type = ctx.lookup(obj.get(PDFName.of('Type')));
      if (type !== PDFName.of('Page') && !(obj.has(PDFName.of('Contents')) && obj.has(PDFName.of('Resources')))) continue;
      for (const key of obj.keys()) if (key !== PDFName.of('Type')) obj.delete(key);
    }
    const used = new Set();
    const todo = Object.values(ctx.trailerInfo).filter(Boolean);
    while (todo.length) {
      const obj = todo.pop();
      if (obj instanceof PDFRef) {
        if (used.has(obj)) continue;
        used.add(obj);
        const target = ctx.lookup(obj);
        if (target) todo.push(target);
      } else if (obj instanceof PDFArray) todo.push(...obj.asArray());
      else if (obj instanceof PDFDict) todo.push(...obj.values());
      else if (obj instanceof PDFStream) todo.push(obj.dict);
    }
    for (const [ref] of ctx.enumerateIndirectObjects()) if (!used.has(ref)) ctx.delete(ref);
  }

  async function buildPdf(title) {
    const { PDFDocument, degrees, StandardFonts } = PDFLib;
    finishEditing();
    const out = await PDFDocument.create();
    // Kopieer per bronbestand in één keer (gedeelde lettertypen/afbeeldingen worden zo maar één keer opgenomen).
    const perFile = new Map();
    for (const e of state.entries) {
      if (!perFile.has(e.fileId)) perFile.set(e.fileId, []);
      perFile.get(e.fileId).push(e.pageIndex);
    }
    const formIssues = [];
    const copied = new Map();
    for (const [fileId, indices] of perFile) {
      const rec = state.files.get(fileId);
      const source = rec.formValues.size ? await fillForm(rec, formIssues) : rec.lib;
      copied.set(fileId, await out.copyPages(source, indices));
    }
    // Op een gelakte pagina komt geen herkende tekst: die pagina wordt een plaatje, juist om niets achter te laten.
    const ocrLines = (e) => (e.annos.some((it) => it.type === 'redact') ? null : (state.files.get(e.fileId).ocr || new Map()).get(e.pageIndex));
    const needsFont = state.entries.some((e) => (ocrLines(e) || []).length || e.annos.some((it) => it.type === 'text'));
    const font = needsFont ? await out.embedFont(StandardFonts.Helvetica) : null;
    const images = new Map();
    const cursor = new Map();
    for (const e of state.entries) {
      const i = cursor.get(e.fileId) || 0;
      cursor.set(e.fileId, i + 1);
      const page = copied.get(e.fileId)[i];
      const ownRotation = (((page.getRotation().angle || 0) % 360) + 360) % 360;
      if (e.rotation) page.setRotation(degrees((ownRotation + e.rotation) % 360));
      out.addPage(page);
      if ((ocrLines(e) || []).length) drawOcr(page, ownRotation, ocrLines(e), font);
      for (const it of e.annos) await drawAnno(out, page, ownRotation, it, font, images);
    }
    const redacted = hasRedactions();
    if (redacted) await redactPages(out);
    // Bij een gelakt document gaan titel, auteur en onderwerp van de bron niet mee: ook daar kan een naam in staan.
    const src = redacted ? null : state.files.get(state.sourceId);
    const safe = (fn) => { try { return fn(); } catch (_) { return undefined; } };
    const srcTitle = src && safe(() => src.lib.getTitle());
    out.setTitle(srcTitle || title);
    const author = src && safe(() => src.lib.getAuthor());
    if (author) out.setAuthor(author);
    const subject = src && safe(() => src.lib.getSubject());
    if (subject) out.setSubject(subject);
    const created = src && safe(() => src.lib.getCreationDate());
    if (created) out.setCreationDate(created);
    out.setModificationDate(new Date());
    out.setCreator('PDF & Beeld Studio');
    const removed = stripActiveContent(out);
    await dropUnused(out);
    return { bytes: await out.save(), removed, formIssues };
  }

  // Tekst en handtekeningen op een plaatje tekenen (ctx: ongedraaide ruimte van de pagina, in pixels).
  async function drawAnnosOnImage(ctx, e, scale) {
    for (const it of drawOrder(e.annos)) {
      if (it.type === 'redact') { fillRedactions(ctx, [it], scale, scale); continue; }
      const [cw, ch] = contentDims(it);
      ctx.save();
      ctx.scale(scale, scale);
      ctx.translate(it.x + it.w / 2, it.y + it.h / 2);
      ctx.rotate(it.rot * Math.PI / 180);
      ctx.translate(-cw / 2, -ch / 2);
      if (it.type === 'sig') {
        const img = new Image();
        img.src = it.src;
        await img.decode();
        ctx.drawImage(img, 0, 0, cw, ch);
      } else {
        ctx.font = `${it.size}px Helvetica, Arial, "Liberation Sans", sans-serif`;
        ctx.fillStyle = it.color;
        it.text.split('\n').forEach((line, i) => ctx.fillText(line, 0, (i * TEXT_LINE + TEXT_BASELINE) * it.size));
      }
      ctx.restore();
    }
  }

  // Maak het resultaat in het gevraagde bestandstype: een PDF, of een plaatje als het document één plaatje is.
  async function buildResult(name, ext) {
    if (ext === 'pdf') return buildPdf(name);
    finishEditing();
    const e = state.entries[0], { image } = state.files.get(e.fileId);
    const bytes = await encodeImage(image, mimeOf(ext), e.rotation, (ctx) => drawAnnosOnImage(ctx, e, image.w / e.w));
    return { bytes, removed: 0, formIssues: [] };
  }

  const imageFormats = () => [
    { ext: 'jpg', type: { description: 'JPG-plaatje', accept: { 'image/jpeg': ['.jpg', '.jpeg'] } } },
    { ext: 'png', type: { description: 'PNG-plaatje', accept: { 'image/png': ['.png'] } } },
    ...(canWriteWebp() ? [{ ext: 'webp', type: { description: 'WebP-plaatje', accept: { 'image/webp': ['.webp'] } } }] : []),
    { ext: 'pdf', type: PDF_TYPE },
  ];
  // De bestandstypen om uit te kiezen, met het huidige type vooraan.
  function formatsForSave() {
    if (!isImageDoc()) return [{ ext: 'pdf', type: PDF_TYPE }];
    const same = (f) => mimeOf(f.ext) === mimeOf(docExt());
    const list = imageFormats();
    return [...list.filter(same), ...list.filter((f) => !same(f))];
  }

  // Zonder bestandstoegang (Firefox, Safari) kies je het bestandstype hier; daarna volgt een download.
  function askFormat() {
    els.formatSelect.replaceChildren(...formatsForSave().map((f) => new Option(f.type.description, f.ext)));
    els.formatDialog.returnValue = '';
    els.formatDialog.showModal();
    return new Promise((ok) => els.formatDialog.addEventListener('close', () => {
      ok(els.formatDialog.returnValue === 'ok' ? els.formatSelect.value : null);
    }, { once: true }));
  }
  els.btnFormatOk.addEventListener('click', () => els.formatDialog.close('ok'));
  els.btnFormatCancel.addEventListener('click', () => els.formatDialog.close(''));

  function downloadBytes(bytes, filename) {
    const blob = new Blob([bytes], { type: mimeOf(extOf(filename)) || 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  // Bewaar: schrijft terug naar het originele bronbestand als dat kan (Edge/Chrome, naam ongewijzigd).
  // Bewaar als (asNew): altijd een nieuw bestand kiezen. Zonder bestandstoegang: download.
  async function save(asNew = false) {
    if (!state.entries.length || state.saving) return;
    const name = docName(), imageDoc = isImageDoc();
    els.fileName.value = name;
    let ext = docExt();
    const src = state.sourceHandle;
    const redacted = hasRedactions();
    const newName = redacted && !savesToOriginal() && !/gelakt/i.test(name) ? `${name} - gelakt` : name;
    state.saving = true;
    try {
      let target = null;
      if (!asNew && savesToOriginal()) {
        // De browser vraagt de eerste keer zelf of de pagina dit bestand mag wijzigen.
        let perm = 'denied';
        try { perm = await src.requestPermission({ mode: 'readwrite' }); } catch (_) { perm = 'denied'; }
        if (perm === 'granted') target = src;
        else toast(`Geen toestemming om “${src.name}” te wijzigen. Kies zelf waar je het bewaart.`, 'error');
      }
      if (!target && fsAccess('showSaveFilePicker')) {
        try {
          const opts = { suggestedName: `${newName}.${ext}`, types: formatsForSave().map((f) => f.type), id: 'pdf-samenvoegen' };
          if (src) opts.startIn = src;   // begin in de map van het bronbestand
          target = await window.showSaveFilePicker(opts);
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          target = null;
        }
      }
      if (target && imageDoc) {
        // De extensie die je in het bewaarvenster kiest, bepaalt het bestandstype.
        const chosen = extOf(target.name).toLowerCase();
        if (chosen && chosen !== 'pdf' && !mimeOf(chosen)) throw new Error('kies JPG, PNG, WebP of PDF als bestandstype.');
        if (chosen && chosen !== ext.toLowerCase()) ext = chosen;
      } else if (!target && imageDoc && asNew) {
        const chosen = await askFormat();
        if (!chosen) return;
        if (mimeOf(chosen) !== mimeOf(ext)) ext = chosen;
      }
      const filename = `${newName}.${ext}`;
      setBusy(true, imageDoc ? 'Plaatje wordt bewaard…' : 'PDF wordt samengevoegd…');
      // Eerst het hele bestand maken; pas daarna schrijven, zodat het origineel bij een fout heel blijft.
      const { bytes, removed, formIssues } = await buildResult(newName, ext);
      if (target) {
        const w = await target.createWritable();
        try {
          await w.write(bytes);
          await w.close();
        } catch (err) {
          try { await w.abort(); } catch (_) { /* negeer */ }
          throw err;
        }
        if (target === src) {
          toast(`Bewaard in het originele bestand “${src.name}”`);
        } else {
          // Net als bij "Bewaar als" in andere programma's: verder werken in het nieuwe bestand.
          state.sourceHandle = target;
          if (redacted) state.redactTarget = target;
          if (imageDoc) state.imageExt = ext;
          els.fileName.value = nameWithoutExt(target.name) || name;
          toast(`Bewaard als “${target.name}”`);
        }
      } else {
        downloadBytes(bytes, filename);
        toast(`“${filename}” is gedownload`);
      }
      if (removed) toast(`Uit veiligheid ${removed === 1 ? 'is 1 script of actief onderdeel' : `zijn ${removed} scripts of actieve onderdelen`} uit het resultaat gehaald.`);
      if (formIssues.length) toast(`Deze formuliervelden konden niet worden ingevuld: ${formIssues.join(', ')}. Controleer het resultaat.`, 'error');
      state.dirty = false;
      updateToolbar();
    } catch (err) {
      console.error(err);
      toast('Bewaren is mislukt: ' + ((err && err.message) || err), 'error');
    } finally {
      setBusy(false);
      state.saving = false;
    }
  }

  /* ---------------- Slepen: bestanden van buiten ---------------- */
  const hasFiles = (ev) => !!ev.dataTransfer && Array.from(ev.dataTransfer.types || []).includes('Files');
  let dragDepth = 0;

  function showDropOverlay(on) {
    if (on) {
      if (state.entries.length) {
        els.dropTitle.textContent = 'Laat los om achteraan toe te voegen';
        els.dropSub.textContent = `De pagina's komen na pagina ${state.entries.length}`;
      } else {
        els.dropTitle.textContent = 'Laat los om te openen';
        els.dropSub.textContent = 'Het eerste bestand wordt de bron';
      }
    }
    els.dropOverlay.classList.toggle('show', on);
    els.appendZone.classList.toggle('active', on);
  }

  window.addEventListener('dragenter', (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    dragDepth++;
    showDropOverlay(true);
  });
  window.addEventListener('dragover', (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', (ev) => {
    if (!hasFiles(ev)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 || !ev.relatedTarget) { dragDepth = 0; showDropOverlay(false); }
  });
  window.addEventListener('drop', (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    dragDepth = 0;
    showDropOverlay(false);
    const dt = ev.dataTransfer;
    // Bestand én schijfverwijzing moeten nu (synchroon) worden opgevraagd; na deze gebeurtenis kan dat niet meer.
    const pending = [];
    for (const item of Array.from(dt.items || [])) {
      if (item.kind !== 'file') continue;
      const file = item.getAsFile();
      if (!file) continue;
      let handle = null;
      if (window.isSecureContext && typeof item.getAsFileSystemHandle === 'function') {
        try { handle = item.getAsFileSystemHandle(); } catch (_) { handle = null; }
      }
      pending.push([file, handle]);
    }
    if (!pending.length) { addFiles(dt.files); return; }
    addFiles(Promise.all(pending.map(async ([file, handle]) => {
      try {
        const h = handle && await handle;
        if (h && h.kind === 'file') fileHandles.set(file, h);
      } catch (_) { /* geen schijfverwijzing: dan wordt Bewaar een download */ }
      return file;
    })));
  });

  /* ---------------- Plakken: een plaatje of PDF van het klembord ---------------- */
  const pastedFiles = new WeakSet();   // geplakte bestanden staan nog nergens op schijf
  window.addEventListener('paste', (ev) => {
    const t = ev.target;
    if (t instanceof HTMLElement && (t.matches('input, textarea, select') || t.isContentEditable)) return;
    if (document.querySelector('dialog[open]') || crop || els.busy.classList.contains('show')) return;
    const files = Array.from((ev.clipboardData && ev.clipboardData.files) || []);
    if (!files.length) return;
    ev.preventDefault();
    addFiles(files.map((f) => {
      let out = f;
      if (/^image\.\w+$/i.test(f.name)) {   // schermafbeeldingen heten op het klembord altijd 'image.png'
        const d = new Date(), p = (n) => String(n).padStart(2, '0');
        const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`;
        out = new File([f], `Geplakt ${stamp}.${extOf(f.name)}`, { type: f.type });
      }
      pastedFiles.add(out);
      return out;
    }));
  });

  /* ---------------- Slepen: pagina's herschikken ---------------- */
  let dragIds = null, dropSlot = -1, dropMarked = null;

  function clearDropMark() {
    if (dropMarked) dropMarked.classList.remove('drop-before', 'drop-after');
    dropMarked = null;
    dropSlot = -1;
  }

  function slotAt(x, y) {
    const list = state.entries;
    if (!list.length) return 0;
    let multiCol = false;
    if (list.length > 1) {
      const a = list[0].thumbEl.getBoundingClientRect(), b = list[1].thumbEl.getBoundingClientRect();
      multiCol = Math.abs(a.top - b.top) < 4;
    }
    for (let i = 0; i < list.length; i++) {
      const r = list[i].thumbEl.getBoundingClientRect();
      if (y < r.top) return i;
      if (y <= r.bottom) {
        if (multiCol ? x < r.left + r.width / 2 : y < r.top + r.height / 2) return i;
      }
    }
    return list.length;
  }

  els.thumbs.addEventListener('dragstart', (ev) => {
    const t = ev.target.closest && ev.target.closest('.thumb');
    if (!t) return;
    const e = byEl.get(t);
    if (!state.selected.has(e.id)) {
      state.selected = new Set([e.id]);
      state.anchor = state.focusId = e.id;
      updateSelection();
    }
    dragIds = new Set(state.selected);
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('application/x-pdf-pagina', String(e.id));
    requestAnimationFrame(() => {
      for (const x of state.entries) if (dragIds && dragIds.has(x.id)) x.thumbEl.classList.add('dragging');
    });
  });

  els.thumbs.addEventListener('dragend', () => {
    for (const x of state.entries) x.thumbEl.classList.remove('dragging');
    clearDropMark();
    dragIds = null;
  });

  els.sidebar.addEventListener('dragover', (ev) => {
    if (!dragIds) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'move';
    const slot = slotAt(ev.clientX, ev.clientY);
    if (slot !== dropSlot) {
      clearDropMark();
      dropSlot = slot;
      if (slot < state.entries.length) {
        dropMarked = state.entries[slot].thumbEl;
        dropMarked.classList.add('drop-before');
      } else {
        dropMarked = state.entries[state.entries.length - 1].thumbEl;
        dropMarked.classList.add('drop-after');
      }
    }
    // Automatisch scrollen bij de randen
    const r = els.sidebar.getBoundingClientRect();
    if (ev.clientY < r.top + 48) els.sidebar.scrollTop -= 14;
    else if (ev.clientY > r.bottom - 48) els.sidebar.scrollTop += 14;
  });

  els.sidebar.addEventListener('dragleave', (ev) => {
    if (!dragIds) return;
    if (!ev.relatedTarget || !els.sidebar.contains(ev.relatedTarget)) clearDropMark();
  });

  els.sidebar.addEventListener('drop', (ev) => {
    if (!dragIds) return;
    ev.preventDefault();
    const slot = dropSlot >= 0 ? dropSlot : slotAt(ev.clientX, ev.clientY);
    clearDropMark();
    moveSelectedTo(slot);
  });

  /* ---------------- Toetsenbord ---------------- */
  function moveFocus(delta, extend) {
    const list = state.entries;
    if (!list.length) return;
    const cur = byId.get(state.focusId);
    let i = cur && cur.alive ? indexOf(cur) : -1;
    i = i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + delta));
    const e = list[i];
    if (extend && state.anchor != null && byId.get(state.anchor) && byId.get(state.anchor).alive) {
      selectRange(state.anchor, e.id, false);
      e.thumbEl.scrollIntoView({ block: 'nearest' });
      scrollViewerTo(e);
    } else {
      selectOnly(e);
    }
  }

  function moveSelectionBy(delta) {
    const idx = state.entries.map((e, i) => (state.selected.has(e.id) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return;
    if (delta < 0) moveSelectedTo(Math.max(0, idx[0] - 1));
    else moveSelectedTo(Math.min(state.entries.length, idx[idx.length - 1] + 2));
  }

  document.addEventListener('keydown', (ev) => {
    const mod = ev.metaKey || ev.ctrlKey;
    const key = ev.key;
    const inField = ev.target instanceof HTMLElement && (ev.target.matches('input, textarea, select') || ev.target.isContentEditable);
    const hasDoc = state.entries.length > 0;

    if (document.querySelector('dialog[open]')) return;   // de dialogen regelen hun eigen toetsen
    if (crop) {
      if (mod && ['s', 'o', 'z', 'y', 'a'].includes(key.toLowerCase()) && !inField) { ev.preventDefault(); return; }
      if (inField || mod) return;
      if (key === 'Escape') { ev.preventDefault(); stopCrop(); }
      else if (key === 'Enter' && !(ev.target instanceof HTMLButtonElement)) { ev.preventDefault(); applyCrop(); }
      else if (crop.cropper.nudge(key, ev.shiftKey)) ev.preventDefault();
      return;
    }
    if (key === 'Escape' && !els.sigMenu.hidden) { closeSigMenu(); els.btnSign.focus(); return; }
    if (mod && !ev.altKey && key.toLowerCase() === 'o') { ev.preventDefault(); openPicker(); return; }
    if (!hasDoc) return;
    if (mod && !ev.altKey && key.toLowerCase() === 's') { ev.preventDefault(); save(ev.shiftKey); return; }
    if (mod && !ev.altKey && !ev.shiftKey && key.toLowerCase() === 'f') { ev.preventDefault(); openSearch(); return; }
    if (!els.searchBar.hidden && (key === 'F3' || (mod && !ev.altKey && key.toLowerCase() === 'g'))) {
      ev.preventDefault(); stepHit(ev.shiftKey ? -1 : 1); return;
    }
    if (els.searchBar.contains(ev.target)) {   // Delete en pijltjes horen hier niets met de pagina's te doen
      if (key === 'Escape') { ev.preventDefault(); closeSearch(); els.thumbs.focus({ preventScroll: true }); }
      else if (key === 'Enter' && ev.target === els.searchInput) { ev.preventDefault(); stepHit(ev.shiftKey ? -1 : 1); }
      return;
    }
    if (inField) {
      // Enter sluit alleen een gewoon tekstveld af; in tekstvakken en meerregelige velden is het een nieuwe regel.
      const singleLine = ev.target.matches('input:not([type=checkbox]):not([type=radio])');
      if (key === 'Escape' || (key === 'Enter' && singleLine)) ev.target.blur();
      return;
    }
    if (els.busy.classList.contains('show')) return;

    if (state.activeAnno && !mod) {
      const { e, it } = state.activeAnno;
      if (key === 'Delete' || key === 'Backspace') { ev.preventDefault(); removeAnno(e, it); return; }
      if (key === 'Escape') { setActiveAnno(null, null); return; }
      if (key === 'Enter' && it.type === 'text') { ev.preventDefault(); startEditing(e, it, false); return; }
      const step = ev.shiftKey ? 10 : 1;
      const nudge = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[key];
      if (nudge) { ev.preventDefault(); nudgeAnno(e, it, nudge[0], nudge[1]); return; }
    }

    if (key === 'Escape' && isRedacting()) { stopRedacting(); return; }
    if (key === 'Escape' && !els.searchBar.hidden) { closeSearch(); return; }
    if (mod && key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
    if (mod && key.toLowerCase() === 'y') { ev.preventDefault(); redo(); return; }
    if (mod && key.toLowerCase() === 'a') { ev.preventDefault(); selectAll(); return; }
    if (key === 'Delete' || key === 'Backspace') { ev.preventDefault(); deleteSelected(); return; }

    const nav = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 5, PageUp: -5 };
    if (key in nav) {
      ev.preventDefault();
      if (ev.altKey && (key === 'ArrowUp' || key === 'ArrowDown')) moveSelectionBy(nav[key]);
      else moveFocus(nav[key], ev.shiftKey);
      return;
    }
    if (key === 'Home') { ev.preventDefault(); moveFocus(-Infinity, ev.shiftKey); return; }
    if (key === 'End') { ev.preventDefault(); moveFocus(Infinity, ev.shiftKey); return; }
  });

  /* ---------------- Knoppen ---------------- */
  els.btnPick.addEventListener('click', (ev) => { ev.stopPropagation(); openPicker(); });
  els.dropzone.addEventListener('click', () => openPicker());
  els.btnAdd.addEventListener('click', () => openPicker());
  els.appendZone.addEventListener('click', () => openPicker());
  els.fileInput.addEventListener('change', () => {
    const list = Array.from(els.fileInput.files || []);
    els.fileInput.value = '';
    addFiles(list);
  });
  els.btnRotL.addEventListener('click', () => rotateSelected(-90));
  els.btnRotR.addEventListener('click', () => rotateSelected(90));
  els.btnDelete.addEventListener('click', deleteSelected);
  els.btnUndo.addEventListener('click', undo);
  els.btnRedo.addEventListener('click', redo);
  els.btnSave.addEventListener('click', () => save(false));
  els.btnSaveAs.addEventListener('click', () => save(true));
  els.btnSearch.addEventListener('click', () => { if (els.searchBar.hidden) openSearch(); else closeSearch(); });
  els.btnSearchPrev.addEventListener('click', () => stepHit(-1));
  els.btnSearchNext.addEventListener('click', () => stepHit(1));
  els.btnSearchClose.addEventListener('click', () => { closeSearch(); els.btnSearch.focus(); });
  els.searchInput.addEventListener('input', () => {
    clearTimeout(search.timer);
    search.pendingFresh = true;
    search.timer = setTimeout(() => runSearch(true), 150);
  });
  els.btnRedact.addEventListener('click', () => { if (isRedacting()) stopRedacting(); else startRedacting(); });
  els.btnRedactDone.addEventListener('click', stopRedacting);
  els.btnRedactHits.addEventListener('click', redactHits);
  els.btnOcr.addEventListener('click', () => { if (ocr.run) cancelOcr(); else startOcr(); });
  els.btnOcrSearch.addEventListener('click', () => startOcr(true));
  els.btnOcrClose.addEventListener('click', () => { if (ocr.run) cancelOcr(); ocr.dismissed = true; els.ocrBar.hidden = true; });
  els.btnCrop.addEventListener('click', startCrop);
  els.btnCropOk.addEventListener('click', applyCrop);
  els.btnCropCancel.addEventListener('click', stopCrop);
  els.btnClose.addEventListener('click', () => closeDocument(false));
  els.fileName.addEventListener('input', () => { state.dirty = state.dirty || state.entries.length > 0; updateToolbar(); });
  els.fileName.addEventListener('blur', () => { els.fileName.value = docName(); updateToolbar(); });

  window.addEventListener('beforeunload', (ev) => {
    if (state.dirty && state.entries.length) { ev.preventDefault(); ev.returnValue = ''; }
  });

  /* ---------------- Koppeling met een andere tool op dit websiteadres ----------------
     Een tool op hetzelfde adres (bijvoorbeeld de Informatiemanagement-tool) opent deze pagina met
     #koppeling=<kenmerk> in een nieuw tabblad of in de geïnstalleerde app, en stuurt er PDF's of plaatjes naartoe.
     "Terugzetten" stuurt het resultaat terug. Berichten gaan over een BroadcastChannel met dat eenmalige, geheime
     kenmerk in de naam: alleen vensters op precies dit websiteadres die het kennen, kunnen meepraten. Zolang de
     andere tool open is, houdt die een Web Lock met dezelfde naam vast. Een Informatiemanagement-tool van vóór 4.72.3
     opent #koppeling zonder kenmerk en praat via window.opener; dan telt alleen dat venster. */
  const MAX_LINK_FILES = 50;

  let linkPeer = null; // { send(bericht), isOpen() }
  function connectLink(onMessage) {
    const id = (/^#koppeling=([\w-]{16,64})$/.exec(location.hash) || [])[1];
    if (id) {
      const name = 'im-koppeling-' + id;
      const channel = new BroadcastChannel(name);
      channel.onmessage = (ev) => onMessage(ev.data);
      return {
        send: (message) => channel.postMessage(message),
        isOpen: async () => !navigator.locks || (await navigator.locks.query()).held.some((lock) => lock.name === name),
      };
    }
    const opener = location.hash === '#koppeling' ? window.opener : null;
    if (!opener) return null;
    window.addEventListener('message', (ev) => { if (ev.source === opener && ev.origin === location.origin) onMessage(ev.data); });
    return { send: (message) => opener.postMessage(message, location.origin), isOpen: async () => !opener.closed };
  }

  function updateLinkUi() {
    els.btnReturn.hidden = !link.active;
    els.body.classList.toggle('linked', link.active);
    els.btnSave.classList.toggle('primary', !link.active);
    els.btnReturn.disabled = !link.active || state.entries.length === 0 || link.busy;
    els.btnReturn.title = link.active ? `Zet het resultaat terug bij ${link.label} (als nieuwe bijlage)` : '';
  }

  // Naam voor het nieuwe bestand: de bron plus wat er is gebeurd, bijvoorbeeld "Contract - ondertekend".
  function suggestedSuffix() {
    if (hasRedactions()) return 'gelakt';
    if (state.entries.some((e) => e.annos.some((it) => it.type === 'sig'))) return 'ondertekend';
    if ([...state.files.values()].some((f) => f.formValues.size) || state.entries.some((e) => e.annos.length)) return 'ingevuld';
    if (new Set(state.entries.map((e) => e.fileId)).size > 1) return 'samengevoegd';
    if (state.entries.some((e) => isCropped(state.files.get(e.fileId)))) return 'bijgesneden';
    if (hasOcr()) return 'doorzoekbaar';
    return 'bewerkt';
  }
  const hasOcr = () => state.entries.some((e) => ((state.files.get(e.fileId).ocr || new Map()).get(e.pageIndex) || []).length);
  const isCropped = (f) => !!f.image && f.id !== f.root;
  // De originele naam blijft altijd staan; je kiest alleen wat erachter komt.
  const returnBase = () => link.bron || 'Document';
  const cleanSuffix = (v) => sanitizeName(v).replace(/^[\s-]+/, '');
  function markSuffixChips() {
    const v = cleanSuffix(els.returnName.value).toLowerCase();
    for (const b of els.returnSuffixes.querySelectorAll('.chip')) b.setAttribute('aria-pressed', String(v === b.dataset.suffix));
  }
  async function openReturnDialog() {
    if (!link.active || link.busy || !state.entries.length) return;
    if (!(await linkPeer.isOpen())) { toast('Het venster waaruit je dit bestand opende is gesloten. Bewaar het resultaat met Bewaar.', 'error'); return; }
    if (els.returnDialog.open) return;
    finishEditing();
    els.returnBase.textContent = returnBase();
    els.returnBase.title = `${returnBase()}.${docExt()}`;
    els.chipCrop.hidden = !state.entries.some((e) => state.files.get(e.fileId).image);
    els.chipRedact.hidden = !hasRedactions();
    els.chipOcr.hidden = !hasOcr();
    els.returnName.value = suggestedSuffix();
    els.returnHint.textContent = `Het resultaat komt als nieuwe bijlage bij ${link.label}. Het origineel blijft bewaard.`;
    markSuffixChips();
    els.returnDialog.showModal();
    els.returnName.focus();
    els.returnName.select();
  }
  els.returnSuffixes.addEventListener('click', (ev) => {
    const b = ev.target.closest('.chip');
    if (!b) return;
    els.returnName.value = b.dataset.suffix;
    markSuffixChips();
    els.returnName.focus();
  });
  els.returnName.addEventListener('input', markSuffixChips);
  els.returnName.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); els.btnReturnOk.click(); } });
  els.btnReturnCancel.addEventListener('click', () => els.returnDialog.close());
  els.btnReturnOk.addEventListener('click', () => {
    const suffix = cleanSuffix(els.returnName.value);
    if (!suffix) { els.returnName.focus(); return; }
    els.returnDialog.close();
    els.fileName.value = sanitizeName(`${returnBase()} - ${suffix}`);
    returnResult();
  });

  async function returnResult() {
    if (!link.active || link.busy || !state.entries.length) return;
    link.busy = true;
    if (!(await linkPeer.isOpen())) { link.busy = false; toast('Het venster waaruit je dit bestand opende is gesloten. Bewaar het resultaat met Bewaar.', 'error'); return; }
    const name = docName(), ext = docExt();
    els.fileName.value = name;
    updateLinkUi();
    setBusy(true, ext === 'pdf' ? 'PDF wordt gemaakt…' : 'Plaatje wordt gemaakt…');
    try {
      const { bytes, removed, formIssues } = await buildResult(name, ext);
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      linkPeer.send({ type: 'pdftool:resultaat', versie: 1, sessie: link.sessie, naam: `${name}.${ext}`, bytes: buf });
      if (removed) toast(`Uit veiligheid ${removed === 1 ? 'is 1 script of actief onderdeel' : `zijn ${removed} scripts of actieve onderdelen`} uit het resultaat gehaald.`);
      if (formIssues.length) toast(`Deze formuliervelden konden niet worden ingevuld: ${formIssues.join(', ')}. Controleer het resultaat.`, 'error');
      // Wacht op de bevestiging; komt die niet, dan blijft "nog niet bewaard" staan.
      link.wacht = setTimeout(() => {
        link.busy = false; updateLinkUi();
        toast('Geen bevestiging ontvangen. Controleer of de bijlage is toegevoegd, of bewaar het resultaat met Bewaar.', 'error');
      }, 15000);
    } catch (err) {
      console.error(err);
      link.busy = false; updateLinkUi();
      toast('Terugzetten is mislukt: ' + ((err && err.message) || err), 'error');
    } finally {
      setBusy(false);
    }
  }

  function onLinkMessage(d) {
    if (!d || typeof d !== 'object' || d.versie !== 1) return;
    if (d.type === 'im:open') {
      if (typeof d.sessie !== 'string' || d.sessie.length > 100 || !Array.isArray(d.bestanden) || d.bestanden.length > MAX_LINK_FILES) return;
      if (state.dirty && state.entries.length && !confirm('Er staat nog een document open dat niet is bewaard. Vervangen door het nieuwe bestand?')) return;
      const files = [];
      for (const b of d.bestanden) {
        if (!b || !(b.bytes instanceof ArrayBuffer) || typeof b.naam !== 'string') continue;
        const naam = b.naam.slice(-200) || 'Document.pdf';
        files.push(new File([b.bytes], naam, { type: isImageFile({ name: naam, type: '' }) ? mimeOf(extOf(naam)) || '' : 'application/pdf' }));
      }
      closeDocument(true);
      link.active = true;
      link.sessie = d.sessie;
      link.label = typeof d.label === 'string' && d.label.trim() ? `“${d.label.trim().slice(0, 120)}”` : 'de tool waaruit je dit opende';
      updateLinkUi();
      link.bron = files.length ? nameWithoutExt(files[0].name) : '';
      if (files.length) addFiles(files);
      toast(`Geopend vanuit ${link.label}. Klaar? Klik op Terugzetten.`);
    } else if (d.type === 'im:ontvangen' && link.active && d.sessie === link.sessie) {
      clearTimeout(link.wacht);
      link.busy = false;
      if (d.ok) {
        state.dirty = false;
        updateToolbar();
        toast(`Bijlage “${String(d.bestandsnaam || '').slice(0, 200)}” toegevoegd bij ${link.label}`);
      } else {
        updateLinkUi();
        toast('Toevoegen als bijlage is mislukt: ' + String(d.fout || 'onbekende fout').slice(0, 300), 'error');
      }
    }
  }

  els.btnReturn.addEventListener('click', openReturnDialog);
  linkPeer = connectLink(onLinkMessage);
  if (linkPeer) linkPeer.send({ type: 'pdftool:klaar', versie: 1 });

  /* ---------------- Als losse app ----------------
     Geïnstalleerd in Edge of Chrome kan de computer bestanden rechtstreeks met deze app openen ("Open met").
     Bewaar werkt dan het origineel bij, net als na het openen met de bestandskiezer. */
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(({ files }) => {
      if (!files || !files.length) return;
      addFiles(Promise.all(files.map(async (h) => {
        try { const f = await h.getFile(); fileHandles.set(f, h); return f; } catch (_) { return null; }
      })).then((list) => list.filter(Boolean)));
    });
  }
  updateToolbar();
})();

// Ook zonder internet te openen (zie sw.js)
if ('serviceWorker' in navigator && window.self === window.top) navigator.serviceWorker.register('sw.js').catch((err) => console.error(err));
