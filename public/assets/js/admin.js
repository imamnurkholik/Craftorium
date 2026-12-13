import { icon, LOGO } from "./icons.js";
import { pinBoxes } from "./pinboxes.js";
import { rupiah, esc, fmtDate, toast, initials } from "./ui.js";
import { listCategories, listArtisans } from "./api.js";
import { mountChat, countUnread } from "./chat.js";
import { variantEditor } from "./variants-editor.js";
import { variantRows, priceRange, shipOf, payOf, PAY_STATUS } from "./checkout-options.js";
import {
  configured, logoutAdmin, adminStats, adminUsers, adminProducts, saveProduct, uploadProductImage,
  deleteProduct, adminOrders, setOrderStatus, changePin, chatAdapterAdmin, getPaySettings, savePaySettings, setPaymentStatus,
} from "./admin-api.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const TITLES = { ringkasan: "Ringkasan", pengguna: "Pengguna", produk: "Produk", pesanan: "Pesanan", pesan: "Pesan", pengaturan: "Pengaturan" };
const NAV = { ringkasan: ["dashboard", "Ringkasan"], pengguna: ["users", "Pengguna"], produk: ["package", "Produk"], pesanan: ["truck", "Pesanan"], pesan: ["chat", "Pesan"], pengaturan: ["shield", "Pengaturan"] };
const STATUSES = ["baru", "diproses", "dikirim", "selesai", "batal"];
let cats = [], artisans = [], chatApi = null;

export async function startAdmin() {
  $("#logo").innerHTML = LOGO;
  $$(".side a[data-r]").forEach((a) => { const [ic, t] = NAV[a.dataset.r]; a.innerHTML = icon(ic) + t + (a.dataset.r === "pesan" ? `<b class="nav-dot" id="dot-pesan" hidden></b>` : ""); });
  $("#toApp").innerHTML = icon("home") + "Lihat Aplikasi";
  $("#logout").innerHTML = icon("logout") + "Keluar";
  $("#logout").onclick = () => { logoutAdmin(); location.reload(); };
  $("#me").textContent = "Admin Craftorium";
  $("#demoNote").hidden = configured;
  [cats, artisans] = await Promise.all([listCategories(), listArtisans()]);
  addEventListener("hashchange", route);
  const ad = chatAdapterAdmin();
  const upd = async () => { const n = await countUnread(ad); const d = $("#dot-pesan"); if (d) { d.textContent = n; d.hidden = n === 0; } };
  upd(); ad.subscribe(upd);
  route();
}

async function route() {
  const r = location.hash.replace("#/", "") || "ringkasan";
  const name = TITLES[r] ? r : "ringkasan";
  $$(".side a[data-r]").forEach((a) => a.classList.toggle("on", a.dataset.r === name));
  $("#pageTitle").textContent = TITLES[name];
  const box = $("#content");
  chatApi?.destroy(); chatApi = null;
  box.innerHTML = `<div class="empty">Memuat…</div>`;
  try { await ({ ringkasan, pengguna, produk, pesanan, pesan, pengaturan })[name](box); }
  catch (e) { console.error(e); box.innerHTML = `<div class="empty">Gagal memuat: ${esc(e.message || e)}</div>`; }
}

/* ---------- ringkasan ---------- */
async function ringkasan(box) {
  const s = await adminStats();
  const card = (l, v) => `<div class="stat"><span>${l}</span><b>${v}</b></div>`;
  box.innerHTML = `<div class="stats">${card("Total pengguna", s.users)}${card("Produk", s.products)}${card("Pesanan", s.orders)}${card("Pendapatan", rupiah(s.revenue))}</div>
    <div class="panel"><h3 style="color:var(--b900);margin-bottom:6px">Selamat datang, Admin</h3>
    <p style="color:var(--muted);font-size:.92rem">Tambah atau ubah produk (lengkap dengan gambar), pantau pengguna, dan perbarui status pesanan dari menu di samping.</p></div>`;
}

/* ---------- pesan ---------- */
async function pesan(box) {
  box.innerHTML = `<div id="chatBox"></div>`;
  chatApi = mountChat($("#chatBox"), chatAdapterAdmin(), { emptyHint: "Belum ada percakapan. Pesan dari pembeli dan maker muncul di sini." });
}

/* ---------- pengguna ---------- */
async function pengguna(box) {
  const rows = await adminUsers();
  box.innerHTML = rows.length ? `<div class="table-wrap"><table><thead><tr><th>Pengguna</th><th>Peran</th><th>Email</th><th>Telepon</th><th>Bergabung</th></tr></thead><tbody>
    ${rows.map((u) => `<tr><td><div style="display:flex;align-items:center;gap:10px"><div class="avatar" style="width:36px;height:36px;font-size:.75rem">${esc(initials(u.full_name || u.email))}</div><b>${esc(u.full_name || "-")}</b></div></td>
      <td><span class="status">${esc(u.role || "customer")}</span></td><td>${esc(u.email || "-")}</td><td>${esc(u.phone || "-")}</td><td>${fmtDate(u.created_at)}</td></tr>`).join("")}
    </tbody></table></div>` : `<div class="empty">Belum ada pengguna.</div>`;
}

