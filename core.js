/* Shared helpers: library loading, file opening, page rendering, text layout, saving. */
const P = { tools: [] };
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.flat().filter(k => k != null && k !== false));
  return n;
};
/* Only fixed markup from this code goes through svg(); never file content. */
const svg = (d, extra = '') => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" ${extra}>${d}</svg>`; return t.content.firstChild; };

/* ---------- libraries, loaded only when a tool needs them ---------- */
const CDN = window.desktop ? new URL('lib/', location.href).href : 'https://cdn.jsdelivr.net/npm/'; // the PC version carries its own copies
const asset = p => window.SITE ? window.SITE + p.split('/').pop() : CDN + p; // the hosted website keeps every file in one folder
const LIB = {
  PDFLib: '@cantoo/pdf-lib@2.11.1/dist/pdf-lib.min.js',
  pdfjsLib: 'pdfjs-dist@3.11.174/build/pdf.min.js',
  JSZip: 'jszip@3.10.1/dist/jszip.min.js',
  docx: 'docx@9.5.1/dist/index.iife.js',
  docxPreview: 'docx-preview@0.4.1/dist/docx-preview.min.js',
  PptxGenJS: 'pptxgenjs@4.0.1/dist/pptxgen.min.js',
  pptxPreview: 'pptx-preview@1.0.7/dist/pptx-preview.umd.js',
  XLSX: 'xlsx@0.18.5/dist/xlsx.full.min.js',
  ExcelJS: 'exceljs@4.4.0/dist/exceljs.min.js',
  html2canvas: 'html2canvas@1.4.1/dist/html2canvas.min.js',
  DOMPurify: 'dompurify@3.2.6/dist/purify.min.js',
  Tesseract: 'tesseract.js@7.0.0/dist/tesseract.min.js',
};
const NAMES = { docxPreview: 'docx', docx: 'docx' };
const loaded = {};
const script = src => loaded[src] ||= new Promise((ok, no) => {
  const s = el('script', { src, onload: ok, onerror: () => { delete loaded[src]; s.remove(); no(new Error('A part of this tool could not load. Check your internet connection and try again.')); } });
  document.head.append(s);
});
const libs = {};
async function need(...names) {
  for (const n of names) {
    if (libs[n]) continue;
    // docx and docx-preview both use the global name "docx", so keep each one's own copy
    if (NAMES[n]) { if (n === 'docxPreview') await need('JSZip'); await script(asset(LIB[n])); libs[n] = window.docx; continue; }
    if (n === 'PptxGenJS') await need('JSZip');
    await script(asset(LIB[n])); libs[n] = window[n];
    if (n === 'pdfjsLib') libs[n].GlobalWorkerOptions.workerSrc = asset('pdfjs-dist@3.11.174/build/pdf.worker.min.js');
  }
  return libs;
}

