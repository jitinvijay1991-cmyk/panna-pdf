/* What each non-editor tool does. Every function gets (files, options, tick) and returns a list of output files.
   tick(fraction, text) reports progress and stops the job if it was cancelled. */
const RUN = {};
const each = async (n, fn, tick, word = 'Page') => { for (let i = 0; i < n; i++) { tick(i / n, `${word} ${i + 1} of ${n}`); await fn(i); await pause(); } };

/* ---------- organise ---------- */
RUN.merge = async (files, o, tick) => {
  await need('PDFLib'); const d = await libs.PDFLib.PDFDocument.create();
  await each(files.length, async i => { const s = await loadLib(files[i]); (await d.copyPages(s, s.getPageIndices())).forEach(p => d.addPage(p));
    if (o.blank && s.getPageCount() % 2 && i < files.length - 1) { const { width, height } = s.getPage(0).getSize(); d.addPage([width, height]); } }, tick, 'File');
  return [out('merged.pdf', await saveLib(d))];
};
RUN.split = async ([f], o, tick, grid) => {
  const s = await loadLib(f), n = s.getPageCount(); let g;
  if (o.how === 'ranges') g = parsePages(o.ranges, n);
  else if (o.how === 'every') { const k = Math.max(1, +o.every || 1); g = []; for (let i = 0; i < n; i += k) g.push([...Array(Math.min(k, n - i))].map((_, j) => i + j)); }
  else { g = [[]]; for (let i = 0; i < n; i++) { g.at(-1).push(i); if (grid.on.has(i) && i < n - 1) g.push([]); } if (g.length < 2) throw new Error('Click the page after which you want to cut.'); }
  if (o.join && o.how === 'ranges') g = [g.flat()];
  const r = []; await each(g.length, async i => { const p = g[i], tag = p.length > 1 ? `${p[0] + 1}-${p.at(-1) + 1}` : p[0] + 1; r.push(out(`${base(f.name)} ${tag}.pdf`, await saveLib(await subset(s, p)))); }, tick, 'Part');
  return r;
};
RUN.keep = async ([f], o, tick, grid) => { // organise, rotate, extract, remove: the grid holds the pages in order
  const pages = grid.result(); if (!pages.length) throw new Error('At least one page has to stay in the PDF.');
  const d = await libs.PDFLib.PDFDocument.create(), src = new Map();
  if (o.separate) { const r = []; await each(pages.length, async i => r.push(out(`${base(f.name)} page ${pages[i].i + 1}.pdf`, await saveLib(await subset(await loadLib(pages[i].file), [pages[i].i])))), tick); return r; }
  for (const p of pages) if (p.file && !src.has(p.file)) src.set(p.file, { doc: await loadLib(p.file), idx: [] });
  for (const p of pages) if (p.file) src.get(p.file).idx.push(p.i);
  for (const s of src.values()) s.copied = await d.copyPages(s.doc, s.idx);
  for (const p of pages) { if (!p.file) { d.addPage([595.28, 841.89]); continue; } const q = src.get(p.file).copied.shift(); q.setRotation(libs.PDFLib.degrees((q.getRotation().angle + p.rot + 360) % 360)); d.addPage(q); }
  return [out(base(f.name) + ' edited.pdf', await saveLib(d))];
};

/* ---------- edit ---------- */
RUN.numbers = async ([f], o, tick) => {
  const d = await loadLib(f), n = d.getPageCount(), pick = o.pages.trim() ? new Set(parsePages(o.pages, n).flat()) : null, idx = d.getPageIndices().filter(i => !pick || pick.has(i));
  await each(idx.length, async j => {
    const page = d.getPage(idx[j]), num = +o.start + j, last = +o.start + idx.length - 1;
    const t = { n: `${num}`, pn: `Page ${num}`, of: `${num} of ${last}`, pof: `Page ${num} of ${last}` }[o.format], [v, h] = o.pos.split('-');
    await visual(page, async (W, H) => { const s = { text: t, size: +o.size, font: o.font, color: o.color, H }, w = textWidth(s), m = +o.margin; s.x = h === 'left' ? m : h === 'right' ? W - m - w : (W - w) / 2; s.top = v === 'top' ? m : H - m - s.size * 1.2; await drawText(d, page, s); });
  }, tick);
  return [out(base(f.name) + ' numbered.pdf', await saveLib(d))];
};
RUN.watermark = async ([f], o, tick) => {
  const d = await loadLib(f), L = libs.PDFLib; let im, w, h;
  if (o.kind === 'image') { if (!o.image) throw new Error('Choose the picture to use as the watermark.'); const i = await imageOf(o.image), c = canvas(i.naturalWidth, i.naturalHeight); c.getContext('2d').drawImage(i, 0, 0); im = await d.embedPng(await bytesOf(await toBlob(c, 'image/png'))); w = +o.size * 5; h = w * c.height / c.width; }
  else { if (!o.text.trim()) throw new Error('Type the watermark text.'); const t = await textPicture({ text: o.text, size: +o.size, bold: true, color: o.color }); im = await d.embedPng(await bytesOf(t.blob)); w = t.w; h = t.h; }
  const a = +o.angle * Math.PI / 180;
  await each(d.getPageCount(), async i => {
    const page = d.getPage(i);
    visual(page, (W, H) => {
      const put = (cx, cy) => page.drawImage(im, { x: cx - (w / 2 * Math.cos(a) - h / 2 * Math.sin(a)), y: cy - (w / 2 * Math.sin(a) + h / 2 * Math.cos(a)), width: w, height: h, rotate: L.radians(a), opacity: +o.opacity / 100 });
      if (o.place === 'tile') { const gx = w * Math.abs(Math.cos(a)) + h + 40, gy = Math.max(h * 3, w * Math.abs(Math.sin(a)) * .8 + h); let row = 0; for (let y = 0; y < H + gy; y += gy, row++) for (let x = row % 2 ? gx / 2 : 0; x < W + gx; x += gx) put(x, y); }
      else put(W / 2, { center: H / 2, top: H - h, bottom: h }[o.place]);
    });
  }, tick);
  return [out(base(f.name) + ' watermarked.pdf', await saveLib(d))];
};
RUN.crop = async ([f], o, tick, box) => {
  const d = await loadLib(f), b = box.get();
  for (const i of o.all === 'all' ? d.getPageIndices() : [b.page]) {
    const p = d.getPage(i); let m, W, H; visual(p, (w, h, mm) => { [W, H, m] = [w, h, mm]; });
    const a = unvisual(m, b.x * W, H - b.y * H), c = unvisual(m, (b.x + b.w) * W, H - (b.y + b.h) * H);
    const x = Math.min(a[0], c[0]), y = Math.min(a[1], c[1]), w = Math.abs(a[0] - c[0]), h = Math.abs(a[1] - c[1]); p.setMediaBox(x, y, w, h); p.setCropBox(x, y, w, h); p.setTrimBox(x, y, w, h); p.setBleedBox(x, y, w, h);
  }
  return [out(base(f.name) + ' cropped.pdf', await saveLib(d))];
};