/* ---------- produk ---------- */
async function produk(box) {
  const rows = await adminProducts();
  box.innerHTML = `<div style="display:flex;justify-content:flex-end;margin-bottom:14px"><button class="btn btn-primary" id="addP">${icon("plus")} Tambah Produk</button></div>
    <div class="table-wrap"><table><thead><tr><th>Produk</th><th>Kategori</th><th>Pengrajin</th><th>Harga</th><th>Status</th><th></th></tr></thead><tbody>
    ${rows.map((p) => `<tr><td><b>${esc(p.name)}</b>${p.featured ? ` <span class="status baru">unggulan</span>` : ""}</td>
      <td>${esc(cats.find((c) => c.slug === p.category)?.name || "-")}</td><td>${esc(p.artisan?.name || "-")}</td>
      <td>${(() => { const r = priceRange(p); return r.min === r.max ? rupiah(r.min) : rupiah(r.min) + " – " + rupiah(r.max); })()}</td><td><span class="status ${p.active === false ? "batal" : "selesai"}">${p.active === false ? "nonaktif" : "aktif"}</span></td>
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
      <div class="field"><label>Harga (Rp)</label><input class="input" name="price" type="number" min="0" value="${p.variants?.length ? "" : (p.price ?? "")}" placeholder="Jika tanpa varian"></div>
      <div class="field"><label>Rating</label><input class="input" name="rating" type="number" step="0.1" min="0" max="5" value="${p.rating ?? 4.8}"></div>
      <div class="field"><label>Kategori</label><select class="input" name="category">${cats.map((c) => `<option value="${esc(c.slug)}" ${p.category === c.slug ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
      <div class="field"><label>Pengrajin</label><select class="input" name="artisan_id"><option value="">—</option>${artisans.map((a) => `<option value="${esc(a.id)}" ${(p.artisan?.id || p.artisan_id) === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div>
      <div class="field full" id="pvar"></div>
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
  const ved = variantEditor($("#pvar"), variantRows(p));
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
      d.variant_rows = ved.rows(); d.featured = e.target.featured.checked; d.active = e.target.active.checked; d.id = p.id;
      await saveProduct(d);
      $("#pm").classList.remove("on"); toast("Produk disimpan"); route();
    } catch (err) { toast(err.message || "Gagal menyimpan"); }
    finally { btn.disabled = false; btn.textContent = label; }
  };
}

/* ---------- pesanan ---------- */
async function pesanan(box) {
  const rows = await adminOrders();
  box.innerHTML = rows.length ? `<div class="table-wrap"><table><thead><tr><th>Pesanan</th><th>Pelanggan</th><th>Item</th><th>Pengiriman</th><th>Pembayaran</th><th>Total</th><th>Status</th></tr></thead><tbody>
    ${rows.map((o) => `<tr><td><b>#${esc(String(o.id).slice(0, 8))}</b><div style="font-size:.78rem;color:var(--muted)">${fmtDate(o.created_at)}</div></td>
      <td>${esc(o.user_email || "-")}</td>
      <td style="max-width:260px;font-size:.82rem">${(o.items || []).map((i) => `${i.qty}× ${esc(i.product_name)}${i.variant ? " (" + esc(i.variant) + ")" : ""}${i.note ? ` <i style="color:var(--muted)">— ${esc(i.note)}</i>` : ""}`).join("<br>")}</td>
      <td style="max-width:220px;font-size:.82rem"><b>${esc(shipOf(o.shipping_method)?.name || "-")}</b>${o.shipping_cost ? " · " + rupiah(o.shipping_cost) : ""}${o.ship_address ? `<br>${esc(o.ship_name || "")} · ${esc(o.ship_phone || "")}<br><span style="color:var(--muted)">${esc(o.ship_address)}</span>` : ""}</td>
      <td style="font-size:.82rem"><b>${esc(payOf(o.payment_method)?.name || "-")}</b>${o.payment_method ? `<br><select class="select" data-pid="${esc(o.id)}" aria-label="Status pembayaran">${Object.entries(PAY_STATUS).map(([k, v]) => `<option value="${k}" ${o.payment_status === k ? "selected" : ""}>${v}</option>`).join("")}</select>` : ""}</td>
      <td><b>${rupiah(o.total)}</b>${o.voucher ? `<div style="font-size:.75rem;color:var(--ok)">${esc(o.voucher)}</div>` : ""}</td>
      <td><select class="select" data-oid="${esc(o.id)}">${STATUSES.map((s) => `<option ${o.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></td></tr>`).join("")}
    </tbody></table></div>` : `<div class="empty">Belum ada pesanan.</div>`;
  box.querySelectorAll("select[data-pid]").forEach((s) => s.onchange = async () => {
    try { await setPaymentStatus(s.dataset.pid, s.value); toast("Status pembayaran diperbarui"); } catch (e) { toast(e.message); route(); }
  });
  box.querySelectorAll("select[data-oid]").forEach((s) => s.onchange = async () => {
    try { await setOrderStatus(s.dataset.oid, s.value); toast("Status diperbarui"); } catch (e) { toast(e.message); route(); }
  });
}

/* ---------- pengaturan: ganti PIN ---------- */
async function pengaturan(box) {
  const st = await getPaySettings().catch(() => ({}));
  box.innerHTML = `<form class="panel" id="payForm" style="max-width:560px;margin-bottom:22px" novalidate>
    <h3 style="color:var(--b900);margin-bottom:4px">Info pembayaran</h3>
    <p style="color:var(--muted);font-size:.9rem;margin-bottom:18px">Ditampilkan ke pembeli setelah checkout dengan metode transfer bank atau QRIS.</p>
    <div class="form-grid">
      <div class="field"><label for="pbn">Nama bank</label><input class="input" id="pbn" maxlength="40" placeholder="Mis. BCA" value="${esc(st.pay_bank_name || "")}"></div>
      <div class="field"><label for="pba">Nomor rekening</label><input class="input" id="pba" maxlength="30" inputmode="numeric" value="${esc(st.pay_bank_account || "")}"></div>
      <div class="field full"><label for="pbh">Atas nama</label><input class="input" id="pbh" maxlength="60" value="${esc(st.pay_bank_holder || "")}"></div>
      <div class="field full"><label>Kode QRIS</label><input type="hidden" id="pqr" value="${esc(st.pay_qris_url || "")}">
        <div class="img-up"><div class="img-prev" id="qrPrev">${st.pay_qris_url ? `<img src="${esc(st.pay_qris_url)}" alt="">` : "Belum ada"}</div>
        <div class="img-act"><label class="btn btn-outline btn-sm" for="qrFile">Pilih gambar QRIS</label><input id="qrFile" type="file" accept="image/jpeg,image/png,image/webp" hidden>
        <button type="button" class="btn btn-ghost btn-sm" id="qrClear" ${st.pay_qris_url ? "" : "hidden"}>Hapus</button></div></div></div>
    </div>
    <button class="btn btn-primary" type="submit" style="margin-top:8px">Simpan info pembayaran</button></form>
    <form class="panel" id="pinChange" style="max-width:460px" novalidate autocomplete="off">
    <h3 style="color:var(--b900);margin-bottom:4px">Ganti PIN admin</h3>
    <p style="color:var(--muted);font-size:.9rem;margin-bottom:20px">PIN 6 angka ini satu-satunya kunci halaman /admincraft. Jaga kerahasiaannya.</p>
    <div class="msg" id="pcMsg" role="alert"></div>
    <div class="pin-group"><label>PIN lama</label><div class="pin-boxes" data-pin="old"></div></div>
    <div class="pin-group"><label>PIN baru</label><div class="pin-boxes" data-pin="pin"></div></div>
    <div class="pin-group"><label>Konfirmasi PIN baru</label><div class="pin-boxes" data-pin="confirm"></div></div>
    <button class="btn btn-primary" id="pcSubmit" type="submit" disabled>Simpan PIN baru</button></form>`;
  let qrFile = null;
  $("#qrFile").onchange = (e) => { const f = e.target.files[0]; if (!f) return; qrFile = f; $("#qrPrev").innerHTML = `<img src="${URL.createObjectURL(f)}" alt="">`; $("#qrClear").hidden = false; };
  $("#qrClear").onclick = () => { qrFile = null; $("#qrFile").value = ""; $("#pqr").value = ""; $("#qrPrev").textContent = "Belum ada"; $("#qrClear").hidden = true; };
  $("#payForm").onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector('button[type="submit"]'); b.disabled = true;
    try {
      const url = qrFile ? await uploadProductImage(qrFile) : $("#pqr").value;
      await savePaySettings({ pay_bank_name: $("#pbn").value.trim(), pay_bank_account: $("#pba").value.trim(), pay_bank_holder: $("#pbh").value.trim(), pay_qris_url: url });
      $("#pqr").value = url; qrFile = null; toast("Info pembayaran disimpan");
    } catch (err) { toast(err.message || "Gagal menyimpan"); }
    finally { b.disabled = false; }
  };
  const refresh = () => { $("#pcSubmit").disabled = !(old.value.length === 6 && pin.value.length === 6 && confirm.value.length === 6); };
  const old = pinBoxes(box.querySelector('[data-pin="old"]'), refresh);
  const pin = pinBoxes(box.querySelector('[data-pin="pin"]'), refresh);
  const confirm = pinBoxes(box.querySelector('[data-pin="confirm"]'), refresh);
  const msg = (t, type = "err") => { const m = $("#pcMsg"); m.textContent = t; m.className = "msg show " + type; };
  $("#pinChange").onsubmit = async (e) => {
    e.preventDefault();
    if (pin.value !== confirm.value) { msg("Konfirmasi PIN tidak sama dengan PIN baru."); confirm.clear(); return; }
    try {
      await changePin(old.value, pin.value, confirm.value);
      msg("PIN berhasil diganti.", "ok"); toast("PIN diganti");
      old.clear(); pin.clear(); confirm.clear(); old.focus();
    } catch (err) { msg(err.message || String(err)); old.clear(); }
  };
}
