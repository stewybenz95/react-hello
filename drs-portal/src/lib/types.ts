import type { Estimate } from "./catalog";
import type { Placement, ShippingAddress, WeGangItem } from "./order-schema";

export type OrderStatus = "draft" | "submitted" | "invoiced" | "printed" | "shipped" | "cancelled";
export type BotStatus = "idle" | "email_sent" | "email_failed" | "processing" | "completed" | "failed";

export type OrderRow = {
  id: string;
  order_number: string | null;
  user_id: string;
  status: OrderStatus;
  gang_mode: "builder" | "we_gang" | null;
  sheet_size: string | null;
  material: string | null;
  quantity: number;
  special_instructions: string | null;
  shipping: ShippingAddress | null;
  layout: { placements: Placement[] } | null;
  items: WeGangItem[] | null;
  we_gang_confirmed: boolean;
  estimate: Estimate | null;
  bot_status: BotStatus;
  bot_error: string | null;
  bot_attempts: number;
  gang_sheet_path: string | null;
  invoice_total_cents: number | null;
  tracking_number: string | null;
  submitted_at: string | null;
  invoiced_at: string | null;
  printed_at: string | null;
  shipped_at: string | null;
  last_activity_at: string;
  reminder_sent_at: string | null;
  created_at: string;
  updated_at: string;
};

export type FileRow = {
  id: string;
  order_id: string;
  user_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  kind: "png" | "pdf";
  size_bytes: number;
  width_px: number | null;
  height_px: number | null;
  dpi: number | null;
  width_in: number | null;
  height_in: number | null;
  page_count: number | null;
  status: "pending" | "valid" | "rejected";
  reject_reason: string | null;
  warnings: string[];
  created_at: string;
};

export type AddressRow = ShippingAddress & { id: string; user_id: string; label: string | null; is_default: boolean };

export type EventRow = { id: number; order_id: string; type: string; message: string | null; data: unknown; actor: string; created_at: string };

export const STATUS_LABEL: Record<OrderStatus, string> = {
  draft: "Draft",
  submitted: "Received",
  invoiced: "Invoice sent",
  printed: "Printed",
  shipped: "Shipped",
  cancelled: "Cancelled",
};
