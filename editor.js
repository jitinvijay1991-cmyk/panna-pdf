/* Page viewer, the PDF editor (also used for signing and redacting), form filling, cropping and comparing. */
const I = {
  sel: '<path d="M6 3l12 9-5.5 1L15 19l-3 1.5-2.6-6L6 18z"/>', edit: '<path d="M4 6V4h10v2M9 4v13M7 17h4M14 20l1-3 5-5 2 2-5 5z"/>', text: '<path d="M5 7V4h14v3M12 4v16M9 20h6"/>', image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.7"/><path d="M4 18l5-5 3 3 4-5 4 5"/>',
  sign: '<path d="M3 17c4-1 6-12 9-12 3 0-3 11 0 11 2 0 2-4 4-4s0 4 5 3M3 21h18"/>', pen: '<path d="M4 20l1-5L16 4l4 4L9 19zM14 6l4 4"/>', mark: '<path d="M9 14l-3 3v2h5l1-2zM9 14L17 4l4 4-9 9M3 22h18"/>', white: '<rect x="3" y="7" width="18" height="10" rx="1"/><path d="M7 12h10" stroke-dasharray="2 2.5"/>',
  rect: '<rect x="4" y="5" width="16" height="14"/>', oval: '<ellipse cx="12" cy="12" rx="9" ry="7"/>', line: '<path d="M5 19L19 5"/>', arrow: '<path d="M5 19L19 5M11 5h8v8"/>', redact: '<rect x="3" y="8" width="18" height="8" fill="currentColor"/><path d="M3 4h12M3 20h9"/>',
  undo: '<path d="M8 5L4 9l4 4M4 9h10a6 6 0 010 12h-3"/>', redo: '<path d="M16 5l4 4-4 4M20 9H10a6 6 0 000 12h3"/>', del: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>', copy: '<rect x="8" y="8" width="12" height="13" rx="1"/><path d="M16 8V3H4v13h4"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  rot: '<path d="M20 4v6h-6M20 10a8 8 0 10-2 7"/>', left: '<path d="M14 6l-6 6 6 6"/>', right: '<path d="M10 6l6 6-6 6"/>', find: '<circle cx="10" cy="10" r="6"/><path d="M15 15l6 6"/>',
};
/* Shows all pages, drawing each one only when it comes near the screen. */
async function pageView(host, file, onPage) {
  const doc = await viewPdf(file), box = el('div', { className: 'view', tabIndex: 0, 'aria-label': 'Pages' }), pages = []; let zoom = 1; host.append(box);
  const io = new IntersectionObserver(es => es.forEach(e => { const p = pages.find(p => p.el === e.target); p.near = e.isIntersecting; if (p.near) draw(p); }), { root: box, rootMargin: '700px' });
  const draw = async p => { const s = p.s * Math.min(2, devicePixelRatio || 1); if (p.done === s) return; p.done = s; const c = await render(p.page, s, { noForms: p.noForms }); if (p.done === s) { p.canvas?.remove(); p.canvas = c; p.el.prepend(c); } };
  const fit = () => { const W = Math.max(200, box.clientWidth - 32); for (const p of pages) { p.s = Math.min(W, 900) * zoom / p.W; p.el.style.width = p.W * p.s + 'px'; p.el.style.height = p.H * p.s + 'px'; p.resize?.(); if (p.near) draw(p); } };
  for (let i = 0; i < doc.numPages; i++) { const page = await doc.getPage(i + 1), v = page.getViewport({ scale: 1 }), p = { i, page, W: v.width, H: v.height, s: 1, ov: el('div', { className: 'ov' }) }; p.el = el('div', { className: 'pg' }, p.ov); pages.push(p); box.append(p.el); await onPage?.(p); }
  fit(); pages.forEach(p => io.observe(p.el)); let lw = box.clientWidth; const ro = new ResizeObserver(() => { if (Math.abs(box.clientWidth - lw) > 20) { lw = box.clientWidth; fit(); } }); ro.observe(box);
  return { doc, box, pages, fit, zoom: d => { if (d) { zoom = Math.max(.4, Math.min(4, zoom * d)); fit(); } return zoom; }, current: () => { const m = box.getBoundingClientRect().top + box.clientHeight / 2; return pages.reduce((a, p) => { const d = r => { const b = r.el.getBoundingClientRect(); return Math.abs((b.top + b.bottom) / 2 - m); }; return d(p) < d(a) ? p : a; }); } };
}
const tbtn = (icon, label, fn, show) => el('button', { type: 'button', title: label, 'aria-label': label, onclick: fn }, svg(I[icon]), show ? el('span', {}, label) : null);

