// Interface strings in English and Arabic.
const STR = {
  en: {
    appTitle: 'Book Reader',
    library: 'Library',
    openFile: 'Open book',
    emptyTitle: 'No books yet',
    emptyHint: 'Tap “Open book” to add a PDF or EPUB from your phone.',
    search: 'Search',
    searchPlaceholder: 'Search in book…',
    searching: 'Searching…',
    noResults: 'No results',
    results: (n) => `${n} result${n === 1 ? '' : 's'}`,
    page: 'Page',
    goToPage: 'Go to page',
    goToPercent: 'Go to position (%)',
    contents: 'Contents',
    noContents: 'This book has no table of contents',
    delete: 'Remove',
    confirmDelete: (n) => `Remove “${n}” from the library?`,
    loading: 'Loading…',
    openFailed: 'Could not open this file.',
    unsupported: 'Only PDF and EPUB files are supported.',
    neverOpened: 'New',
    theme: 'Theme',
    language: 'Language',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    back: 'Back',
    close: 'Close',
    prev: 'Previous',
    next: 'Next',
    ok: 'OK',
    cancel: 'Cancel',
    preparing: 'Preparing pages…',
    all: 'All',
    newShelf: 'New shelf',
    shelfName: 'Shelf name',
    shelves: 'Shelves',
    rename: 'Rename',
    options: 'Options',
    deleteShelf: 'Delete shelf',
    confirmDeleteShelf: (n) => `Delete the shelf “${n}”? The books stay in your library.`,
    moveShelfBack: 'Move shelf earlier',
    moveShelfForward: 'Move shelf later',
    sortBy: 'Sort by',
    sort_recent: 'Recently read',
    sort_title: 'Title',
    sort_added: 'Date added',
    sort_custom: 'My order',
    dragHint: 'Tip: press and hold a book, then drag it to change its place.',
    emptyShelf: 'This shelf is empty',
    emptyShelfHint: 'Open a book while this shelf is selected, or use a book’s ⋮ menu to add it here.',
  },
  ar: {
    appTitle: 'قارئ الكتب',
    library: 'المكتبة',
    openFile: 'فتح كتاب',
    emptyTitle: 'لا توجد كتب بعد',
    emptyHint: 'اضغط «فتح كتاب» لإضافة ملف PDF أو EPUB من هاتفك.',
    search: 'بحث',
    searchPlaceholder: 'ابحث في الكتاب…',
    searching: 'جارٍ البحث…',
    noResults: 'لا توجد نتائج',
    results: (n) => `${n} نتيجة`,
    page: 'صفحة',
    goToPage: 'انتقل إلى صفحة',
    goToPercent: 'انتقل إلى موضع (٪)',
    contents: 'الفهرس',
    noContents: 'لا يحتوي هذا الكتاب على فهرس',
    delete: 'حذف',
    confirmDelete: (n) => `حذف «${n}» من المكتبة؟`,
    loading: 'جارٍ التحميل…',
    openFailed: 'تعذّر فتح هذا الملف.',
    unsupported: 'يدعم التطبيق ملفات PDF و EPUB فقط.',
    neverOpened: 'جديد',
    theme: 'المظهر',
    language: 'اللغة',
    zoomIn: 'تكبير',
    zoomOut: 'تصغير',
    back: 'رجوع',
    close: 'إغلاق',
    prev: 'السابق',
    next: 'التالي',
    ok: 'موافق',
    cancel: 'إلغاء',
    preparing: 'جارٍ تجهيز الصفحات…',
    all: 'الكل',
    newShelf: 'رف جديد',
    shelfName: 'اسم الرف',
    shelves: 'الرفوف',
    rename: 'إعادة تسمية',
    options: 'خيارات',
    deleteShelf: 'حذف الرف',
    confirmDeleteShelf: (n) => `حذف الرف «${n}»؟ ستبقى الكتب في مكتبتك.`,
    moveShelfBack: 'نقل الرف للأمام',
    moveShelfForward: 'نقل الرف للخلف',
    sortBy: 'ترتيب حسب',
    sort_recent: 'آخر قراءة',
    sort_title: 'العنوان',
    sort_added: 'تاريخ الإضافة',
    sort_custom: 'ترتيبي',
    dragHint: 'تلميح: اضغط مطولاً على كتاب ثم اسحبه لتغيير مكانه.',
    emptyShelf: 'هذا الرف فارغ',
    emptyShelfHint: 'افتح كتاباً أثناء اختيار هذا الرف، أو استخدم قائمة ⋮ في الكتاب لإضافته هنا.',
  },
};

let lang = 'en';
try { lang = localStorage.getItem('lang') || ((navigator.language || '').startsWith('ar') ? 'ar' : 'en'); } catch {}

export function getLang() { return lang; }

export function t(key, ...args) {
  const v = (STR[lang] && STR[lang][key]) ?? STR.en[key] ?? key;
  return typeof v === 'function' ? v(...args) : v;
}

export function setLang(l) {
  lang = l;
  try { localStorage.setItem('lang', l); } catch {}
  applyLang();
}

export function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
    el.setAttribute('aria-label', el.title);
  });
}
