-- Pendaftaran maker dengan persetujuan admin
alter table public.profiles add column if not exists maker_status text not null default 'none'
  check (maker_status in ('none','pending','approved','rejected'));
alter table public.artisans add column if not exists active boolean not null default true;

update public.profiles set maker_status='approved' where role='maker' and maker_status='none';

create table if not exists public.maker_applications (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  shop_name text not null,
  owner_name text not null,
  phone text not null,
  city text not null,
  category text not null,
  description text not null check (char_length(description) >= 30),
  social_url text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  receipt_sent_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.maker_applications enable row level security;
drop policy if exists maker_app_select_own on public.maker_applications;
create policy maker_app_select_own on public.maker_applications for select to authenticated using (user_id = auth.uid());
revoke all on public.maker_applications from anon;
revoke insert, update, delete on public.maker_applications from authenticated;

-- maker_status hanya boleh diubah lewat RPC / admin
create or replace function public.protect_maker_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.maker_status is distinct from old.maker_status and auth.uid() is not null
     and coalesce(current_setting('app.maker_change', true), '') <> '1'
     and not public.is_admin() then
    raise exception 'Status maker hanya bisa diubah admin';
  end if;
  return new;
end; $$;
drop trigger if exists trg_protect_maker_status on public.profiles;
create trigger trg_protect_maker_status before update on public.profiles
  for each row execute function public.protect_maker_status();

create or replace function public._upsert_maker_app(p_uid uuid, p_email text, p_shop text, p_owner text, p_phone text,
  p_city text, p_cat text, p_desc text, p_social text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.maker_applications (user_id,email,shop_name,owner_name,phone,city,category,description,social_url,status,admin_note,receipt_sent_at,decided_at,updated_at)
  values (p_uid,p_email,p_shop,p_owner,p_phone,p_city,p_cat,p_desc,nullif(trim(p_social),''),'pending',null,null,null,now())
  on conflict (user_id) do update set shop_name=excluded.shop_name, owner_name=excluded.owner_name, phone=excluded.phone,
    city=excluded.city, category=excluded.category, description=excluded.description, social_url=excluded.social_url,
    status='pending', admin_note=null, receipt_sent_at=null, decided_at=null, updated_at=now();
  perform set_config('app.maker_change','1',true);
  update public.profiles set maker_status='pending', phone=coalesce(nullif(trim(p_phone),''), phone) where id=p_uid;
  insert into public.artisans (name, owner_id, specialty, location, bio, active)
  values (p_shop, p_uid, p_cat, p_city, p_desc, false)
  on conflict (owner_id) do update set name=excluded.name, specialty=excluded.specialty, location=excluded.location, bio=excluded.bio
    where public.artisans.active = false;
end; $$;
revoke all on function public._upsert_maker_app(uuid,text,text,text,text,text,text,text,text) from public, anon, authenticated;

create or replace function public.submit_maker_application(p_shop_name text, p_owner_name text, p_phone text,
  p_city text, p_category text, p_description text, p_social_url text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.profiles;
begin
  if auth.uid() is null then raise exception 'Harus login'; end if;
  select * into r from public.profiles where id = auth.uid();
  if not found or r.role <> 'maker' then raise exception 'Akun ini bukan akun maker'; end if;
  if r.maker_status = 'approved' then raise exception 'Akun maker sudah disetujui'; end if;
  if char_length(trim(coalesce(p_shop_name,''))) < 2 or char_length(trim(coalesce(p_owner_name,''))) < 2
     or char_length(trim(coalesce(p_phone,''))) < 8 or char_length(trim(coalesce(p_city,''))) < 2
     or char_length(trim(coalesce(p_category,''))) < 2 or char_length(trim(coalesce(p_description,''))) < 30 then
    raise exception 'Lengkapi semua informasi (deskripsi minimal 30 karakter)';
  end if;
  perform public._upsert_maker_app(auth.uid(), r.email, trim(p_shop_name), trim(p_owner_name), trim(p_phone),
    trim(p_city), trim(p_category), trim(p_description), p_social_url);
  return jsonb_build_object('status','pending','email',r.email);
end; $$;
revoke all on function public.submit_maker_application(text,text,text,text,text,text,text) from public, anon;
grant execute on function public.submit_maker_application(text,text,text,text,text,text,text) to authenticated;

-- pendaftaran email: info maker dikirim lewat metadata signup
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text := coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email,'@',1));
  v_want text := new.raw_user_meta_data->>'want_role';
  v_chosen boolean := coalesce(v_want in ('maker','customer'), false);
  v_role text := case when v_chosen then v_want else 'customer' end;
  mi jsonb := new.raw_user_meta_data->'maker_info';
  v_desc text;
begin
  insert into public.profiles (id, email, full_name, avatar_url, role, onboarded)
  values (new.id, new.email, v_name, new.raw_user_meta_data->>'avatar_url', v_role, v_chosen)
  on conflict (id) do nothing;
  if v_role = 'maker' and v_chosen then
    v_desc := coalesce(mi->>'description','');
    if mi is not null and char_length(trim(coalesce(mi->>'shop_name',''))) >= 2 and char_length(trim(v_desc)) >= 30 then
      perform public._upsert_maker_app(new.id, new.email, trim(mi->>'shop_name'), coalesce(nullif(trim(mi->>'owner_name'),''), v_name),
        coalesce(mi->>'phone',''), coalesce(mi->>'city',''), coalesce(mi->>'category',''), trim(v_desc), mi->>'social_url');
    else
      insert into public.artisans (name, owner_id, active)
      values (coalesce(nullif(trim(new.raw_user_meta_data->>'shop_name'), ''), v_name || ' Studio'), new.id, false)
      on conflict (owner_id) do nothing;
    end if;
  end if;
  return new;
end; $$;

create or replace function public.choose_role(p_role text, p_shop_name text default null) returns text
language plpgsql security definer set search_path = public as $$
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
    insert into public.artisans (name, owner_id, active)
    values (coalesce(nullif(trim(p_shop_name), ''), coalesce(r.full_name, split_part(r.email,'@',1)) || ' Studio'), auth.uid(), false)
    on conflict (owner_id) do nothing;
  end if;
  return p_role;
end; $$;

-- toko nonaktif tidak tampil publik; produk hanya oleh maker yang disetujui
drop policy if exists artisans_read on public.artisans;
create policy artisans_read on public.artisans for select using (active or owner_id = auth.uid() or public.is_admin());

drop policy if exists products_read on public.products;
create policy products_read on public.products for select using (
  (active and (artisan_id is null or exists (select 1 from public.artisans a where a.id = products.artisan_id and a.active)))
  or public.is_admin());

drop policy if exists products_owner_insert on public.products;
create policy products_owner_insert on public.products for insert to authenticated with check (
  exists (select 1 from public.artisans a join public.profiles p on p.id = a.owner_id
          where a.id = products.artisan_id and a.owner_id = auth.uid() and p.maker_status = 'approved'));
drop policy if exists products_owner_update on public.products;
create policy products_owner_update on public.products for update to authenticated using (
  exists (select 1 from public.artisans a where a.id = products.artisan_id and a.owner_id = auth.uid()))
  with check (exists (select 1 from public.artisans a join public.profiles p on p.id = a.owner_id
          where a.id = products.artisan_id and a.owner_id = auth.uid() and p.maker_status = 'approved'));

drop policy if exists maker_images_insert on storage.objects;
create policy maker_images_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'product-images' and (storage.foldername(name))[1] = 'shops' and (storage.foldername(name))[2] = auth.uid()::text
  and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'maker' and p.maker_status = 'approved'));
