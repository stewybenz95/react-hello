-- DRS Customs order portal — initial schema.
-- Run in the Supabase SQL editor (or `supabase db push`).
-- Design rule: the browser only ever touches its OWN rows through RLS.
-- Status transitions past "draft" (submit, bot, admin) happen server-side
-- with the service-role key.

-- ─────────────────────────────────────────────────────────────
-- Profiles
-- ─────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null,
  full_name   text,
  phone       text,
  company     text,
  is_admin    boolean not null default false,
  created_at  timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles: read own" on public.profiles
  for select using (auth.uid() = id);
create policy "profiles: update own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- Customers may edit their name/phone/company but never is_admin.
revoke update on public.profiles from authenticated, anon;
grant update (full_name, phone, company) on public.profiles to authenticated;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ─────────────────────────────────────────────────────────────
-- Saved shipping addresses ("save for later")
-- ─────────────────────────────────────────────────────────────
create table if not exists public.addresses (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  label        text,
  name         text not null,
  company      text,
  line1        text not null,
  line2        text,
  city         text not null,
  state        text not null,
  postal_code  text not null,
  country      text not null default 'US',
  phone        text,
  is_default   boolean not null default false,
  created_at   timestamptz not null default now()
);
create index if not exists addresses_user_idx on public.addresses (user_id);

alter table public.addresses enable row level security;
create policy "addresses: own rows" on public.addresses
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─────────────────────────────────────────────────────────────
-- Orders
-- ─────────────────────────────────────────────────────────────
create sequence if not exists public.order_number_seq start 1001;

create or replace function public.next_order_number()
returns text language sql as $$
  select 'DRS-' || to_char(now() at time zone 'utc', 'YYMMDD') || '-' ||
         lpad(nextval('public.order_number_seq')::text, 5, '0');
$$;
revoke execute on function public.next_order_number() from anon, authenticated;

create table if not exists public.orders (
  id                    uuid primary key default gen_random_uuid(),
  order_number          text unique,                 -- assigned on submit
  user_id               uuid not null references auth.users (id) on delete cascade,
  status                text not null default 'draft'
                        check (status in ('draft','submitted','invoiced','printed','shipped','cancelled')),
  gang_mode             text check (gang_mode in ('builder','we_gang')),
  sheet_size            text,
  material              text,
  quantity              integer not null default 1 check (quantity between 1 and 500),
  special_instructions  text,
  shipping              jsonb,                        -- ShippingAddress
  layout                jsonb,                        -- builder placements
  items                 jsonb,                        -- we_gang per-file qty/size
  we_gang_confirmed     boolean not null default false,
  estimate              jsonb,                        -- price estimate shown to customer
  -- bot pipeline
  bot_status            text not null default 'idle'
                        check (bot_status in ('idle','email_sent','email_failed','processing','completed','failed')),
  bot_error             text,
  bot_attempts          integer not null default 0,
  gang_sheet_path       text,
  invoice_total_cents   integer,
  -- fulfilment
  tracking_number       text,
  submitted_at          timestamptz,
  invoiced_at           timestamptz,
  printed_at            timestamptz,
  shipped_at            timestamptz,
  -- abandoned-cart handling
  last_activity_at      timestamptz not null default now(),
  reminder_sent_at      timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index if not exists orders_user_idx on public.orders (user_id, created_at desc);
create index if not exists orders_status_idx on public.orders (status, created_at desc);

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;
drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();

alter table public.orders enable row level security;
create policy "orders: read own" on public.orders
  for select using (auth.uid() = user_id);
create policy "orders: create own draft" on public.orders
  for insert with check (auth.uid() = user_id and status = 'draft' and order_number is null);
create policy "orders: edit own draft" on public.orders
  for update using (auth.uid() = user_id and status = 'draft')
  with check (auth.uid() = user_id and status = 'draft' and order_number is null);
create policy "orders: delete own draft" on public.orders
  for delete using (auth.uid() = user_id and status = 'draft');

-- Customers can't touch pipeline / fulfilment columns even on drafts.
revoke update on public.orders from authenticated, anon;
grant update (gang_mode, sheet_size, material, quantity, special_instructions,
              shipping, layout, items, we_gang_confirmed, estimate, last_activity_at)
  on public.orders to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Uploaded artwork
-- ─────────────────────────────────────────────────────────────
create table if not exists public.order_files (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references public.orders (id) on delete cascade,
  user_id        uuid not null references auth.users (id) on delete cascade,
  storage_path   text not null unique,
  file_name      text not null,
  mime_type      text not null,
  kind           text not null check (kind in ('png','pdf')),
  size_bytes     bigint not null,
  width_px       integer,
  height_px      integer,
  dpi            numeric,
  width_in       numeric,           -- natural print size
  height_in      numeric,
  page_count     integer,
  status         text not null default 'pending' check (status in ('pending','valid','rejected')),
  reject_reason  text,
  warnings       text[] not null default '{}',
  created_at     timestamptz not null default now()
);
create index if not exists order_files_order_idx on public.order_files (order_id);

alter table public.order_files enable row level security;
create policy "files: read own" on public.order_files
  for select using (auth.uid() = user_id);
create policy "files: delete own on draft" on public.order_files
  for delete using (
    auth.uid() = user_id and exists (
      select 1 from public.orders o where o.id = order_id and o.status = 'draft'));
-- inserts/updates happen server-side after validation (service role)

-- ─────────────────────────────────────────────────────────────
-- Audit trail (shown on dashboard + admin)
-- ─────────────────────────────────────────────────────────────
create table if not exists public.order_events (
  id          bigserial primary key,
  order_id    uuid not null references public.orders (id) on delete cascade,
  type        text not null,
  message     text,
  data        jsonb,
  actor       text not null default 'system',
  created_at  timestamptz not null default now()
);
create index if not exists order_events_order_idx on public.order_events (order_id, created_at);

alter table public.order_events enable row level security;
create policy "events: read own" on public.order_events
  for select using (exists (
    select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));

-- ─────────────────────────────────────────────────────────────
-- Storage
-- artwork/<user_id>/<order_id>/<uuid>-<filename>   (customer uploads)
-- gang-sheets/<order_number>.pdf                    (bot output, server only)
-- ─────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('artwork', 'artwork', false, 52428800, array['image/png','application/pdf'])
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public)
values ('gang-sheets', 'gang-sheets', false)
on conflict (id) do nothing;

create policy "artwork: upload to own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'artwork' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "artwork: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'artwork' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "artwork: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'artwork' and (storage.foldername(name))[1] = auth.uid()::text);
