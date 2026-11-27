import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import 'pdfjs-dist/web/pdf_viewer.css';
import { findAll, snippet } from './textnorm.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const GAP = 10;          // px between pages
const PAD = 8;           // side padding
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 5;
const MAX_CANVAS_PIXELS = 10_000_000;

export class PdfView {
  constructor(scroller, { onPageChange, onZoomChange, onTap } = {}) {
    this.scroller = scroller;
    this.onPageChange = onPageChange || (() => {});
    this.onZoomChange = onZoomChange || (() => {});
    this.onTap = onTap || (() => {});
    this.zoom = 1;
    this.rendered = new Map();   // pageNum -> {div, task, canvas, textLayer}
    this.textCache = new Map();  // pageNum -> string
    this.highlightQuery = '';
    this.currentPage = 1;

    this.inner = document.createElement('div');
    this.inner.className = 'pdf-pages';
    this.scroller.replaceChildren(this.inner);

    this._onScroll = () => this._schedule();
    this._onResize = () => this._handleResize();
    scroller.addEventListener('scroll', this._onScroll, { passive: true });
    window.addEventListener('resize', this._onResize);
    this._setupGestures();
  }

  async open(data, { page = 1, zoom = 1 } = {}) {
    this.pdf = await pdfjsLib.getDocument({
      data,
      cMapUrl: './pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: './pdfjs/standard_fonts/',
      isEvalSupported: false,
    }).promise;
    this.numPages = this.pdf.numPages;
    const first = await this.pdf.getPage(1);
    const vp = first.getViewport({ scale: 1 });
    // Assume every page has the first page's size until it is actually loaded.
    this.sizes = Array.from({ length: this.numPages }, () => ({ w: vp.width, h: vp.height }));
    this.refWidth = vp.width;
    this.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    this._buildPages();
    this._layout();
    this.goTo(page, false);
    this._update();
    this.onZoomChange(this.zoom);
  }

  get scale() {
    const avail = Math.max(100, this.scroller.clientWidth - PAD * 2);
    return (avail / this.refWidth) * this.zoom;
  }

  _buildPages() {
    this.pageDivs = [];
    const frag = document.createDocumentFragment();
    for (let i = 1; i <= this.numPages; i++) {
      const d = document.createElement('div');
      d.className = 'pdf-page';
      d.dataset.page = i;
      frag.appendChild(d);
      this.pageDivs.push(d);
    }
    this.inner.replaceChildren(frag);
  }

  _layout() {
    const s = this.scale;
    let y = GAP;
    let maxW = 0;
    this.tops = [];
    for (let i = 0; i < this.numPages; i++) {
      const w = Math.floor(this.sizes[i].w * s);
      const h = Math.floor(this.sizes[i].h * s);
      const d = this.pageDivs[i];
      d.style.width = w + 'px';
      d.style.height = h + 'px';
      d.style.top = y + 'px';
      d.style.setProperty('--scale-factor', s);
      this.tops.push(y);
      y += h + GAP;
      maxW = Math.max(maxW, w);
    }
    const innerW = Math.max(maxW + PAD * 2, this.scroller.clientWidth);
    this.inner.style.width = innerW + 'px';
    this.inner.style.height = y + 'px';
    for (let i = 0; i < this.numPages; i++) {
      const w = parseFloat(this.pageDivs[i].style.width);
      this.pageDivs[i].style.left = Math.round((innerW - w) / 2) + 'px';
    }
  }

