-- =====================================================================
-- Craftorium Web — skema database Supabase
-- Jalankan seluruh file ini di Supabase > SQL Editor > New query > Run
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- PROFIL (satu baris per akun auth.users) ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text,
  full_name   text,
  avatar_url  text,
  phone       text,
  role        text not null default 'customer' check (role in ('customer','admin')),
  created_at  timestamptz not null default now()
);

-- Helper: apakah user yang sedang login adalah admin?
create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- Buat profil otomatis saat akun baru terdaftar (email maupun Google)
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email,'@',1)),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Cegah pelanggan menaikkan role sendiri
create or replace function public.protect_role()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role and auth.uid() is not null and not public.is_admin() then
    raise exception 'Hanya admin yang boleh mengubah role';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_role on public.profiles;
create trigger protect_profile_role
  before update on public.profiles
  for each row execute function public.protect_role();

-- ---------- KATALOG ----------
create table if not exists public.categories (
  slug        text primary key,
  name        text not null,
  icon        text,
  sort_order  int not null default 0
);

create table if not exists public.artisans (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  specialty   text,
  location    text,
  bio         text,
  verified    boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.products (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  description  text,
  price        integer not null check (price >= 0),
  category     text references public.categories(slug) on update cascade,
  artisan_id   uuid references public.artisans(id) on delete set null,
  image_url    text,
  variants     text[] not null default '{}',
  rating       numeric(2,1) not null default 4.8,
  featured     boolean not null default false,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

-- ---------- KERANJANG & PESANAN ----------
create table if not exists public.cart_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade default auth.uid(),
  product_id  uuid not null references public.products(id) on delete cascade,
  variant     text,
  note        text,
  qty         integer not null default 1 check (qty > 0),
  created_at  timestamptz not null default now()
);

create table if not exists public.orders (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  total       integer not null default 0,
  status      text not null default 'baru' check (status in ('baru','diproses','dikirim','selesai','batal')),
  note        text,
  created_at  timestamptz not null default now()
);

create table if not exists public.order_items (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders(id) on delete cascade,
  product_id    uuid references public.products(id) on delete set null,
  product_name  text not null,
  variant       text,
  note          text,
  qty           integer not null,
  price         integer not null
);

-- Checkout: pindahkan isi keranjang user menjadi pesanan (harga dihitung di server)
alter table public.orders add column if not exists voucher text;
drop function if exists public.checkout(text);

create or replace function public.checkout(p_note text default null, p_voucher text default null)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  v_order uuid;
  v_total integer;
begin
  if auth.uid() is null then raise exception 'Harus login'; end if;
  if not exists (select 1 from cart_items where user_id = auth.uid()) then
    raise exception 'Keranjang kosong';
  end if;

  insert into orders (user_id, note) values (auth.uid(), p_note) returning id into v_order;

  insert into order_items (order_id, product_id, product_name, variant, note, qty, price)
  select v_order, p.id, p.name, c.variant, c.note, c.qty, p.price
  from cart_items c join products p on p.id = c.product_id
  where c.user_id = auth.uid();

  select coalesce(sum(qty * price),0) into v_total from order_items where order_id = v_order;
  if upper(coalesce(p_voucher,'')) = 'CRAFT20' then
    v_total := round(v_total * 0.8);
  end if;
  update orders set total = v_total, voucher = case when upper(coalesce(p_voucher,'')) = 'CRAFT20' then 'CRAFT20' end where id = v_order;

  delete from cart_items where user_id = auth.uid();
  return v_order;
end;
$$;

-- ---------- ROW LEVEL SECURITY ----------
alter table public.profiles    enable row level security;
alter table public.categories  enable row level security;
alter table public.artisans    enable row level security;
alter table public.products    enable row level security;
alter table public.cart_items  enable row level security;
alter table public.orders      enable row level security;
alter table public.order_items enable row level security;

-- profiles: lihat & ubah milik sendiri; admin lihat/ubah semua
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles for select
  using (id = auth.uid() or public.is_admin());
drop policy if exists "profiles_update" on public.profiles;
create policy "profiles_update" on public.profiles for update
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- katalog: publik boleh baca, hanya admin yang menulis
drop policy if exists "categories_read" on public.categories;
create policy "categories_read" on public.categories for select using (true);
drop policy if exists "categories_admin" on public.categories;
create policy "categories_admin" on public.categories for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "artisans_read" on public.artisans;
create policy "artisans_read" on public.artisans for select using (true);
drop policy if exists "artisans_admin" on public.artisans;
create policy "artisans_admin" on public.artisans for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "products_read" on public.products;
create policy "products_read" on public.products for select using (active or public.is_admin());
drop policy if exists "products_admin" on public.products;
create policy "products_admin" on public.products for all using (public.is_admin()) with check (public.is_admin());

-- keranjang: milik sendiri
drop policy if exists "cart_own" on public.cart_items;
create policy "cart_own" on public.cart_items for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- pesanan: user lihat miliknya; admin lihat & ubah semua
drop policy if exists "orders_select" on public.orders;
create policy "orders_select" on public.orders for select
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "orders_admin_update" on public.orders;
create policy "orders_admin_update" on public.orders for update
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "order_items_select" on public.order_items;
create policy "order_items_select" on public.order_items for select
  using (public.is_admin() or exists (
    select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));

-- ---------- DATA AWAL (dari desain Figma) ----------
insert into public.categories (slug, name, icon, sort_order) values
  ('kaos',        'Kaos Custom',  'shirt',   1),
  ('merchandise', 'Merchandise',  'gift',    2),
  ('gantungan',   'Gantungan',    'key',     3),
  ('mug',         'Mug Custom',   'coffee',  4),
  ('stiker',      'Stiker',       'sticker', 5)
on conflict (slug) do nothing;

insert into public.artisans (id, name, specialty, location, bio) values
  ('11111111-1111-1111-1111-111111111111', 'Bandung Craft Studio', 'Sablon Manual & Kaos Custom', 'Bandung, Jawa Barat',
   'Studio kustomisasi tekstil dengan sablon manual dan bahan cotton combed berkualitas.'),
  ('22222222-2222-2222-2222-222222222222', 'Tanah Liat Yogyakarta', 'Keramik & Mug Handmade', 'Yogyakarta',
   'Pengrajin keramik tangan dengan sentuhan personal untuk setiap pesanan.')
on conflict (id) do nothing;

create unique index if not exists products_name_key on public.products (name);

insert into public.products (name, description, price, category, artisan_id, variants, rating, featured) values
  ('Kaos Oversized Artisan', 'Kaos cotton combed 24s dengan sablon manual, bisa custom tulisan atau inisial.', 145000, 'kaos',
   '11111111-1111-1111-1111-111111111111', '{S,M,L,XL}', 4.9, true),
  ('Kaos Boxy Fit', 'Potongan boxy modern, nyaman dipakai harian, sablon sesuai desainmu.', 145000, 'kaos',
   '11111111-1111-1111-1111-111111111111', '{M,L,XL}', 4.8, false),
  ('Mug Keramik Handmade "Earth"', 'Mug keramik buatan tangan, finishing glossy, bisa ditambah nama.', 85000, 'mug',
   '22222222-2222-2222-2222-222222222222', '{250 ml,350 ml}', 4.9, true),
  ('Mug Floral Personalize', 'Mug dengan motif floral dan inisial pilihanmu.', 85000, 'mug',
   '22222222-2222-2222-2222-222222222222', '{250 ml,350 ml}', 4.7, false),
  ('Gantungan Akrilik Custom', 'Gantungan kunci akrilik dengan cetak desain dua sisi.', 35000, 'gantungan',
   '11111111-1111-1111-1111-111111111111', '{4 cm,6 cm}', 4.8, true),
  ('Photo Charm Resin', 'Gantungan resin transparan dengan foto kesayanganmu.', 35000, 'gantungan',
   '11111111-1111-1111-1111-111111111111', '{Bulat,Persegi}', 4.8, false),
  ('Stiker Holografik Die-Cut', 'Stiker vinyl holografik dipotong mengikuti bentuk desain.', 25000, 'stiker',
   '11111111-1111-1111-1111-111111111111', '{5 cm,8 cm}', 4.9, true),
  ('Lanyard Custom Print', 'Tali lanyard dengan cetak full color untuk acara dan komunitas.', 30000, 'merchandise',
   '11111111-1111-1111-1111-111111111111', '{"1,5 cm","2 cm"}', 4.6, false)
on conflict (name) do nothing;

-- =====================================================================
-- JADIKAN AKUN TERTENTU SEBAGAI ADMIN
-- 1) Daftar/login dulu di website memakai email tersebut.
-- 2) Lalu jalankan baris di bawah ini (ganti emailnya):
--
--   update public.profiles set role = 'admin' where email = 'emailkamu@gmail.com';
-- =====================================================================

