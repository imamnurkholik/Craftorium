import { icon, LOGO } from "./icons.js";
import { pinBoxes } from "./pinboxes.js";
import { rupiah, esc, fmtDate, toast, initials } from "./ui.js";
import { listCategories, listArtisans } from "./api.js";
import { mountChat, countUnread } from "./chat.js";
import { variantEditor } from "./variants-editor.js";
import { variantRows, priceRange, shipOf, payOf, PAY_STATUS } from "./checkout-options.js";
import {
  configured, logoutAdmin, adminStats, adminUsers, adminProducts, saveProduct, uploadProductImage,
  deleteProduct, adminOrders, adminUpdateUser, adminDeleteUser, adminApplications, adminReviewApplication, setOrderStatus, changePin, chatAdapterAdmin, getPaySettings, savePaySettings, setPaymentStatus,
} from "./admin-api.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const TITLES = { ringkasan: "Ringkasan", pengguna: "Pengguna", maker: "Pendaftaran Maker", produk: "Produk", pesanan: "Pesanan", pesan: "Pesan", pengaturan: "Pengaturan" };
const NAV = { ringkasan: ["dashboard", "Ringkasan"], pengguna: ["users", "Pengguna"], maker: ["store", "Maker"], produk: ["package", "Produk"], pesanan: ["truck", "Pesanan"], pesan: ["chat", "Pesan"], pengaturan: ["shield", "Pengaturan"] };
const STATUSES = ["baru", "diproses", "dikirim", "selesai", "batal"];
let cats = [], artisans = [], chatApi = null;

export async function startAdmin() {
  $("#logo").innerHTML = LOGO;
  $$(".side a[data-r]").forEach((a) => { const [ic, t] = NAV[a.dataset.r]; a.innerHTML = icon(ic) + t + (a.dataset.r === "pesan" ? `<b class="nav-dot" id="dot-pesan" hidden></b>` : a.dataset.r === "maker" ? `<b class="nav-dot" id="dot-maker" hidden></b>` : ""); });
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
  countPending();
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
  try { await ({ ringkasan, pengguna, maker, produk, pesanan, pesan, pengaturan })[name](box); }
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
const ROLE_LABEL = { customer: "Pembeli", maker: "Maker", admin: "Admin" };
const MS_LABEL = { none: "belum mengisi", pending: "menunggu persetujuan", approved: "disetujui", rejected: "ditolak" };

async function pengguna(box) {
  const rows = await adminUsers();
  box.innerHTML = rows.length ? `<div class="table-wrap"><table><thead><tr><th>Pengguna</th><th>Peran</th><th>Email</th><th>Telepon</th><th>Bergabung</th><th></th></tr></thead><tbody>
    ${rows.map((u) => `<tr><td><div style="display:flex;align-items:center;gap:10px"><div class="avatar" style="width:36px;height:36px;font-size:.75rem">${esc(initials(u.full_name || u.email))}</div><b>${esc(u.full_name || "-")}</b></div></td>
      <td><span class="status">${esc(ROLE_LABEL[u.role] || u.role || "Pembeli")}</span>${u.role === "maker" && u.maker_status && u.maker_status !== "approved" ? `<br><small style="color:var(--muted)">${esc(MS_LABEL[u.maker_status] || "")}</small>` : ""}</td>
      <td>${esc(u.email || "-")}</td><td>${esc(u.phone || "-")}</td><td>${fmtDate(u.created_at)}</td>
      <td>${u.role === "admin" ? "" : `<div class="row-actions"><button class="btn btn-outline btn-sm" data-uedit="${esc(u.id)}" aria-label="Ubah pengguna">${icon("edit")}</button><button class="btn btn-danger btn-sm" data-udel="${esc(u.id)}" aria-label="Hapus pengguna">${icon("trash")}</button></div>`}</td></tr>`).join("")}
    </tbody></table></div>` : `<div class="empty">Belum ada pengguna.</div>`;
  box.querySelectorAll("[data-uedit]").forEach((b) => b.onclick = () => userForm(rows.find((u) => u.id === b.dataset.uedit)));
  box.querySelectorAll("[data-udel]").forEach((b) => b.onclick = () => userDelete(rows.find((u) => u.id === b.dataset.udel)));
}

function userForm(u) {
  const f = $("#pmBody");
  f.innerHTML = `<h3 style="color:var(--b900);margin-bottom:6px">Ubah pengguna</h3>
    <p style="color:var(--muted);font-size:.88rem;margin-bottom:16px">${esc(u.email || "")}</p>
    <div class="msg" id="umsg" role="alert"></div>
    <form id="uf" class="form-grid" novalidate>
      <div class="field full"><label for="uname">Nama lengkap</label><input class="input" id="uname" value="${esc(u.full_name || "")}" required></div>
      <div class="field"><label for="uphone">Telepon</label><input class="input" id="uphone" value="${esc(u.phone || "")}" placeholder="08xxxxxxxxxx"></div>
      <div class="field"><label for="urole">Peran</label><select class="input" id="urole"><option value="customer" ${u.role !== "maker" ? "selected" : ""}>Pembeli</option><option value="maker" ${u.role === "maker" ? "selected" : ""}>Maker</option></select></div>
      <p class="full" style="font-size:.82rem;color:var(--muted);margin:0">Mengubah peran menjadi Maker langsung menyetujui akun itu dan mengaktifkan tokonya. Mengubah Maker menjadi Pembeli menyembunyikan tokonya.</p>
      <div class="full" style="display:flex;gap:10px;justify-content:flex-end"><button type="button" class="btn btn-outline" id="ucancel">Batal</button><button class="btn btn-primary" type="submit">Simpan perubahan</button></div>
    </form>`;
  $("#pm").classList.add("on");
  $("#ucancel").onclick = () => $("#pm").classList.remove("on");
  $("#uf").onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.submitter; btn.disabled = true;
    try {
      await adminUpdateUser(u.id, { full_name: $("#uname").value.trim(), phone: $("#uphone").value.trim(), role: $("#urole").value });
      $("#pm").classList.remove("on"); toast("Perubahan pengguna disimpan"); route(); countPending();
    } catch (err) { const m = $("#umsg"); m.textContent = err.message || String(err); m.className = "msg show err"; btn.disabled = false; }
  };
}