/* ---------- compress, repair, security ---------- */
async function lighterPictures(f, set, tick) { // same pages and text, smaller pictures inside
      const d = await loadLib(f), L = libs.PDFLib, N = s => L.PDFName.of(s), all = d.context.enumerateIndirectObjects().filter(([, x]) => x instanceof L.PDFRawStream && x.dict.lookup(N('Subtype')) === N('Image'));
      await each(all.length, async i => {
        const [ref, s] = all[i], D = s.dict, W = D.lookup(N('Width'))?.asNumber?.(), H = D.lookup(N('Height'))?.asNumber?.(), bpc = D.lookup(N('BitsPerComponent'))?.asNumber?.(); let F = D.lookup(N('Filter')); if (F instanceof L.PDFArray) F = F.size() === 1 ? F.lookup(0) : null;
        const cs = D.lookup(N('ColorSpace')), icc = cs instanceof L.PDFArray && cs.lookup(0) === N('ICCBased') ? cs.lookup(1).dict.lookup(N('N')).asNumber() : 0, comps = cs === N('DeviceRGB') || icc === 3 ? 3 : cs === N('DeviceGray') || icc === 1 ? 1 : 0;
        if (!W || !H || W * H < 10000 || bpc !== 8 || !comps || D.has(N('Mask')) || D.has(N('Decode')) || D.has(N('ImageMask'))) return;
        let src; try {
          if (F === N('DCTDecode')) src = await createImageBitmap(new Blob([s.contents], { type: 'image/jpeg' }), { imageOrientation: 'none' }).catch(() => createImageBitmap(new Blob([s.contents], { type: 'image/jpeg' })));
          else if (F === N('FlateDecode')) { const raw = L.decodePDFRawStream(s).decode(); if (raw.length < W * H * comps) return; const id = new ImageData(W, H); for (let p = 0, q = 0; p < W * H * 4; p += 4) { id.data[p] = raw[q]; id.data[p + 1] = raw[q + (comps > 1 ? 1 : 0)]; id.data[p + 2] = raw[q + (comps > 1 ? 2 : 0)]; id.data[p + 3] = 255; q += comps; } src = await createImageBitmap(id); }
          else return;
        } catch { return; }
        const k = Math.min(1, set[0] / Math.max(W, H)), c = canvas(W * k, H * k); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); src.close();
        const j = await bytesOf(await toBlob(c, 'image/jpeg', set[1])); if (j.length > s.contents.length * .92) return;
        const nd = {}; for (const [key, val] of D.entries()) if (!['Filter', 'DecodeParms', 'Length', 'Width', 'Height', 'ColorSpace'].includes(key.decodeText())) nd[key.decodeText()] = val;
        d.context.assign(ref, d.context.stream(j, { ...nd, Width: c.width, Height: c.height, ColorSpace: 'DeviceRGB', Filter: 'DCTDecode' }));
      }, tick, 'Picture');
      return saveLib(d);
}
async function asPictures(f, dpi, q, tick, limit, text = true) { // every page as one picture; gives up early once over the limit
  const v = await viewPdf(f), pg = []; let sum = 0;
  for (let i = 0; i < v.numPages; i++) { tick(i / v.numPages, `Page ${i + 1} of ${v.numPages}`); const p = await v.getPage(i + 1), vp = p.getViewport({ scale: 1 }), blob = await toBlob(await render(p, dpi / 72), 'image/jpeg', q); sum += blob.size + 400; if (limit && sum > limit) return null; pg.push({ w: vp.width, h: vp.height, blob, words: text ? wordsOf(await layout(p)) : [] }); await pause(); }
  return pagesFromPictures(pg);
}
async function toSize(f, kb, tick) { // tries the gentlest way first and stops at the first one that fits
  const limit = kb * 1024, note = (b, t) => ({ bytes: b, note: t }); if (f.size <= limit) return note(null, `Already under ${kb} KB, so the original is returned`);
  let best = null, step = 0; const say = (x, s) => tick(Math.min(.98, (step + x) / 15), `Trying to reach ${kb} KB. ${s || ''}`), keep = b => { if (b && (!best || b.length < best.length)) best = b; return b && b.length <= limit; };
  for (const set of [[2200, .82], [1500, .68], [1000, .5], [700, .4]]) { if (keep(await lighterPictures(f, set, say))) return note(best, `Under ${kb} KB, text kept (was ${size(f.size)})`); step++; }
  for (const [dpi, q] of [[170, .7], [150, .6], [130, .5], [110, .45], [96, .4], [84, .35], [72, .3], [60, .25], [50, .2]]) { if (keep(await asPictures(f, dpi, q, say, limit, false))) return note(best, `Under ${kb} KB (was ${size(f.size)}). Pages became pictures${dpi < 90 ? ', so check that small text is readable' : ''}`); step++; }
  const last = await asPictures(f, 50, .2, say, 0, false); keep(last); return note(best.length < f.size ? best : null, `Could not reach ${kb} KB. This is the smallest result; split the file or remove pages`);
}
RUN.compress = async (files, o, tick) => {
  const r = [], set = { light: [2200, .82], normal: [1500, .68], strong: [1000, .5] }[o.level];
  if (o.level === 'size' && !(+o.kb >= 10)) throw new Error('Type a size of at least 10 KB.');
  for (const f of files) {
    if (o.level === 'size') { const t = await toSize(f, +o.kb, tick), x = out(base(f.name) + ((t.bytes || f).length > o.kb * 1024 ? ' compressed.pdf' : ` ${o.kb}kb.pdf`), t.bytes || f); x.note = t.note; r.push(x); continue; }
    const bytes = o.level === 'pages' ? await asPictures(f, 100, .55, tick) : await lighterPictures(f, set, tick);
    const small = bytes.length < f.size, o2 = out(base(f.name) + ' compressed.pdf', small ? bytes : f);
    o2.note = small ? `${Math.round((1 - bytes.length / f.size) * 100)}% smaller (was ${size(f.size)})` : 'Already compact, so the original is returned'; r.push(o2);
  }
  return r;
};
RUN.repair = async ([f], o, tick) => {
  await need('PDFLib', 'pdfjsLib'); let b = await bytesOf(f); tick(.2, 'Rebuilding the file');
  let v; const open = () => libs.pdfjsLib.getDocument(jsOpts(b)).promise;
  try { try { v = await open(); } catch (e) { if (e.name === 'PasswordException') { b = await openPdf(f); } else b = await saveLib(await libs.PDFLib.PDFDocument.load(b, { throwOnInvalidObject: false })); v = await open(); } } catch { throw new Error('This file is too badly damaged: no readable pages were found.'); }
  try { const d = await libs.PDFLib.PDFDocument.load(b, { throwOnInvalidObject: false }); if (d.getPageCount() !== v.numPages) throw 0; const s = await saveLib(d), t = await libs.pdfjsLib.getDocument(jsOpts(s)).promise; for (let i = 1; i <= t.numPages; i++) await (await t.getPage(i)).getOperatorList(); const r = out(base(f.name) + ' repaired.pdf', s); r.note = 'Structure rebuilt, text kept'; return [r]; }
  catch { const pg = []; await each(v.numPages, async i => { try { const p = await v.getPage(i + 1), vp = p.getViewport({ scale: 1 }); pg.push({ w: vp.width, h: vp.height, canvas: await render(p, 2), words: wordsOf(await layout(p)) }); } catch { /* this page is lost */ } }, tick); if (!pg.length) throw new Error('No page in this file could be recovered.'); const r = out(base(f.name) + ' repaired.pdf', await pagesFromPictures(pg)); r.note = `${pg.length} of ${v.numPages} pages recovered as pictures`; return [r]; }
};
RUN.protect = async (files, o, tick) => {
  if (!o.pass) throw new Error('Type a password.'); if (o.pass !== o.pass2) throw new Error('The two passwords are different. Type them again.');
  const r = []; await each(files.length, async i => { const d = await loadLib(files[i]); const rnd = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16)).join('');
    d.encrypt({ userPassword: o.pass, ownerPassword: rnd, permissions: { printing: o.print ? 'highResolution' : false, copying: !!o.copy, modifying: !!o.change, annotating: !!o.change, fillingForms: !!o.change, documentAssembly: !!o.change, contentAccessibility: true } }); r.push(out(base(files[i].name) + ' protected.pdf', await saveLib(d))); }, tick, 'File'); return r;
};
RUN.unlock = async (files, o, tick) => { const r = []; await each(files.length, async i => { const b = await openPdf(files[i]); r.push(out(base(files[i].name) + ' unlocked.pdf', b)); }, tick, 'File'); return r; };