-- ---------- HARDENING: batasi siapa yang boleh memanggil fungsi lewat API ----------
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.protect_role() from public, anon, authenticated;
revoke execute on function public.checkout(text, text) from public, anon;
grant execute on function public.checkout(text, text) to authenticated;
-- is_admin() sengaja tetap bisa dipanggil karena dipakai oleh kebijakan RLS.
-- ---------- PIN HALAMAN ADMIN (/admincraft) ----------
-- Setiap admin punya PIN 6 angka sendiri. Hash disimpan di server (bcrypt), tidak pernah dikirim ke browser.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.admin_pins (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  pin_hash     text not null,
  failed       int  not null default 0,
  locked_until timestamptz,
  updated_at   timestamptz not null default now()
);
alter table public.admin_pins enable row level security;  -- tanpa policy: hanya lewat fungsi di bawah

create or replace function public.admin_pin_status()
returns boolean language sql stable security definer set search_path = public
as $$ select public.is_admin() and exists (select 1 from public.admin_pins where user_id = auth.uid()); $$;

-- Buat PIN pertama kali, atau ganti (wajib PIN lama bila sudah ada)
create or replace function public.admin_set_pin(p_pin text, p_confirm text, p_old text default null)
returns void language plpgsql security definer set search_path = public, extensions
as $$
declare r public.admin_pins;
begin
  if not public.is_admin() then raise exception 'Hanya admin'; end if;
  if p_pin !~ '^[0-9]{6}$' then raise exception 'PIN harus 6 angka'; end if;
  if p_pin is distinct from p_confirm then raise exception 'Konfirmasi PIN tidak sama'; end if;
  select * into r from public.admin_pins where user_id = auth.uid();
  if found then
    if p_old is null or r.pin_hash <> crypt(p_old, r.pin_hash) then raise exception 'PIN lama salah'; end if;
  end if;
  insert into public.admin_pins (user_id, pin_hash) values (auth.uid(), crypt(p_pin, gen_salt('bf')))
  on conflict (user_id) do update set pin_hash = excluded.pin_hash, failed = 0, locked_until = null, updated_at = now();
