-- =====================================================================
-- Peran MAKER, toko milik maker, pesanan per maker, dan CHAT realtime
-- (pembeli ↔ maker, admin bisa masuk ke percakapan lewat Edge Function admin-api)
-- =====================================================================

-- ---------- PERAN ----------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('customer','maker','admin'));
alter table public.profiles add column if not exists onboarded boolean not null default false;
update public.profiles set onboarded = true where onboarded = false;  -- akun lama dianggap sudah memilih

-- ---------- TOKO ----------
alter table public.artisans add column if not exists owner_id uuid unique references auth.users(id) on delete set null;
alter table public.artisans add column if not exists logo_url text;
alter table public.artisans add column if not exists banner_url text;
alter table public.artisans add column if not exists updated_at timestamptz not null default now();

-- status per item pesanan (diubah maker untuk barangnya sendiri)
alter table public.order_items add column if not exists status text not null default 'baru'
  check (status in ('baru','diproses','dikirim','selesai','batal'));

-- role hanya boleh berubah lewat admin atau fungsi choose_role()
create or replace function public.protect_role()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.role is distinct from old.role and auth.uid() is not null
     and coalesce(current_setting('app.role_change', true), '') <> '1'
     and not public.is_admin() then
    raise exception 'Hanya admin yang boleh mengubah role';
  end if;
  return new;
end;
$$;

-- profil baru: ambil pilihan peran dari metadata pendaftaran (email) bila ada
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_name text := coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email,'@',1));
  v_want text := new.raw_user_meta_data->>'want_role';
  v_chosen boolean := coalesce(v_want in ('maker','customer'), false);
  v_role text := case when v_chosen then v_want else 'customer' end;
begin
  insert into public.profiles (id, email, full_name, avatar_url, role, onboarded)
  values (new.id, new.email, v_name, new.raw_user_meta_data->>'avatar_url', v_role, v_chosen)
  on conflict (id) do nothing;
  if v_role = 'maker' and v_chosen then
    insert into public.artisans (name, owner_id, specialty, location, bio)
    values (coalesce(nullif(trim(new.raw_user_meta_data->>'shop_name'), ''), v_name || ' Studio'), new.id, null, null, null)
    on conflict (owner_id) do nothing;
  end if;
  return new;
end;
$$;

-- pilih peran setelah login pertama (mis. lewat Google)
create or replace function public.choose_role(p_role text, p_shop_name text default null)
returns text language plpgsql security definer set search_path = public
as $$
declare r public.profiles;
begin
  if auth.uid() is null then raise exception 'Harus login'; end if;
  if p_role not in ('customer','maker') then raise exception 'Peran tidak valid'; end if;
  select * into r from public.profiles where id = auth.uid();
  if not found then raise exception 'Profil tidak ditemukan'; end if;
  if r.role = 'admin' then raise exception 'Akun admin tidak bisa mengganti peran'; end if;
  perform set_config('app.role_change', '1', true);
  update public.profiles set role = p_role, onboarded = true where id = auth.uid();
  if p_role = 'maker' then
    insert into public.artisans (name, owner_id)
    values (coalesce(nullif(trim(p_shop_name), ''), coalesce(r.full_name, split_part(r.email,'@',1)) || ' Studio'), auth.uid())
    on conflict (owner_id) do nothing;
  end if;
  return p_role;
end; $$;

-- ---------- KEAMANAN TOKO & PRODUK MAKER ----------
-- maker hanya boleh mengubah kolom tertentu (tidak bisa memberi diri sendiri 'verified' atau 'featured')
revoke insert, update on public.artisans from authenticated, anon;
grant update (name, specialty, location, bio, logo_url, banner_url, updated_at) on public.artisans to authenticated;
revoke insert, update on public.products from authenticated, anon;
grant insert (name, description, price, category, artisan_id, image_url, variants, active) on public.products to authenticated;
grant update (name, description, price, category, image_url, variants, active) on public.products to authenticated;

drop policy if exists "artisans_owner_update" on public.artisans;
create policy "artisans_owner_update" on public.artisans for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "products_owner_read" on public.products;
create policy "products_owner_read" on public.products for select to authenticated
  using (exists (select 1 from public.artisans a where a.id = artisan_id and a.owner_id = auth.uid()));