/* ---------- OCR ---------- */
async function reader(langs, tick) {
  await need('Tesseract'); for (const l of langs) { tick(0, 'Loading the reading model'); await script(window.SITE ? `${window.SITE}${l}.js` : `ocr/${l}.js`); }
  const list = langs.map(l => ({ code: l, data: Uint8Array.from(atob(OCR[l]), c => c.charCodeAt(0)) })); let up = () => {};
  // tesseract.js needs the data while loading but plain language codes when it starts, so the list is swapped in between
  const w = await libs.Tesseract.createWorker(list, 1, { workerPath: asset('tesseract.js@7.0.0/dist/worker.min.js'), corePath: window.SITE ? window.SITE.replace(/\/$/, '') : CDN + 'tesseract.js-core@7.0.0', cacheMethod: 'none',
    logger: m => { if (/language/.test(m.status) && m.progress === 1) list.splice(0, list.length, ...langs); if (/recogn/.test(m.status)) up(m.progress); } });
  return { read: async (c, cb) => { up = cb; const { data } = await w.recognize(c, {}, { text: true, blocks: true }); return { text: data.text, words: (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words.map(x => ({ t: x.text, b: x.bbox, line: l.bbox }))))) }; }, end: () => w.terminate() };
}
RUN.ocr = async ([f], o, tick) => {
  const v = await viewPdf(f), d = await loadLib(f), w = await reader(o.lang.split('+'), tick); let all = [], skipped = 0;
  try {
    await each(v.numPages, async i => {
      const p = await v.getPage(i + 1); if (o.skip && (await layout(p)).items.length > 5) { skipped++; all.push((await layout(p)).lines.map(l => l.segs.map(s => s.t).join('\t')).join('\n')); return; }
      const c = await render(p, 2.6), r = await w.read(c, q => tick((i + q) / v.numPages, `Reading page ${i + 1} of ${v.numPages}`)), k = c.k; all.push(r.text);
      const page = d.getPage(i); visual(page, (W, H) => hiddenText(d, page, r.words.map(x => ({ t: x.t, x: x.b.x0 / k, w: (x.b.x1 - x.b.x0) / k, y: x.line.y0 / k, h: (x.line.y1 - x.line.y0) / k })), H));
    }, tick);
  } finally { w.end(); }
  const r = out(base(f.name) + ' searchable.pdf', await saveLib(d)); if (skipped) r.note = `${skipped} page${skipped > 1 ? 's' : ''} already had text`;
  return [r, out(base(f.name) + '.txt', all.join('\n\n'))];
};

/* ---------- pictures ---------- */
RUN.fromImages = async (files, o, tick) => {
  const pg = [], m = +o.margin;
  await each(files.length, async i => {
    const im = await imageOf(files[i]), k = Math.min(1, 3000 / Math.max(im.naturalWidth, im.naturalHeight)), w = im.naturalWidth * k, h = im.naturalHeight * k, c = canvas(w, h), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h);
    if (o.look !== 'photo') { const id = x.getImageData(0, 0, c.width, c.height); scanLook(id, o.look); x.putImageData(id, 0, 0); }
    let W, H; if (o.page === 'fit') { W = w * .75 * Math.min(1, 1200 / w) + 2 * m; H = (W - 2 * m) * h / w + 2 * m; } else { [W, H] = { a4: [595.28, 841.89], letter: [612, 792] }[o.page]; if (o.turn === 'land' || (o.turn === 'auto' && w > h)) [W, H] = [H, W]; }
    const s = Math.min((W - 2 * m) / w, (H - 2 * m) / h); pg.push({ W, H, w: w * s, h: h * s, blob: await toBlob(c, 'image/jpeg', .9) });
  }, tick, 'Picture');
  await need('PDFLib'); const make = async list => { const d = await libs.PDFLib.PDFDocument.create(); const per = o.page !== 'fit' && +o.per > 1 ? +o.per : 1;
    if (per === 1) { for (const p of list) d.addPage([p.W, p.H]).drawImage(await d.embedJpg(await bytesOf(p.blob)), { x: (p.W - p.w) / 2, y: (p.H - p.h) / 2, width: p.w, height: p.h }); return saveLib(d); }
    const [W, H] = { a4: [595.28, 841.89], letter: [612, 792] }[o.page], cols = per === 4 ? 2 : 1, rows = 2, gap = 14, cw = (W - 2 * m - gap * (cols - 1)) / cols, ch = (H - 2 * m - gap * (rows - 1)) / rows;
    for (let i = 0; i < list.length; i += per) { const pg2 = d.addPage([W, H]); for (let j = 0; j < per && list[i + j]; j++) { const q = list[i + j], k = Math.min(cw / q.w, ch / q.h), w = q.w * k, h = q.h * k; pg2.drawImage(await d.embedJpg(await bytesOf(q.blob)), { x: m + (j % cols) * (cw + gap) + (cw - w) / 2, y: H - m - Math.floor(j / cols) * (ch + gap) - (ch + h) / 2, width: w, height: h }); } }
    return saveLib(d); };
  if (o.one === false) { const r = []; for (let i = 0; i < pg.length; i++) r.push(out(base(files[i].name) + '.pdf', await make([pg[i]]))); return r; }
  return [out(files.length > 1 ? 'pictures.pdf' : base(files[0].name) + '.pdf', await make(pg))];
};
function scanLook({ data: d, width: W, height: H }, look) { // even out shadows using a coarse map of the paper brightness
  const B = Math.max(16, Math.round(Math.max(W, H) / 40)), gw = Math.ceil(W / B), gh = Math.ceil(H / B), g = new Float32Array(gw * gh), lum = i => d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11;
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) { const v = []; for (let y = gy * B; y < Math.min(H, gy * B + B); y += 3) for (let x = gx * B; x < Math.min(W, gx * B + B); x += 3) v.push(lum((y * W + x) * 4)); v.sort((a, b) => a - b); g[gy * gw + gx] = Math.max(60, v[Math.floor(v.length * .9)] || 255); }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = Math.min(gw - 1, Math.max(0, x / B - .5)), fy = Math.min(gh - 1, Math.max(0, y / B - .5)), x0 = fx | 0, y0 = fy | 0, x1 = Math.min(gw - 1, x0 + 1), y1 = Math.min(gh - 1, y0 + 1), a = fx - x0, b = fy - y0;
    const paper = (g[y0 * gw + x0] * (1 - a) + g[y0 * gw + x1] * a) * (1 - b) + (g[y1 * gw + x0] * (1 - a) + g[y1 * gw + x1] * a) * b, i = (y * W + x) * 4, k = 250 / paper;
    if (look === 'clean') for (let j = 0; j < 3; j++) d[i + j] = Math.max(0, Math.min(255, (d[i + j] * k - 128) * 1.15 + 134));
    else { const v = lum(i) * k, q = look === 'bw' ? (v < 175 ? 0 : 255) : Math.max(0, Math.min(255, (v - 128) * 1.2 + 134)); d[i] = d[i + 1] = d[i + 2] = q; }
  }
}
RUN.toImages = async ([f], o, tick) => {
  const v = await viewPdf(f), r = [];
  if (o.what === 'embedded') {
    const seen = new Set(); await each(v.numPages, async i => { const p = await v.getPage(i + 1); for (const im of await pictures(p)) { if (!im.id || seen.has(im.id)) continue; seen.add(im.id); const x = await new Promise(ok => (im.id.startsWith('g_') ? p.commonObjs : p.objs).get(im.id, ok)); const c = x && pixels(x); if (c && c.width > 16 && c.height > 16) r.push(out(`${base(f.name)} picture ${r.length + 1}.png`, await toBlob(c, 'image/png'))); } }, tick);
    if (!r.length) throw new Error('There are no separate pictures inside this PDF. Choose "Each page as a picture" instead.');
  } else await each(v.numPages, async i => { // iPhones and iPads cannot hold a canvas above about 16 million pixels
    const ios = /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1), c = await render(await v.getPage(i + 1), +o.dpi / 72, { max: ios ? 16e6 : 60e6 }), png = o.type === 'png';
    let blob = await toBlob(c, png ? 'image/png' : 'image/jpeg', +o.dpi >= 600 ? 1 : +o.dpi >= 300 ? .97 : .93);
    if (!png) { const b = await bytesOf(blob), d = Math.round(c.k * 72); if (b[6] === 0x4a && b[7] === 0x46) { b[13] = 1; b[14] = b[16] = d >> 8; b[15] = b[17] = d & 255; blob = new Blob([b], { type: 'image/jpeg' }); } } // print size, so the picture opens at the size of the page
    const x = out(`${base(f.name)} page ${String(i + 1).padStart(String(v.numPages).length, '0')}.${o.type}`, blob); x.note = `${c.width} × ${c.height} pixels`; r.push(x); c.width = c.height = 0; }, tick);
  return r;
};
function pixels(x) {
  const c = canvas(x.width, x.height), g = c.getContext('2d'); if (x.bitmap) { g.drawImage(x.bitmap, 0, 0); return c; } if (!x.data) return null;
  const id = g.createImageData(x.width, x.height), n = x.width * x.height, d = id.data, s = x.data;
  if (s.length >= n * 4) d.set(s.subarray(0, n * 4)); else if (s.length >= n * 3) for (let i = 0; i < n; i++) { d[i * 4] = s[i * 3]; d[i * 4 + 1] = s[i * 3 + 1]; d[i * 4 + 2] = s[i * 3 + 2]; d[i * 4 + 3] = 255; }
  else { const row = Math.ceil(x.width / 8); for (let i = 0; i < n; i++) { const y = i / x.width | 0, q = i % x.width, b = s[y * row + (q >> 3)] >> (7 - (q & 7)) & 1 ? 255 : 0; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = b; d[i * 4 + 3] = 255; } }
  g.putImageData(id, 0, 0); return c;
}

