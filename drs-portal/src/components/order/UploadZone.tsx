"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { checkFileLocally, humanSize, renderPdfThumb, uploadWithProgress } from "@/lib/client-files";
import { MAX_FILES_PER_ORDER } from "@/lib/catalog";
import type { FileRow } from "@/lib/types";
import type { UIFile } from "./types";

function fromRow(r: FileRow): UIFile {
  return {
    key: r.id,
    id: r.id,
    name: r.file_name,
    size: Number(r.size_bytes),
    kind: r.kind,
    phase: r.status === "valid" ? "valid" : r.status === "rejected" ? "rejected" : "error",
    progress: 100,
    error: r.status === "pending" ? "This upload was interrupted. Remove it and add the file again." : r.reject_reason ?? undefined,
    warnings: r.warnings ?? [],
    thumb: r.kind === "png" ? `/api/files/${r.id}/download` : null,
    widthPx: r.width_px,
    heightPx: r.height_px,
    widthIn: r.width_in == null ? null : Number(r.width_in),
    heightIn: r.height_in == null ? null : Number(r.height_in),
    dpi: r.dpi == null ? null : Number(r.dpi),
  };
}

/**
 * Upload pipeline per file:
 *  1. local check (type, size, magic bytes, decode) → instant, friendly errors
 *  2. reserve a slot (/api/files) → 3. upload direct to storage with progress
 *  4. server inspection (/api/files/:id/finalize) → valid or rejected
 * Every failure is shown on the file card with a Retry / Remove option, and
 * never blocks the rest of the batch.
 */
export function useUploads(opts: { orderId: string; initial: FileRow[]; supabaseUrl: string; anonKey: string }) {
  const [files, setFiles] = useState<UIFile[]>(() => opts.initial.map(fromRow));
  const patch = useCallback((key: string, p: Partial<UIFile>) => {
    setFiles((fs) => fs.map((f) => (f.key === key ? { ...f, ...p } : f)));
  }, []);

  // Render thumbnails for PDFs loaded from a previous session.
  useEffect(() => {
    files
      .filter((f) => f.kind === "pdf" && f.id && f.thumb === null && f.phase === "valid")
      .forEach((f) => {
        patch(f.key, { thumb: undefined });
        renderPdfThumb(`/api/files/${f.id}/download`)
          .then((r) => patch(f.key, { thumb: r.thumb }))
          .catch(() => patch(f.key, { thumb: undefined }));
      });
  }, [files, patch]);

  const run = useCallback(
    async (key: string, file: File) => {
      patch(key, { phase: "checking", error: undefined, progress: 0 });
      const local = await checkFileLocally(file);
      if (!local.ok) return patch(key, { phase: "rejected", error: local.reason });
      patch(key, {
        kind: local.kind,
        thumb: local.thumb,
        widthPx: local.widthPx,
        heightPx: local.heightPx,
        widthIn: local.widthIn,
        heightIn: local.heightIn,
        phase: "uploading",
      });

      let id: string | undefined;
      try {
        const init = await fetch("/api/files", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ order_id: opts.orderId, file_name: file.name, size: file.size, mime: file.type }),
        });
        const j = await init.json();
        if (!init.ok)
          return patch(key, {
            // auth/server hiccups are retryable; validation refusals are not
            phase: init.status === 401 || init.status >= 500 ? "error" : "rejected",
            error: j.error ?? "Upload refused",
          });
        id = j.id as string;
        patch(key, { id });

        const { data } = await createClient().auth.getSession();
        if (!data.session) throw new Error("Your session expired — sign in again (your draft is saved).");
        await uploadWithProgress({
          supabaseUrl: opts.supabaseUrl,
          anonKey: opts.anonKey,
          accessToken: data.session.access_token,
          path: j.path,
          file,
          onProgress: (p) => patch(key, { progress: p }),
        });

        patch(key, { phase: "inspecting", progress: 100 });
        const fin = await fetch(`/api/files/${id}/finalize`, { method: "POST" });
        const fj = await fin.json();
        if (!fin.ok) throw new Error(fj.error ?? "Couldn't check the file");
        const row = fj.file as FileRow;
        if (row.status === "rejected") return patch(key, { phase: "rejected", error: row.reject_reason ?? "File rejected", id: undefined });
        patch(key, {
          phase: "valid",
          warnings: row.warnings ?? [],
          widthPx: row.width_px,
          heightPx: row.height_px,
          widthIn: Number(row.width_in),
          heightIn: Number(row.height_in),
          dpi: row.dpi == null ? null : Number(row.dpi),
          file: undefined,
        });
      } catch (e) {
        // Free the reserved slot so a retry starts clean.
        if (id) await fetch(`/api/files/${id}`, { method: "DELETE" }).catch(() => {});
        patch(key, { phase: "error", id: undefined, error: (e as Error).message || "Upload failed" });
      }
    },
    [opts.orderId, opts.supabaseUrl, opts.anonKey, patch],
  );

  const add = useCallback(
    (list: FileList | File[]) => {
      const incoming = Array.from(list);
      setFiles((fs) => {
        const room = MAX_FILES_PER_ORDER - fs.filter((f) => f.phase !== "rejected").length;
        const accepted = incoming.slice(0, Math.max(0, room));
        const over = incoming.slice(accepted.length).map<UIFile>((file) => ({
          key: crypto.randomUUID(),
          name: file.name,
          size: file.size,
          phase: "rejected",
          progress: 0,
          warnings: [],
          error: `Max ${MAX_FILES_PER_ORDER} files per order.`,
        }));
        const fresh = accepted.map<UIFile>((file) => ({
          key: crypto.randomUUID(),
          name: file.name,
          size: file.size,
          phase: "checking",
          progress: 0,
          warnings: [],
          file,
        }));
        // kick off uploads (2 at a time keeps slow connections responsive)
        queueMicrotask(async () => {
          const queue = [...fresh];
          const worker = async () => {
            for (let f = queue.shift(); f; f = queue.shift()) await run(f.key, f.file!);
          };
          await Promise.all([worker(), worker()]);
        });
        return [...fs, ...fresh, ...over];
      });
    },
    [run],
  );

  const remove = useCallback(async (key: string) => {
    let target: UIFile | undefined;
    setFiles((fs) => {
      target = fs.find((f) => f.key === key);
      return fs.filter((f) => f.key !== key);
    });
    if (target?.id) await fetch(`/api/files/${target.id}`, { method: "DELETE" }).catch(() => {});
    if (target?.thumb?.startsWith("blob:")) URL.revokeObjectURL(target.thumb);
  }, []);

  const retry = useCallback(
    (key: string) => {
      const f = files.find((x) => x.key === key);
      if (f?.file) void run(key, f.file);
    },
    [files, run],
  );

  const busy = files.some((f) => ["checking", "uploading", "inspecting"].includes(f.phase));
  return { files, add, remove, retry, busy };
}

