// Normalizes text so search ignores case, Arabic diacritics (tashkeel), tatweel,
// letter variants (أ إ آ ٱ → ا, ى → ي, ة → ه, ؤ → و, ئ → ي) and PDF presentation forms.
// normalizeWithMap also returns, for every normalized char, the index of the source char,
// so a match found in normalized text can be mapped back to the original string.

const DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭـ​-‏‪-‮­]/;
const LETTER_MAP = {
  'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا',
  'ى': 'ي', 'ئ': 'ي', 'ؤ': 'و', 'ة': 'ه',
  'ھ': 'ه', 'ہ': 'ه', 'ە': 'ه', 'ی': 'ي', 'ې': 'ي', 'ک': 'ك',
};

function normChar(ch) {
  let s = ch.normalize('NFKC');
  let out = '';
  for (const c of s) {
    if (DIACRITICS.test(c)) continue;
    if (/\s/.test(c)) { out += ' '; continue; }
    out += (LETTER_MAP[c] || c).toLowerCase();
  }
  return out;
}

export function normalize(str) {
  return normalizeWithMap(str).text;
}

export function normalizeWithMap(str) {
  let text = '';
  const map = [];
  let prevSpace = false;
  for (let i = 0; i < str.length; i++) {
    let ch = str[i];
    // keep surrogate pairs together
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) ch = str.slice(i, i + 2);
    const n = normChar(ch);
    for (const c of n) {
      if (c === ' ') {
        if (prevSpace) continue;
        prevSpace = true;
      } else prevSpace = false;
      text += c;
      map.push(i);
    }
    if (ch.length === 2) i++;
  }
  return { text, map };
}

// Find every occurrence of normalized query `q` in `str`; returns [{start, end}] in ORIGINAL indices.
export function findAll(str, q) {
  if (!q) return [];
  const { text, map } = normalizeWithMap(str);
  const out = [];
  let from = 0;
  for (;;) {
    const idx = text.indexOf(q, from);
    if (idx === -1) break;
    const start = map[idx];
    const lastSrc = map[idx + q.length - 1];
    // end = one past the last source char, plus any diacritics attached to it
    let end = lastSrc + 1;
    while (end < str.length && DIACRITICS.test(str[end])) end++;
    out.push({ start, end });
    from = idx + Math.max(1, q.length);
  }
  return out;
}

export function snippet(str, start, end, radius = 40) {
  const a = Math.max(0, start - radius);
  const b = Math.min(str.length, end + radius);
  return {
    before: (a > 0 ? '…' : '') + str.slice(a, start).replace(/\s+/g, ' '),
    match: str.slice(start, end),
    after: str.slice(end, b).replace(/\s+/g, ' ') + (b < str.length ? '…' : ''),
  };
}
