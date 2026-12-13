-- =====================================================================
-- Harga per varian + checkout bertahap (pengiriman & pembayaran)
-- =====================================================================

-- ---------- harga per varian ----------
-- variant_prices: {"S":145000,"XL":160000}. products.price = harga terendah (dipakai untuk "Mulai Rp ...").
alter table public.products add column if not exists variant_prices jsonb not null default '{}'::jsonb;
grant insert (variant_prices) on public.products to authenticated;
grant update (variant_prices) on public.products to authenticated;

-- ---------- kolom pesanan ----------
alter table public.orders
  add column if not exists subtotal int not null default 0,
  add column if not exists shipping_cost int not null default 0,
  add column if not exists shipping_method text,
  add column if not exists payment_method text,
  add column if not exists payment_status text not null default 'belum_bayar',
  add column if not exists ship_name text,
  add column if not exists ship_phone text,
  add column if not exists ship_address text;
alter table public.orders drop constraint if exists orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check check (payment_method is null or payment_method in ('transfer','qris','cod'));
alter table public.orders drop constraint if exists orders_payment_status_check;
alter table public.orders add constraint orders_payment_status_check check (payment_status in ('belum_bayar','menunggu_verifikasi','lunas'));
alter table public.orders drop constraint if exists orders_shipping_method_check;
alter table public.orders add constraint orders_shipping_method_check check (shipping_method is null or shipping_method in ('hemat','reguler','express','ambil'));

-- ---------- info pembayaran (diisi admin, dibaca pembeli) ----------
create table if not exists public.site_settings (key text primary key, value text not null default '', updated_at timestamptz not null default now());
alter table public.site_settings enable row level security;
revoke all on public.site_settings from anon, authenticated;
grant select on public.site_settings to anon, authenticated;
drop policy if exists "settings_public_read" on public.site_settings;
create policy "settings_public_read" on public.site_settings for select to anon, authenticated using (key like 'pay\_%');

-- ---------- checkout ----------
drop function if exists public.checkout(text, text);
create or replace function public.checkout(
  p_note text default null, p_voucher text default null,
  p_ship_method text default 'reguler', p_pay_method text default 'transfer',
  p_name text default null, p_phone text default null, p_address text default null)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_order uuid; v_sub integer; v_ship integer; v_total integer; v_disc boolean := upper(coalesce(p_voucher,'')) = 'CRAFT20';
begin
  if auth.uid() is null then raise exception 'Harus login'; end if;
  if not exists (select 1 from cart_items where user_id = auth.uid()) then raise exception 'Keranjang kosong'; end if;
  v_ship := case p_ship_method when 'hemat' then 10000 when 'reguler' then 15000 when 'express' then 30000 when 'ambil' then 0 else null end;
  if v_ship is null then raise exception 'Pilih metode pengiriman'; end if;
  if p_pay_method not in ('transfer','qris','cod') then raise exception 'Pilih metode pembayaran'; end if;
  if p_ship_method <> 'ambil' and (char_length(trim(coalesce(p_name,''))) < 2 or char_length(trim(coalesce(p_phone,''))) < 8 or char_length(trim(coalesce(p_address,''))) < 10) then
    raise exception 'Lengkapi nama, nomor telepon, dan alamat lengkap';
  end if;
  insert into orders (user_id, note, shipping_method, payment_method, ship_name, ship_phone, ship_address)
  values (auth.uid(), p_note, p_ship_method, p_pay_method, nullif(trim(p_name),''), nullif(trim(p_phone),''), nullif(trim(p_address),'')) returning id into v_order;
  insert into order_items (order_id, product_id, product_name, variant, note, qty, price)
  select v_order, p.id, p.name, c.variant, c.note, c.qty,
         coalesce((p.variant_prices ->> c.variant)::int, p.price)
  from cart_items c join products p on p.id = c.product_id where c.user_id = auth.uid();
  select coalesce(sum(qty * price),0) into v_sub from order_items where order_id = v_order;
  v_total := (case when v_disc then round(v_sub * 0.8) else v_sub end) + v_ship;
  update orders set subtotal = v_sub, shipping_cost = v_ship, total = v_total, voucher = case when v_disc then 'CRAFT20' end where id = v_order;
  delete from cart_items where user_id = auth.uid();
  return v_order;
end; $$;

-- pembeli menandai sudah transfer / bayar QRIS -> menunggu verifikasi admin
create or replace function public.confirm_payment(p_order uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  update orders set payment_status = 'menunggu_verifikasi'
  where id = p_order and user_id = auth.uid() and payment_method in ('transfer','qris') and payment_status = 'belum_bayar';
  if not found then raise exception 'Pesanan tidak bisa dikonfirmasi'; end if;
end; $$;

-- ---------- pesanan untuk maker (kini dengan alamat & pembayaran) ----------
drop function if exists public.maker_orders();
create or replace function public.maker_orders()
returns table (item_id uuid, order_id uuid, created_at timestamptz, buyer_name text, product_name text,
               variant text, note text, qty int, price int, status text, order_note text,
               ship_name text, ship_phone text, ship_address text, shipping_method text, payment_method text, payment_status text)
language sql stable security definer set search_path = public
as $$
  select oi.id, o.id, o.created_at, coalesce(pr.full_name, split_part(pr.email,'@',1)), oi.product_name,
         oi.variant, oi.note, oi.qty, oi.price, oi.status, o.note,
         o.ship_name, o.ship_phone, o.ship_address, o.shipping_method, o.payment_method, o.payment_status
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  join public.products p on p.id = oi.product_id
  join public.artisans a on a.id = p.artisan_id and a.owner_id = auth.uid()
  left join public.profiles pr on pr.id = o.user_id
  order by o.created_at desc;
$$;

revoke execute on function public.checkout(text,text,text,text,text,text,text), public.confirm_payment(uuid), public.maker_orders() from public, anon;
grant execute on function public.checkout(text,text,text,text,text,text,text), public.confirm_payment(uuid), public.maker_orders() to authenticated;
