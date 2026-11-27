// Tiny IndexedDB wrapper: "books" holds metadata + reading progress, "files" holds the book bytes,
// "shelves" holds the user's shelves ({id, name, order}). A book lists its shelves in book.shelves.
const DB_NAME = 'bookreader';
let dbp;

function open() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = (e) => {
        const db = req.result;
        if (e.oldVersion < 1) {
          db.createObjectStore('books', { keyPath: 'id' });
          db.createObjectStore('files');
        }
        if (e.oldVersion < 2) db.createObjectStore('shelves', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    const r = fn(s);
    if (r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const db = {
  allBooks: () => tx('books', 'readonly', (s) => s.getAll()),
  getBook: (id) => tx('books', 'readonly', (s) => s.get(id)),
  putBook: (b) => tx('books', 'readwrite', (s) => s.put(b)),
  async updateBook(id, patch) {
    const b = await this.getBook(id);
    if (!b) return;
    Object.assign(b, patch);
    await this.putBook(b);
    return b;
  },
  putBooks: (list) => tx('books', 'readwrite', (s) => { list.forEach((b) => s.put(b)); }),
  allShelves: () => tx('shelves', 'readonly', (s) => s.getAll()),
  putShelf: (sh) => tx('shelves', 'readwrite', (s) => s.put(sh)),
  putShelves: (list) => tx('shelves', 'readwrite', (s) => { list.forEach((x) => s.put(x)); }),
  async deleteShelf(id) {
    await tx('shelves', 'readwrite', (s) => s.delete(id));
    const books = (await this.allBooks()).filter((b) => b.shelves?.includes(id));
    books.forEach((b) => { b.shelves = b.shelves.filter((x) => x !== id); });
    if (books.length) await this.putBooks(books);
  },
  getFile: (id) => tx('files', 'readonly', (s) => s.get(id)),
  putFile: (id, blob) => tx('files', 'readwrite', (s) => s.put(blob, id)),
  async deleteBook(id) {
    await tx('books', 'readwrite', (s) => s.delete(id));
    await tx('files', 'readwrite', (s) => s.delete(id));
  },
};

// Ask the browser not to evict our stored books when space runs low.
try { navigator.storage?.persist?.(); } catch {}
