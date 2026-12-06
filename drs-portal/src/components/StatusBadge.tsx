import { STATUS_LABEL, type BotStatus, type OrderStatus } from "@/lib/types";

const COLORS: Record<OrderStatus, string> = {
  draft: "bg-zinc-100 text-zinc-700",
  submitted: "bg-sky-100 text-sky-800",
  invoiced: "bg-violet-100 text-violet-800",
  printed: "bg-amber-100 text-amber-800",
  shipped: "bg-emerald-100 text-emerald-800",
  cancelled: "bg-red-100 text-red-700",
};

export function StatusBadge({ status }: { status: OrderStatus }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${COLORS[status]}`}>{STATUS_LABEL[status]}</span>;
}

const BOT: Record<BotStatus, [string, string]> = {
  idle: ["—", "bg-zinc-100 text-zinc-500"],
  email_sent: ["Emailed, awaiting bot", "bg-sky-100 text-sky-800"],
  email_failed: ["Email FAILED", "bg-red-100 text-red-700"],
  processing: ["Bot running", "bg-amber-100 text-amber-800"],
  completed: ["Bot done", "bg-emerald-100 text-emerald-800"],
  failed: ["Bot FAILED", "bg-red-100 text-red-700"],
};
export function BotBadge({ status }: { status: BotStatus }) {
  const [label, cls] = BOT[status];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${cls}`}>{label}</span>;
}