end; $$;

-- Cek PIN; 5x salah = terkunci 5 menit
create or replace function public.admin_verify_pin(p_pin text)
returns boolean language plpgsql security definer set search_path = public, extensions
as $$
declare r public.admin_pins;
begin
  if not public.is_admin() then return false; end if;
  select * into r from public.admin_pins where user_id = auth.uid();
  if not found then return false; end if;
  if r.locked_until is not null and r.locked_until > now() then
    raise exception 'Terlalu banyak percobaan. Coba lagi dalam % menit.', ceil(extract(epoch from (r.locked_until - now())) / 60);
  end if;
  if r.pin_hash = crypt(coalesce(p_pin,''), r.pin_hash) then
    update public.admin_pins set failed = 0, locked_until = null where user_id = auth.uid();
    return true;
  end if;
  update public.admin_pins set
    locked_until = case when failed + 1 >= 5 then now() + interval '5 minutes' end,
    failed = case when failed + 1 >= 5 then 0 else failed + 1 end
  where user_id = auth.uid();
  return false;
end; $$;

revoke execute on function public.admin_pin_status() from public, anon;
revoke execute on function public.admin_set_pin(text, text, text) from public, anon;
revoke execute on function public.admin_verify_pin(text) from public, anon;
grant execute on function public.admin_pin_status() to authenticated;
grant execute on function public.admin_set_pin(text, text, text) to authenticated;
grant execute on function public.admin_verify_pin(text) to authenticated;

-- ---------- STORAGE: gambar produk (upload dari /admincraft) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "product_images_admin_insert" on storage.objects;
create policy "product_images_admin_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and public.is_admin());
drop policy if exists "product_images_admin_update" on storage.objects;
create policy "product_images_admin_update" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.is_admin()) with check (bucket_id = 'product-images' and public.is_admin());
drop policy if exists "product_images_admin_delete" on storage.objects;
create policy "product_images_admin_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.is_admin());

-- ---------- GERBANG ADMIN TANPA AKUN (/admincraft, PIN awal 202020 — ganti lewat menu Pengaturan) ----------
create table if not exists public.admin_gate (
  id int primary key default 1 check (id = 1),
  pin_hash text not null, failed int not null default 0, locked_until timestamptz, updated_at timestamptz not null default now()
);
alter table public.admin_gate enable row level security;
revoke all on public.admin_gate from anon, authenticated;
insert into public.admin_gate (id, pin_hash) values (1, extensions.crypt('202020', extensions.gen_salt('bf'))) on conflict (id) do nothing;

create or replace function public.gate_verify(p_pin text)
returns boolean language plpgsql security definer set search_path = public, extensions
as $$
declare r public.admin_gate;
begin
  select * into r from public.admin_gate where id = 1 for update;
  if not found then return false; end if;
  if r.locked_until is not null and r.locked_until > now() then
    raise exception 'Terlalu banyak percobaan. Coba lagi dalam % menit.', ceil(extract(epoch from (r.locked_until - now())) / 60);
  end if;
  if p_pin ~ '^[0-9]{6}$' and r.pin_hash = crypt(p_pin, r.pin_hash) then
    update public.admin_gate set failed = 0, locked_until = null where id = 1;
    return true;
  end if;
  update public.admin_gate set
    locked_until = case when failed + 1 >= 5 then now() + interval '5 minutes' end,
    failed = case when failed + 1 >= 5 then 0 else failed + 1 end
  where id = 1;
  return false;
end; $$;

create or replace function public.gate_set_pin(p_old text, p_new text)
returns void language plpgsql security definer set search_path = public, extensions
as $$
begin
  if p_new !~ '^[0-9]{6}$' then raise exception 'PIN harus 6 angka'; end if;
  if not public.gate_verify(p_old) then raise exception 'PIN lama salah'; end if;
  update public.admin_gate set pin_hash = crypt(p_new, gen_salt('bf')), failed = 0, locked_until = null, updated_at = now() where id = 1;
end; $$;

revoke execute on function public.gate_verify(text) from public, anon, authenticated;
revoke execute on function public.gate_set_pin(text, text) from public, anon, authenticated;
grant execute on function public.gate_verify(text) to service_role;
grant execute on function public.gate_set_pin(text, text) to service_role;