/* ---------- small utilities ---------- */
const size = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(0) + ' KB' : (b / 1048576).toFixed(b < 10485760 ? 2 : 1) + ' MB';
const base = n => n.replace(/\.[^.]+$/, '');
const ext = n => (n.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
const pdfBlob = b => new Blob([b], { type: 'application/pdf' });
const out = (name, data) => ({ name, blob: data instanceof Blob ? data : /\.pdf$/.test(name) ? pdfBlob(data) : new Blob([data]) });
const toBlob = (c, type = 'image/jpeg', q = .9) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('This page is too large for your device to render. Try a lower quality.')), type, q));
const bytesOf = async b => new Uint8Array(await b.arrayBuffer());
const canvas = (w, h) => el('canvas', { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const pause = () => new Promise(r => setTimeout(r));
async function imageOf(src) { // File, Blob or data URL to a decoded <img>
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  const i = new Image(); i.src = url;
  try { await i.decode(); } catch { throw new Error('This picture could not be read. Use a JPG, PNG or WebP file.'); }
  return i;
}
function parsePages(text, n) { // "1-3, 5, 8-" to groups of zero-based indexes
  const groups = [];
  for (const part of text.split(/[,;]+/).map(s => s.trim()).filter(Boolean)) {
    const m = part.match(/^(\d*)\s*(-|–|to)?\s*(\d*)$/i);
    if (!m || (!m[1] && !m[3])) throw new Error(`"${part}" is not a page range. Write it like 1-3, 5, 8-10.`);
    let a = m[1] ? +m[1] : 1, b = m[2] ? (m[3] ? +m[3] : n) : a;
    if (a < 1 || b < 1 || a > n || b > n) throw new Error(`This PDF has ${n} pages, so "${part}" is out of range.`);
    const g = []; const s = a <= b ? 1 : -1; for (let i = a; s > 0 ? i <= b : i >= b; i += s) g.push(i - 1);
    groups.push(g);
  }
  if (!groups.length) throw new Error('Type at least one page number or range.');
  return groups;
}

/* ---------- dialogs ---------- */
function ask(build) { // build(close) returns nodes; resolves with the value given to close
  const d = $('#dlg');
  return new Promise(ok => {
    let v = null; const close = x => { v = x; d.close(); };
    d.replaceChildren(...[build(close)].flat()); d.onclose = () => { d.replaceChildren(); ok(v); }; d.showModal();
  });
}
const askPassword = (name, wrong) => ask(close => el('form', { onsubmit: e => { e.preventDefault(); close(e.target.elements[0].value); } },
  el('h2', {}, 'This PDF has a password'), el('p', {}, wrong ? 'That password did not open ' + name + '. Try again.' : 'Enter the password to open ' + name + '.'),
  el('input', { type: 'password', id: 'open-password', autocomplete: 'off', 'aria-label': 'PDF password' }),
  el('div', { className: 'bar' }, el('button', { className: 'btn go' }, 'Open'), el('button', { className: 'btn', type: 'button', onclick: () => close(null) }, 'Cancel'))));

/* ---------- opening PDFs ---------- */
const opened = new WeakMap(); // File -> decrypted bytes
async function openPdf(file) {
  if (opened.has(file)) return opened.get(file);
  const { PDFLib } = await need('PDFLib', 'pdfjsLib');
  let bytes = await bytesOf(file);
  const encrypted = async pw => { const d = await PDFLib.PDFDocument.load(bytes, { password: pw, updateMetadata: false }); return d.save(); };
  let pd, task = libs.pdfjsLib.getDocument(jsOpts(bytes));
  try { pd = await task.promise; }
  catch (e) {
    if (e.name !== 'PasswordException') throw new Error(`${file.name} could not be opened as a PDF. If it is damaged, try Repair PDF.`);
    for (let wrong = false; ; wrong = true) {
      const pw = await askPassword(file.name, wrong); if (pw == null) throw new Error('This PDF needs its password before it can be used.');
      try { bytes = await encrypted(pw); break; } catch (e) { if (!/password/i.test(e.message)) throw e; }
    }
    opened.set(file, bytes); return bytes;
  }
  const locked = await pd.getPermissions(); pd.destroy();
  if (locked) try { bytes = await encrypted(''); } catch { /* leave it as it is */ }
  opened.set(file, bytes); return bytes;
}
const jsOpts = b => ({ data: b.slice(), isEvalSupported: false, cMapUrl: asset('pdfjs-dist@3.11.174/cmaps/'), cMapPacked: true });
const views = new WeakMap(); // File -> pdf.js document
async function viewPdf(file) {
  if (!views.has(file)) views.set(file, (async () => { const b = await openPdf(file); return libs.pdfjsLib.getDocument(jsOpts(b)).promise; })());
  try { return await views.get(file); } catch (e) { views.delete(file); throw e; }
}
async function loadLib(file) {
  const b = await openPdf(file); // pdf-lib: for editing the file itself
  try { return await libs.PDFLib.PDFDocument.load(b, { updateMetadata: false }); }
  catch { throw new Error(`${file.name} is damaged. Run it through Repair PDF first.`); }
}
const saveLib = (doc, o = {}) => doc.save({ useObjectStreams: true, ...o });
async function subset(src, idx) { // new document with these pages
  const d = await libs.PDFLib.PDFDocument.create(); (await d.copyPages(src, idx)).forEach(p => d.addPage(p)); return d;
}

/* ---------- rendering ---------- */
let queue = Promise.resolve(); // one page at a time: the text switch below is shared by every canvas
const render = (...a) => { const r = queue.then(() => renderNow(...a)); queue = r.catch(() => {}); return r; };
async function renderNow(page, scale, opt = {}) {
  let vp = page.getViewport({ scale }); const max = opt.max || 16e6;
  if (vp.width * vp.height > max) vp = page.getViewport({ scale: scale * Math.sqrt(max / vp.width / vp.height) });
  const c = canvas(vp.width, vp.height), x = c.getContext('2d', { willReadFrequently: !!opt.read });
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  const pr = CanvasRenderingContext2D.prototype, keep = [pr.fillText, pr.strokeText];
  if (opt.noText) pr.fillText = pr.strokeText = () => {}; // draws only the graphics, used behind editable text
  try { await page.render({ canvasContext: x, viewport: vp, annotationMode: opt.noForms ? 0 : 1 }).promise; }
  finally { [pr.fillText, pr.strokeText] = keep; }
  c.k = vp.scale; return c;
}

/* ---------- drawing in the space a reader sees (handles rotation and crop) ---------- */
function visual(page, draw) {
  const L = libs.PDFLib, c = page.getCropBox(), r = ((page.getRotation().angle % 360) + 360) % 360, { x, y, width: w, height: h } = c;
  const [W, H] = r % 180 ? [h, w] : [w, h];
  const m = { 0: [1, 0, 0, 1, x, y], 90: [0, 1, -1, 0, x + w, y], 180: [-1, 0, 0, -1, x + w, y + h], 270: [0, -1, 1, 0, x, y + h] }[r] || [1, 0, 0, 1, x, y];
  page.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(...m));
  const done = () => page.pushOperators(L.popGraphicsState());
  const v = draw(W, H, m); return v?.then ? v.then(z => { done(); return z; }) : (done(), v);
}
const unvisual = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/* Text. Fonts built into PDF cover Western letters only; anything else is drawn as a sharp picture. */
const FONTS = {
  Helvetica: { css: 'Arial,"Liberation Sans",Helvetica,Mukta,sans-serif', asc: .9465, pdf: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'] },
  Times: { css: '"Times New Roman","Liberation Serif",Times,serif', asc: .9375, pdf: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'] },
  Courier: { css: '"Courier New","Liberation Mono",Courier,monospace', asc: .8665, pdf: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'] },
};
const western = s => /^[\x20-\x7e\xa0-\xff\u20ac\u2018\u2019\u201c\u201d\u2013\u2014\u2022\u2026\u2122]*$/.test(s);
const cssFont = o => `${o.italic ? 'italic ' : ''}${o.bold ? 700 : 400} ${o.size}px ${FONTS[o.font || 'Helvetica'].css}`;
const ruler = document.createElement('canvas').getContext('2d');
const textWidth = o => { ruler.font = cssFont(o); return Math.max(...o.text.split('\n').map(t => ruler.measureText(t).width)); };
async function drawText(doc, page, o) { // o: text,x,top,size,font,bold,italic,color,opacity,H  (top counts down from the page top)
  const L = libs.PDFLib, f = FONTS[o.font || 'Helvetica'], lines = o.text.split('\n'), [r, g, b] = hexRgb(o.color || '#000000');
  if (lines.every(western)) {
    const name = f.pdf[(o.bold ? 1 : 0) + (o.italic ? 2 : 0)]; doc._f ||= {};
    const font = doc._f[name] ||= await doc.embedFont(L.StandardFonts[name]);
    lines.forEach((t, i) => t && page.drawText(t, { x: o.x, y: o.H - o.top - (i * 1.2 + f.asc) * o.size, size: o.size, font, color: L.rgb(r / 255, g / 255, b / 255), opacity: o.opacity ?? 1 }));
  } else {
    const im = await textPicture(o), png = await doc.embedPng(await bytesOf(im.blob));
    page.drawImage(png, { x: o.x - im.pad, y: o.H - o.top - im.h + im.pad, width: im.w, height: im.h, opacity: o.opacity ?? 1 });
  }
}
async function textPicture(o) {
  await document.fonts.load(cssFont(o), o.text).catch(() => {});
  const k = Math.min(6, Math.max(2, 300 / o.size)), pad = o.size * .3, w = textWidth(o) + pad * 2, lines = o.text.split('\n'), h = lines.length * o.size * 1.2 + pad * 2;
  const c = canvas(w * k, h * k), x = c.getContext('2d'); x.scale(k, k); x.font = cssFont(o); x.fillStyle = o.color || '#000';
  lines.forEach((t, i) => x.fillText(t, pad, pad + (i * 1.2 + FONTS[o.font || 'Helvetica'].asc) * o.size));
  return { blob: await toBlob(c, 'image/png'), w, h, pad };
}
/* Invisible, searchable words placed over a picture of a page. Any script works because nothing is drawn. */
function hiddenText(doc, page, words, H) { // words: {t,x,y,w,h} from the top left
  const L = libs.PDFLib, c = doc.context;
  if (!doc._hid) {
    const map = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfrange <0000> <FFFF> <0000> endbfrange endcmap CMapName currentdict /CMap defineresource pop end end';
    const desc = c.register(c.obj({ Type: 'FontDescriptor', FontName: 'HiddenText', Flags: 4, FontBBox: [0, -200, 500, 800], ItalicAngle: 0, Ascent: 800, Descent: -200, CapHeight: 700, StemV: 80 }));
    const cid = c.register(c.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'HiddenText', CIDSystemInfo: { Registry: L.PDFString.of('Adobe'), Ordering: L.PDFString.of('Identity'), Supplement: 0 }, FontDescriptor: desc, DW: 500, CIDToGIDMap: 'Identity' }));
    doc._hid = c.register(c.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'HiddenText', Encoding: 'Identity-H', DescendantFonts: [cid], ToUnicode: c.register(c.flateStream(map)) }));
  }
  const key = page.node.newFontDictionary('Hid', doc._hid), ops = [L.pushGraphicsState(), L.beginText(), L.setTextRenderingMode(3)];
  for (const w of words) {
    const t = w.t + ' '; let hex = ''; for (let i = 0; i < t.length; i++) hex += t.charCodeAt(i).toString(16).padStart(4, '0');
    ops.push(L.setFontAndSize(key, w.h), L.setCharacterSqueeze(Math.max(1, w.w / (w.t.length * .5 * w.h) * 100)), L.setTextMatrix(1, 0, 0, 1, w.x, H - w.y - w.h * .8), L.showText(L.PDFHexString.of(hex)));
  }
  page.pushOperators(...ops, L.endText(), L.popGraphicsState());
}
async function pagesFromPictures(pages) { // [{canvas,w,h,words}] to PDF bytes
  await need('PDFLib'); const doc = await libs.PDFLib.PDFDocument.create();
  for (const p of pages) {
    const pg = doc.addPage([p.w, p.h]), im = await doc.embedJpg(await bytesOf(p.blob || await toBlob(p.canvas, 'image/jpeg', p.q || .9)));
    pg.drawImage(im, { x: 0, y: 0, width: p.w, height: p.h }); if (p.words?.length) hiddenText(doc, pg, p.words, p.h);
  }
  return saveLib(doc);
}

