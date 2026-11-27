import { db } from './db.js';
import { t, getLang, setLang, applyLang } from './i18n.js';
import { normalize } from './textnorm.js';
import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Capacitor, registerPlugin } from '@capacitor/core';

const $ = (id) => document.getElementById(id);
const isNative = Capacitor.isNativePlatform();

// ================= theme =================
function getTheme() {
  try { const s = localStorage.getItem('theme'); if (s) return s; } catch {}
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  if (reader.view?.setTheme) reader.view.setTheme(theme);
  if (isNative) {
    StatusBar.setStyle({ style: theme === 'dark' ? Style.Dark : Style.Light }).catch(() => {});
    StatusBar.setBackgroundColor({ color: theme === 'dark' ? '#1c1d21' : '#ffffff' }).catch(() => {});
  }
}
function toggleTheme() {
  const next = getTheme() === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('theme', next); } catch {}
  applyTheme(next);
}

// ================= helpers =================
let toastT;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.add('hidden'), 2600);
}

function askNumber(msg, opts) { return askInput(msg, { ...opts, type: 'number' }); }
function askText(msg, opts) { return askInput(msg, { ...opts, type: 'text' }); }
function askInput(msg, { value = '', min = 1, max, type = 'number', placeholder = '' } = {}) {
  return new Promise((resolve) => {
    const wrap = $('dialog'), input = $('dialog-input'), form = $('dialog-form');
    $('dialog-msg').textContent = msg;
    input.type = type;
    input.inputMode = type === 'number' ? 'numeric' : 'text';
    input.placeholder = placeholder;
    input.dir = 'auto';
    input.value = value; input.min = min; if (max) input.max = max; else input.removeAttribute('max');
    wrap.classList.remove('hidden');
    setTimeout(() => { input.focus(); input.select(); }, 50);
    const done = (v) => {
      wrap.classList.add('hidden');
      form.onsubmit = null; $('dialog-cancel').onclick = null;
      dialogClose = null;
      resolve(v);
    };
    dialogClose = () => done(null);
    form.onsubmit = (e) => {
      e.preventDefault();
      if (type !== 'number') return done(input.value);
      const n = parseFloat(input.value);
      done(isNaN(n) ? null : n);
    };
    $('dialog-cancel').onclick = () => done(null);
  });
}
let dialogClose = null;

function bookTypeOf(file) {
  const n = file.name.toLowerCase();
  if (n.endsWith('.pdf') || file.type === 'application/pdf') return 'pdf';
  if (n.endsWith('.epub') || file.type === 'application/epub+zip') return 'epub';
  return null;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const fmtPct = (p) => {
  const n = Math.round(p * 100);
  return getLang() === 'ar' ? `${n.toLocaleString('ar-EG')}٪` : `${n}%`;
};
const fmtNum = (n) => (getLang() === 'ar' ? n.toLocaleString('ar-EG') : String(n));

// ================= library & shelves =================
function pref(key, value) {
  try {
    if (value === undefined) return JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key, JSON.stringify(value));
  } catch { return null; }
}
const lib = { shelf: pref('shelf') || 'all', sorts: pref('sorts') || {}, books: [], shelves: [] };
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const orderOf = (b) => b.order ?? b.addedAt;
const SORTS = {
  recent: (a, b) => (b.lastOpened || b.addedAt) - (a.lastOpened || a.addedAt),
  title: (a, b) => collator.compare(a.title || a.name, b.title || b.name),
  added: (a, b) => b.addedAt - a.addedAt,
  custom: (a, b) => orderOf(a) - orderOf(b),
};
const sortMode = () => lib.sorts[lib.shelf] || 'recent';

function visibleBooks() {
  const list = lib.shelf === 'all' ? lib.books : lib.books.filter((b) => b.shelves?.includes(lib.shelf));
  return [...list].sort(SORTS[sortMode()] || SORTS.recent);
}

async function renderLibrary() {
  [lib.books, lib.shelves] = await Promise.all([db.allBooks(), db.allShelves()]);
  lib.shelves.sort((a, b) => a.order - b.order);
  if (lib.shelf !== 'all' && !lib.shelves.some((s) => s.id === lib.shelf)) lib.shelf = 'all';
  renderShelfBar();
  const books = visibleBooks();
  const noBooks = lib.books.length === 0;
  $('empty').classList.toggle('hidden', !noBooks);
  $('shelf-empty').classList.toggle('hidden', noBooks || books.length > 0);
  $('book-list').replaceChildren(...books.map(bookCard));
}

