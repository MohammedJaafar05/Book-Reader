import ePub from 'epubjs';
import { findAll, snippet } from './textnorm.js';

const MIN_FONT = 60;
const MAX_FONT = 300;

const THEMES = {
  light: {
    body: { background: '#ffffff !important', color: '#1a1a1a !important' },
    'p, div, span, li, h1, h2, h3, h4, h5, h6, td, blockquote': { color: '#1a1a1a !important' },
    a: { color: '#1a5fb4 !important' },
    '::selection': { background: 'rgba(60,130,240,0.35)' },
  },
  dark: {
    body: { background: '#15171a !important', color: '#e4e4e4 !important' },
    'p, div, span, li, h1, h2, h3, h4, h5, h6, td, blockquote, em, strong, b, i': { color: '#e4e4e4 !important', background: 'transparent !important' },
    a: { color: '#8ab4f8 !important' },
    img: { filter: 'brightness(0.85)' },
    '::selection': { background: 'rgba(138,180,248,0.35)' },
  },
};

export class EpubView {
  constructor(el, { onLocation, onZoomChange, onTap, onLocationsReady } = {}) {
    this.el = el;
    this.onLocation = onLocation || (() => {});
    this.onZoomChange = onZoomChange || (() => {});
    this.onTap = onTap || (() => {});
    this.onLocationsReady = onLocationsReady || (() => {});
    this.fontSize = 100;
    this.highlightCfi = null;
  }

  async open(data, { cfi, fontSize = 100, theme = 'light', locations } = {}) {
    this.book = ePub(data);
    await this.book.ready;
    this.rtl = this.book.package?.metadata?.direction === 'rtl';
    this.rendition = this.book.renderTo(this.el, {
      width: '100%',
      height: '100%',
      flow: 'paginated',
      spread: 'none',
      allowScriptedContent: false,
    });
    for (const [name, rules] of Object.entries(THEMES)) this.rendition.themes.register(name, rules);
    this.setTheme(theme);
    this.fontSize = fontSize;
    this.rendition.themes.fontSize(fontSize + '%');
    this.onZoomChange(fontSize / 100);

    this.rendition.on('relocated', (loc) => {
      this.location = loc;
      let percent = null;
      if (this.book.locations.length()) percent = this.book.locations.percentageFromCfi(loc.start.cfi);
      this.onLocation({
        cfi: loc.start.cfi,
        percent,
        chapterPage: loc.start.displayed?.page,
        chapterTotal: loc.start.displayed?.total,
      });
    });
    this._setupGestures();

    if (locations) {
      try { this.book.locations.load(locations); } catch {}
    }
    await this.rendition.display(cfi || undefined);

    if (!this.book.locations.length()) {
      // Generating locations (for % progress) can take a few seconds on big books — do it in the background.
      setTimeout(async () => {
        try {
          await this.book.locations.generate(1200);
          if (!this.book) return;
          this.onLocationsReady(this.book.locations.save());
          if (this.location) this.rendition.emit('relocated', this.location);
        } catch (e) { console.warn('locations', e); }
      }, 500);
    }
  }

  setTheme(theme) {
    this.rendition?.themes.select(theme === 'dark' ? 'dark' : 'light');
  }

  setFontSize(pct) {
    this.fontSize = Math.min(MAX_FONT, Math.max(MIN_FONT, Math.round(pct)));
    this.rendition.themes.fontSize(this.fontSize + '%');
    this.onZoomChange(this.fontSize / 100);
  }
  zoomIn() { this.setFontSize(this.fontSize + 10); }
  zoomOut() { this.setFontSize(this.fontSize - 10); }

  next() { return this.rendition.next(); }
  prev() { return this.rendition.prev(); }