/* ---------- reading a page's text as lines and segments ---------- */
async function layout(page, withColor) {
  const vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent(); await page.getOperatorList();
  const U = libs.pdfjsLib.Util, items = [];
  for (const it of tc.items) {
    if (!it.str?.trim()) continue;
    const m = U.transform(vp.transform, it.transform), s = Math.hypot(m[2], m[3]) || it.height || 10;
    if (Math.abs(m[1]) > Math.abs(m[0]) * .2) continue; // sideways text is left in the background picture
    let name = ''; try { name = page.commonObjs.get(it.fontName)?.name || ''; } catch { /* font not ready */ }
    const fam = tc.styles[it.fontName]?.fontFamily || '';
    items.push({ t: it.str, x: m[4], b: m[5], y: m[5] - s * .85, w: it.width, h: s * 1.1, size: s, name,
      bold: /bold|black|heavy|semib|demi/i.test(name), italic: /ital|obli/i.test(name),
      font: /cour|mono|consol/i.test(name || fam) ? 'Courier' : /times|serif|roman|georgia|garamond|cambria|book/i.test(name + (fam === 'serif' ? 'serif' : '')) && !/sans/i.test(name) ? 'Times' : 'Helvetica' });
  }
  items.sort((a, b) => a.b - b.b || a.x - b.x);
  const rows = [];
  for (const it of items) {
    const r = rows.findLast?.(r => Math.abs(r.b - it.b) < Math.max(2, Math.min(r.size, it.size) * .35)) ?? null;
    if (r) { r.items.push(it); r.size = Math.max(r.size, it.size); } else rows.push({ b: it.b, size: it.size, items: [it] });
  }
  const lines = rows.map(r => {
    r.items.sort((a, b) => a.x - b.x); const segs = [];
    for (const it of r.items) {
      const s = segs.at(-1), gap = s ? it.x - (s.x + s.w) : 0;
      if (s && gap < Math.max(it.size, s.size) * 1.1) {
        const sp = gap > it.size * .12 && !/\s$/.test(s.t) && !/^\s/.test(it.t) ? ' ' : '', last = s.runs.at(-1);
        if (last.bold === it.bold && last.italic === it.italic && Math.abs(last.size - it.size) < 1) last.t += sp + it.t; else s.runs.push({ ...it, t: sp + it.t });
        s.t += sp + it.t; s.w = Math.max(s.w, it.x + it.w - s.x); s.y = Math.min(s.y, it.y); s.h = Math.max(s.h, it.h); s.size = Math.max(s.size, it.size);
      } else segs.push({ ...it, runs: [{ ...it }] });
    }
    return { y: Math.min(...segs.map(s => s.y)), b: r.b, size: r.size, segs };
  }).sort((a, b) => a.b - b.b);
  const res = { W: vp.width, H: vp.height, lines, items };
  if (withColor && items.length) { const c = await render(page, 1.5, { read: true }); for (const l of lines) for (const s of l.segs) Object.assign(s, inkOf(c, s)); }
  return res;
}
function inkOf(c, s) { // colour of the text and what is behind it
  const k = c.k, x = Math.max(0, Math.floor(s.x * k)), y = Math.max(0, Math.floor(s.y * k)), w = Math.min(c.width - x, Math.ceil(s.w * k)), h = Math.min(c.height - y, Math.ceil(s.h * k));
  if (w < 1 || h < 1) return { color: '#000000', bg: '#ffffff' };
  const d = c.getContext('2d').getImageData(x, y, w, h).data, n = new Map(), hex = v => '#' + v.toString(16).padStart(6, '0');
  for (let i = 0; i < d.length; i += 4) { const v = d[i] << 16 | d[i + 1] << 8 | d[i + 2]; n.set(v, (n.get(v) || 0) + 1); }
  const bg = [...n].reduce((a, b) => b[1] > a[1] ? b : a)[0], dist = v => Math.abs((v >> 16) - (bg >> 16)) + Math.abs((v >> 8 & 255) - (bg >> 8 & 255)) + Math.abs((v & 255) - (bg & 255));
  let far = bg; for (const v of n.keys()) if (dist(v) > dist(far)) far = v;
  return { color: dist(far) < 60 ? '#000000' : hex(far), bg: hex(bg) };
}
const wordsOf = lay => lay.lines.flatMap(l => l.segs.flatMap(s => { // approximate word boxes
  const r = []; ruler.font = `${s.bold ? 700 : 400} 100px ${FONTS[s.font].css}`; const w = t => ruler.measureText(t).width, k = s.w / (w(s.t) || 1); let i = 0; for (const p of s.t.split(/(\s+)/)) { if (p.trim()) r.push({ t: p, x: s.x + k * w(s.t.slice(0, i)), y: s.y, w: k * w(p), h: s.h }); i += p.length; } return r; }));