/* ---------- PDF to Word, Excel, PowerPoint, text ---------- */
const noText = 'This PDF is a scan, so there is no text to convert. Run it through OCR PDF first, then convert the searchable file.';
RUN.toText = async ([f], o, tick) => {
  const v = await viewPdf(f), r = []; await each(v.numPages, async i => { const l = await layout(await v.getPage(i + 1)); r.push(blocks(l).flatMap(b => b.kind === 'table' ? b.rows.map(r => r.map(c => c.t).join('\t')) : [b.t]).join('\n')); }, tick);
  if (!r.join('').trim()) throw new Error(noText); return [out(base(f.name) + '.txt', r.join('\n\n'))];
};
/* Groups lines into paragraphs and tables. */
function blocks(l) {
  const { W } = l, mid = twoColumns(l);
  if (mid) { // full-width lines end a two-column stretch
    const res = []; let a = [], b = [], flush = () => { res.push(...blocks({ ...l, lines: a, whole: 1 }), ...blocks({ ...l, lines: b, whole: 1 })); a = []; b = []; };
    for (const ln of l.lines) { if (ln.segs.some(s => s.x < mid - 8 && s.x + s.w > mid + 8)) { flush(); res.push(...blocks({ ...l, lines: [ln], whole: 1 })); continue; }
      const p = ln.segs.filter(s => s.x < mid), q = ln.segs.filter(s => s.x >= mid); if (p.length) a.push({ ...ln, segs: p }); if (q.length) b.push({ ...ln, segs: q }); }
    flush(); return res;
  }
  const res = [], L = l.lines; let i = 0;
  if (!L.length) return res;
  const left = Math.min(...L.flatMap(x => x.segs.map(s => s.x))), right = Math.max(...L.flatMap(x => x.segs.map(s => s.x + s.w)));
  while (i < L.length) {
    let j = i; while (j < L.length && (L[j].segs.length > 1 || (j > i && j + 1 < L.length && L[j + 1].segs.length > 1 && L[j].segs[0].w < (right - left) * .5)) && (j === i || L[j].b - L[j - 1].b < L[j].size * 4)) j++;
    if (j - i >= 2) { const cols = columns(L.slice(i, j)); if (cols.length > 1) { res.push({ kind: 'table', y: L[i].y, end: L[j - 1].b, cols, pitch: L.slice(i, j).map((q, k) => k + 1 < j - i ? L[i + k + 1].b - q.b : 0), rows: L.slice(i, j).map(r => { const c = cols.map(() => ({ t: '', runs: [] })); for (const s of r.segs) { const k = colOf(cols, s); if (c[k].t) { c[k].t += ' '; c[k].runs.push({ ...s, t: ' ' }); } c[k].t += s.t; c[k].runs.push(...s.runs.map(q => ({ ...q, color: s.color }))); c[k].s ||= s; } return c; }) }); i = j; continue; } }
    const ln = L[i], runs = ln.segs.flatMap((s, k) => [...(k ? [{ ...s, t: '\t' }] : []), ...s.runs.map(r => ({ ...r, color: s.color }))]), x = ln.segs[0].x, e = ln.segs.at(-1).x + ln.segs.at(-1).w;
    const p = { kind: 'p', y: ln.y, end: ln.b, x, e, size: ln.size, bg: ln.segs[0].bg, t: ln.segs.map(s => s.t).join('\t'), runs, tabs: ln.segs.slice(1).map(s => s.x), lines: 1, b0: ln.b }, q = res.at(-1);
    const bullet = /^\s*([•●▪‣◦–-]|\d{1,3}[.)]|[a-z][.)])\s/i.test(p.t);
    if (q?.kind === 'p' && !bullet && !p.tabs.length && !q.tabs.length && Math.abs(q.size - p.size) < 1 && ln.b - q.end < p.size * 1.75 && q.e > right - (right - left) * .16 && (Math.abs(q.x - x) < p.size * 2.5) && q.runs.at(-1).bold === runs[0].bold) {
      if (/[a-z]-$/.test(q.t) && /^[a-z]/.test(p.t)) { q.t = q.t.slice(0, -1); q.runs.at(-1).t = q.runs.at(-1).t.replace(/-$/, ''); } else { q.t += ' '; q.runs.push({ ...q.runs.at(-1), t: ' ' }); }
      q.t += p.t; q.runs.push(...runs); q.end = p.end; q.e = e; q.x = q.lines > 1 ? q.x : q.x; q.x2 = x; q.lines++;
    } else res.push(p);
    i++;
  }
  for (const p of res) if (p.kind === 'p') { const a = p.x, b = W - p.e; p.align = p.lines === 1 && a > left + 20 && Math.abs(a - b) < W * .03 ? 'center' : p.lines === 1 && a > W * .5 && Math.abs(p.e - right) < 6 ? 'right' : 'left'; p.indent = p.align === 'left' ? Math.max(0, (p.x2 ?? p.x) - left) : 0; p.left = left; }
  return res;
}
function twoColumns(l) {
  if (l.whole || l.lines.length < 8) return 0;
  const { W } = l, seg = l.lines.flatMap(x => x.segs); let best = 0, hit = 1e9;
  for (let x = W * .38; x < W * .62; x += 3) { const n = seg.filter(s => s.x < x && s.x + s.w > x).length; if (n < hit) { hit = n; best = x; } }
  if (hit > seg.length * .2) return 0;
  const a = seg.filter(s => s.x + s.w <= best + 4), b = seg.filter(s => s.x >= best - 4), med = r => r.map(s => s.w).sort((p, q) => p - q)[r.length >> 1];
  return a.length > 5 && b.length > 5 && med(a) > W * .27 && med(b) > W * .27 ? best : 0;
}
function columns(lines) { // merge overlapping cells into column ranges
  const r = []; for (const s of lines.filter(l => l.segs.length > 1).flatMap(l => l.segs).sort((a, b) => a.x - b.x)) { const c = r.at(-1); if (c && s.x < c[1] - 1) c[1] = Math.max(c[1], s.x + s.w); else r.push([s.x, s.x + s.w]); } return r;
}
const colOf = (cols, s) => { let b = 0, v = -1e9; cols.forEach((c, i) => { const o = Math.min(c[1], s.x + s.w) - Math.max(c[0], s.x); if (o > v) { v = o; b = i; } }); return b; };
const FACE = { Helvetica: 'Arial', Times: 'Times New Roman', Courier: 'Courier New' };
const clean = s => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');

