# Redline

Offline-first PDF editor, markup, signature, and image studio desktop app for Windows built with Tauri v2, Rust, and React.

## Highlights

- **PDF editor and markup**: View, annotate, sign, reorder, and export PDFs locally using `pdfjs-dist` and `pdf-lib`.
- **Image studio**: Resize, crop, edit, and process images offline.
- **Built-in utilities**: Digital signatures, EXIF inspection, and QR code tools.
- **Privacy-first**: Everything runs locally on your machine with no cloud uploads.

## Tech Stack

- **Backend**: Rust, Tauri v2
- **Frontend**: React, TypeScript, Tailwind CSS, Vite, `pdf-lib`, `pdfjs-dist`, Zustand

## Build from Source

```powershell
pnpm install
.\node_modules\.bin\vite.cmd build
cd src-tauri
cargo build --release --features tauri/custom-protocol
```

The release binary is installed to `E:\Projects\built-apps\Redline.exe`.
