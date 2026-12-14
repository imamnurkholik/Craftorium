// Form informasi pendukung pendaftaran maker + layar status (dipakai login, peran, dan halaman maker)
import { esc } from "./ui.js";

export const MAKER_CATEGORIES = ["Keramik & gerabah", "Anyaman & rotan", "Kayu & ukiran", "Tekstil & tenun", "Kulit & aksesori", "Perhiasan", "Kertas & dekorasi", "Lainnya"];

const FIELDS = `
  <div class="field"><label for="mf_shop">Nama toko</label><input class="input" id="mf_shop" name="shop_name" maxlength="60" autocomplete="organization" placeholder="Mis. Bandung Craft Studio"></div>
  <div class="field"><label for="mf_owner">Nama pemilik</label><input class="input" id="mf_owner" name="owner_name" maxlength="80" autocomplete="name" placeholder="Nama sesuai KTP"></div>
  <div class="field"><label for="mf_phone">Nomor WhatsApp</label><input class="input" id="mf_phone" name="phone" inputmode="tel" maxlength="20" autocomplete="tel" placeholder="08xxxxxxxxxx"></div>
  <div class="field"><label for="mf_city">Kota / kabupaten</label><input class="input" id="mf_city" name="city" maxlength="60" placeholder="Mis. Bandung"></div>
  <div class="field"><label for="mf_cat">Kategori produk</label>
    <select class="input" id="mf_cat" name="category"><option value="">Pilih kategori</option>${MAKER_CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join("")}</select></div>
  <div class="field"><label for="mf_desc">Ceritakan tokomu</label><textarea class="input" id="mf_desc" name="description" maxlength="600" placeholder="Apa yang kamu buat, bahan yang dipakai, dan sudah berapa lama berkarya (minimal 30 karakter)"></textarea></div>
  <div class="field"><label for="mf_social">Tautan Instagram / portofolio <span style="font-weight:500;color:var(--muted)">(opsional)</span></label><input class="input" id="mf_social" name="social_url" type="url" maxlength="200" placeholder="https://instagram.com/tokomu"></div>`;

/** Render form ke `root`. `prefill` boleh berisi shop_name, owner_name, dst. */
export function makerForm(root, prefill = {}) {
  root.innerHTML = `<div class="maker-info"><p class="maker-note">Data ini dipakai admin Craftorium untuk memeriksa tokomu. Setelah dikirim, kamu bisa masuk ke halaman maker begitu admin menyetujui.</p>${FIELDS}</div>`;
  const el = (n) => root.querySelector(`[name="${n}"]`);
  for (const [k, v] of Object.entries(prefill)) if (v && el(k)) el(k).value = v;
  return {
    values() {
      const g = (n) => (el(n)?.value || "").trim();
      return { shop_name: g("shop_name"), owner_name: g("owner_name"), phone: g("phone"), city: g("city"), category: g("category"), description: g("description"), social_url: g("social_url") };
    },
    /** Mengembalikan pesan error (string) atau null bila valid. */
    validate() {
      const v = this.values();
      if (v.shop_name.length < 2) return "Isi nama toko.";
      if (v.owner_name.length < 2) return "Isi nama pemilik.";
      if (!/^(\+?62|0)[0-9\s-]{7,16}$/.test(v.phone)) return "Isi nomor WhatsApp yang valid, mis. 081234567890.";
      if (v.city.length < 2) return "Isi kota atau kabupaten.";
      if (!v.category) return "Pilih kategori produk.";
      if (v.description.length < 30) return `Deskripsi minimal 30 karakter (baru ${v.description.length}).`;
      if (v.social_url && !/^https?:\/\/\S+\.\S+/.test(v.social_url)) return "Tautan harus diawali https://";
      return null;
    },
  };
}

/** Layar "menunggu persetujuan" / "ditolak" / sukses kirim. */
export function makerStatusCard({ status, app, email, mail, needsConfirm, justSent }) {
  const sum = app ? `<dl class="maker-sum"><div><dt>Toko</dt><dd>${esc(app.shop_name)}</dd></div><div><dt>Pemilik</dt><dd>${esc(app.owner_name)}</dd></div><div><dt>Kategori</dt><dd>${esc(app.category)} · ${esc(app.city)}</dd></div><div><dt>WhatsApp</dt><dd>${esc(app.phone)}</dd></div></dl>` : "";
  if (status === "rejected") {
    return `<div class="maker-state"><h2>Pendaftaran belum disetujui</h2>
      <p>Admin Craftorium meminta kamu memperbaiki informasinya.</p>
      ${app?.admin_note ? `<blockquote class="maker-quote"><b>Catatan admin</b><br>${esc(app.admin_note)}</blockquote>` : ""}${sum}</div>`;
  }
  const sentLine = mail?.sent
    ? `Kami sudah mengirim email konfirmasi ke <b>${esc(email)}</b>.`
    : `Kami akan mengabari lewat email <b>${esc(email)}</b> setelah admin memutuskan.`;
  return `<div class="maker-state ok"><h2>${justSent ? "Informasi berhasil dikirim" : "Menunggu persetujuan admin"}</h2>
    <p>${justSent ? "Terima kasih! Data tokomu sudah kami terima dan sekarang menunggu persetujuan admin Craftorium." : "Data tokomu sedang diperiksa admin Craftorium. Kamu bisa membuka halaman maker setelah disetujui."}</p>
    <p>${sentLine}${needsConfirm ? " Cek juga email konfirmasi akun dari Craftorium, lalu klik tautannya sebelum masuk." : ""}</p>${sum}</div>`;
}