  _schedule() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = null; this._update(); });
  }

  _pageAt(y) {
    // binary search over page tops
    let lo = 0, hi = this.numPages - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.tops[mid] <= y) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  }

  _update() {
    if (!this.pdf) return;
    const top = this.scroller.scrollTop;
    const h = this.scroller.clientHeight;
    const first = this._pageAt(top - h * 0.5);
    const last = this._pageAt(top + h * 1.5);
    const cur = this._pageAt(top + h * 0.35);
    if (cur !== this.currentPage) {
      this.currentPage = cur;
      this.onPageChange(cur, this.numPages);
    }
    for (let p = first; p <= last; p++) if (!this.rendered.has(p)) this._render(p);
    for (const p of [...this.rendered.keys()]) if (p < first - 1 || p > last + 1) this._unrender(p);
  }

  async _render(num) {
    const entry = { cancelled: false };
    this.rendered.set(num, entry);
    try {
      const page = await this.pdf.getPage(num);
      if (entry.cancelled) return;
      const base = page.getViewport({ scale: 1 });
      const sz = this.sizes[num - 1];
      if (Math.abs(base.width - sz.w) > 0.5 || Math.abs(base.height - sz.h) > 0.5) {
        // real size differs from the assumed one: fix layout, keep the reading position
        const anchorPage = this.currentPage;
        const offset = this.scroller.scrollTop - this.tops[anchorPage - 1];
        this.sizes[num - 1] = { w: base.width, h: base.height };
        this._layout();
        this.scroller.scrollTop = this.tops[anchorPage - 1] + offset;
      }
      const s = this.scale;
      const vp = page.getViewport({ scale: s });
      const div = this.pageDivs[num - 1];
      const canvas = document.createElement('canvas');
      let out = window.devicePixelRatio || 1;
      const px = vp.width * vp.height;
      if (px * out * out > MAX_CANVAS_PIXELS) out = Math.sqrt(MAX_CANVAS_PIXELS / px);
      canvas.width = Math.floor(vp.width * out);
      canvas.height = Math.floor(vp.height * out);
      canvas.style.width = Math.floor(vp.width) + 'px';
      canvas.style.height = Math.floor(vp.height) + 'px';
      entry.task = page.render({
        canvasContext: canvas.getContext('2d'),
        viewport: vp,
        transform: out !== 1 ? [out, 0, 0, out, 0, 0] : null,
      });
      await entry.task.promise;
      if (entry.cancelled) return;
      div.replaceChildren(canvas);
      entry.canvas = canvas;

      const tl = document.createElement('div');
      tl.className = 'textLayer';
      div.appendChild(tl);
      const textLayer = new pdfjsLib.TextLayer({
        textContentSource: page.streamTextContent(),
        container: tl,
        viewport: vp,
      });
      entry.textLayer = textLayer;
      await textLayer.render();
      if (entry.cancelled) return;
      this._highlightIn(num);
    } catch (e) {
      if (e?.name !== 'RenderingCancelledException') console.warn('render failed', num, e);
    }
  }

  _unrender(num) {
    const e = this.rendered.get(num);
    if (!e) return;
    e.cancelled = true;
    try { e.task?.cancel(); } catch {}
    try { e.textLayer?.cancel(); } catch {}
    if (e.canvas) { e.canvas.width = 0; e.canvas.height = 0; }
    this.pageDivs[num - 1]?.replaceChildren();
    this.rendered.delete(num);
  }

  _rerenderAll() {
    for (const p of [...this.rendered.keys()]) this._unrender(p);
    this._update();
  }

  goTo(page, smooth = false) {
    page = clamp(Math.round(page) || 1, 1, this.numPages);
    this.scroller.scrollTo({ top: this.tops[page - 1] - GAP / 2, behavior: smooth ? 'smooth' : 'auto' });
    this.currentPage = page;
    this.onPageChange(page, this.numPages);
    this._schedule();
  }

  setZoom(z, ax = this.scroller.clientWidth / 2, ay = this.scroller.clientHeight / 2) {
    z = clamp(z, MIN_ZOOM, MAX_ZOOM);
    if (Math.abs(z - this.zoom) < 0.001) return;
    const sx = this.scroller.scrollLeft + ax;
    const sy = this.scroller.scrollTop + ay;
    const oldW = this.inner.offsetWidth;
    const pageIdx = this._pageAt(sy) - 1;
    const yInPage = (sy - this.tops[pageIdx]) / (this.scale * this.sizes[pageIdx].h);
    const xRatio = oldW ? sx / oldW : 0.5;
    this.zoom = z;
    this._layout();
    const newY = this.tops[pageIdx] + yInPage * this.scale * this.sizes[pageIdx].h;
    this.scroller.scrollTop = newY - ay;
    this.scroller.scrollLeft = xRatio * this.inner.offsetWidth - ax;
    this.onZoomChange(this.zoom);
    this._rerenderAll();
  }

  zoomIn() { this.setZoom(stepZoom(this.zoom, 1)); }
  zoomOut() { this.setZoom(stepZoom(this.zoom, -1)); }

  _handleResize() {
    clearTimeout(this._resizeT);
    this._resizeT = setTimeout(() => {
      if (!this.pdf) return;
      const page = this.currentPage;
      this._layout();
      this.goTo(page);
      this._rerenderAll();
    }, 150);
  }

  _setupGestures() {
    const el = this.scroller;
    let pinch = null;
    let tap = null;
    let lastTap = 0;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

    el.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        const r = el.getBoundingClientRect();
        const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left;
        const my = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
        pinch = { d0: dist(e.touches), mx, my, f: 1 };
        this.inner.style.transformOrigin = `${el.scrollLeft + mx}px ${el.scrollTop + my}px`;
        tap = null;
      } else if (e.touches.length === 1) {
        tap = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
      }
    }, { passive: true });

    el.addEventListener('touchmove', (e) => {
      if (pinch && e.touches.length === 2) {
        e.preventDefault();
        const f = clamp(dist(e.touches) / pinch.d0, MIN_ZOOM / this.zoom, MAX_ZOOM / this.zoom);
        pinch.f = f;
        this.inner.style.transform = `scale(${f})`;
      } else if (tap) {
        const t = e.touches[0];
        if (Math.hypot(t.clientX - tap.x, t.clientY - tap.y) > 10) tap = null;
      }
    }, { passive: false });

    const end = (e) => {
      if (pinch && e.touches.length < 2) {
        const p = pinch;
        pinch = null;
        this.inner.style.transform = '';
        this.setZoom(this.zoom * p.f, p.mx, p.my);
        return;
      }
      if (tap && e.touches.length === 0 && Date.now() - tap.t < 300) {
        const now = Date.now();
        const r = el.getBoundingClientRect();
        const x = tap.x - r.left, y = tap.y - r.top;
        if (now - lastTap < 300) {
          // double tap: toggle between fit-width and 2x
          clearTimeout(this._tapT);
          lastTap = 0;
          this.setZoom(this.zoom > 1.2 ? 1 : 2, x, y);
        } else {
          lastTap = now;
          this._tapT = setTimeout(() => this.onTap(x / r.width), 300);
        }
      }
      tap = null;
    };
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);

    // Ctrl + mouse wheel zoom (for testing on a computer)
    el.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      this.setZoom(this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
  }

  // ---------- search ----------
  // Page text in reading order + a map from each character to the text item (= text-layer span) it came from.
  async pageText(num) {
    if (this.textCache.has(num)) return this.textCache.get(num);
    const page = await this.pdf.getPage(num);
    const tc = await page.getTextContent();
    const composed = composeText(tc.items);
    this.textCache.set(num, composed);
    return composed;
  }

  async search(q, onResults, signal) {
    for (let p = 1; p <= this.numPages; p++) {
      if (signal.aborted) return;
      const { text } = await this.pageText(p);
      const found = findAll(text, q).map((m) => ({ page: p, snip: snippet(text, m.start, m.end) }));
      if (found.length) onResults(found);
      if (p % 10 === 0) await new Promise((r) => setTimeout(r));
    }
  }

  setHighlight(q) {
    this.highlightQuery = q;
    for (const p of this.rendered.keys()) this._highlightIn(p);
  }

  async _highlightIn(num) {
    const divs = this.rendered.get(num)?.textLayer?.textDivs;
    if (!divs) return;
    divs.forEach((d) => d.classList.remove('hl'));
    const q = this.highlightQuery;
    if (!q) return;
    const { text, charItem } = await this.pageText(num);
    if (q !== this.highlightQuery) return;
    for (const m of findAll(text, q)) {
      for (let i = m.start; i < m.end; i++) {
        const idx = charItem[i];
        if (idx >= 0 && divs[idx]) divs[idx].classList.add('hl');
      }
    }
  }

  async showResult(page) {
    this.goTo(page);
    // after rendering, scroll the first highlighted word into view
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const hl = this.pageDivs[page - 1].querySelector('.textLayer .hl');
      if (hl) {
        const r = hl.getBoundingClientRect();
        const sr = this.scroller.getBoundingClientRect();
        this.scroller.scrollTop += r.top - sr.top - sr.height / 3;
        return;
      }
      if (this.rendered.get(page)?.textLayer && i > 5) return;
    }
  }

  // ---------- outline ----------
  async getToc() {
    const outline = await this.pdf.getOutline();
    if (!outline) return [];
    const conv = (items) => items.map((it) => ({ label: it.title, target: it.dest, sub: conv(it.items || []) }));
    return conv(outline);
  }

  async goToTocItem(dest) {
    try {
      const d = typeof dest === 'string' ? await this.pdf.getDestination(dest) : dest;
      if (!d) return;
      const ref = d[0];
      const idx = typeof ref === 'object' ? await this.pdf.getPageIndex(ref) : ref;
      this.goTo(idx + 1);
    } catch (e) { console.warn(e); }
  }

  async destroy() {
    this.scroller.removeEventListener('scroll', this._onScroll);
    window.removeEventListener('resize', this._onResize);
    for (const p of [...this.rendered.keys()]) this._unrender(p);
    try { await this.pdf?.destroy(); } catch {}
    this.scroller.replaceChildren();
  }
}

