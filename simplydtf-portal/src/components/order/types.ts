export type Phase = "checking" | "uploading" | "inspecting" | "valid" | "rejected" | "error";

export type UIFile = {
  key: string;
  id?: string;
  name: string;
  size: number;
  kind?: "png" | "pdf";
  phase: Phase;
  progress: number;
  error?: string;
  warnings: string[];
  thumb?: string | null;
  widthPx?: number | null;
  heightPx?: number | null;
  /** natural print size from the server inspection */
  widthIn?: number | null;
  heightIn?: number | null;
  dpi?: number | null;
  file?: File;
};

export function aspect(f: UIFile): number {
  const w = f.widthPx ?? f.widthIn;
  const h = f.heightPx ?? f.heightIn;
  return w && h ? h / w : 1;
}