drop policy if exists "products_owner_insert" on public.products;
create policy "products_owner_insert" on public.products for insert to authenticated
  with check (exists (select 1 from public.artisans a where a.id = artisan_id and a.owner_id = auth.uid()));
drop policy if exists "products_owner_update" on public.products;
create policy "products_owner_update" on public.products for update to authenticated
  using (exists (select 1 from public.artisans a where a.id = artisan_id and a.owner_id = auth.uid()))
  with check (exists (select 1 from public.artisans a where a.id = artisan_id and a.owner_id = auth.uid()));
drop policy if exists "products_owner_delete" on public.products;
create policy "products_owner_delete" on public.products for delete to authenticated
  using (exists (select 1 from public.artisans a where a.id = artisan_id and a.owner_id = auth.uid()));

-- gambar toko/produk milik maker: folder shops/<user-id>/
drop policy if exists "maker_images_insert" on storage.objects;
create policy "maker_images_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and (storage.foldername(name))[1] = 'shops'
    and (storage.foldername(name))[2] = auth.uid()::text
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'maker'));
drop policy if exists "maker_images_delete" on storage.objects;
create policy "maker_images_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and (storage.foldername(name))[1] = 'shops' and (storage.foldername(name))[2] = auth.uid()::text);

-- ---------- PESANAN UNTUK MAKER ----------
create or replace function public.maker_orders()
returns table (item_id uuid, order_id uuid, created_at timestamptz, buyer_name text, product_name text,
               variant text, note text, qty int, price int, status text, order_note text)
language sql stable security definer set search_path = public
as $$
  select oi.id, o.id, o.created_at, coalesce(pr.full_name, split_part(pr.email,'@',1)), oi.product_name,
         oi.variant, oi.note, oi.qty, oi.price, oi.status, o.note
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  join public.products p on p.id = oi.product_id
  join public.artisans a on a.id = p.artisan_id and a.owner_id = auth.uid()
  left join public.profiles pr on pr.id = o.user_id
  order by o.created_at desc;
$$;

create or replace function public.maker_set_item_status(p_item uuid, p_status text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if p_status not in ('baru','diproses','dikirim','selesai','batal') then raise exception 'Status tidak valid'; end if;
  update public.order_items oi set status = p_status
  where oi.id = p_item and exists (
    select 1 from public.products p join public.artisans a on a.id = p.artisan_id
    where p.id = oi.product_id and a.owner_id = auth.uid());
  if not found then raise exception 'Item tidak ditemukan'; end if;
end; $$;

-- ---------- CHAT ----------
create table if not exists public.conversations (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('shop','support')),
  user_id          uuid not null references auth.users(id) on delete cascade,   -- pembeli (shop) atau pengguna yang menghubungi admin (support)
  artisan_id       uuid references public.artisans(id) on delete cascade,        -- hanya untuk kind = 'shop'
  user_name        text,
  last_message     text,
  last_sender_role text check (last_sender_role in ('buyer','maker','admin')),
  last_message_at  timestamptz not null default now(),
  user_read_at     timestamptz,
  maker_read_at    timestamptz,
  admin_read_at    timestamptz,
  created_at       timestamptz not null default now(),
  check ((kind = 'shop' and artisan_id is not null) or (kind = 'support' and artisan_id is null))
);
create unique index if not exists conv_shop_uniq on public.conversations (user_id, artisan_id) where kind = 'shop';
create unique index if not exists conv_support_uniq on public.conversations (user_id) where kind = 'support';

create table if not exists public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id       uuid references auth.users(id) on delete set null,   -- null = admin
  sender_role     text not null check (sender_role in ('buyer','maker','admin')),
  body            text not null check (char_length(trim(body)) between 1 and 2000),
  created_at      timestamptz not null default now()
);
create index if not exists messages_conv_idx on public.messages (conversation_id, created_at);

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
revoke all on public.conversations, public.messages from anon, authenticated;
grant select on public.conversations, public.messages to authenticated;

create or replace function public.can_access_conv(cid uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.conversations c
    left join public.artisans a on a.id = c.artisan_id
    where c.id = cid and (c.user_id = auth.uid() or a.owner_id = auth.uid()));
