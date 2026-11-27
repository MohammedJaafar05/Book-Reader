// Copies pdf.js character maps + standard fonts (needed for Arabic/CJK PDFs) into public/
import { cpSync, mkdirSync } from 'node:fs';
const src = 'node_modules/pdfjs-dist';
mkdirSync('public/pdfjs', { recursive: true });
cpSync(`${src}/cmaps`, 'public/pdfjs/cmaps', { recursive: true });
cpSync(`${src}/standard_fonts`, 'public/pdfjs/standard_fonts', { recursive: true });
console.log('pdf.js assets copied');
