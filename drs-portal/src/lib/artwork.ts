/**
 * Server-side artwork inspection. Runs on every upload BEFORE the file is
 * accepted, and uses the same pdf-lib embed path the bot uses to build gang
 * sheets — so if a file passes here, the bot can use it.
 */
import { PDFDocument } from "pdf-lib";
import { MAX_FILE_BYTES, MAX_PIXELS, MIN_DPI_WARN, MIN_FILE_BYTES } from "./catalog";

export type ArtworkInfo = {
  kind: "png" | "pdf";
  mime: "image/png" | "application/pdf";
  widthPx: number | null;
  heightPx: number | null;
  dpi: number | null;
  widthIn: number;
  heightIn: number;
  pageCount: number | null;
  warnings: string[];
};
export type InspectResult = { ok: true; info: ArtworkInfo } | { ok: false; reason: string };

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const DEFAULT_DPI = 300;

export function sniffKind(bytes: Uint8Array): "png" | "pdf" | null {
  if (PNG_SIG.every((b, i) => bytes[i] === b)) return "png";
  // %PDF- may be preceded by junk in the first 1KB per spec
  const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  if (head.includes("%PDF-")) return "pdf";
  return null;
}

/** CRC32 used by PNG chunks. */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

type PngMeta = { width: number; height: number; bitDepth: number; colorType: number; interlace: number; dpi: number | null };

/** Walk every chunk, verify CRCs, require IHDR first and IEND last. Catches truncation. */
export function parsePng(bytes: Uint8Array): PngMeta {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 8;
  let meta: PngMeta | null = null;
  let sawIdat = false;
  let sawEnd = false;
  while (off + 12 <= bytes.length) {
    const len = dv.getUint32(off);
    const type = String.fromCharCode(...bytes.subarray(off + 4, off + 8));
    if (off + 12 + len > bytes.length) throw new Error("file is truncated (incomplete upload or damaged file)");
    const crcStored = dv.getUint32(off + 8 + len);
    if (crc32(bytes.subarray(off + 4, off + 8 + len)) !== crcStored) throw new Error(`damaged data in ${type} chunk`);
    if (!meta && type !== "IHDR") throw new Error("missing PNG header");
    if (type === "IHDR") {
      meta = {
        width: dv.getUint32(off + 8),
        height: dv.getUint32(off + 12),
        bitDepth: bytes[off + 16],
        colorType: bytes[off + 17],
        interlace: bytes[off + 20],
        dpi: null,
      };
    } else if (type === "pHYs" && meta && len >= 9 && bytes[off + 16] === 1) {
      const ppmX = dv.getUint32(off + 8);
      if (ppmX > 0) meta.dpi = Math.round(ppmX * 0.0254);
    } else if (type === "IDAT") sawIdat = true;
    else if (type === "IEND") {
      sawEnd = true;
      break;
    }
    off += 12 + len;
  }
  if (!meta) throw new Error("missing PNG header");
  if (!sawIdat) throw new Error("PNG contains no image data");
  if (!sawEnd) throw new Error("file is truncated (incomplete upload or damaged file)");
  return meta;
}

export async function inspectArtwork(bytes: Uint8Array, fileName: string): Promise<InspectResult> {
  if (bytes.length < MIN_FILE_BYTES) return { ok: false, reason: "File is empty or too small to be real artwork." };
  if (bytes.length > MAX_FILE_BYTES)
    return { ok: false, reason: `File is larger than ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB.` };

  const kind = sniffKind(bytes);
  if (!kind) {
    const ext = fileName.split(".").pop()?.toLowerCase();
    return {
      ok: false,
      reason:
        ext === "png" || ext === "pdf"
          ? `This file is named .${ext} but isn't actually a ${ext.toUpperCase()}. Re-export it from your design app.`
          : "Only PNG and PDF files are accepted.",
    };
  }
  try {
    return kind === "png" ? await inspectPng(bytes) : await inspectPdf(bytes);
  } catch (e) {
    return { ok: false, reason: `This ${kind.toUpperCase()} is damaged and can't be printed: ${(e as Error).message}.` };
  }
}

async function inspectPng(bytes: Uint8Array): Promise<InspectResult> {
  const m = parsePng(bytes);
  if (m.width === 0 || m.height === 0) return { ok: false, reason: "PNG has zero width or height." };
  if (m.width * m.height > MAX_PIXELS)
    return { ok: false, reason: `PNG is ${m.width}×${m.height}px — too large. Please keep it under ~150 megapixels.` };

  // Prove the bot can embed it (this fully decodes the pixel data).
  const doc = await PDFDocument.create();
  await doc.embedPng(bytes);

  const warnings: string[] = [];
  const dpi = m.dpi && m.dpi >= 30 && m.dpi <= 2400 ? m.dpi : null;
  const effDpi = dpi ?? DEFAULT_DPI;
  if (!dpi) warnings.push(`No DPI in file — sized at ${DEFAULT_DPI} DPI (${(m.width / DEFAULT_DPI).toFixed(2)}" wide).`);
  else if (dpi < MIN_DPI_WARN) warnings.push(`Low resolution (${dpi} DPI) — may print blurry.`);
  if (m.colorType !== 6 && m.colorType !== 4)
    warnings.push("No transparency channel — the background will print as a solid block.");
  if (m.bitDepth === 16) warnings.push("16-bit PNG — fine, but 8-bit files upload faster.");

  return {
    ok: true,
    info: {
      kind: "png",
      mime: "image/png",
      widthPx: m.width,
      heightPx: m.height,
      dpi,
      widthIn: round2(m.width / effDpi),
      heightIn: round2(m.height / effDpi),
      pageCount: null,
      warnings,
    },
  };
}

async function inspectPdf(bytes: Uint8Array): Promise<InspectResult> {
  const tail = Buffer.from(bytes.subarray(Math.max(0, bytes.length - 2048))).toString("latin1");
  if (!tail.includes("%%EOF")) return { ok: false, reason: "PDF is truncated (incomplete upload or damaged file)." };

  let src: PDFDocument;
  try {
    src = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    const msg = (e as Error).message || "";
    if (/encrypt/i.test(msg))
      return { ok: false, reason: "PDF is password-protected/encrypted. Export an unlocked copy." };
    throw e;
  }
  const pages = src.getPageCount();
  if (pages < 1) return { ok: false, reason: "PDF has no pages." };
  const page = src.getPage(0);
  const { width, height } = page.getSize();
  if (width < 9 || height < 9) return { ok: false, reason: "PDF page is smaller than 1/8 inch." };

  // Prove the bot can embed page 1.
  const doc = await PDFDocument.create();
  try {
    await (await doc.embedPage(page)).embed();
  } catch (e) {
    if (/missing Contents/i.test((e as Error).message)) return { ok: false, reason: "PDF page 1 is blank." };
    throw e;
  }

  const warnings: string[] = [];
  if (pages > 1) warnings.push(`PDF has ${pages} pages — only page 1 is used. Upload other pages as separate files.`);
  return {
    ok: true,
    info: {
      kind: "pdf",
      mime: "application/pdf",
      widthPx: null,
      heightPx: null,
      dpi: null,
      widthIn: round2(width / 72),
      heightIn: round2(height / 72),
      pageCount: pages,
      warnings,
    },
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