async function editor(host, file, mode) {
  let objs = [], sel = null, tool = { edit: 'sel', sign: 'sel', redact: 'redact' }[mode], id = 1, past = [], future = [], lastSig = null, view = null;
  const set = { color: '#111111', size: 14, width: 2, font: 'Helvetica', bold: false, italic: false, opacity: 1 };
  const wrap = el('div', { className: 'ed' }), bar = el('div', { className: 'tb', role: 'toolbar', 'aria-label': 'Editing tools' }), props = el('div', { className: 'tb', role: 'toolbar', 'aria-label': 'Style', style: { top: '118px', position: 'static' } }); wrap.append(bar, props); host.append(wrap);
  const TOOLS = { edit: [['sel', 'Select'], ['edit', 'Edit text', 1], ['text', 'Add text', 1], ['image', 'Picture', 1], ['sign', 'Sign', 1], ['pen', 'Draw'], ['mark', 'Highlight'], ['white', 'White-out'], ['rect', 'Rectangle'], ['oval', 'Ellipse'], ['line', 'Line'], ['arrow', 'Arrow']], sign: [['sel', 'Select'], ['sign', 'Add signature', 1], ['text', 'Text or date', 1], ['pen', 'Draw', 1]], redact: [['sel', 'Select'], ['redact', 'Black out', 1], ['find', 'Find and black out', 1]] }[mode], buttons = {};
  for (const [k, l, s] of TOOLS) bar.append(buttons[k] = tbtn(k, l, () => pick(k), s));
  const count = el('span', { className: 'note', style: { padding: '0 6px' } }); bar.append(el('span', { className: 'sp' }), tbtn('undo', 'Undo', () => step(past, future)), tbtn('redo', 'Redo', () => step(future, past)), tbtn('minus', 'Zoom out', () => view.zoom(.8)), tbtn('plus', 'Zoom in', () => view.zoom(1.25)), count);
  const snap = () => { past.push(objs.map(o => ({ ...o }))); if (past.length > 100) past.shift(); future = []; };
  const step = (a, b) => { if (!a.length) return; b.push(objs.map(o => ({ ...o }))); objs = a.pop(); sel = objs.find(o => o.id === sel?.id) || null; paint(); };
  view = await pageView(wrap, file, p => { p.resize = () => view && paint(p); p.ov.addEventListener('pointerdown', e => down(p, e)); });
  const at = (p, e) => { const b = p.ov.getBoundingClientRect(); return [(e.clientX - b.left) / p.s, (e.clientY - b.top) / p.s]; };
  const drag = (e, move, up) => { const m = x => { if (x.pointerId === e.pointerId) move(x); }, u = x => { if (x.pointerId !== e.pointerId) return; removeEventListener('pointermove', m); removeEventListener('pointerup', u); removeEventListener('pointercancel', u); up?.(x); }; addEventListener('pointermove', m); addEventListener('pointerup', u); addEventListener('pointercancel', u); };
  const add = o => { o.id = id++; objs.push(o); return o; };

  async function pick(k) {
    if (k === 'image') { const f = await chooseFile('image/*'); if (f) { const i = await imageOf(f).catch(e => (note(e.message), null)); if (i) place(await picUrl(i), i.naturalWidth, i.naturalHeight, 220); } return; }
    if (k === 'sign') { const s = await signature(lastSig); if (s) { lastSig = s; place(s.url, s.w, s.h, 160, 1); } return; }
    if (k === 'find') { const q = await ask(c => el('form', { onsubmit: e => { e.preventDefault(); c(e.target.elements[0].value.trim()); } }, el('h2', {}, 'Find and black out'), el('p', {}, 'Every match on every page is marked. Check the marks before you save.'), el('input', { id: 'find-redact', 'aria-label': 'Text to find', placeholder: 'Name, number or word' }), el('div', { className: 'bar' }, el('button', { className: 'btn go' }, 'Mark all'), el('button', { className: 'btn', type: 'button', onclick: () => c(null) }, 'Cancel')))); if (!q) return; snap(); let n = 0;
      for (const p of view.pages) for (const l of (await layout(p.page)).lines) for (const s of l.segs) { let i = -1; const low = s.t.toLowerCase(); ruler.font = `${s.bold ? 700 : 400} 100px ${FONTS[s.font].css}`; const w = t => ruler.measureText(t).width, full = w(s.t); while ((i = low.indexOf(q.toLowerCase(), i + 1)) >= 0) { add({ type: 'redact', page: p.i, x: s.x + s.w * w(s.t.slice(0, i)) / full - 2, y: s.y - 1, w: s.w * w(s.t.slice(i, i + q.length)) / full + 4, h: s.h + 2 }); n++; } } note(n ? `${n} match${n > 1 ? 'es' : ''} marked.` : 'No match found. Text inside pictures cannot be searched.'); sel = null; paint(); return; }
    tool = k; if (k === 'mark') set.mcolor ||= '#ffe14d'; if (k !== 'sel') sel = null; paint(); style();
    if (k === 'edit') { note('Click a line of text to change it.'); for (const p of view.pages) p.lay ||= await layout(p.page, false); if (!view.pages.some(p => p.lay.items.length)) note('No upright text was found. If the pages are sideways, turn them with Rotate PDF. If this is a scan, white the text out and add new text on top.'); paint(); }
  }
  function place(src, w, h, max, sign) { const p = view.current(), k = Math.min(max / w, p.W * .6 / w, p.H * .5 / h); snap(); w *= k; h *= k; const vb = view.box.getBoundingClientRect(), b = p.el.getBoundingClientRect(), cy = Math.max(h / 2, Math.min(p.H - h / 2, (vb.top + vb.height / 2 - b.top) / p.s)); sel = add({ type: 'image', page: p.i, x: (p.W - w) / 2, y: cy - h / 2, w, h, src, opacity: 1, sign }); tool = 'sel'; paint(); style(); }

  function down(p, e) {
    if (e.button || e.target.closest('.obj,.ln')) return; const [x, y] = at(p, e);
    if (tool === 'sel' || tool === 'edit') { if (sel) { sel = null; paint(); style(); } return; }
    e.preventDefault();
    if (tool === 'text') { snap(); sel = add({ type: 'text', page: p.i, x, y: y - set.size * .6, text: mode === 'sign' ? new Date().toLocaleDateString('en-IN') : 'Type here', size: set.size, font: set.font, bold: set.bold, italic: set.italic, color: set.color, opacity: 1 }); tool = 'sel'; paint(); style(); focusText(true); return; }
    snap(); const free = tool === 'pen', o = add({ type: tool, page: p.i, x, y, w: 0, h: 0, color: tool === 'mark' ? set.mcolor : tool === 'white' ? '#ffffff' : set.color, width: set.width, opacity: 1, pts: free ? [[x, y]] : null, abs: free });
    drag(e, m => { const [a, b] = at(p, m); if (free) o.pts.push([a, b]); else { let dx = a - x, dy = b - y; if (m.shiftKey && tool !== 'mark') { if (/line|arrow/.test(tool)) { if (Math.abs(dx) > Math.abs(dy) * 2) dy = 0; else if (Math.abs(dy) > Math.abs(dx) * 2) dx = 0; } else dy = Math.sign(dy) * Math.abs(dx); } o.x = Math.min(x, x + dx); o.y = Math.min(y, y + dy); o.w = Math.abs(dx); o.h = Math.abs(dy); o.fx = dx < 0; o.fy = dy < 0; } paint(p); }, () => {
      if (free) { const xs = o.pts.map(q => q[0]), ys = o.pts.map(q => q[1]); o.x = Math.min(...xs); o.y = Math.min(...ys); o.w = Math.max(1, Math.max(...xs) - o.x); o.h = Math.max(1, Math.max(...ys) - o.y); o.pts = o.pts.map(q => [(q[0] - o.x) / o.w, (q[1] - o.y) / o.h]); o.abs = false; }
      if (!free && o.w < 3 && o.h < 3) { objs = objs.filter(q => q !== o); past.pop(); } else if (!/pen|mark|redact|white/.test(tool)) { sel = o; tool = 'sel'; } paint(); style(); });
  }
  const shape = (o, w, h) => { // geometry shared by the screen and the saved PDF
    if (o.type === 'pen') return 'M' + o.pts.map(q => (o.abs ? [q[0] - o.x, q[1] - o.y] : [q[0] * w, q[1] * h]).map(n => n.toFixed(2)).join(' ')).join(' L ') + (o.pts.length < 2 ? ' l .1 0' : '');
    const [x1, x2] = o.fx ? [w, 0] : [0, w], [y1, y2] = o.fy ? [h, 0] : [0, h]; let d = `M${x1} ${y1} L ${x2} ${y2}`; if (o.type === 'arrow') { const a = Math.atan2(y2 - y1, x2 - x1), k = 6 + o.width * 3; for (const s of [-.5, .5]) d += ` M${x2} ${y2} L ${x2 - k * Math.cos(a + s)} ${y2 - k * Math.sin(a + s)}`; } return d;
  };
  function paint(only) {
    for (const p of only ? [only] : view.pages) {
      const kids = [];
      if (tool === 'edit' && p.lay) for (const l of p.lay.lines) for (const s of l.segs) if (!objs.some(o => o.from === s)) kids.push(el('div', { className: 'ln', title: 'Edit this text', style: { left: s.x * p.s + 'px', top: s.y * p.s + 'px', width: s.w * p.s + 'px', height: s.h * p.s + 'px' }, onclick: () => editLine(p, s) }));
      for (const o of objs.filter(o => o.page === p.i)) {
        const k = p.s, n = el('div', { className: 'obj' + (o === sel ? ' sel' : ''), style: { left: o.x * k + 'px', top: o.y * k + 'px', opacity: o.opacity ?? 1, pointerEvents: tool === 'sel' || o === sel ? '' : 'none' } });
        if (o.cover) kids.push(el('div', { style: { position: 'absolute', left: o.cover.x * k + 'px', top: o.cover.y * k + 'px', width: o.cover.w * k + 'px', height: o.cover.h * k + 'px', background: o.cover.bg, pointerEvents: 'none' } }));
        if (o.type === 'text') { const t = el('div', { className: 'tx', textContent: o.text, spellcheck: false, style: { font: cssFont({ ...o, size: o.size * k }), lineHeight: 1.2, color: o.color } }); if (o === sel) { t.contentEditable = 'plaintext-only'; if (t.contentEditable !== 'plaintext-only') t.contentEditable = 'true'; t.addEventListener('input', () => { if (!o.dirty) { snap(); o.dirty = 1; } o.text = t.innerText.replace(/\n$/, ''); }); t.addEventListener('blur', () => { o.dirty = 0; }); } n.append(t); }
        else { n.style.width = Math.max(1, o.w * k) + 'px'; n.style.height = Math.max(1, o.h * k) + 'px';
          if (o.type === 'image') n.append(el('img', { src: o.src, alt: '', draggable: false })); else if (o.type === 'mark') { n.style.background = o.color; n.style.mixBlendMode = 'multiply'; } else if (o.type === 'white') { n.style.background = o.color; if (o !== sel) n.style.boxShadow = '0 0 0 1px #0002'; } else if (o.type === 'redact') n.style.background = '#000';
          else { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), g = document.createElementNS(s.namespaceURI, o.type === 'rect' ? 'rect' : o.type === 'oval' ? 'ellipse' : 'path'), W = Math.max(.1, o.w), H = Math.max(.1, o.h); s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.setAttribute('preserveAspectRatio', 'none'); const a = o.type === 'rect' ? { width: W, height: H } : o.type === 'oval' ? { cx: W / 2, cy: H / 2, rx: W / 2, ry: H / 2 } : { d: shape(o, o.w, o.h), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }; for (const [q, v] of Object.entries({ ...a, fill: o.fill || 'none', stroke: o.color, 'stroke-width': o.width })) g.setAttribute(q, v); s.append(g); n.append(s); } }
        n.addEventListener('pointerdown', e => grab(p, o, e)); if (o === sel) { const h = el('span', { className: 'hd', title: 'Resize' }); h.addEventListener('pointerdown', e => resize(p, o, e)); n.append(h); } kids.push(n);
      }
      p.ov.style.cursor = tool === 'sel' ? '' : tool === 'edit' ? 'text' : 'crosshair'; p.ov.style.touchAction = tool === 'sel' || tool === 'edit' ? '' : 'none'; p.ov.replaceChildren(...kids);
    }
    for (const [k, b] of Object.entries(buttons)) b.setAttribute('aria-pressed', k === tool); count.textContent = `${view.pages.length} page${view.pages.length > 1 ? 's' : ''}`;
  }
  function grab(p, o, e) {
    if (e.button || e.target.className === 'hd') return; if (o === sel && o.type === 'text' && document.activeElement?.closest('.obj') === e.currentTarget) return; e.stopPropagation(); const was = sel === o, [x, y] = at(p, e), ox = o.x, oy = o.y; let moved = false; if (!was) { sel = o; paint(p); if (view.pages.length > 1) paint(); style(); } if (o.type !== 'text' || !was) e.preventDefault();
    drag(e, m => { const [a, b] = at(p, m); if (!moved && Math.hypot(a - x, b - y) * p.s < 4) return; if (!moved) { snap(); moved = true; } o.x = ox + a - x; o.y = oy + b - y; const n = p.ov.querySelector('.obj.sel'); if (n) { n.style.left = o.x * p.s + 'px'; n.style.top = o.y * p.s + 'px'; } }, () => { if (!moved && was && o.type === 'text') focusText(); });
  }
  function resize(p, o, e) { e.stopPropagation(); e.preventDefault(); snap(); const [x, y] = at(p, e), w = o.type === 'text' ? textWidth(o) : o.w, h = o.type === 'text' ? o.text.split('\n').length * o.size * 1.2 : o.h, s0 = o.size; drag(e, m => { const [a, b] = at(p, m); let nw = Math.max(4, w + a - x), nh = Math.max(4, h + b - y); if (o.type === 'text') o.size = Math.max(4, Math.min(300, Math.round(s0 * nw / w * 2) / 2)); else if (o.type === 'image' && !m.shiftKey) { const k = Math.max(nw / w, nh / h); o.w = w * k; o.h = h * k; } else { o.w = nw; o.h = nh; } paint(p); }, style); }
  function focusText(all) { const t = wrap.querySelector('.obj.sel .tx'); if (!t) return; t.focus({ preventScroll: true }); const s = getSelection(); s.selectAllChildren(t); if (!all) s.collapseToEnd(); }
  async function editLine(p, s) { const k = p.canvas || await render(p.page, 1.5, { read: true }), ink = inkOf(k, s); snap(); const o = { type: 'text', page: p.i, text: s.t, size: s.size, font: s.font, bold: s.bold, italic: s.italic, color: ink.color, opacity: 1, x: s.x, from: s, cover: { x: s.x - 1, y: s.b - s.size * .92, w: s.w + 2, h: s.size * 1.2, bg: ink.bg } }; o.y = s.b - FONTS[s.font].asc * s.size; o.size = Math.round(s.size * 10) / 10; sel = add(o); paint(); style(); focusText(); }
  function style() {
    const o = sel, t = o?.type || tool, kids = [], upd = (k, v) => { if (o) { snap(); o[k] = v; paint(); } else if (tool === 'mark' && k === 'color') set.mcolor = v; if (!(o && k === 'opacity')) set[k === 'color' && t === 'mark' ? 'mcolor' : k] = v; };
    const inp = (k, label, p) => el('label', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, label, el('input', { id: 'st-' + k, 'aria-label': label, ...p, onchange: e => upd(k, p.type === 'number' ? Math.max(p.min, Math.min(p.max, +e.target.value || p.min)) : e.target.value) })), cur = k => o ? o[k] : t === 'mark' && k === 'color' ? set.mcolor : set[k];
    if (/text|pen|mark|white|rect|oval|line|arrow/.test(t)) kids.push(inp('color', 'Colour', { type: 'color', value: cur('color') || (t === 'white' ? '#ffffff' : '#111111') }));
    if (t === 'text') { const f = el('select', { id: 'st-font', 'aria-label': 'Font', onchange: e => upd('font', e.target.value) }, Object.keys(FONTS).map(n => el('option', { value: n, selected: cur('font') === n }, n))); kids.push(f, inp('size', 'Size', { type: 'number', min: 4, max: 300, step: .5, value: cur('size') }), ...['bold', 'italic'].map(k => { const b = el('button', { type: 'button', style: k === 'bold' ? { fontWeight: 700 } : { fontStyle: 'italic' }, onclick: () => { upd(k, !cur(k)); style(); } }, k === 'bold' ? 'Bold' : 'Italic'); b.setAttribute('aria-pressed', !!cur(k)); return b; })); }
    if (/pen|rect|oval|line|arrow/.test(t)) kids.push(inp('width', 'Thickness', { type: 'number', min: .5, max: 40, step: .5, value: cur('width') }));
    if (o && /rect|oval/.test(t)) { const b = el('button', { type: 'button', onclick: () => { upd('fill', o.fill ? null : o.color); style(); } }, 'Fill'); b.setAttribute('aria-pressed', !!o.fill); kids.push(b); }
    if (o && t !== 'redact') { kids.push(inp('opacity', 'Opacity', { type: 'number', min: .1, max: 1, step: .1, value: o.opacity ?? 1 })); }
    if (o) kids.push(tbtn('copy', 'Duplicate', () => { snap(); sel = add({ ...o, x: o.x + 12, y: o.y + 12, cover: null, from: null }); paint(); style(); }), tbtn('del', 'Delete', remove, 1)); if (o?.sign && view.pages.length > 1) kids.push(el('button', { type: 'button', onclick: () => { snap(); view.pages.forEach(p => { if (p.i !== o.page) add({ ...o, page: p.i }); }); paint(); note('Signature added to every page.'); } }, 'Put on every page'));
    if (!kids.length) kids.push(hint); props.replaceChildren(...kids);
  }
  const hint = el('span', { className: 'note', role: 'status', style: { padding: '10px 6px' } }, { edit: 'Pick a tool above. "Edit text" changes words already in the PDF.', sign: 'Add your signature, then drag it into place.', redact: 'Drag over what should disappear, or search for it.' }[mode]);
  const note = t => { hint.textContent = t; props.replaceChildren(hint); };
  const remove = () => { if (!sel) return; snap(); if (sel.cover) { sel.text = ''; sel = null; } else { objs = objs.filter(o => o !== sel); sel = null; } paint(); style(); };
  const key = e => {
    if (!wrap.isConnected) return removeEventListener('keydown', key); if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || $('#dlg').open) return; const typing = e.target.isContentEditable, z = (e.ctrlKey || e.metaKey) && e.key.toLowerCase();
    if (e.key === 'Escape') { sel = null; tool = 'sel'; paint(); style(); } if (typing) return; if (z === 'z') { e.preventDefault(); e.shiftKey ? step(future, past) : step(past, future); } else if (z === 'y') { e.preventDefault(); step(future, past); }
    else if (sel && /Delete|Backspace/.test(e.key)) { e.preventDefault(); remove(); } else if (sel && /^Arrow/.test(e.key)) { e.preventDefault(); snap(); const d = e.shiftKey ? 10 : 1; sel.x += { ArrowLeft: -d, ArrowRight: d }[e.key] || 0; sel.y += { ArrowUp: -d, ArrowDown: d }[e.key] || 0; paint(); }
  }; addEventListener('keydown', key); paint(); style();

  return { view, async run(o, tick) {
    if (!objs.length) throw new Error({ edit: 'Nothing has been changed yet.', sign: 'Add a signature first.', redact: 'Mark something to black out first.' }[mode]);
    if (mode === 'redact') { // every page becomes a picture, so nothing hidden can be left behind
      const pg = []; await each(view.pages.length, async i => { const p = view.pages[i], c = await render(p.page, 200 / 72), g = c.getContext('2d'); g.fillStyle = '#000'; for (const r of objs.filter(q => q.page === i)) g.fillRect(r.x * c.k, r.y * c.k, r.w * c.k, r.h * c.k);
        const marks = objs.filter(q => q.page === i), words = wordsOf(await layout(p.page)).filter(w => !marks.some(r => w.x < r.x + r.w + 3 && w.x + w.w > r.x - 3 && w.y < r.y + r.h && w.y + w.h > r.y)); pg.push({ canvas: c, w: p.W, h: p.H, words: o.search ? words : [] }); }, tick);
      return [out(base(file.name) + ' redacted.pdf', await pagesFromPictures(pg))];
    }
    const d = await loadLib(file), L = libs.PDFLib, col = h => { const [r, g, b] = hexRgb(h); return L.rgb(r / 255, g / 255, b / 255); }, cache = {};
    await each(view.pages.length, async i => {
      const list = objs.filter(q => q.page === i); if (!list.length) return; const page = d.getPage(i);
      await visual(page, async (W, H) => { for (const q of list) {
        if (q.cover) page.drawRectangle({ x: q.cover.x, y: H - q.cover.y - q.cover.h, width: q.cover.w, height: q.cover.h, color: col(q.cover.bg) });
        const y = H - q.y - (q.h || 0), op = q.opacity ?? 1;
        if (q.type === 'text') { if (q.text.trim()) await drawText(d, page, { ...q, top: q.y, H }); }
        else if (q.type === 'image') page.drawImage(cache[q.src] ||= await d.embedPng(q.src), { x: q.x, y, width: q.w, height: q.h, opacity: op });
        else if (q.type === 'mark') page.drawRectangle({ x: q.x, y, width: q.w, height: q.h, color: col(q.color), opacity: op, blendMode: L.BlendMode.Multiply });
        else if (q.type === 'white') page.drawRectangle({ x: q.x, y, width: q.w, height: q.h, color: col(q.color), opacity: op });
        else if (q.type === 'rect') page.drawRectangle({ x: q.x, y, width: q.w, height: q.h, borderColor: col(q.color), borderWidth: q.width, borderOpacity: op, ...(q.fill ? { color: col(q.fill), opacity: op } : {}) });
        else if (q.type === 'oval') page.drawEllipse({ x: q.x + q.w / 2, y: y + q.h / 2, xScale: q.w / 2, yScale: q.h / 2, borderColor: col(q.color), borderWidth: q.width, borderOpacity: op, ...(q.fill ? { color: col(q.fill), opacity: op } : {}) });
        else page.drawSvgPath(shape(q, q.w, q.h), { x: q.x, y: H - q.y, borderColor: col(q.color), borderWidth: q.width, borderOpacity: op, borderLineCap: L.LineCapStyle.Round });
      } });
    }, tick);
    return [out(base(file.name) + (mode === 'sign' ? ' signed.pdf' : ' edited.pdf'), await saveLib(d))];
  } };
}
const chooseFile = accept => new Promise(ok => { const i = el('input', { type: 'file', accept, hidden: true, onchange: () => { ok(i.files[0]); i.remove(); }, oncancel: () => { ok(null); i.remove(); } }); document.body.append(i); i.click(); });
async function picUrl(i) { const k = Math.min(1, 2400 / Math.max(i.naturalWidth, i.naturalHeight)), c = canvas(i.naturalWidth * k, i.naturalHeight * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/png'); }
function trim(c, paper) { // cut empty edges; with paper=true also make the white paper see-through
  const x = c.getContext('2d'), id = x.getImageData(0, 0, c.width, c.height), d = id.data; let a = c.width, b = c.height, e = 0, f = 0;
  for (let i = 0; i < d.length; i += 4) { if (paper) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; d[i + 3] = l > 190 ? 0 : l > 130 ? (190 - l) * 4.25 : 255; } if (d[i + 3] > 20) { const p = i / 4, q = p % c.width, r = p / c.width | 0; a = Math.min(a, q); e = Math.max(e, q); b = Math.min(b, r); f = Math.max(f, r); } }
  if (e <= a) return null; x.putImageData(id, 0, 0); const o = canvas(e - a + 9, f - b + 9); o.getContext('2d').drawImage(c, 4 - a, 4 - b); return { url: o.toDataURL('image/png'), w: o.width, h: o.height };
}
const signature = last => ask(close => {
  const c = el('canvas', { className: 'sig', width: 1200, height: 500 }), x = c.getContext('2d'); let ink = '#10306e', used = false; const err = el('p', { className: 'note', role: 'alert' });
  c.addEventListener('pointerdown', e => { e.preventDefault(); c.setPointerCapture(e.pointerId); used = true; const b = c.getBoundingClientRect(), at = q => [(q.clientX - b.left) * c.width / b.width, (q.clientY - b.top) * c.height / b.height]; let p = at(e); x.strokeStyle = x.fillStyle = ink; x.lineCap = x.lineJoin = 'round'; x.lineWidth = 8; x.beginPath(); x.arc(...p, 4, 0, 7); x.fill(); c.onpointermove = m => { for (const q of m.getCoalescedEvents?.() || [m]) { const n = at(q); x.beginPath(); x.moveTo(...p); x.lineTo(...n); x.stroke(); p = n; } }; c.onpointerup = c.onpointercancel = () => { c.onpointermove = null; }; });
  const typed = el('input', { id: 'sig-type', placeholder: 'Or type your name', 'aria-label': 'Type your name' });
  return el('div', { className: 'f' }, el('h2', {}, 'Your signature'), c,
    el('div', { className: 'bar' }, el('label', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, 'Ink', el('input', { id: 'sig-ink', type: 'color', value: ink, oninput: e => { ink = e.target.value; } })), el('button', { type: 'button', className: 'btn', onclick: () => { x.clearRect(0, 0, c.width, c.height); used = false; } }, 'Clear'), el('button', { type: 'button', className: 'btn', onclick: async () => { const f = await chooseFile('image/*'); if (!f) return; try { const i = await imageOf(f), k = Math.min(1, 1200 / i.naturalWidth), g = canvas(i.naturalWidth * k, i.naturalHeight * k), z = g.getContext('2d'); z.fillStyle = '#fff'; z.fillRect(0, 0, g.width, g.height); z.drawImage(i, 0, 0, g.width, g.height); const t = trim(g, true); t ? close(t) : err.textContent = 'No ink was found in that picture.'; } catch (e) { err.textContent = e.message; } } }, 'Use a photo')), typed, err,
    el('div', { className: 'bar' }, el('button', { type: 'button', className: 'btn go', onclick: async () => { if (used) return close(trim(c)); const t = typed.value.trim(); if (!t) { err.textContent = 'Draw or type your signature first.'; return; } const font = 'italic 150px "Segoe Script","Brush Script MT","Snell Roundhand",cursive', g = canvas(2000, 420), z = g.getContext('2d'); z.font = font; const w = z.measureText(t).width; if (w > 1900) z.font = font.replace('150', String(Math.floor(150 * 1900 / w))); z.fillStyle = ink; z.fillText(t, 50, 250); close(trim(g)); } }, 'Add'), last && el('button', { type: 'button', className: 'btn', onclick: () => close(last) }, 'Use the last one'), el('button', { type: 'button', className: 'btn', onclick: () => close(null) }, 'Cancel')));
});

/* ---------- fill in a form ---------- */
async function formFill(host, file) {
  const wrap = el('div', { className: 'ed' }), vals = new Map(), groups = {}; host.append(wrap); let n = 0;
  const view = await pageView(wrap, file, async p => {
    p.noForms = true; const vp = p.page.getViewport({ scale: 1 }), list = [];
    for (const a of await p.page.getAnnotations()) {
      if (a.subtype !== 'Widget' || !a.fieldName || a.pushButton || a.hidden) continue; const r = vp.convertToViewportRectangle(a.rect), b = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.abs(r[0] - r[2]), Math.abs(r[1] - r[3])], k = a.fieldName, sv = v => { vals.set(k, v); (groups[k] || []).forEach(q => { if (q.type !== 'checkbox' && q.type !== 'radio' && q.value !== v) q.value = v; }); }; let e;
      if (a.fieldType === 'Btn') { const on = a.checkBox ? a.exportValue : a.buttonValue; e = el('input', { type: a.checkBox ? 'checkbox' : 'radio', name: k, checked: a.fieldValue === on && on != null, onchange: () => vals.set(k, a.checkBox ? e.checked : on) }); }
      else if (a.fieldType === 'Ch') { e = el('select', { multiple: a.multiSelect, onchange: () => sv(a.multiSelect ? [...e.selectedOptions].map(q => q.value) : e.value) }, a.multiSelect ? [] : el('option', { value: '' }, ''), a.options.map(q => el('option', { value: q.exportValue, selected: [a.fieldValue].flat().includes(q.exportValue) }, q.displayValue))); }
      else if (a.fieldType === 'Tx') e = el(a.multiLine ? 'textarea' : 'input', { value: a.fieldValue || '', oninput: () => sv(e.value), ...(a.maxLen ? { maxLength: a.maxLen } : {}) }); else continue;
      e.className = 'fld'; e.id = 'fld-' + ++n; e.disabled = a.readOnly; e.setAttribute('aria-label', a.alternativeText || k); (groups[k] ||= []).push(e); list.push([e, b]); p.ov.append(e);
    }
    p.resize = () => list.forEach(([e, b]) => Object.assign(e.style, { left: b[0] * p.s + 'px', top: b[1] * p.s + 'px', width: b[2] * p.s + 'px', height: b[3] * p.s + 'px', fontSize: Math.max(8, Math.min(e.tagName === 'TEXTAREA' ? 11 * p.s : b[3] * .62 * p.s, 15 * p.s)) + 'px', margin: 0 }));
  });
  return { view, empty: !n, async run(o) {
    const d = await loadLib(file), L = libs.PDFLib, form = d.getForm(), odd = [];
    for (const [k, v] of vals) { const q = form.getField(k); if (q instanceof L.PDFTextField) { if (!western(v.replace(/\n/g, ''))) { odd.push(k); q.setText(''); } else q.setText(v); } else if (q instanceof L.PDFCheckBox) v ? q.check() : q.uncheck(); else if (q instanceof L.PDFRadioGroup) { const m = q.getOptions(); q.select(m.includes(v) ? v : m[+v] ?? v); } else if (q.select) v.length ? q.select(v) : q.clear(); }
    if (odd.length) { // letters the built-in fonts do not have are drawn onto the page instead
      for (const p of view.pages) for (const a of await p.page.getAnnotations()) if (odd.includes(a.fieldName)) { const r = p.page.getViewport({ scale: 1 }).convertToViewportRectangle(a.rect), h = Math.abs(r[1] - r[3]), page = d.getPage(p.i), s = Math.min(12, h * .7); await visual(page, (W, H) => drawText(d, page, { text: vals.get(a.fieldName), x: Math.min(r[0], r[2]) + 2, top: Math.min(r[1], r[3]) + (a.multiLine ? 2 : (h - s * 1.2) / 2), size: s, H })); }
    }
    if (o.lock || odd.length) { for (const k of odd) form.removeField(form.getField(k)); form.flatten(); } return [out(base(file.name) + ' filled.pdf', await saveLib(d))];
  } };
}
/* ---------- crop ---------- */
async function cropBox(host, file) {
  const doc = await viewPdf(file); let n = 0, r = { x: .08, y: .08, w: .84, h: .84 }; const pg = el('div', { className: 'pg', style: { overflow: 'hidden', maxWidth: '620px' } }), box = el('div', { className: 'crop' }, el('span', { className: 'hd', style: { right: '-2px', bottom: '-2px' } }), el('span', { className: 'hd', 'data-tl': 1, style: { left: '-2px', top: '-2px', right: 'auto', bottom: 'auto' } })), lab = el('span'), bar = el('div', { className: 'bar' }, tbtn2('left', 'Previous page', () => go(-1)), lab, tbtn2('right', 'Next page', () => go(1)), el('button', { type: 'button', className: 'btn', onclick: auto }, 'Trim white edges')); host.append(bar, pg);
  const put = () => Object.assign(box.style, { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' }); let c;
  async function go(d) { n = Math.max(0, Math.min(doc.numPages - 1, n + d)); c = await render(await doc.getPage(n + 1), 1.6, { read: true }); pg.style.aspectRatio = c.width + '/' + c.height; pg.replaceChildren(c, box); lab.textContent = `Page ${n + 1} of ${doc.numPages}`; put(); }
  function auto() { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let a = c.width, b = c.height, e = 0, f = 0; for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) { const i = (y * c.width + x) * 4; if (d[i] + d[i + 1] + d[i + 2] < 730) { a = Math.min(a, x); e = Math.max(e, x); b = Math.min(b, y); f = Math.max(f, y); } } if (e > a) { const m = 12; a = Math.max(0, a - m); b = Math.max(0, b - m); r = { x: a / c.width, y: b / c.height, w: Math.min(1, (e + m) / c.width) - a / c.width, h: Math.min(1, (f + m) / c.height) - b / c.height }; put(); } }
  box.addEventListener('pointerdown', e => { e.preventDefault(); box.setPointerCapture(e.pointerId); const b = pg.getBoundingClientRect(), s = { ...r }, tl = e.target.dataset.tl, br = e.target.className === 'hd' && !tl, cl = (v, a, z) => Math.max(a, Math.min(z, v)); box.onpointermove = m => { const dx = (m.clientX - e.clientX) / b.width, dy = (m.clientY - e.clientY) / b.height; if (br) { r.w = cl(s.w + dx, .03, 1 - s.x); r.h = cl(s.h + dy, .03, 1 - s.y); } else if (tl) { r.x = cl(s.x + dx, 0, s.x + s.w - .03); r.y = cl(s.y + dy, 0, s.y + s.h - .03); r.w = s.x + s.w - r.x; r.h = s.y + s.h - r.y; } else { r.x = cl(s.x + dx, 0, 1 - s.w); r.y = cl(s.y + dy, 0, 1 - s.h); } put(); }; box.onpointerup = box.onpointercancel = () => { box.onpointermove = null; }; });
  await go(0); return { get: () => ({ ...r, page: n }) };
}
const tbtn2 = (i, l, f) => { const b = tbtn(i, l, f); b.className = 'btn'; b.style.padding = '8px'; b.firstChild.setAttribute('style', 'width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;display:block'); return b; };
/* ---------- compare ---------- */
async function compare(host, a, b) {
  const va = await viewPdf(a), vb = await viewPdf(b), n = Math.max(va.numPages, vb.numPages), sum = el('p', { className: 'msg', role: 'status' }, 'Comparing'); host.className = 'cmp'; host.append(sum); let gone = 0, added = 0;
  for (let i = 0; i < n; i++) {
    const row = el('div', { className: 'two', style: { marginTop: '14px' } }), side = [];
    for (const [v, f] of [[va, a], [vb, b]]) { const box = el('div', {}, el('p', { className: 'note' }, `${f.name}, page ${i + 1}`)); row.append(box); if (i >= v.numPages) { side.push({ w: [] }); box.append(el('p', {}, 'No such page')); continue; } const p = await v.getPage(i + 1), vp = p.getViewport({ scale: 1 }), pg = el('div', { className: 'pg', style: { aspectRatio: vp.width + '/' + vp.height } }, await render(p, 1.5)); box.append(pg); side.push({ w: wordsOf(await layout(p)), pg, W: vp.width, H: vp.height }); }
    host.append(row); const [x, y] = side.map(s => s.w.slice(0, 4000)), keep = lcs(x.map(q => q.t), y.map(q => q.t));
    [[side[0], x, keep[0], '#ff8a80'], [side[1], y, keep[1], '#7be3a5']].forEach(([s, w, k, c], j) => w.forEach((q, m) => { if (k.has(m)) return; j ? added++ : gone++; s.pg.append(el('div', { className: 'mk', style: { background: c, left: q.x / s.W * 100 + '%', top: q.y / s.H * 100 + '%', width: q.w / s.W * 100 + '%', height: q.h / s.H * 100 + '%' } })); })); await pause();
  }
  sum.textContent = gone + added ? `${gone} word${gone === 1 ? '' : 's'} removed (red, left) and ${added} added (green, right). Only text is compared, not pictures.` : 'The text of both files is the same. Pictures are not compared.';
}
function lcs(a, b) { // indexes of the words both sides share
  let s = 0; while (s < a.length && s < b.length && a[s] === b[s]) s++; let e = 0; while (e < a.length - s && e < b.length - s && a.at(-1 - e) === b.at(-1 - e)) e++;
  const n = a.length - s - e, m = b.length - s - e, t = new Uint16Array((n + 1) * (m + 1)), A = new Set(), B = new Set(); for (let i = 0; i < s; i++) { A.add(i); B.add(i); } for (let i = 1; i <= e; i++) { A.add(a.length - i); B.add(b.length - i); }
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i * (m + 1) + j] = a[s + i] === b[s + j] ? t[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(t[(i + 1) * (m + 1) + j], t[i * (m + 1) + j + 1]);
  for (let i = 0, j = 0; i < n && j < m;) { if (a[s + i] === b[s + j]) { A.add(s + i++); B.add(s + j++); } else if (t[(i + 1) * (m + 1) + j] >= t[i * (m + 1) + j + 1]) i++; else j++; } return [A, B];
}
