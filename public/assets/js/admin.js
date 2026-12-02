import { icon, LOGO } from "./icons.js";
import { pinBoxes } from "./pinboxes.js";
import { rupiah, esc, fmtDate, toast, initials } from "./ui.js";
import {
  configured, signOut, adminStats, adminUsers, setUserRole, listProducts, listCategories, listArtisans,
  saveProduct, uploadProductImage, deleteProduct, adminOrders, setOrderStatus, adminSetPin,
} from "./api.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const TITLES = { ringkasan: "Ringkasan", pengguna: "Pengguna", produk: "Produk", pesanan: "Pesanan", pengaturan: "Pengaturan" };
const NAV = { ringkasan: ["dashboard", "Ringkasan"], pengguna: ["users", "Pengguna"], produk: ["package", "Produk"], pesanan: ["truck", "Pesanan"], pengaturan: ["shield", "Pengaturan"] };
const STATUSES = ["baru", "diproses", "dikirim", "selesai", "batal"];
let me = null, cats = [], artisans = [];

export async function startAdmin(user) {
  me = user;
  $("#logo").innerHTML = LOGO;
  $$(".side a[data-r]").forEach((a) => { const [ic, t] = NAV[a.dataset.r]; a.innerHTML = icon(ic) + t; });
  $("#toApp").innerHTML = icon("home") + "Lihat Aplikasi";
  $("#logout").innerHTML = icon("logout") + "Keluar";
  $("#logout").onclick = async () => { try { sessionStorage.removeItem("cr_pin_ok"); } catch {} await signOut(); location.href = "/"; };
  $("#me").textContent = me.name + " · " + me.email;
  $("#demoNote").hidden = configured;
  [cats, artisans] = await Promise.all([listCategories(), listArtisans()]);
  addEventListener("hashchange", route);
  route();
}

async function route() {
  const r = location.hash.replace("#/", "") || "ringkasan";
  const name = TITLES[r] ? r : "ringkasan";
  $$(".side a[data-r]").forEach((a) => a.classList.toggle("on", a.dataset.r === name));
  $("#pageTitle").textContent = TITLES[name];
  const box = $("#content");
  box.innerHTML = `<div class="empty">Memuat…</div>`;
  try { await ({ ringkasan, pengguna, produk, pesanan, pengaturan })[name](box); }
  catch (e) { console.error(e); box.innerHTML = `<div class="empty">Gagal memuat: ${esc(e.message || e)}</div>`; }
}

/* ---------- ringkasan ---------- */
async function ringkasan(box) {
  const s = await adminStats();
  const card = (l, v) => `<div class="stat"><span>${l}</span><b>${v}</b></div>`;
  box.innerHTML = `<div class="stats">${card("Total pengguna", s.users)}${card("Produk", s.products)}${card("Pesanan", s.orders)}${card("Pendapatan", rupiah(s.revenue))}</div>
    <div class="panel"><h3 style="color:var(--b900);margin-bottom:6px">Selamat datang, ${esc(me.name)}</h3>
    <p style="color:var(--muted);font-size:.92rem">Kelola akun pengguna dan role admin, tambah atau ubah produk, serta perbarui status pesanan dari menu di samping.</p></div>`;
}