RUN.toWord = async ([f], o, tick) => {
  const { docx: D } = await need('docx'), v = await viewPdf(f), sections = []; let any = false;
  await each(v.numPages, async i => {
    const p = await v.getPage(i + 1), vp = p.getViewport({ scale: 1 }), tw = x => Math.round(x * 20), pageSize = { size: { width: tw(Math.min(vp.width, vp.height)), height: tw(Math.max(vp.width, vp.height)), orientation: vp.width > vp.height ? 'landscape' : 'portrait' } };
    const picture = async (c, w, h, extra = {}) => new D.ImageRun({ type: 'jpg', data: await bytesOf(await toBlob(c, 'image/jpeg', .9)), transformation: { width: w * 96 / 72, height: h * 96 / 72 }, ...extra });
    if (o.how === 'exact') { any = true; sections.push({ properties: { page: { ...pageSize, margin: { top: 0, bottom: 0, left: 0, right: 0, header: 0, footer: 0 } } }, children: [new D.Paragraph({ spacing: { line: 20, lineRule: 'exact' }, children: [await picture(await render(p, 2.2), vp.width, vp.height, { floating: { horizontalPosition: { relative: 'page', offset: 0 }, verticalPosition: { relative: 'page', offset: 0 }, wrap: { type: D.TextWrappingType.NONE } } })] })] }); return; }
    const l = await layout(p, true), bl = blocks(l), kids = [], pics = (await pictures(p)).filter(q => q.w > 24 && q.h > 24 && q.w * q.h < vp.width * vp.height * .85); if (l.items.length) any = true;
    const bg = pics.length ? await render(p, 2.2, { noText: true }) : null;
    for (const q of pics) { const x = Math.max(0, q.x), y = Math.max(0, q.y), w = Math.min(vp.width, q.x + q.w) - x, h = Math.min(vp.height, q.y + q.h) - y; if (w < 10 || h < 10) continue; const c = canvas(w * bg.k, h * bg.k); c.getContext('2d').drawImage(bg, -x * bg.k, -y * bg.k); bl.push({ kind: 'pic', y, end: y + h, x, w, h, c }); }
    bl.sort((a, b) => a.kind === 'pic' || b.kind === 'pic' ? a.y - b.y : 0);
    const xs = l.lines.flatMap(q => q.segs.map(s => s.x)), xe = l.lines.flatMap(q => q.segs.map(s => s.x + s.w)), ml = Math.max(18, Math.min(...xs, ...pics.map(q => q.x), 90)), mr = Math.max(18, Math.min(vp.width - Math.max(...xe, vp.width - 90), 90)), top = Math.max(18, Math.min(bl[0]?.y ?? 50, 110));
    const run = r => new D.TextRun({ text: clean(r.t), bold: r.bold, italics: r.italic, size: Math.max(2, Math.round(r.size * 2)), font: FACE[r.font], color: (r.color || '#000000').slice(1) });
    let last = top;
    for (const b of bl) {
      const gap = Math.max(0, Math.min(60, b.y - last)); last = b.end + (b.size || 0) * .25;
      if (b.kind === 'pic') kids.push(new D.Paragraph({ spacing: { before: tw(Math.min(gap, 20)) }, indent: { left: tw(Math.max(0, b.x - ml)) }, children: [await picture(b.c, b.w, b.h)] }));
      else if (b.kind === 'p') kids.push(new D.Paragraph({ alignment: b.align, spacing: { before: tw(Math.max(0, gap - b.size * .15)), after: 0, ...(b.lines > 1 ? { line: tw((b.end - b.b0) / (b.lines - 1)), lineRule: 'atLeast' } : { line: 240, lineRule: 'auto' }) }, indent: { left: tw(b.align === 'left' ? Math.max(0, b.left - ml > 40 && !twoColumns(l) ? b.x - ml : b.indent) : 0) }, tabStops: b.tabs.map(x => ({ type: 'left', position: tw(x - ml) })), shading: b.bg && b.bg !== '#ffffff' ? { type: 'clear', fill: b.bg.slice(1), color: 'auto' } : undefined, children: b.runs.map(run) }));
      else {
        const edges = b.cols.map((c, k) => k ? (b.cols[k - 1][1] + c[0]) / 2 : c[0] - 4).concat(b.cols.at(-1)[1] + 6), ws = b.cols.map((_, k) => tw(edges[k + 1] - edges[k])), ends = b.cols.map((_, k) => { const q = b.rows.map(r => r[k].s).filter(Boolean), sp = f => Math.max(...q.map(f)) - Math.min(...q.map(f)); return q.length > 1 && sp(s => s.x + s.w) < 3 && sp(s => s.x) > 3; }), line = { style: 'single', size: 4, color: 'BFBFBF' };
        kids.push(new D.Paragraph({ spacing: { before: tw(Math.min(gap, 14)), line: 20, lineRule: 'exact' }, children: [] }));
        kids.push(new D.Table({ width: { size: ws.reduce((a, c) => a + c, 0), type: 'dxa' }, columnWidths: ws, layout: 'fixed', borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line },
          rows: b.rows.map((r, ri) => new D.TableRow({ height: { value: tw(Math.min(60, (b.pitch[ri] || b.pitch[ri - 1] || 14))), rule: 'atLeast' }, children: r.map((c, k) => { const right = ends[k]; const bgc = c.s?.bg && c.s.bg !== '#ffffff' ? c.s.bg.slice(1) : null; return new D.TableCell({ width: { size: ws[k], type: 'dxa' }, margins: { left: 60, right: 60, top: 20, bottom: 20 }, verticalAlign: 'center', shading: bgc ? { type: 'clear', fill: bgc, color: 'auto' } : undefined, children: [new D.Paragraph({ alignment: right ? 'right' : 'left', children: c.runs.map(run) })] }); }) })) }));
      }
    }
    if (!kids.length) { if (pics.length === 0 && !l.items.length) kids.push(new D.Paragraph({ children: [await picture(await render(p, 2), vp.width - 36, (vp.width - 36) * vp.height / vp.width * .98)] })); else kids.push(new D.Paragraph({})); }
    sections.push({ properties: { page: { ...pageSize, margin: { top: tw(top), left: tw(ml), right: tw(Math.min(mr, 54)), bottom: tw(24), header: 200, footer: 200 } } }, children: kids });
  }, tick);
  if (!any) throw new Error(noText + ' Or choose "Exact look".');
  return [out(base(f.name) + '.docx', await D.Packer.toBlob(new D.Document({ styles: { default: { document: { paragraph: { spacing: { after: 0, line: 240, lineRule: 'auto' } } } } }, sections })))];
};
RUN.toExcel = async ([f], o, tick) => {
  const { ExcelJS: E } = await need('ExcelJS'), v = await viewPdf(f), wb = new E.Workbook(); let one = o.sheets === 'one' ? wb.addWorksheet('All pages') : null, found = 0;
  await each(v.numPages, async i => {
    const l = await layout(await v.getPage(i + 1)); if (!l.items.length) return; const cols = columns(l.lines), ws = one || wb.addWorksheet('Page ' + (i + 1)), wide = [];
    for (const ln of l.lines) {
      const row = ws.addRow([]); const parts = {}; for (const s of ln.segs) { const k = cols.length && ln.segs.length > 0 ? colOf(cols, s) : 0; (parts[k] ||= []).push(s); }
      for (const [k, ss] of Object.entries(parts)) { const c = row.getCell(+k + 1), t = clean(ss.map(s => s.t).join(' ')).trim(), n = number(t); c.value = n ? n.v : t; if (n?.f) c.numFmt = n.f; if (ss[0].bold) c.font = { bold: true }; if (ln.segs.length > 1) wide[k] = Math.max(wide[k] || 0, t.length); }
      found++;
    }
    wide.forEach((w, k) => { const c = ws.getColumn(k + 1); c.width = Math.max(c.width || 9, Math.min(60, w + 3)); });
  }, tick);
  if (!found) throw new Error(noText); return [out(base(f.name) + '.xlsx', new Blob([await wb.xlsx.writeBuffer()]))];
};
function number(t) { // 1,23,456.50  (120)  ₹ 500  12%
  const m = t.match(/^(\()?\s*(-)?\s*(₹|Rs\.?|\$|€|£)?\s*(-)?(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d+)?\s*(%)?\s*(\))?$/); if (!m || !!m[1] !== !!m[8]) return null;
  const d = m[5].replace(/,/g, ''); if (d.length > 15 || (d.length > 1 && d[0] === '0') || (!m[3] && !m[6] && !m[5].includes(',') && d.length > 9)) return null;
  let v = +(d + (m[6] || '')); if (m[1] || m[2] || m[4]) v = -v; const dec = m[6] ? '.' + '0'.repeat(m[6].length - 1) : ''; if (m[7]) return { v: v / 100, f: '0' + dec + '%' };
  return { v, f: (m[3] ? `"${m[3]}" ` : '') + (m[5].includes(',') ? '#,##0' : '0') + dec };
}
RUN.toPpt = async ([f], o, tick) => {
  const { PptxGenJS: G } = await need('PptxGenJS'), v = await viewPdf(f), g = new G(), first = (await v.getPage(1)).getViewport({ scale: 1 }), W = first.width / 72, H = first.height / 72; g.defineLayout({ name: 'pdf', width: W, height: H }); g.layout = 'pdf';
  await each(v.numPages, async i => {
    const p = await v.getPage(i + 1), vp = p.getViewport({ scale: 1 }), k = Math.min(first.width / vp.width, first.height / vp.height), dx = (first.width - vp.width * k) / 2, dy = (first.height - vp.height * k) / 2, s = g.addSlide(), edit = o.how !== 'exact', c = await render(p, 2, { noText: edit });
    s.addImage({ data: c.toDataURL('image/jpeg', .88), x: dx / 72, y: dy / 72, w: vp.width * k / 72, h: vp.height * k / 72 });
    if (edit) for (const ln of (await layout(p, true)).lines) for (const q of ln.segs) s.addText(q.runs.map(r => ({ text: clean(r.t), options: { bold: r.bold, italic: r.italic, fontSize: Math.max(1, Math.round(r.size * k * 10) / 10), fontFace: FACE[r.font], color: q.color.slice(1) } })), { x: (q.x * k + dx) / 72, y: ((q.y - q.size * .1) * k + dy) / 72, w: (q.w * k * 1.06 + 6) / 72, h: q.size * 1.25 * k / 72, margin: 0, wrap: false, valign: 'middle' });
  }, tick);
  return [out(base(f.name) + '.pptx', await g.write({ outputType: 'blob' }))];
};