export function UploadZone({
  files,
  onAdd,
  onRemove,
  onRetry,
}: {
  files: UIFile[];
  onAdd: (f: FileList | File[]) => void;
  onRemove: (key: string) => void;
  onRetry: (key: string) => void;
}) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-3">
      <div
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setOver(true);
          }
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (e.dataTransfer.files.length) onAdd(e.dataTransfer.files);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center transition ${
          over ? "border-brand bg-rose-50" : "border-zinc-300 bg-white hover:border-zinc-400"
        }`}
      >
        <p className="font-semibold">Drag &amp; drop your art here, or click to browse</p>
        <p className="mt-1 text-sm text-zinc-500">PNG (transparent background, 300 DPI) or PDF · up to 50 MB each · multiple files OK</p>
        <input
          ref={input}
          type="file"
          multiple
          accept=".png,.pdf,image/png,application/pdf"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) onAdd(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {files.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {files.map((f) => (
            <li
              key={f.key}
              className={`flex gap-3 rounded-lg border bg-white p-3 text-sm ${
                f.phase === "rejected" || f.phase === "error" ? "border-red-300" : "border-zinc-200"
              }`}
            >
              <div className="checker flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded border border-zinc-200">
                {f.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={f.thumb} alt="" className="max-h-full max-w-full object-contain" />
                ) : (
                  <span className="text-xs font-bold text-zinc-400">{f.kind?.toUpperCase() ?? "…"}</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium" title={f.name}>{f.name}</div>
                <div className="text-xs text-zinc-500">
                  {humanSize(f.size)}
                  {f.phase === "valid" && f.widthIn && f.heightIn && ` · ${f.widthIn}" × ${f.heightIn}"`}
                  {f.phase === "valid" && f.widthPx && ` · ${f.widthPx}×${f.heightPx}px`}
                </div>
                {f.phase === "checking" && <div className="text-xs text-zinc-500">Checking file…</div>}
                {f.phase === "uploading" && (
                  <div className="mt-1 h-1.5 overflow-hidden rounded bg-zinc-200">
                    <div className="h-full bg-brand transition-all" style={{ width: `${f.progress}%` }} />
                  </div>
                )}
                {f.phase === "inspecting" && <div className="text-xs text-zinc-500">Verifying print quality…</div>}
                {f.phase === "valid" && <div className="text-xs font-medium text-emerald-700">✓ Ready to print</div>}
                {f.warnings.map((w) => (
                  <div key={w} className="text-xs text-amber-700">⚠ {w}</div>
                ))}
                {f.error && <div className="text-xs text-red-700">{f.error}</div>}
                <div className="mt-1 flex gap-2">
                  {f.phase === "error" && f.file && (
                    <button type="button" className="text-xs font-semibold text-brand hover:underline" onClick={() => onRetry(f.key)}>
                      Retry
                    </button>
                  )}
                  {!["checking", "uploading", "inspecting"].includes(f.phase) && (
                    <button type="button" className="text-xs text-zinc-500 hover:underline" onClick={() => onRemove(f.key)}>
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