/* ---------- pengguna ---------- */
async function pengguna(box) {
  const rows = await adminUsers();
  box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Pengguna</th><th>Email</th><th>Bergabung</th><th>Role</th></tr></thead><tbody>
    ${rows.map((u) => `<tr><td><div style="display:flex;align-items:center;gap:10px"><div class="avatar" style="width:36px;height:36px;font-size:.75rem">${esc(initials(u.full_name || u.email))}</div><b>${esc(u.full_name || "-")}</b></div></td>
      <td>${esc(u.email || "-")}</td><td>${fmtDate(u.created_at)}</td>
      <td><select class="select" data-uid="${esc(u.id)}" ${u.id === me.id ? "disabled title='Tidak bisa mengubah role sendiri'" : ""}>
        <option value="customer" ${u.role === "customer" ? "selected" : ""}>Pelanggan</option><option value="admin" ${u.role === "admin" ? "selected" : ""}>Admin</option></select></td></tr>`).join("")}
    </tbody></table></div>`;
  box.querySelectorAll("select[data-uid]").forEach((s) => s.onchange = async () => {
    try { await setUserRole(s.dataset.uid, s.value); toast("Role diperbarui"); } catch (e) { toast(e.message); route(); }
  });
}

/* ---------- produk ---------- */
async function produk(box) {
  const rows = await listProducts({ includeInactive: true });
  box.innerHTML = `<div style="display:flex;justify-content:flex-end;margin-bottom:14px"><button class="btn btn-primary" id="addP">${icon("plus")} Tambah Produk</button></div>
    <div class="table-wrap"><table><thead><tr><th>Produk</th><th>Kategori</th><th>Pengrajin</th><th>Harga</th><th>Status</th><th></th></tr></thead><tbody>
    ${rows.map((p) => `<tr><td><b>${esc(p.name)}</b>${p.featured ? ` <span class="status baru">unggulan</span>` : ""}</td>
      <td>${esc(cats.find((c) => c.slug === p.category)?.name || "-")}</td><td>${esc(p.artisan?.name || "-")}</td>
      <td>${rupiah(p.price)}</td><td><span class="status ${p.active === false ? "batal" : "selesai"}">${p.active === false ? "nonaktif" : "aktif"}</span></td>
      <td><div class="row-actions"><button class="btn btn-outline btn-sm" data-edit="${esc(p.id)}">${icon("edit")}</button><button class="btn btn-danger btn-sm" data-del="${esc(p.id)}">${icon("trash")}</button></div></td></tr>`).join("") || `<tr><td colspan="6"><div class="empty" style="border:0">Belum ada produk.</div></td></tr>`}
    </tbody></table></div>`;
  $("#addP").onclick = () => productForm();
  box.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => productForm(rows.find((p) => p.id === b.dataset.edit)));
  box.querySelectorAll("[data-del]").forEach((b) => b.onclick = async () => {
    if (!confirm("Hapus produk ini?")) return;
    try { await deleteProduct(b.dataset.del); toast("Produk dihapus"); route(); } catch (e) { toast(e.message); }
  });
}

function productForm(p = {}) {
  const f = $("#pmBody");
  f.innerHTML = `<h3 style="color:var(--b900);margin-bottom:16px">${p.id ? "Ubah" : "Tambah"} Produk</h3>
    <form id="pf" class="form-grid">
      <div class="field full"><label>Nama produk</label><input class="input" name="name" required value="${esc(p.name || "")}"></div>
      <div class="field"><label>Harga (Rp)</label><input class="input" name="price" type="number" min="0" required value="${p.price ?? ""}"></div>
      <div class="field"><label>Rating</label><input class="input" name="rating" type="number" step="0.1" min="0" max="5" value="${p.rating ?? 4.8}"></div>
      <div class="field"><label>Kategori</label><select class="input" name="category">${cats.map((c) => `<option value="${esc(c.slug)}" ${p.category === c.slug ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
      <div class="field"><label>Pengrajin</label><select class="input" name="artisan_id"><option value="">—</option>${artisans.map((a) => `<option value="${esc(a.id)}" ${(p.artisan?.id || p.artisan_id) === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div>
      <div class="field full"><label>Varian / ukuran (pisahkan koma)</label><input class="input" name="variants" placeholder="S, M, L, XL" value="${esc((p.variants || []).join(", "))}"></div>
      <div class="field full"><label>Gambar produk</label>
        <input type="hidden" name="image_url" value="${esc(p.image_url || "")}">
        <div class="img-up">
          <div class="img-prev" id="imgPrev">${p.image_url ? `<img src="${esc(p.image_url)}" alt="">` : "Belum ada gambar"}</div>
          <div class="img-act">
            <label class="btn btn-outline btn-sm" for="imgFile">Pilih gambar</label>
            <input id="imgFile" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
            <button type="button" class="btn btn-ghost btn-sm" id="imgClear" ${p.image_url ? "" : "hidden"}>Hapus gambar</button>
            <small id="imgNote">JPG, PNG, atau WebP. Otomatis diperkecil.</small>
          </div>
        </div></div>
      <div class="field full"><label>Deskripsi</label><textarea class="input" name="description">${esc(p.description || "")}</textarea></div>
      <label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" name="featured" ${p.featured ? "checked" : ""}> Produk unggulan</label>
      <label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" name="active" ${p.active === false ? "" : "checked"}> Aktif (tampil di toko)</label>
      <div class="full" style="display:flex;gap:10px;justify-content:flex-end;margin-top:6px"><button type="button" class="btn btn-outline" id="pcancel">Batal</button><button class="btn btn-primary" type="submit">Simpan</button></div>
    </form>`;
  $("#pm").classList.add("on");
  $("#pcancel").onclick = () => $("#pm").classList.remove("on");
  let pending = null;           // file gambar baru yang dipilih (diunggah saat Simpan)
  let previewUrl = null;
  const setPreview = (src) => {
    $("#imgPrev").innerHTML = src ? `<img src="${esc(src)}" alt="Pratinjau">` : "Belum ada gambar";
    $("#imgClear").hidden = !src;
  };
  $("#imgFile").onchange = (e) => {
    const file = e.target.files[0]; if (!file) return;
    if (!file.type.startsWith("image/")) { toast("File harus berupa gambar"); e.target.value = ""; return; }
    if (file.size > 15 * 1024 * 1024) { toast("Ukuran gambar maksimal 15 MB"); e.target.value = ""; return; }
    pending = file;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    setPreview(previewUrl);
    $("#imgNote").textContent = file.name;
  };
  $("#imgClear").onclick = () => {
    pending = null; $("#imgFile").value = ""; $("#pf").image_url.value = "";
    setPreview(""); $("#imgNote").textContent = "JPG, PNG, atau WebP. Otomatis diperkecil.";
  };
  $("#pf").onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    btn.disabled = true; const label = btn.textContent; btn.textContent = pending ? "Mengunggah…" : "Menyimpan…";
    try {
      if (pending) e.target.image_url.value = await uploadProductImage(pending);
      const d = Object.fromEntries(new FormData(e.target));
      d.featured = e.target.featured.checked; d.active = e.target.active.checked; d.id = p.id;
      await saveProduct(d);
      $("#pm").classList.remove("on"); toast("Produk disimpan"); route();
    } catch (err) { toast(err.message || "Gagal menyimpan"); }
    finally { btn.disabled = false; btn.textContent = label; }
  };
}

/* ---------- pesanan ---------- */
async function pesanan(box) {
  const rows = await adminOrders();
  box.innerHTML = rows.length ? `<div class="table-wrap"><table><thead><tr><th>Pesanan</th><th>Pelanggan</th><th>Item</th><th>Total</th><th>Status</th></tr></thead><tbody>
    ${rows.map((o) => `<tr><td><b>#${esc(String(o.id).slice(0, 8))}</b><div style="font-size:.78rem;color:var(--muted)">${fmtDate(o.created_at)}</div></td>
      <td>${esc(o.user_email || "-")}</td>
      <td style="max-width:260px;font-size:.82rem">${(o.items || []).map((i) => `${i.qty}× ${esc(i.product_name)}${i.variant ? " (" + esc(i.variant) + ")" : ""}${i.note ? ` <i style="color:var(--muted)">— ${esc(i.note)}</i>` : ""}`).join("<br>")}</td>
      <td><b>${rupiah(o.total)}</b>${o.voucher ? `<div style="font-size:.75rem;color:var(--ok)">${esc(o.voucher)}</div>` : ""}</td>
      <td><select class="select" data-oid="${esc(o.id)}">${STATUSES.map((s) => `<option ${o.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></td></tr>`).join("")}
    </tbody></table></div>` : `<div class="empty">Belum ada pesanan.</div>`;
  box.querySelectorAll("select[data-oid]").forEach((s) => s.onchange = async () => {
    try { await setOrderStatus(s.dataset.oid, s.value); toast("Status diperbarui"); } catch (e) { toast(e.message); route(); }
  });
}

/* ---------- pengaturan: ganti PIN ---------- */
async function pengaturan(box) {
  box.innerHTML = `<form class="panel" id="pinChange" style="max-width:460px" novalidate autocomplete="off">
    <h3 style="color:var(--b900);margin-bottom:4px">Ganti PIN admin</h3>
    <p style="color:var(--muted);font-size:.9rem;margin-bottom:20px">PIN 6 angka ini diminta setiap kali halaman /admincraft dibuka.</p>
    <div class="msg" id="pcMsg" role="alert"></div>
    <div class="pin-group"><label>PIN lama</label><div class="pin-boxes" data-pin="old"></div></div>
    <div class="pin-group"><label>PIN baru</label><div class="pin-boxes" data-pin="pin"></div></div>
    <div class="pin-group"><label>Konfirmasi PIN baru</label><div class="pin-boxes" data-pin="confirm"></div></div>
    <button class="btn btn-primary" id="pcSubmit" type="submit" disabled>Simpan PIN baru</button></form>`;
  const refresh = () => { $("#pcSubmit").disabled = !(old.value.length === 6 && pin.value.length === 6 && confirm.value.length === 6); };
  const old = pinBoxes(box.querySelector('[data-pin="old"]'), refresh);
  const pin = pinBoxes(box.querySelector('[data-pin="pin"]'), refresh);
  const confirm = pinBoxes(box.querySelector('[data-pin="confirm"]'), refresh);
  const msg = (t, type = "err") => { const m = $("#pcMsg"); m.textContent = t; m.className = "msg show " + type; };
  $("#pinChange").onsubmit = async (e) => {
    e.preventDefault();
    if (pin.value !== confirm.value) { msg("Konfirmasi PIN tidak sama dengan PIN baru."); confirm.clear(); return; }
    try {
      await adminSetPin(pin.value, confirm.value, old.value);
      msg("PIN berhasil diganti.", "ok"); toast("PIN diganti");
      old.clear(); pin.clear(); confirm.clear(); old.focus();
    } catch (err) { msg(err.message || String(err)); old.clear(); }
  };
}