const RTL_CHARS = /[֐-ࣿיִ-﷿ﹰ-﻿]/g;
const LTR_CHARS = /[A-Za-zÀ-ɏЀ-ӿ]/g;
const MARKS_ONLY = /^[\sؐ-ًؚ-ٰٟۖ-ۭﹰ-ﹿـ]+$/;

// Many PDFs store Arabic glyphs in visual (left-to-right) order. Group text items into lines,
// and lay out right-to-left lines from right to left so the text reads (and searches) correctly.
export function composeText(items) {
  const lines = [];
  let line = null;
  items.forEach((it, idx) => {
    if (it.str === undefined) return;
    const x = it.transform[4], y = it.transform[5];
    const h = it.height || Math.hypot(it.transform[2], it.transform[3]) || 10;
    if (!line || Math.abs(y - line.y) > h * 0.6) {
      line = { y, items: [] };
      lines.push(line);
    }
    line.items.push({ idx, str: it.str, x, w: it.width || 0, h, eol: it.hasEOL });
  });

  let text = '';
  const charItem = [];
  for (const ln of lines) {
    const joined = ln.items.map((i) => i.str).join('');
    const rtl = (joined.match(RTL_CHARS) || []).length > (joined.match(LTR_CHARS) || []).length;
    const sorted = [...ln.items].sort((a, b) => (rtl ? b.x - a.x : a.x - b.x));
    let prev = null;
    let frontier = null; // furthest edge reached so far in reading direction
    for (const it of sorted) {
      if (!it.str) continue;
      // zero-width whitespace items are layout noise that would split words; real gaps are detected below
      if (!it.str.trim() && it.w < it.h * 0.1) continue;
      const isMark = MARKS_ONLY.test(it.str); // floating diacritics never start a new word
      if (prev && !isMark) {
        const gap = rtl ? frontier - (it.x + it.w) : it.x - frontier;
        if (gap > it.h * 0.2 && !/\s$/.test(prev.str) && !/^\s/.test(it.str)) { text += ' '; charItem.push(-1); }
      }
      for (let k = 0; k < it.str.length; k++) charItem.push(it.idx);
      text += it.str;
      if (!isMark) {
        frontier = frontier === null ? (rtl ? it.x : it.x + it.w) : rtl ? Math.min(frontier, it.x) : Math.max(frontier, it.x + it.w);
      }
      prev = it;
    }
    text += '\n';
    charItem.push(-1);
  }
  return { text, charItem };
}

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
const STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
function stepZoom(z, dir) {
  if (dir > 0) return STEPS.find((s) => s > z + 0.01) ?? MAX_ZOOM;
  return [...STEPS].reverse().find((s) => s < z - 0.01) ?? MIN_ZOOM;
}

// Renders page 1 to a small JPEG data URL for the library cover.
export async function pdfThumbnail(data) {
  const pdf = await pdfjsLib.getDocument({ data, isEvalSupported: false, cMapUrl: './pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: './pdfjs/standard_fonts/' }).promise;
  try {
    const page = await pdf.getPage(1);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 200 / vp1.width });
    const c = document.createElement('canvas');
    c.width = vp.width; c.height = vp.height;
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    return c.toDataURL('image/jpeg', 0.7);
  } finally {
    pdf.destroy();
  }
}