  _setupGestures() {
    let start = null;
    // epub.js forwards touch events from inside the book's iframe.
    this.rendition.on('touchstart', (e) => {
      const t = e.changedTouches[0];
      start = { x: t.screenX, y: t.screenY, time: Date.now() };
    });
    this.rendition.on('touchend', (e) => {
      if (!start) return;
      const t = e.changedTouches[0];
      const dx = t.screenX - start.x;
      const dy = t.screenY - start.y;
      const dt = Date.now() - start.time;
      start = null;
      // don't flip pages while the user is selecting text
      const sel = e.view?.getSelection?.();
      if (sel && !sel.isCollapsed) return;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < 800) {
        const forward = dx < 0 !== this.rtl;
        forward ? this.next() : this.prev();
      } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && dt < 350) {
        const w = window.screen?.width || window.innerWidth;
        const rel = t.screenX / w;
        if (rel < 0.25) this.rtl ? this.next() : this.prev();
        else if (rel > 0.75) this.rtl ? this.prev() : this.next();
        else this.onTap(rel);
      }
    });
    // Mouse/keyboard support for computer testing
    this.rendition.on('click', (e) => {
      if (e.pointerType === 'touch' || e.sourceCapabilities?.firesTouchEvents) return;
      const rel = e.screenX / (window.screen?.width || window.innerWidth);
      if (rel > 0.4 && rel < 0.6) this.onTap(rel);
    });
    this._keys = (e) => {
      if (e.key === 'ArrowRight') this.rtl ? this.prev() : this.next();
      if (e.key === 'ArrowLeft') this.rtl ? this.next() : this.prev();
    };
    this.rendition.on('keyup', this._keys);
    document.addEventListener('keyup', this._keys);
  }

  goToPercent(p) {
    if (!this.book.locations.length()) return false;
    const cfi = this.book.locations.cfiFromPercentage(Math.min(1, Math.max(0, p / 100)));
    this.rendition.display(cfi);
    return true;
  }

  // ---------- search ----------
  async search(q, onResults, signal) {
    const items = this.book.spine.spineItems;
    for (const item of items) {
      if (signal.aborted) return;
      try {
        await item.load(this.book.load.bind(this.book));
        const doc = item.document;
        const body = doc?.body || doc?.documentElement;
        if (!body) continue;
        const found = [];
        const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const text = node.nodeValue;
          if (!text || !text.trim()) continue;
          for (const m of findAll(text, q)) {
            try {
              const range = doc.createRange();
              range.setStart(node, m.start);
              range.setEnd(node, m.end);
              const cfi = item.cfiFromRange(range);
              const ctx = (node.parentNode?.textContent || text);
              const off = ctx.indexOf(text);
              found.push({ cfi, snip: off >= 0 ? snippet(ctx, off + m.start, off + m.end) : snippet(text, m.start, m.end), chapter: this._chapterLabel(item.href) });
            } catch {}
          }
        }
        if (found.length) onResults(found);
      } catch (e) {
        console.warn('search section failed', e);
      } finally {
        try { item.unload(); } catch {}
      }
      await new Promise((r) => setTimeout(r));
    }
  }

  _chapterLabel(href) {
    const toc = this.book.navigation?.toc || [];
    const base = (h) => (h || '').split('#')[0].split('/').pop();
    const find = (list) => {
      for (const it of list) {
        if (base(it.href) === base(href)) return it.label.trim();
        const s = find(it.subitems || []);
        if (s) return s;
      }
      return '';
    };
    return find(toc);
  }

  async showResult(cfi) {
    this.setHighlight(cfi);
    await this.rendition.display(cfi);
  }

  setHighlight(cfi) {
    if (this.highlightCfi) {
      try { this.rendition.annotations.remove(this.highlightCfi, 'highlight'); } catch {}
    }
    this.highlightCfi = cfi;
    if (cfi) this.rendition.annotations.highlight(cfi, {}, null, 'search-hl', { fill: '#ffd400', 'fill-opacity': '0.45', 'mix-blend-mode': 'multiply' });
  }

  // ---------- table of contents ----------
  async getToc() {
    const nav = await this.book.loaded.navigation;
    const conv = (items) => (items || []).map((it) => ({ label: it.label.trim(), target: it.href, sub: conv(it.subitems) }));
    return conv(nav.toc);
  }
  goToTocItem(href) { return this.rendition.display(href); }

  destroy() {
    document.removeEventListener('keyup', this._keys);
    try { this.rendition?.destroy(); } catch {}
    try { this.book?.destroy(); } catch {}
    this.book = null;
    this.el.replaceChildren();
  }
}

// Extracts the cover image as a data URL for the library.
export async function epubInfo(data) {
  const book = ePub(data);
  try {
    await book.ready;
    const title = book.package?.metadata?.title || '';
    let cover = null;
    const coverPath = await book.loaded.cover;
    if (coverPath) {
      const blob = await book.archive.getBlob(coverPath);
      cover = await shrinkImage(blob);
    }
    return { title, cover };
  } finally {
    book.destroy();
  }
}

async function shrinkImage(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const w = 200, h = Math.round((img.height / img.width) * 200);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.75);
  } finally {
    URL.revokeObjectURL(url);
  }
}