/* Where pictures sit on a page, and the pictures themselves */
async function pictures(page) {
  const O = libs.pdfjsLib.OPS, U = libs.pdfjsLib.Util, vp = page.getViewport({ scale: 1 }), ops = await page.getOperatorList(), r = []; let m = vp.transform, st = [];
  ops.fnArray.forEach((fn, i) => {
    const a = ops.argsArray[i];
    if (fn === O.save) st.push(m); else if (fn === O.restore) m = st.pop() || vp.transform; else if (fn === O.transform) m = U.transform(m, a);
    else if (fn === O.paintFormXObjectBegin) { st.push(m); if (a[0]) m = U.transform(m, a[0]); } else if (fn === O.paintFormXObjectEnd) m = st.pop() || vp.transform;
    else if ([O.paintImageXObject, O.paintInlineImageXObject, O.paintImageMaskXObject].includes(fn)) {
      const b = U.getAxialAlignedBoundingBox([0, 0, 1, 1], m); r.push({ x: b[0], y: b[1], w: b[2] - b[0], h: b[3] - b[1], id: fn === O.paintImageXObject ? a[0] : null });
    }
  });
  return r;
}

/* ---------- saving ---------- */
const saver = window.claude?.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
async function save(o) {
  if (window.desktop) return desktopSave(o);
  const d = await Promise.race([saver, new Promise(r => setTimeout(r, 4000, null))]);
  if (d) {
    try { await d.save({ filename: o.name, data: o.blob }); return 'Saved ' + o.name + '.'; }
    catch (e) { return e.code === 'declined' ? 'Download cancelled. The file is still here.' : e.code === 'rate_limited' ? 'Another download is still open. Finish it, then try again.' : 'This view cannot save files. Open the page in a browser on a computer and try again.'; }
  }
  const a = el('a', { href: URL.createObjectURL(o.blob), download: o.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return window.claude ? 'Download started. If nothing arrives, the owner of this page has to open it.' : 'Download started.';
}
async function zip(files, name) {
  await need('JSZip'); const z = new libs.JSZip(), used = {};
  for (const f of files) { let n = f.name; if (used[n]) n = base(n) + ' (' + used[f.name] + ').' + ext(n); used[f.name] = (used[f.name] || 0) + 1; z.file(n, f.blob); }
  return out(name, await z.generateAsync({ type: 'blob' }));
}
