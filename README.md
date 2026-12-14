# Craftorium Web

Versi web dari desain Figma **Project 2 – Kelompok 4** (link Figma hanya untuk referensi).

- `/` landing: menu informasi + tombol Masuk/Daftar, animasi per section
- `/login` masuk/daftar email + Google (Supabase Auth)
- `/beranda` aplikasi (Beranda, Jelajah, Pengrajin, Keranjang, Profil) seperti UI Figma
- `/admincraft` halaman admin terpisah, hanya dengan PIN 6 angka (tanpa akun): pengguna, produk (unggah gambar), pesanan, ganti PIN
- Stack: HTML/CSS/JS statis (tanpa build), Supabase (Auth + Postgres + RLS), Vercel

Tanpa konfigurasi Supabase situs berjalan di **mode demo** (data di browser).

## 1. Supabase
1. Buat project di supabase.com.
2. SQL Editor → tempel isi `supabase/schema.sql` → Run (tabel, RLS, data awal), lalu `supabase/maker_chat.sql` (peran maker, toko milik maker, chat realtime) dan `supabase/checkout_variants.sql` (harga per varian, checkout dengan pengiriman & pembayaran).
3. Authentication → Providers → **Google**: aktifkan, isi Client ID/Secret dari Google Cloud Console
   (Authorized redirect URI = `https://<project-ref>.supabase.co/auth/v1/callback`).
4. Authentication → URL Configuration: Site URL = URL Vercel kamu; Redirect URLs tambahkan
   `https://<domain-vercel>/**` dan `http://localhost:3000/**`.
5. Deploy Edge Function admin (halaman `/admincraft`): `supabase functions deploy admin-api --no-verify-jwt`.
   PIN awal **202020** — segera ganti lewat menu Pengaturan di `/admincraft`.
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


## Peran & chat
- **Pembeli** → `/beranda.html`; **Maker** → `/maker.html` (edit toko, produk, pesanan, chat); **Admin** → `/admincraft` (PIN).
- Daftar email: pilih Pembeli/Maker. Login Google pertama kali: diarahkan ke `/peran.html`.
- Chat realtime lewat Supabase Realtime (tabel `conversations`, `messages`); admin memakai Edge Function `admin-api` (polling 3 detik).

## Harga varian & checkout
- Maker/admin mengisi nama + harga tiap varian; harga di detail produk berubah saat varian dipilih. `products.price` = harga varian terendah.
- Checkout 3 langkah: pengiriman → pembayaran (transfer bank, QRIS, COD) → konfirmasi. Ongkir & total dihitung ulang di server.
- Rekening bank dan kode QRIS diisi admin di `/admincraft` → Pengaturan (tabel `site_settings`).

## Pendaftaran maker (persetujuan admin) & email

- Maker wajib mengisi info toko (nama toko, pemilik, WhatsApp, kota, kategori, deskripsi, tautan sosmed) saat daftar / pilih peran Maker. Status: `pending` → admin setujui/tolak di `/admincraft#/maker`. Selama belum `approved`, maker hanya melihat layar status dan toko tersembunyi.
- Jalankan `supabase/maker_applications.sql` (sudah diterapkan di proyek ini).
- Edge function: `admin-api` (edit/hapus pengguna, tinjau pendaftaran) dan `maker-mail` (email "pendaftaran diterima").
- Email butuh secret di Supabase (Edge Functions → Secrets): `SMTP_USER` (alamat Gmail) dan `SMTP_PASS` ([App Password](https://myaccount.google.com/apppasswords)), opsional `SMTP_FROM_NAME`, `SMTP_HOST`, `SMTP_PORT`. Tanpa secret ini keputusan admin tetap tersimpan, hanya email tidak terkirim.
