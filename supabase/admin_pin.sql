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