/* ---------- Word, Excel, PowerPoint, HTML to PDF: lay out in the page, then photograph with searchable text ---------- */
async function shoot(node, w, h, words = true) { // w,h in CSS px
  const { html2canvas: H } = await need('html2canvas'), r0 = node.getBoundingClientRect(), list = [];
  if (words) {
    const tw = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), rg = document.createRange(); let n;
    while (n = tw.nextNode()) { if (/STYLE|SCRIPT/.test(n.parentElement?.tagName)) continue; for (const m of n.data.matchAll(/\S+/g)) { rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length); const b = rg.getBoundingClientRect(); if (b.width && b.height) list.push({ t: m[0], x: (b.left - r0.left) * .75, y: (b.top - r0.top) * .75, w: b.width * .75, h: b.height * .75 }); } }
  }
  const c = await H(node, { scale: Math.min(2.2, Math.sqrt(16e6 / w / h)), width: w, height: h, backgroundColor: '#fff', logging: false, windowWidth: Math.max(1200, w), scrollX: 0, scrollY: 0, imageTimeout: 4000 });
  return { canvas: c, w: w * .75, h: h * .75, words: list.filter(x => x.y < h * .75), q: .92 };
}
const stage = () => { const s = $('#stage'); s.replaceChildren(); return s; };
const ready = async s => { await document.fonts.ready; await Promise.all([...s.querySelectorAll('img')].map(i => i.decode().catch(() => {}))); await pause(); };
const isZip = b => b[0] === 0x50 && b[1] === 0x4b;

