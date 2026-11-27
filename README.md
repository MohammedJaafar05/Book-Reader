# Book Reader

A simple PDF and EPUB reader for Android, with an English and Arabic interface.

## Features

- Opens **PDF** and **EPUB** books
- **Light and dark mode**, including dark PDF pages
- **Word search** that works for English and Arabic and ignores Arabic diacritics (tashkeel) and letter variants (أ/إ/آ/ا, ى/ي, ة/ه)
- **Zoom**: pinch, double-tap, or buttons (for EPUB, zoom changes the text size)
- **Remembers your page** and zoom level for every book
- **English / Arabic interface** with right-to-left layout
- **Shelves**: group books (a book can be on several shelves), sort them, or long-press and drag to arrange them
- **Open with / Share**: open PDFs and EPUBs straight from your file manager, WhatsApp, Telegram, etc.
- Table of contents and go-to-page

## Install

Download `BookReader.apk` from the [Releases](../../releases) page, open it on your phone and allow installing from that source.

## Build it yourself

Requirements: Node.js 18+, JDK 21 and the Android SDK (platform 35, build-tools 35).

```bash
npm install
npm run dev      # try it in the browser at http://localhost:5173
npm run apk      # build android/app/build/outputs/apk/debug/app-debug.apk
```

For `npm run apk`, create `android/local.properties` with the path to your Android SDK, for example:

```
sdk.dir=C:/Users/<you>/AppData/Local/Android/Sdk
```

## Tech

Plain JavaScript built with [Vite](https://vitejs.dev), packaged as an Android app with [Capacitor](https://capacitorjs.com).
PDF rendering by [pdf.js](https://mozilla.github.io/pdf.js/), EPUB rendering by [epub.js](https://github.com/futurepress/epub.js).
The "Open with" support is a small native plugin in `android/app/src/main/java/com/bookreader/app/OpenWithPlugin.java`.
