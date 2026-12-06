"use client";
import type { ShippingAddress } from "@/lib/order-schema";
import type { AddressRow } from "@/lib/types";

type Addr = Partial<ShippingAddress>;
const F: { k: keyof ShippingAddress; label: string; auto: string; span?: boolean; optional?: boolean }[] = [
  { k: "name", label: "Full name", auto: "name" },
  { k: "company", label: "Company (optional)", auto: "organization", optional: true },
  { k: "line1", label: "Street address", auto: "address-line1", span: true },
  { k: "line2", label: "Apt, suite, unit (optional)", auto: "address-line2", span: true, optional: true },
  { k: "city", label: "City", auto: "address-level2" },
  { k: "state", label: "State", auto: "address-level1" },
  { k: "postal_code", label: "ZIP / postal code", auto: "postal-code" },
  { k: "country", label: "Country", auto: "country" },
  { k: "phone", label: "Phone (optional)", auto: "tel", optional: true },
];

export function ShippingFields({
  value,
  onChange,
  saved,
  save,
  onSave,
  label,
  onLabel,
}: {
  value: Addr;
  onChange: (a: Addr) => void;
  saved: AddressRow[];
  save: boolean;
  onSave: (b: boolean) => void;
  label: string;
  onLabel: (s: string) => void;
}) {
  return (
    <div className="space-y-4">
      {saved.length > 0 && (
        <div>
          <label className="label" htmlFor="saved-addr">Use a saved address</label>
          <select
            id="saved-addr"
            className="input"
            defaultValue=""
            onChange={(e) => {
              const a = saved.find((s) => s.id === e.target.value);
              if (a) {
                const { name, company, line1, line2, city, state, postal_code, country, phone } = a;
                onChange({ name, company, line1, line2, city, state, postal_code, country, phone });
                onSave(false);
              }
            }}
          >
            <option value="">— Choose —</option>
            {saved.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label ? `${a.label}: ` : ""}
                {a.name}, {a.line1}, {a.city}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {F.map((f) => (
          <div key={f.k} className={f.span ? "sm:col-span-2" : ""}>
            <label className="label" htmlFor={`ship-${f.k}`}>{f.label}</label>
            <input
              id={`ship-${f.k}`}
              className="input"
              autoComplete={`shipping ${f.auto}`}
              value={(value[f.k] as string | undefined) ?? (f.k === "country" ? "US" : "")}
              onChange={(e) => onChange({ ...value, country: value.country ?? "US", [f.k]: e.target.value })}
            />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={save} onChange={(e) => onSave(e.target.checked)} />
          Save this address for next time
        </label>
        {save && (
          <input className="input max-w-xs" placeholder='Label, e.g. "Shop"' value={label} onChange={(e) => onLabel(e.target.value)} maxLength={60} />
        )}
      </div>
    </div>
  );
}