RUN.fromWord = async (files, o, tick) => {
  const r = []; for (const f of files) {
    const b = await bytesOf(f); if (!isZip(b)) throw new Error(`${f.name} is an old .doc file or is password protected. Open it in Word, save it as .docx and try again.`);
    tick(.05, 'Reading ' + f.name); const { docxPreview: D } = await need('docxPreview', 'PDFLib', 'html2canvas'), s = stage();
    await D.renderAsync(f, s, s, { inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: false, renderAltChunks: false, useBase64URL: true, renderComments: false, renderChanges: false });
    await ready(s); const secs = [...s.querySelectorAll('section')].flatMap(paginate), pg = [];
    await each(secs.length, async i => { const x = secs[i].getBoundingClientRect(); pg.push(await shoot(secs[i], Math.round(x.width), Math.round(x.height))); }, tick);
    s.replaceChildren(); r.push(out(base(f.name) + '.pdf', await pagesFromPictures(pg)));
  } return r;
};
function paginate(sec) { // split a section that is taller than its page
  const H = parseFloat(getComputedStyle(sec).minHeight) || 1056, art = sec.querySelector('article'); sec.style.boxShadow = 'none'; sec.style.margin = '0'; if (!art || sec.offsetHeight <= H + 2) { sec.style.height = H + 'px'; return [sec]; }
  const over = sec.offsetHeight / H; if (over < 1.1) { art.style.zoom = String(Math.max(.88, 1 - (over - 1) * 1.25)); if (sec.offsetHeight <= H + 6) { sec.style.height = H + 'px'; sec.style.overflow = 'hidden'; return [sec]; } art.style.zoom = ''; }
  const pages = [], shell = () => { const c = sec.cloneNode(true); c.querySelector('article').replaceChildren(); (pages.at(-1) || sec).after(c); pages.push(c); return c; }, kids = [...art.childNodes]; let pg = shell(), a = pg.querySelector('article');
  const full = () => pg.offsetHeight > H + 2, next = () => { pg = shell(); a = pg.querySelector('article'); };
  for (const k of kids) {
    a.append(k); if (!full()) continue;
    if (k.nodeName === 'TABLE' && k.rows.length > 1) { let t = k; const rows = [...k.rows]; rows.forEach(x => x.remove()); const body = () => t.tBodies[0] || t; for (const x of rows) { body().append(x); if (full() && (body().rows?.length > 1 || a.childNodes.length > 1)) { x.remove(); const nt = t.cloneNode(true); (nt.tBodies[0] || nt).querySelectorAll('tr').forEach(z => z.remove()); if (!t.rows.length) t.remove(); next(); a.append(nt); t = nt; body().append(x); } } }
    else if (a.childNodes.length > 1) { const h = k.previousSibling, title = /heading|title/i.test(h?.className || '') && a.childNodes.length > 2; k.remove(); if (title) h.remove(); next(); if (title) a.append(h); a.append(k); }
  }
  sec.remove(); pages.forEach(p => { p.style.height = H + 'px'; p.style.overflow = 'hidden'; }); return pages;
}
RUN.fromExcel = async (files, o, tick) => {
  const { XLSX: X } = await need('XLSX', 'ExcelJS', 'PDFLib', 'html2canvas'), r = [];
  for (const f of files) {
    const b = await bytesOf(f); let wb, st = null; try { wb = X.read(b, { type: 'array', cellNF: true, cellDates: false, raw: /csv/i.test(ext(f.name)) }); } catch { throw new Error(`${f.name} could not be read. Password-protected workbooks have to be unlocked in Excel first.`); }
    if (isZip(b)) try { st = new libs.ExcelJS.Workbook(); await st.xlsx.load(b.buffer.slice(0)); } catch { st = null; }
    const pg = [];
    for (const name of wb.SheetNames) {
      const sh = wb.Sheets[name]; if (!sh?.['!ref'] || wb.Workbook?.Sheets?.find(z => z.name === name)?.Hidden) continue; tick(.1, 'Laying out ' + name);
      const R = X.utils.decode_range(sh['!ref']), es = st?.getWorksheet(name), hide = {}, span = {}; let maxR = 0, maxC = 0; for (const a in sh) if (a[0] !== '!' && (sh[a].v ?? '') !== '') { const c = X.utils.decode_cell(a); maxR = Math.max(maxR, c.r); maxC = Math.max(maxC, c.c); }
      for (const m of sh['!merges'] || []) { span[m.s.r + ',' + m.s.c] = [m.e.r - m.s.r + 1, m.e.c - m.s.c + 1]; for (let y = m.s.r; y <= m.e.r; y++) for (let x = m.s.c; x <= m.e.c; x++) if (y !== m.s.r || x !== m.s.c) hide[y + ',' + x] = 1; }
      const theme = ['#ffffff', '#000000', '#e7e6e6', '#44546a', '#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47'], col = c => { if (!c) return null; if (c.argb) return '#' + c.argb.slice(-6); if (c.theme == null) return null; let [a, g, z] = hexRgb(theme[c.theme] || '#000000'); const t = c.tint || 0; return 'rgb(' + [a, g, z].map(q => Math.round(t > 0 ? q + (255 - q) * t : q * (1 + t))) + ')'; };
      const rows = []; for (let y = R.s.r; y <= maxR; y++) {
        if (es?.getRow(y + 1).hidden) continue; const tr = el('tr'); if (es?.getRow(y + 1).height) tr.style.height = es.getRow(y + 1).height * 1.333 + 'px';
        for (let x = R.s.c; x <= maxC; x++) {
          if (hide[y + ',' + x] || es?.getColumn(x + 1).hidden) continue; const c = sh[X.utils.encode_cell({ r: y, c: x })], z = es?.getCell(y + 1, x + 1), td = el('td', {}, String(c ? c.w ?? c.v ?? '' : '')), S = td.style;
          Object.assign(S, { border: o.lines ? '1px solid #cfd6d3' : '1px solid transparent', padding: '2px 5px', verticalAlign: { top: 'top', middle: 'middle' }[z?.alignment?.vertical] || 'bottom', textAlign: { left: 'left', center: 'center', right: 'right', centerContinuous: 'center' }[z?.alignment?.horizontal] || (c?.t === 'n' ? 'right' : 'left'), whiteSpace: z?.alignment?.wrapText || !st ? 'pre-wrap' : 'pre', overflowWrap: 'break-word' });
          const sp = span[y + ',' + x]; if (sp) { td.rowSpan = sp[0]; td.colSpan = sp[1]; if (sp[1] > 1) S.whiteSpace = 'pre-wrap'; }
          if (z) { const q = z.font || {}; if (q.bold) S.fontWeight = 700; if (q.italic) S.fontStyle = 'italic'; if (q.size) S.fontSize = q.size * 1.333 + 'px'; if (col(q.color)) S.color = col(q.color); if (z.fill?.type === 'pattern' && z.fill.pattern === 'solid' && col(z.fill.fgColor)) S.backgroundColor = col(z.fill.fgColor); for (const e of ['Top', 'Bottom', 'Left', 'Right']) { const d = z.border?.[e.toLowerCase()]; if (d?.style) S['border' + e] = `${/thick|medium/.test(d.style) ? 2 : 1}px solid ${col(d.color) || '#000'}`; } }
          tr.append(td);
        } rows.push(tr);
      }
      if (!rows.length) continue;
      const s = stage(), table = el('table', { style: { borderCollapse: 'collapse', fontSize: '14.6px', lineHeight: '1.25', background: '#fff', width: 'max-content' } }), cg = el('colgroup'); let total = 0;
      for (let x = R.s.c; x <= maxC; x++) if (!es?.getColumn(x + 1).hidden) { const w = Math.round(((es?.getColumn(x + 1).width || sh['!cols']?.[x]?.wch || (st ? 9 : 0)) * 7.2 + 8)); cg.append(el('col', st || sh['!cols'] ? { style: { width: w + 'px' } } : {})); total += w; }
      if (st) { table.style.tableLayout = 'fixed'; table.style.width = total + 'px'; } table.append(cg, el('tbody', {}, rows)); s.append(table); await ready(s);
      const tw = table.offsetWidth, land = o.turn === 'land' || (o.turn === 'auto' && tw > 760), [PW, PH] = land ? [1123, 794] : [794, 1123], M = 38, k = Math.min(1, (PW - 2 * M) / tw), fitH = (PH - 2 * M) / k, hs = rows.map(q => q.getBoundingClientRect().height), groups = [[]]; let y = 0;
      rows.forEach((q, i) => { if (y + hs[i] > fitH && groups.at(-1).length) { groups.push([]); y = 0; } groups.at(-1).push(q); y += hs[i]; });
      await each(groups.length, async i => {
        const t = table.cloneNode(false); t.append(cg.cloneNode(true), el('tbody', {}, groups[i])); s.replaceChildren(t); const w = t.offsetWidth + 1, h = Math.ceil(t.offsetHeight + 1), q = await shoot(t, w, h), c = canvas(PW * 2, PH * 2), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(q.canvas, M * 2, M * 2, w * k * 2, h * k * 2);
        pg.push({ canvas: c, html: q.html, css: q.css, at: { x: M, y: M, k }, w: PW * .75, h: PH * .75, q: .92, words: q.words.map(v => ({ t: v.t, x: v.x * k + M * .75, y: v.y * k + M * .75, w: v.w * k, h: v.h * k })) });
      }, tick, name + ', page'); s.replaceChildren();
    }
    if (!pg.length) throw new Error(`${f.name} has no filled cells.`); r.push(out(base(f.name) + '.pdf', await pagesFromPictures(pg)));
  } return r;
};
RUN.fromPpt = async (files, o, tick) => {
  const r = []; for (const f of files) {
    const b = await bytesOf(f); if (!isZip(b)) throw new Error(`${f.name} is an old .ppt file or is password protected. Save it as .pptx in PowerPoint and try again.`);
    const { pptxPreview: V, JSZip: Z } = await need('JSZip', 'pptxPreview', 'PDFLib', 'html2canvas'), s = stage(); tick(.05, 'Reading ' + f.name);
    const xml = await (await Z.loadAsync(b)).file('ppt/presentation.xml')?.async('string'), m = xml?.match(/<p:sldSz[^>]*>/)?.[0], cx = +m?.match(/cx="(\d+)/)?.[1] || 12192000, cy = +m?.match(/cy="(\d+)/)?.[1] || 6858000, W = 960, H = Math.round(960 * cy / cx), host = el('div', { style: { width: W + 'px' } }); s.append(host);
    const view = V.init(host, { width: W, height: H, mode: 'list' }); await view.preview(await placeholders(b)); await ready(s); await new Promise(q => setTimeout(q, 600));
    const sl = [...host.querySelectorAll('.pptx-preview-slide-wrapper')], pg = []; if (!sl.length) throw new Error('No slides were found in this file.');
    await each(sl.length, async i => { sl[i].style.margin = '0'; const q = await shoot(sl[i], W, H); pg.push({ ...q, at: { x: 0, y: 0, k: cx / 12700 / (W * .75) }, w: cx / 12700, h: cy / 12700, words: q.words.map(v => { const k = cx / 12700 / (W * .75); return { t: v.t, x: v.x * k, y: v.y * k, w: v.w * k, h: v.h * k }; }) }); }, tick, 'Slide');
    s.replaceChildren(); r.push(out(base(f.name) + '.pdf', await pagesFromPictures(pg)));
  } return r;
};
RUN.fromHtml = async (files, o, tick) => {
  const { DOMPurify: S } = await need('DOMPurify', 'html2canvas', 'PDFLib'), src = files[0] ? await files[0].text() : o.html; if (!src?.trim()) throw new Error('Choose an .html file or paste the code.');
  tick(.1, 'Laying out the page'); const [PW, PH] = { a4: [794, 1123], letter: [816, 1056] }[o.page], M = +o.margin * 96 / 72, W = +o.width, fr = el('iframe', { style: { width: W + 'px', height: '600px', border: 0 } }); fr.setAttribute('sandbox', 'allow-same-origin'); const s = stage(); s.append(fr);
  const doc = S.sanitize(src, { WHOLE_DOCUMENT: true, RETURN_DOM: true, FORBID_TAGS: ['script', 'iframe', 'object', 'embed'], ADD_TAGS: ['style'] }); fr.contentDocument.replaceChild(fr.contentDocument.adoptNode(doc), fr.contentDocument.documentElement);
  const body = fr.contentDocument.body; await fr.contentDocument.fonts.ready; await ready(body); await new Promise(q => setTimeout(q, 200)); const full = Math.max(body.scrollHeight, fr.contentDocument.documentElement.scrollHeight) + 8; fr.style.height = full + 'px';
  const lines = [], tw = fr.contentDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT), rg = fr.contentDocument.createRange(); let n; while (n = tw.nextNode()) { if (!n.data.trim() || /STYLE/.test(n.parentElement.tagName)) continue; rg.selectNodeContents(n); for (const q of rg.getClientRects()) lines.push([q.top, q.bottom]); } for (const im of body.querySelectorAll('img,tr')) { const q = im.getBoundingClientRect(); lines.push([q.top, q.bottom]); }
  const k = (PW - 2 * M) / W, step = (PH - 2 * M) / k, cuts = [0]; while (cuts.at(-1) + step < full) { let y = cuts.at(-1) + step; for (let j = 0; j < 40; j++) { const hit = lines.filter(q => q[0] < y - .5 && q[1] > y + .5 && q[1] - q[0] < step * .6); if (!hit.length) break; y = Math.min(...hit.map(q => q[0])); } cuts.push(y > cuts.at(-1) + step * .3 ? y : cuts.at(-1) + step); } cuts.push(full);
  const pic = await shoot(body.parentElement, W, full), sc = pic.canvas.width / W, pg = [];
  await each(cuts.length - 1, async i => { const a = cuts[i], h = cuts[i + 1] - a, c = canvas(PW * 2, PH * 2), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(pic.canvas, 0, a * sc, W * sc, h * sc, M * 2, M * 2, W * k * 2, h * k * 2); pg.push({ canvas: c, w: PW * .75, h: PH * .75, words: pic.words.filter(v => v.y >= a * .75 - 2 && v.y < (a + h) * .75 - 2).map(v => ({ t: v.t, x: v.x * k + M * .75, y: (v.y - a * .75) * k + M * .75, w: v.w * k, h: v.h * k })) }); }, tick);
  s.replaceChildren(); return [out((files[0] ? base(files[0].name) : 'page') + '.pdf', await pagesFromPictures(pg))];
};

