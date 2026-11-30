# Craftorium Web

Versi web dari desain Figma **Project 2 – Kelompok 4** (link Figma hanya untuk referensi).

- `/` landing: menu informasi + tombol Masuk/Daftar, animasi per section
- `/login` masuk/daftar email + Google (Supabase Auth)
- `/beranda` aplikasi (Beranda, Jelajah, Pengrajin, Keranjang, Profil) seperti UI Figma
- `/admin` halaman admin (hanya akun ber-role `admin`): pengguna, produk, pesanan
- Stack: HTML/CSS/JS statis (tanpa build), Supabase (Auth + Postgres + RLS), Vercel

Tanpa konfigurasi Supabase situs berjalan di **mode demo** (data di browser).

## 1. Supabase
1. Buat project di supabase.com.
2. SQL Editor → tempel isi `supabase/schema.sql` → Run (tabel, RLS, data awal).
3. Authentication → Providers → **Google**: aktifkan, isi Client ID/Secret dari Google Cloud Console
   (Authorized redirect URI = `https://<project-ref>.supabase.co/auth/v1/callback`).
4. Authentication → URL Configuration: Site URL = URL Vercel kamu; Redirect URLs tambahkan
   `https://<domain-vercel>/**` dan `http://localhost:3000/**`.
5. Daftar sekali di website, lalu jadikan admin (SQL Editor):
   `update public.profiles set role='admin' where email='emailkamu@gmail.com';`
6. Settings → API: salin **Project URL** dan **anon public key**.

## 2. GitHub (repo sendiri)
```bash
cd craftorium-web
git init && git add . && git commit -m "Craftorium web"
gh repo create craftorium-web --public --source=. --push
```

## 3. Vercel
1. vercel.com → Add New Project → import repo tadi (Framework: Other; `vercel.json` sudah mengatur build & output).
2. Environment Variables: `SUPABASE_URL`, `SUPABASE_ANON_KEY`.
3. Deploy. Setiap `git push` otomatis redeploy.

## Uji lokal
Isi nilai di `public/assets/js/config.js`, lalu `npm run dev` → http://localhost:3000
