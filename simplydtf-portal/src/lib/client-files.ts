"use client";
/**
 * Browser-side artwork checks. These give instant feedback; the server
 * re-checks every file after upload (see lib/artwork.ts) — the browser is
 * never trusted on its own.
 */
import { MAX_FILE_BYTES, MIN_FILE_BYTES } from "./catalog";

export type LocalCheck =
  | { ok: true; kind: "png" | "pdf"; thumb: string | null; widthPx?: number; heightPx?: number; widthIn?: number; heightIn?: number }
  | { ok: false; reason: string };

export function humanSize(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

async function head(file: Blob, n: number) {
  return new Uint8Array(await file.slice(0, n).arrayBuffer());
}
async function tail(file: Blob, n: number) {
  return new Uint8Array(await file.slice(Math.max(0, file.size - n)).arrayBuffer());
}

export async function checkFileLocally(file: File): Promise<LocalCheck> {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext !== "png" && ext !== "pdf")
    return { ok: false, reason: "Only PNG and PDF files are accepted. Export your art as PNG (transparent) or PDF." };
  if (file.size < MIN_FILE_BYTES) return { ok: false, reason: "This file is empty." };
  if (file.size > MAX_FILE_BYTES)
    return { ok: false, reason: `This file is ${humanSize(file.size)} — the limit is 50 MB. Try exporting at 300 DPI.` };

  const h = await head(file, 1024);
  if (ext === "png") {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (!sig.every((b, i) => h[i] === b))
      return { ok: false, reason: "This file is named .png but isn't really a PNG (it may be a renamed JPG). Re-export it as PNG." };
    const t = await tail(file, 12);
    const iend = String.fromCharCode(t[4], t[5], t[6], t[7]);
    if (iend !== "IEND") return { ok: false, reason: "This PNG is incomplete or damaged. Re-export and try again." };
    try {
      const bmp = await createImageBitmap(file);
      const out = { widthPx: bmp.width, heightPx: bmp.height };
      bmp.close();
      return { ok: true, kind: "png", thumb: URL.createObjectURL(file), ...out };
    } catch {
      return { ok: false, reason: "This PNG can't be opened — it's damaged. Re-export and try again." };
    }
  }

  const headStr = String.fromCharCode(...h);
  if (!headStr.includes("%PDF-"))
    return { ok: false, reason: "This file is named .pdf but isn't really a PDF. Re-export it from your design app." };
  const tailStr = String.fromCharCode(...(await tail(file, 2048)));
  if (!tailStr.includes("%%EOF")) return { ok: false, reason: "This PDF is incomplete or damaged. Re-export and try again." };
  try {
    const r = await renderPdfThumb(await file.arrayBuffer());
    return { ok: true, kind: "pdf", thumb: r.thumb, widthIn: r.widthIn, heightIn: r.heightIn };
  } catch (e) {
    const msg = (e as Error)?.name === "PasswordException" ? "This PDF is password-protected. Export an unlocked copy." : "This PDF can't be opened — it's damaged.";
    return { ok: false, reason: msg };
  }
}

type PdfJs = typeof import("pdfjs-dist");
let pdfjsPromise: Promise<PdfJs> | null = null;
let workerSrc = "/pdf.worker.min.mjs";
/** Override where the pdf.js worker is served from (the demo build uses a relative path). */
export function setPdfWorkerSrc(src: string) {
  workerSrc = src;
}
export function loadPdfJs() {
  pdfjsPromise ??= import("pdfjs-dist").then((m) => {
    m.GlobalWorkerOptions.workerSrc = workerSrc;
    return m;
  });
  return pdfjsPromise;
}

/** Render page 1 to a small PNG data URL. Throws if the PDF can't be parsed. */
export async function renderPdfThumb(data: ArrayBuffer | string, maxPx = 400) {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument(typeof data === "string" ? { url: data } : { data: new Uint8Array(data) });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(maxPx / base.width, maxPx / base.height, 2);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(vp.width);
    canvas.height = Math.ceil(vp.height);
    await page.render({ canvas, viewport: vp, background: "rgba(0,0,0,0)" }).promise;
    return { thumb: canvas.toDataURL("image/png"), widthIn: base.width / 72, heightIn: base.height / 72 };
  } finally {
    void task.destroy();
  }
}

/** Upload straight to Supabase Storage with progress (supabase-js has no progress events). */
export function uploadWithProgress(opts: {
  supabaseUrl: string;
  anonKey: string;
  accessToken: string;
  path: string;
  file: File;
  onProgress: (pct: number) => void;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${opts.supabaseUrl}/storage/v1/object/artwork/${opts.path}`);
    xhr.setRequestHeader("Authorization", `Bearer ${opts.accessToken}`);
    xhr.setRequestHeader("apikey", opts.anonKey);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("Content-Type", opts.file.type || (opts.path.endsWith(".png") ? "image/png" : "application/pdf"));
    xhr.upload.onprogress = (e) => e.lengthComputable && opts.onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(xhr.status === 413 ? "File too large for storage" : `Upload failed (${xhr.status})`));
    xhr.onerror = () => reject(new Error("Network error — check your connection and retry."));
    xhr.ontimeout = () => reject(new Error("Upload timed out — check your connection and retry."));
    xhr.timeout = 10 * 60 * 1000;
    xhr.send(opts.file);
  });
}