/* The slide renderer does not follow placeholders whose position lives in the layout, so copy those positions in first. */
async function placeholders(b) {
  try {
    const z = await libs.JSZip.loadAsync(b), P = new DOMParser(), dom = async f => P.parseFromString(await z.file(f).async('string'), 'text/xml'), T = (n, t) => [...n.getElementsByTagName(t)];
    const rel = async (f, kind) => { const q = f.replace(/([^/]+)$/, '_rels/$1.rels'); if (!z.file(q)) return null; const t = T(await dom(q), 'Relationship').find(x => x.getAttribute('Type').endsWith('/' + kind))?.getAttribute('Target'); return t ? t.replace(/^\.\.\//, 'ppt/').replace(/^\//, '') : null; };
    const kind = h => ({ ctrTitle: 'title', obj: 'body', subTitle: 'body' })[h.getAttribute('type') || 'obj'] || h.getAttribute('type'), look = (d, h) => { const l = T(d, 'p:sp').filter(x => T(x, 'p:ph')[0] && T(x, 'a:xfrm')[0]); return l.find(x => { const q = T(x, 'p:ph')[0]; return h.getAttribute('idx') && q.getAttribute('idx') === h.getAttribute('idx'); }) || l.find(x => kind(T(x, 'p:ph')[0]) === kind(h)); };
    for (const f of Object.keys(z.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
      const d = await dom(f), lf = await rel(f, 'slideLayout'); if (!lf) continue; const L = await dom(lf), mf = await rel(lf, 'slideMaster'), M = mf && await dom(mf);
      for (const sp of T(d, 'p:sp')) { const h = T(sp, 'p:ph')[0]; if (!h) continue; const src = look(L, h) || (M && look(M, h)), pr = T(sp, 'p:spPr')[0]; if (src && pr && !T(pr, 'a:xfrm')[0]) pr.prepend(d.importNode(T(src, 'a:xfrm')[0], true));
        const bp = T(sp, 'a:bodyPr')[0], from = [src, M && look(M, h)].map(q => q && T(q, 'a:bodyPr')[0]?.getAttribute('anchor')).find(Boolean); if (bp && !bp.getAttribute('anchor')) bp.setAttribute('anchor', from || 't');
        const st = M && T(M, kind(h) === 'title' ? 'p:titleStyle' : 'p:bodyStyle')[0]; if (!st || !/title|body/.test(kind(h))) continue; const own = T(src || sp, 'a:lstStyle')[0];
        for (const p of T(sp, 'a:p')) { const pp = T(p, 'a:pPr')[0], n = +(pp?.getAttribute('lvl') || 0) + 1, find = w => w && T(w, `a:lvl${n}pPr`)[0], sz = [find(own), find(st)].map(q => q && T(q, 'a:defRPr')[0]?.getAttribute('sz')).find(Boolean), ref = find(st); for (const rn of T(p, 'a:r')) { let rp = T(rn, 'a:rPr')[0]; if (!rp) { rp = d.createElementNS(rn.namespaceURI, 'a:rPr'); rn.prepend(rp); } if (sz && !rp.getAttribute('sz')) rp.setAttribute('sz', sz); }
          const bu = ref && T(ref, 'a:buChar')[0]; if (bu && kind(h) === 'body' && T(p, 'a:r').length && !(pp && /<a:bu/.test(new XMLSerializer().serializeToString(pp)))) { const q = pp || p.insertBefore(d.createElementNS(p.namespaceURI, 'a:pPr'), p.firstChild); for (const at of ['marL', 'indent']) if (!q.getAttribute(at) && ref.getAttribute(at)) q.setAttribute(at, ref.getAttribute(at)); q.append(d.importNode(bu, true)); } } }
      z.file(f, new XMLSerializer().serializeToString(d));
    }
    return z.generateAsync({ type: 'arraybuffer' });
  } catch (e) { console.warn(e); return b.buffer.slice(0); }
}