function renderShelfBar() {
  const bar = $('shelf-chips');
  const chip = (id, label, count) => {
    const b = document.createElement('button');
    b.className = 'chip' + (lib.shelf === id ? ' active' : '');
    b.innerHTML = `<span class="chip-name">${escapeHtml(label)}</span><span class="chip-count">${fmtNum(count)}</span>` +
      (id !== 'all' && lib.shelf === id ? '<svg viewBox="0 0 24 24" class="chip-caret"><path d="M6 9l6 6 6-6"/></svg>' : '');
    b.addEventListener('click', () => {
      if (id !== 'all' && lib.shelf === id) return shelfMenu(id);
      lib.shelf = id; pref('shelf', id); renderLibrary();
    });
    if (id !== 'all') onLongPress(b, () => shelfMenu(id));
    return b;
  };
  const items = [chip('all', t('all'), lib.books.length)];
  for (const s of lib.shelves) items.push(chip(s.id, s.name, lib.books.filter((b) => b.shelves?.includes(s.id)).length));
  const add = document.createElement('button');
  add.className = 'chip add';
  add.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg><span>${t('newShelf')}</span>`;
  add.addEventListener('click', () => createShelf(true));
  items.push(add);
  bar.replaceChildren(...items);
  bar.querySelector('.chip.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  $('sort-label').textContent = t('sort_' + sortMode());
}

async function createShelf(select) {
  const name = (await askText(t('newShelf'), { placeholder: t('shelfName') }))?.trim();
  if (!name) return null;
  const shelf = { id: 's' + Date.now().toString(36), name, order: Math.max(0, ...lib.shelves.map((s) => s.order + 1)) };
  await db.putShelf(shelf);
  if (select) { lib.shelf = shelf.id; pref('shelf', shelf.id); }
  await renderLibrary();
  return shelf;
}

function shelfMenu(id) {
  const s = lib.shelves.find((x) => x.id === id);
  if (!s) return;
  const idx = lib.shelves.indexOf(s);
  const move = async (dir) => {
    const other = lib.shelves[idx + dir];
    if (!other) return;
    [s.order, other.order] = [other.order, s.order];
    await db.putShelves([s, other]);
    renderLibrary();
  };
  openSheet(s.name, [
    { label: t('rename'), icon: 'edit', action: async () => {
      const name = (await askText(t('rename'), { value: s.name }))?.trim();
      if (name) { s.name = name; await db.putShelf(s); renderLibrary(); }
    } },
    idx > 0 && { label: t('moveShelfBack'), icon: 'back', action: () => move(-1) },
    idx < lib.shelves.length - 1 && { label: t('moveShelfForward'), icon: 'forward', action: () => move(1) },
    { label: t('deleteShelf'), icon: 'trash', danger: true, action: async () => {
      if (confirm(t('confirmDeleteShelf', s.name))) { await db.deleteShelf(id); renderLibrary(); }
    } },
  ]);
}

function sortMenu() {
  const cur = sortMode();
  openSheet(t('sortBy'), ['recent', 'title', 'added', 'custom'].map((m) => ({
    label: t('sort_' + m), icon: m === cur ? 'check' : 'none',
    action: () => { lib.sorts[lib.shelf] = m; pref('sorts', lib.sorts); renderLibrary(); },
  })), t('dragHint'));
}

function bookMenu(id) {
  const b = lib.books.find((x) => x.id === id);
  if (!b) return;
  const shelfRows = () => lib.shelves.map((s) => ({
    label: s.name, check: !!b.shelves?.includes(s.id), keepOpen: true,
    action: async (row) => {
      const set = new Set(b.shelves || []);
      set.has(s.id) ? set.delete(s.id) : set.add(s.id);
      b.shelves = [...set];
      row.classList.toggle('checked', set.has(s.id));
      await db.updateBook(id, { shelves: b.shelves });
      renderLibrary();
    },
  }));
  openSheet(b.title || b.name, [
    { section: t('shelves') },
    ...shelfRows(),
    { label: t('newShelf'), icon: 'plus', action: async () => {
      const s = await createShelf(false);
      if (s) { await db.updateBook(id, { shelves: [...(b.shelves || []), s.id] }); await renderLibrary(); bookMenu(id); }
    } },
    { section: '' },
    { label: t('rename'), icon: 'edit', action: async () => {
      const name = (await askText(t('rename'), { value: b.title || b.name }))?.trim();
      if (name) { await db.updateBook(id, { title: name }); renderLibrary(); }
    } },
    { label: t('delete'), icon: 'trash', danger: true, action: async () => {
      if (confirm(t('confirmDelete', b.title || b.name))) { await db.deleteBook(id); renderLibrary(); }
    } },
  ]);
}

// ---- bottom sheet ----
const ICONS = {
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  forward: '<path d="M9 18l6-6-6-6"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  none: '',
};
let sheetClose = null;
function openSheet(title, rows, hint) {
  const sheet = $('sheet'), body = $('sheet-body');
  $('sheet-title').textContent = title;
  body.replaceChildren();
  for (const r of rows.filter(Boolean)) {
    if (r.section !== undefined) {
      const h = document.createElement('div');
      h.className = r.section ? 'sheet-section' : 'sheet-sep';
      h.textContent = r.section;
      body.appendChild(h);
      continue;
    }
    const btn = document.createElement('button');
    btn.className = 'sheet-row' + (r.danger ? ' danger' : '') + (r.check !== undefined ? ' checkable' : '') + (r.check ? ' checked' : '');
    const icon = r.check !== undefined
      ? '<span class="checkbox"><svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg></span>'
      : `<svg viewBox="0 0 24 24" class="${r.icon === 'back' || r.icon === 'forward' ? 'flip-rtl-soft' : ''}">${ICONS[r.icon] || ''}</svg>`;
    btn.innerHTML = `${icon}<span>${escapeHtml(r.label)}</span>`;
    btn.addEventListener('click', () => {
      if (!r.keepOpen) closeSheet();
      r.action?.(btn);
    });
    body.appendChild(btn);
  }
  if (hint) {
    const h = document.createElement('div');
    h.className = 'sheet-hint';
    h.textContent = hint;
    body.appendChild(h);
  }
  sheet.classList.add('open');
  $('sheet-backdrop').classList.remove('hidden');
  sheetClose = closeSheet;
}
function closeSheet() {
  $('sheet').classList.remove('open');
  $('sheet-backdrop').classList.add('hidden');
  sheetClose = null;
}

function onLongPress(el, fn) {
  let timer, sx, sy;
  el.addEventListener('touchstart', (e) => {
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    timer = setTimeout(() => { timer = null; el.dataset.longpressed = '1'; navigator.vibrate?.(20); fn(); }, 500);
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (timer && Math.hypot(e.touches[0].clientX - sx, e.touches[0].clientY - sy) > 10) { clearTimeout(timer); timer = null; }
  }, { passive: true });
  el.addEventListener('touchend', (e) => {
    clearTimeout(timer);
    if (el.dataset.longpressed) { e.preventDefault(); delete el.dataset.longpressed; }
  });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

function bookCard(b) {
  const card = document.createElement('div');
  card.className = 'book-card';
  card.dataset.id = b.id;
  const pct = b.progress?.percent;
  card.innerHTML = `
    <div class="cover">${b.cover ? `<img src="${b.cover}" alt="" draggable="false">` : `<span class="type-big">${b.type.toUpperCase()}</span>`}</div>
    <div class="book-meta">
      <div class="book-name">${escapeHtml(b.title || b.name)}</div>
      ${pct != null ? `<div class="progress"><div style="width:${Math.round(pct * 100)}%"></div></div>` : ''}
      <div class="book-sub"><span class="badge">${b.type.toUpperCase()}</span><span>${pct != null ? fmtPct(pct) : (b.lastOpened ? '' : t('neverOpened'))}</span></div>
    </div>
    <button class="more-btn" aria-label="${t('options')}"><svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/></svg></button>`;
  card.addEventListener('click', () => { if (!drag.suppressClick) openBook(b.id); });
  card.querySelector('.more-btn').addEventListener('click', (e) => { e.stopPropagation(); bookMenu(b.id); });
  return card;
}

// ---- long-press + drag to reorder books ----
const drag = { suppressClick: false };
function setupDragReorder(list) {
  let timer = null, card = null, grab = null, start = null, moved = false, last = null, scrollRaf = null;

  const place = (x, y) => {
    card.style.transform = '';
    const r = card.getBoundingClientRect();
    card.style.transform = `translate(${x - grab.x - r.left}px, ${y - grab.y - r.top}px) scale(1.06)`;
  };
  const autoScroll = () => {
    if (!card) return;
    const r = list.getBoundingClientRect();
    const edge = 70;
    let dy = 0;
    if (last.y < r.top + edge) dy = -Math.ceil((r.top + edge - last.y) / 6);
    else if (last.y > r.bottom - edge) dy = Math.ceil((last.y - (r.bottom - edge)) / 6);
    if (dy) { list.scrollTop += dy; reorderAt(last.x, last.y); place(last.x, last.y); }
    scrollRaf = requestAnimationFrame(autoScroll);
  };
  const reorderAt = (x, y) => {
    const target = document.elementFromPoint(x, y)?.closest('.book-card');
    if (!target || target === card || target.parentNode !== list) return;
    const kids = [...list.children];
    const from = kids.indexOf(card), to = kids.indexOf(target);
    list.insertBefore(card, from < to ? target.nextSibling : target);
    moved = true;
  };

  list.addEventListener('touchstart', (e) => {
    const c = e.target.closest('.book-card');
    if (!c || e.target.closest('.more-btn') || e.touches.length > 1) return;
    const t0 = e.touches[0];
    start = { x: t0.clientX, y: t0.clientY };
    timer = setTimeout(() => {
      timer = null;
      card = c; moved = false; last = { ...start };
      const r = c.getBoundingClientRect();
      grab = { x: start.x - r.left, y: start.y - r.top };
      c.classList.add('dragging');
      list.classList.add('drag-active');
      navigator.vibrate?.(25);
      place(start.x, start.y);
      scrollRaf = requestAnimationFrame(autoScroll);
    }, 450);
  }, { passive: true });

  list.addEventListener('touchmove', (e) => {
    const t0 = e.touches[0];
    if (timer && Math.hypot(t0.clientX - start.x, t0.clientY - start.y) > 10) { clearTimeout(timer); timer = null; }
    if (!card) return;
    e.preventDefault();
    last = { x: t0.clientX, y: t0.clientY };
    reorderAt(last.x, last.y);
    place(last.x, last.y);
  }, { passive: false });

  const end = () => {
    clearTimeout(timer); timer = null;
    if (!card) return;
    cancelAnimationFrame(scrollRaf);
    const c = card;
    card = null;
    c.classList.remove('dragging');
    c.style.transform = '';
    list.classList.remove('drag-active');
    drag.suppressClick = true;
    setTimeout(() => { drag.suppressClick = false; }, 400);
    if (moved) saveOrder([...list.children].map((el) => el.dataset.id));
    else bookMenu(c.dataset.id);   // long-press without moving opens the book's menu
  };
  list.addEventListener('touchend', end);
  list.addEventListener('touchcancel', end);
  list.addEventListener('contextmenu', (e) => e.preventDefault());
}

async function saveOrder(visibleIds) {
  // Put the visible books, in their new order, into the slots they occupy in the global custom order.
  const all = [...lib.books].sort(SORTS.custom);
  const visible = new Set(visibleIds);
  const slots = [];
  all.forEach((b, i) => { if (visible.has(b.id)) slots.push(i); });
  const byId = new Map(all.map((b) => [b.id, b]));
  visibleIds.forEach((id, k) => { all[slots[k]] = byId.get(id); });
  all.forEach((b, i) => { b.order = i; });
  await db.putBooks(all);
  lib.sorts[lib.shelf] = 'custom';
  pref('sorts', lib.sorts);
  renderLibrary();
}

async function importFile(file) {
  const type = bookTypeOf(file);
  if (!type) { toast(t('unsupported')); return; }
  const id = `${type}:${file.name}:${file.size}`;
  const existing = await db.getBook(id);
  if (existing) { openBook(id); return; }

  showLoading(true);
  try {
    const buf = await file.arrayBuffer();
    let cover = null, title = file.name.replace(/\.(pdf|epub)$/i, '');
    try {
      if (type === 'pdf') {
        const { pdfThumbnail } = await import('./pdfview.js');
        cover = await pdfThumbnail(new Uint8Array(buf.slice(0)));
      } else {
        const { epubInfo } = await import('./epubview.js');
        const info = await epubInfo(buf.slice(0));
        cover = info.cover;
        if (info.title) title = info.title;
      }
    } catch (e) { console.warn('cover failed', e); }
    await db.putFile(id, new Blob([buf], { type: type === 'pdf' ? 'application/pdf' : 'application/epub+zip' }));
    await db.putBook({ id, name: file.name, title, type, size: file.size, cover, addedAt: Date.now(), lastOpened: 0, progress: null,
      shelves: lib.shelf !== 'all' ? [lib.shelf] : [] });
    await renderLibrary();
    openBook(id);
  } catch (e) {
    console.error(e);
    showLoading(false);
    toast(t('openFailed'));
  }
}

// ================= reader =================
const reader = { book: null, view: null, type: null, saveT: null, pending: null };

function showView(name) {
  $('library').classList.toggle('active', name === 'library');
  $('reader').classList.toggle('active', name === 'reader');
}
function showLoading(on) { $('loading').classList.toggle('hidden', !on); }

async function openBook(id) {
  const book = await db.getBook(id);
  const blob = await db.getFile(id);
  if (!book || !blob) { toast(t('openFailed')); return; }
  await closeReader(false);
  reader.book = book;
  reader.type = book.type;
  showView('reader');
  $('reader').classList.remove('chrome-hidden');
  $('reader').classList.toggle('reader-pdf', book.type === 'pdf');
  $('book-title').textContent = book.title || book.name;
  $('page-label').textContent = '';
  resetSearch();
  showLoading(true);
  const p = book.progress || {};
  try {
    const buf = await blob.arrayBuffer();
    if (book.type === 'pdf') {
      const { PdfView } = await import('./pdfview.js');
      $('pdf-scroller').classList.remove('hidden');
      $('epub-area').classList.add('hidden');
      const v = new PdfView($('pdf-scroller'), {
        onPageChange: (page, total) => {
          $('page-label').textContent = `${fmtNum(page)} / ${fmtNum(total)}`;
          queueSave({ page, total, percent: total > 1 ? (page - 1) / (total - 1) : 1, zoom: v.zoom });
        },
        onZoomChange: (z) => {
          $('zoom-label').textContent = Math.round(z * 100) + '%';
          if (v.pdf) queueSave({ ...(reader.lastProgress || {}), zoom: z });
        },
        onTap: (rel) => toggleChrome(),
      });
      reader.view = v;
      await v.open(new Uint8Array(buf), { page: p.page || 1, zoom: p.zoom || 1 });
    } else {
      const { EpubView } = await import('./epubview.js');
      $('epub-area').classList.remove('hidden');
      $('pdf-scroller').classList.add('hidden');
      const v = new EpubView($('epub-area'), {
        onLocation: ({ cfi, percent, chapterPage, chapterTotal }) => {
          if (percent != null) $('page-label').textContent = fmtPct(percent);
          else if (chapterPage) $('page-label').textContent = `${fmtNum(chapterPage)} / ${fmtNum(chapterTotal)}`;
          queueSave({ cfi, percent: percent ?? reader.lastProgress?.percent ?? null, fontSize: v.fontSize });
        },
        onZoomChange: (z) => {
          $('zoom-label').textContent = Math.round(z * 100) + '%';
          if (reader.lastProgress) queueSave({ ...reader.lastProgress, fontSize: v.fontSize });
        },
        onTap: () => toggleChrome(),
        onLocationsReady: (json) => db.updateBook(id, { locations: json }).catch(() => {}),
      });
      reader.view = v;
      await v.open(buf, { cfi: p.cfi, fontSize: p.fontSize || 100, theme: getTheme(), locations: book.locations });
      $('page-nav').dir = v.rtl ? 'rtl' : 'ltr';
    }
    db.updateBook(id, { lastOpened: Date.now() });
  } catch (e) {
    console.error(e);
    toast(t('openFailed'));
    await closeReader();
    return;
  } finally {
    showLoading(false);
  }
}

function queueSave(progress) {
  if (!reader.book) return;
  reader.lastProgress = progress;
  reader.pending = { id: reader.book.id, progress };
  clearTimeout(reader.saveT);
  reader.saveT = setTimeout(flushSave, 600);
}
async function flushSave() {
  clearTimeout(reader.saveT);
  const p = reader.pending;
  reader.pending = null;
  if (p) await db.updateBook(p.id, { progress: p.progress, lastOpened: Date.now() }).catch(() => {});
}

async function closeReader(goLibrary = true) {
  await flushSave();
  cancelSearch();
  closeToc();
  if (reader.view) { try { await reader.view.destroy(); } catch {} }
  reader.view = null; reader.book = null; reader.lastProgress = null;
  if (goLibrary) {
    showView('library');
    renderLibrary();
  }
}

function toggleChrome() {
  if (!$('search-bar').classList.contains('hidden')) return;
  $('reader').classList.toggle('chrome-hidden');
}

async function goToPrompt() {
  const v = reader.view;
  if (!v) return;
  if (reader.type === 'pdf') {
    const n = await askNumber(`${t('goToPage')} (1–${v.numPages})`, { value: v.currentPage, min: 1, max: v.numPages });
    if (n) v.goTo(n);
  } else {
    if (!v.book.locations.length()) { toast(t('preparing')); return; }
    const cur = Math.round((reader.lastProgress?.percent || 0) * 100);
    const n = await askNumber(t('goToPercent'), { value: cur, min: 0, max: 100 });
    if (n != null) v.goToPercent(n);
  }
}

// ================= search =================
const search = { results: [], index: -1, ctrl: null, query: '' };

function resetSearch() {
  cancelSearch();
  search.results = []; search.index = -1; search.query = '';
  $('search-input').value = '';
  $('search-count').textContent = '';
  $('search-results').replaceChildren();
  $('search-bar').classList.add('hidden');
  $('search-results').classList.add('hidden');
}
function cancelSearch() { search.ctrl?.abort(); search.ctrl = null; }

function openSearch() {
  $('reader').classList.remove('chrome-hidden');
  $('search-bar').classList.remove('hidden');
  positionResults();
  if (search.results.length) $('search-results').classList.remove('hidden');
  $('search-input').focus();
}
function closeSearch() {
  resetSearch();
  if (reader.type === 'pdf') reader.view?.setHighlight('');
  else reader.view?.setHighlight?.(null);
}
function positionResults() {
  const bar = $('search-bar').getBoundingClientRect();
  $('search-results').style.top = bar.bottom + 'px';
}

async function runSearch() {
  const raw = $('search-input').value.trim();
  const q = normalize(raw).trim();
  cancelSearch();
  search.results = []; search.index = -1; search.query = q;
  const box = $('search-results');
  box.replaceChildren();
  if (!q || !reader.view) { $('search-count').textContent = ''; box.classList.add('hidden'); return; }
  $('search-input').blur();
  positionResults();
  box.classList.remove('hidden');
  const status = document.createElement('div');
  status.className = 'status';
  status.textContent = t('searching');
  box.appendChild(status);
  $('search-count').textContent = '…';
  const ctrl = new AbortController();
  search.ctrl = ctrl;
  if (reader.type === 'pdf') reader.view.setHighlight(q);

  await reader.view.search(q, (found) => {
    if (ctrl.signal.aborted) return;
    for (const r of found) {
      const i = search.results.length;
      search.results.push(r);
      const btn = document.createElement('button');
      btn.className = 'result';
      const where = reader.type === 'pdf' ? `${t('page')} ${fmtNum(r.page)}` : (r.chapter || '');
      btn.innerHTML = `${where ? `<div class="where">${escapeHtml(where)}</div>` : ''}<div class="snip">${escapeHtml(r.snip.before)}<mark>${escapeHtml(r.snip.match)}</mark>${escapeHtml(r.snip.after)}</div>`;
      btn.addEventListener('click', () => goToResult(i));
      box.insertBefore(btn, status);
    }
    $('search-count').textContent = fmtNum(search.results.length);
  }, ctrl.signal);

  if (ctrl.signal.aborted) return;
  search.ctrl = null;
  if (search.results.length) {
    status.remove();
    $('search-count').textContent = t('results', search.results.length);
  } else {
    status.textContent = t('noResults');
    $('search-count').textContent = '0';
  }
}

async function goToResult(i) {
  if (!search.results.length) return;
  i = (i + search.results.length) % search.results.length;
  search.index = i;
  const r = search.results[i];
  $('search-results').classList.add('hidden');
  $('search-count').textContent = `${fmtNum(i + 1)}/${fmtNum(search.results.length)}`;
  document.querySelectorAll('.result.active').forEach((el) => el.classList.remove('active'));
  $('search-results').children[i]?.classList.add('active');
  if (reader.type === 'pdf') await reader.view.showResult(r.page);
  else await reader.view.showResult(r.cfi);
}

// ================= table of contents =================
async function openToc() {
  if (!reader.view) return;
  const list = $('toc-list');
  list.replaceChildren();
  let toc = [];
  try { toc = await reader.view.getToc(); } catch {}
  if (!toc.length) {
    list.innerHTML = `<div class="toc-empty">${t('noContents')}</div>`;
  } else {
    const add = (items, depth) => {
      for (const it of items) {
        const b = document.createElement('button');
        b.className = 'toc-item' + (depth === 1 ? ' sub' : depth >= 2 ? ' sub2' : '');
        b.textContent = it.label;
        b.addEventListener('click', () => { closeToc(); reader.view.goToTocItem(it.target); });
        list.appendChild(b);
        if (it.sub?.length) add(it.sub, depth + 1);
      }
    };
    add(toc, 0);
  }
  $('toc').classList.add('open');
  $('toc-backdrop').classList.remove('hidden');
}
function closeToc() {
  $('toc').classList.remove('open');
  $('toc-backdrop').classList.add('hidden');
}

// ================= Open with / Share =================
const OpenWith = registerPlugin('OpenWith');
async function receiveFile(info) {
  if (!info?.path) { if (info?.error) toast(t('openFailed')); return; }
  try {
    showView('library');
    const res = await fetch(Capacitor.convertFileSrc(info.path));
    const blob = await res.blob();
    let name = info.name || 'book';
    // some apps send names without an extension: guess it from the MIME type or file signature
    if (!/\.(pdf|epub)$/i.test(name)) {
      const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
      const isPdf = info.mimeType === 'application/pdf' || (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46);
      const isZip = head[0] === 0x50 && head[1] === 0x4b;
      if (isPdf) name += '.pdf';
      else if (info.mimeType === 'application/epub+zip' || isZip) name += '.epub';
    }
    await importFile(new File([blob], name, { type: info.mimeType || blob.type }));
  } catch (e) {
    console.error(e);
    toast(t('openFailed'));
  }
}
function setupOpenWith() {
  if (!isNative) return;
  OpenWith.addListener('fileOpened', receiveFile).catch(() => {});
  OpenWith.getPending().then(receiveFile).catch(() => {});
}

// ================= wiring =================
function init() {
  applyLang();
  applyTheme(getTheme());
  $('lang-btn').textContent = getLang() === 'ar' ? 'EN' : 'ع';

  $('lang-btn').addEventListener('click', () => {
    setLang(getLang() === 'ar' ? 'en' : 'ar');
    $('lang-btn').textContent = getLang() === 'ar' ? 'EN' : 'ع';
    renderLibrary();
  });
  document.querySelectorAll('.theme-btn').forEach((b) => b.addEventListener('click', toggleTheme));

  $('file-input').addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) importFile(f);
  });

  $('back-btn').addEventListener('click', () => closeReader());
  $('zoom-in').addEventListener('click', () => reader.view?.zoomIn());
  $('zoom-out').addEventListener('click', () => reader.view?.zoomOut());
  $('page-label').addEventListener('click', goToPrompt);
  $('epub-next').addEventListener('click', () => reader.view?.next?.());
  $('epub-prev').addEventListener('click', () => reader.view?.prev?.());

  $('search-btn').addEventListener('click', openSearch);
  $('search-close').addEventListener('click', closeSearch);
  $('search-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runSearch(); } });
  $('search-next').addEventListener('click', () => goToResult(search.index + 1));
  $('search-prev').addEventListener('click', () => goToResult(search.index - 1));
  $('search-list-btn').addEventListener('click', () => {
    if (!search.query) return;
    positionResults();
    $('search-results').classList.toggle('hidden');
  });

  $('sort-btn').addEventListener('click', sortMenu);
  $('sheet-backdrop').addEventListener('click', closeSheet);
  setupDragReorder($('book-list'));
  setupOpenWith();

  $('toc-btn').addEventListener('click', openToc);
  $('toc-close').addEventListener('click', closeToc);
  $('toc-backdrop').addEventListener('click', closeToc);

  // Android hardware back button
  App.addListener('backButton', () => {
    if (dialogClose) return dialogClose();
    if (sheetClose) return sheetClose();
    if ($('toc').classList.contains('open')) return closeToc();
    if (!$('search-results').classList.contains('hidden')) return $('search-results').classList.add('hidden');
    if (!$('search-bar').classList.contains('hidden')) return closeSearch();
    if ($('reader').classList.contains('active')) return closeReader();
    App.exitApp();
  }).catch(() => {});
  // Save position when the app goes to the background
  App.addListener('pause', flushSave).catch(() => {});
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
  window.addEventListener('pagehide', flushSave);

  renderLibrary();
}

init();