$$;

drop policy if exists "conv_member_select" on public.conversations;
create policy "conv_member_select" on public.conversations for select to authenticated
  using (public.can_access_conv(id));
drop policy if exists "msg_member_select" on public.messages;
create policy "msg_member_select" on public.messages for select to authenticated
  using (public.can_access_conv(conversation_id));

-- mulai (atau buka lagi) percakapan
create or replace function public.start_conversation(p_kind text, p_artisan uuid default null)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_id uuid; v_name text; v_owner uuid;
begin
  if auth.uid() is null then raise exception 'Harus login'; end if;
  select coalesce(full_name, split_part(email,'@',1)) into v_name from public.profiles where id = auth.uid();
  if p_kind = 'shop' then
    select owner_id into v_owner from public.artisans where id = p_artisan;
    if not found then raise exception 'Toko tidak ditemukan'; end if;
    if v_owner is null then raise exception 'Toko ini belum punya pengelola, hubungi admin'; end if;
    if v_owner = auth.uid() then raise exception 'Tidak bisa chat dengan tokomu sendiri'; end if;
    select id into v_id from public.conversations where kind = 'shop' and user_id = auth.uid() and artisan_id = p_artisan;
    if v_id is null then
      insert into public.conversations (kind, user_id, artisan_id, user_name, user_read_at)
      values ('shop', auth.uid(), p_artisan, v_name, now()) returning id into v_id;
    end if;
  elsif p_kind = 'support' then
    select id into v_id from public.conversations where kind = 'support' and user_id = auth.uid();
    if v_id is null then
      insert into public.conversations (kind, user_id, user_name, user_read_at)
      values ('support', auth.uid(), v_name, now()) returning id into v_id;
    end if;
  else
    raise exception 'Jenis percakapan tidak valid';
  end if;
  return v_id;
end; $$;

create or replace function public.send_message(p_conv uuid, p_body text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare c public.conversations; v_owner uuid; v_role text; v_id uuid; v_body text := trim(coalesce(p_body, ''));
begin
  if auth.uid() is null then raise exception 'Harus login'; end if;
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'Pesan 1-2000 karakter'; end if;
  select * into c from public.conversations where id = p_conv;
  if not found then raise exception 'Percakapan tidak ditemukan'; end if;
  select owner_id into v_owner from public.artisans where id = c.artisan_id;
  if c.user_id = auth.uid() then v_role := 'buyer';
  elsif v_owner = auth.uid() then v_role := 'maker';
  end if;
  insert into public.messages (conversation_id, sender_id, sender_role, body) values (p_conv, auth.uid(), v_role, v_body) returning id into v_id;
  update public.conversations set last_message = left(v_body, 140), last_sender_role = v_role, last_message_at = now(),
    user_read_at = case when v_role = 'buyer' then now() else user_read_at end,
    maker_read_at = case when v_role = 'maker' then now() else maker_read_at end
  where id = p_conv;
  return v_id;
end; $$;

create or replace function public.mark_read(p_conv uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare c public.conversations; v_owner uuid;
begin
  select * into c from public.conversations where id = p_conv;
  if not found then return; end if;
  select owner_id into v_owner from public.artisans where id = c.artisan_id;
  if c.user_id = auth.uid() then update public.conversations set user_read_at = now() where id = p_conv;
  elsif v_owner = auth.uid() then update public.conversations set maker_read_at = now() where id = p_conv;
  end if;
end; $$;

-- Realtime
do $$ begin
  begin alter publication supabase_realtime add table public.messages; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.conversations; exception when duplicate_object then null; end;
end $$;

-- hak eksekusi fungsi
revoke execute on function public.choose_role(text, text), public.maker_orders(), public.maker_set_item_status(uuid, text),
  public.can_access_conv(uuid), public.start_conversation(text, uuid), public.send_message(uuid, text), public.mark_read(uuid)
  from public, anon;
grant execute on function public.choose_role(text, text), public.maker_orders(), public.maker_set_item_status(uuid, text),
  public.can_access_conv(uuid), public.start_conversation(text, uuid), public.send_message(uuid, text), public.mark_read(uuid)
  to authenticated;