async function userDelete(u) {
  const extra = u.role === "maker" ? "\n\nToko dan semua produk milik maker ini juga akan dihapus." : "";
  if (!confirm(`Hapus akun ${u.full_name || u.email}? Pesanan, keranjang, dan percakapannya ikut terhapus dan tidak bisa dikembalikan.${extra}`)) return;
  try { await adminDeleteUser(u.id); toast("Akun dihapus"); route(); countPending(); } catch (e) { toast(e.message || String(e)); }
}

/* ---------- pendaftaran maker ---------- */
async function countPending() {
  try {
    const { rows } = await adminApplications("pending");
    const d = $("#dot-maker"); if (d) { d.textContent = rows.length; d.hidden = rows.length === 0; }
  } catch {}
}

const APP_LABEL = { pending: "menunggu", approved: "disetujui", rejected: "ditolak" };
const APP_CLASS = { pending: "baru", approved: "selesai", rejected: "batal" };
let appFilter = "pending";

async function maker(box) {
  const { rows, mail_configured } = await adminApplications(appFilter);
  const tabs = [["pending", "Menunggu"], ["approved", "Disetujui"], ["rejected", "Ditolak"], ["", "Semua"]];
  box.innerHTML = `${mail_configured || !configured ? "" : `<div class="demo-banner" style="border-radius:12px;margin-bottom:14px">Email notifikasi belum aktif. Keputusan tetap tersimpan, tetapi email ke maker belum terkirim sampai SMTP_USER dan SMTP_PASS diatur di Supabase (lihat README).</div>`}
    <div class="tabs" style="margin-bottom:14px;max-width:460px">${tabs.map(([k, t]) => `<button type="button" class="${appFilter === k ? "on" : ""}" data-f="${k}">${t}</button>`).join("")}</div>
    ${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Toko</th><th>Pemilik</th><th>Kategori</th><th>Kota</th><th>Masuk</th><th>Status</th><th></th></tr></thead><tbody>
    ${rows.map((a) => `<tr><td><b>${esc(a.shop_name)}</b></td><td>${esc(a.owner_name)}<br><small style="color:var(--muted)">${esc(a.email || "")}</small></td><td>${esc(a.category)}</td><td>${esc(a.city)}</td><td>${fmtDate(a.created_at)}</td>
      <td><span class="status ${APP_CLASS[a.status]}">${APP_LABEL[a.status]}</span></td><td><button class="btn btn-outline btn-sm" data-app="${esc(a.user_id)}">Tinjau</button></td></tr>`).join("")}
    </tbody></table></div>` : `<div class="empty">Tidak ada pendaftaran ${appFilter ? APP_LABEL[appFilter] : ""}.</div>`}`;
  box.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => { appFilter = b.dataset.f; route(); });
  box.querySelectorAll("[data-app]").forEach((b) => b.onclick = () => appDetail(rows.find((a) => a.user_id === b.dataset.app)));
  const d = $("#dot-maker"); if (d && appFilter === "pending") { d.textContent = rows.length; d.hidden = rows.length === 0; }
}

function appDetail(a) {
  const row = (l, v) => `<div style="display:grid;grid-template-columns:130px 1fr;gap:8px;padding:8px 0;border-bottom:1px solid var(--line,#eee)"><span style="color:var(--muted)">${l}</span><span>${v}</span></div>`;
  const link = a.social_url ? `<a href="${esc(a.social_url)}" target="_blank" rel="noopener noreferrer">${esc(a.social_url)}</a>` : "-";
  const f = $("#pmBody");
  f.innerHTML = `<h3 style="color:var(--b900);margin-bottom:12px">${esc(a.shop_name)} <span class="status ${APP_CLASS[a.status]}">${APP_LABEL[a.status]}</span></h3>
    ${row("Pemilik", esc(a.owner_name))}${row("Email", esc(a.email || "-"))}${row("WhatsApp", esc(a.phone))}${row("Kota", esc(a.city))}${row("Kategori", esc(a.category))}
    ${row("Deskripsi", esc(a.description))}${row("Sosmed / portofolio", link)}${a.admin_note ? row("Catatan admin", esc(a.admin_note)) : ""}
    <div class="msg" id="amsg" role="alert" style="margin-top:12px"></div>
    ${a.status === "approved" ? "" : `<div class="field" style="margin-top:14px"><label for="anote">Catatan untuk maker ${a.status === "pending" ? "(wajib jika ditolak)" : ""}</label><textarea class="input" id="anote" placeholder="Mis. Mohon lengkapi tautan portofolio"></textarea></div>`}
    <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:14px;flex-wrap:wrap"><button class="btn btn-outline" id="aclose" type="button">Tutup</button>
    ${a.status !== "rejected" && a.status !== "approved" ? `<button class="btn btn-danger" id="arej" type="button">Tolak</button>` : ""}
    ${a.status !== "approved" ? `<button class="btn btn-primary" id="aok" type="button">Setujui</button>` : ""}</div>`;
  $("#pm").classList.add("on");
  $("#aclose").onclick = () => $("#pm").classList.remove("on");
  const decide = async (decision, btn) => {
    const all = f.querySelectorAll("button"); all.forEach((x) => x.disabled = true);
    try {
      const r = await adminReviewApplication(a.user_id, decision, $("#anote")?.value.trim() || "");
      $("#pm").classList.remove("on");
      const m = r.mail || {};
      toast(decision === "approved" ? "Maker disetujui" : "Pendaftaran ditolak");
      if (!m.sent && !m.demo) setTimeout(() => toast(m.configured ? "Keputusan tersimpan, tetapi email gagal terkirim" : "Keputusan tersimpan. Email belum aktif (SMTP belum diatur)"), 1800);
      else if (m.sent) setTimeout(() => toast("Email pemberitahuan terkirim ke maker"), 1800);
      route(); countPending();
    } catch (err) { const el = $("#amsg"); el.textContent = err.message || String(err); el.className = "msg show err"; all.forEach((x) => x.disabled = false); }
  };
  $("#aok")?.addEventListener("click", () => decide("approved"));
  $("#arej")?.addEventListener("click", () => decide("rejected"));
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
