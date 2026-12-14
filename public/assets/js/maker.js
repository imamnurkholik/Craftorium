import { icon, LOGO } from "./icons.js";
import { rupiah, esc, fmtDate, toast } from "./ui.js";
import {
  configured, getUser, signOut, homeFor, listCategories, myShop, saveShop, myProducts, saveMyProduct, deleteMyProduct,
  uploadShopImage, makerOrders, submitMakerApplication, myMakerApplication, makerSetItemStatus, chatAdapter, startChat,
} from "./api.js";
import { mountChat, countUnread } from "./chat.js";
import { variantEditor } from "./variants-editor.js";
import { variantRows, priceRange, shipOf, payOf, PAY_STATUS } from "./checkout-options.js";
import { subscribeChat } from "./api.js";
import { makerForm, makerStatusCard } from "./maker-form.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const STATUSES = ["baru", "diproses", "dikirim", "selesai", "batal"];
const ROUTES = { toko: ["Toko", "store", "Profil toko"], produk: ["Produk", "package", "Produk toko"], pesanan: ["Pesanan", "truck", "Pesanan masuk"], pesan: ["Pesan", "chat", "Pesan"] };

let user, shop, cats = [], chatApi = null;

(async function init() {
  user = await getUser().catch(() => null);
  if (!user) return location.replace("/login.html");
  if (user.onboarded === false) return location.replace("/peran.html");
  if (user.role !== "maker") return location.replace(user.role === "admin" ? "/beranda.html" : homeFor(user));

  $("#logo").innerHTML = LOGO;
  $("#appNav").innerHTML = Object.entries(ROUTES).map(([r, [t, ic]]) => `<a href="#/${r}" data-r="${r}">${icon(ic)}<span>${t}</span><b class="nav-dot" id="dot-${r}" hidden></b></a>`).join("");
  $("#toShop").innerHTML = icon("compass") + " Lihat sebagai pembeli";
  $("#logout").innerHTML = icon("logout");
  $("#logout").onclick = async () => { await signOut(); location.href = "/login.html"; };

  if (user.makerStatus !== "approved") { $("#appNav").hidden = true; $("#toShop").hidden = true; return gate(); }

  try {
    [shop, cats] = await Promise.all([myShop(user), listCategories()]);
  } catch (e) { $("#content").innerHTML = `<div class="empty">Gagal memuat toko: ${esc(e.message || e)}</div>`; return; }
  if (!shop) { $("#content").innerHTML = `<div class="empty">Tokomu belum dibuat. Hubungi admin Craftorium.</div>`; return; }

  $("#who").textContent = shop.name;
  if (!configured) {
    const b = document.createElement("div"); b.className = "demo-banner"; b.textContent = "Mode demo — data tersimpan di browser ini saja. Hubungkan Supabase untuk data nyata.";
    document.body.prepend(b);
  }
  addEventListener("hashchange", route);
  route();
  watchUnread();
})();

/* titik merah di menu Pesan saat ada chat belum dibaca */
function watchUnread() {
  const ad = chatAdapter(user);
  const upd = async () => { const n = await countUnread(ad); const d = $("#dot-pesan"); if (d) { d.textContent = n; d.hidden = n === 0; } };
  upd(); subscribeChat(upd);
}

async function route() {
  const r = location.hash.replace("#/", "").split("?")[0] || "toko";
  const name = ROUTES[r] ? r : "toko";
  $$("#appNav a").forEach((a) => a.classList.toggle("on", a.dataset.r === name));
  $("#pageTitle").textContent = ROUTES[name][2];
  chatApi?.destroy(); chatApi = null;
  const box = $("#content");
  box.innerHTML = `<div class="empty">Memuat…</div>`;
  try { await ({ toko: viewShop, produk: viewProducts, pesanan: viewOrders, pesan: viewChat })[name](box); }
  catch (e) { console.error(e); box.innerHTML = `<div class="empty">Gagal memuat: ${esc(e.message || e)}</div>`; }
}

/* ---------- pemilih gambar (pratinjau langsung, unggah saat Simpan) ---------- */
function imagePicker(root, { name, label, current, shape = "" }) {
  const id = "f_" + name;
  root.innerHTML = `<label>${label}</label>
    <div class="img-up">
      <div class="img-prev ${shape}" data-prev>${current ? `<img src="${esc(current)}" alt="">` : "Belum ada gambar"}</div>
      <div class="img-act">
        <label class="btn btn-outline btn-sm" for="${id}">Pilih gambar</label>
        <input id="${id}" type="file" accept="image/jpeg,image/png,image/webp" hidden>
        <button type="button" class="btn btn-ghost btn-sm" data-clear ${current ? "" : "hidden"}>Hapus gambar</button>
        <small data-note>JPG, PNG, atau WebP. Otomatis diperkecil.</small>
      </div></div>`;
  const st = { url: current || "", file: null, blob: null };
  const prev = root.querySelector("[data-prev]"), clear = root.querySelector("[data-clear]"), note = root.querySelector("[data-note]");
  const show = (src) => { prev.innerHTML = src ? `<img src="${esc(src)}" alt="Pratinjau">` : "Belum ada gambar"; clear.hidden = !src; };
  root.querySelector("input").onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (!f.type.startsWith("image/")) { toast("File harus berupa gambar"); e.target.value = ""; return; }
    if (f.size > 15 * 1024 * 1024) { toast("Ukuran gambar maksimal 15 MB"); e.target.value = ""; return; }
    st.file = f; if (st.blob) URL.revokeObjectURL(st.blob); st.blob = URL.createObjectURL(f); show(st.blob); note.textContent = f.name;
  };
  clear.onclick = () => { st.file = null; st.url = ""; root.querySelector("input").value = ""; show(""); note.textContent = "JPG, PNG, atau WebP. Otomatis diperkecil."; };
  return { async resolve(max) { return st.file ? uploadShopImage(user, st.file, max) : st.url; } };
}

/* ---------- toko ---------- */
async function viewShop(box) {
  shop = (await myShop(user)) || shop;
  box.innerHTML = `<form class="panel" id="sf" novalidate>
      ${shop.verified ? `<p class="msg ok show" style="margin-bottom:18px">${icon("badge")} Tokomu sudah terverifikasi oleh admin Craftorium.</p>` : ""}
      <div class="form-grid">
        <div class="field full" id="bannerPick"></div>
        <div class="field" id="logoPick"></div>
        <div class="field"><label for="sname">Nama toko</label><input class="input" id="sname" name="name" maxlength="60" required value="${esc(shop.name || "")}"></div>
        <div class="field"><label for="sspec">Keahlian</label><input class="input" id="sspec" name="specialty" maxlength="80" placeholder="Mis. Sablon manual &amp; kaos custom" value="${esc(shop.specialty || "")}"></div>
        <div class="field"><label for="sloc">Lokasi</label><input class="input" id="sloc" name="location" maxlength="80" placeholder="Kota, Provinsi" value="${esc(shop.location || "")}"></div>
        <div class="field full"><label for="sbio">Tentang toko</label><textarea class="input" id="sbio" name="bio" maxlength="600" placeholder="Ceritakan keahlian dan cara kerjamu.">${esc(shop.bio || "")}</textarea></div>
      </div>
      <div style="display:flex;justify-content:flex-end;margin-top:8px"><button class="btn btn-primary" type="submit">Simpan perubahan</button></div>
    </form>`;
  const banner = imagePicker($("#bannerPick"), { name: "banner", label: "Banner toko", current: shop.banner_url });
  const logo = imagePicker($("#logoPick"), { name: "logo", label: "Logo toko", current: shop.logo_url });
  $("#sf").onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]'); btn.disabled = true; btn.textContent = "Menyimpan…";
    try {
      const f = e.target;
      const patch = {
        name: f.elements.name.value, specialty: f.specialty.value, location: f.location.value, bio: f.bio.value,
        banner_url: await banner.resolve(1600), logo_url: await logo.resolve(600),
      };
      await saveShop(user, shop, patch);
      shop = { ...shop, ...patch }; $("#who").textContent = shop.name;
      toast("Toko diperbarui");
    } catch (err) { toast(err.message || "Gagal menyimpan"); }
    finally { btn.disabled = false; btn.textContent = "Simpan perubahan"; }
  };
}

/* ---------- produk ---------- */
async function viewProducts(box) {
  const rows = await myProducts(shop);
  box.innerHTML = `<div style="display:flex;justify-content:flex-end;margin-bottom:14px"><button class="btn btn-primary" id="addP">${icon("plus")} Tambah produk</button></div>
    <div class="table-wrap"><table><thead><tr><th>Produk</th><th>Kategori</th><th>Harga</th><th>Status</th><th></th></tr></thead><tbody>
    ${rows.map((p) => `<tr><td><div style="display:flex;align-items:center;gap:12px">${p.image_url ? `<img src="${esc(p.image_url)}" alt="" style="width:44px;height:44px;border-radius:10px;object-fit:cover">` : `<div class="avatar" style="width:44px;height:44px;border-radius:10px">${icon("package")}</div>`}<b>${esc(p.name)}</b></div></td>
      <td>${esc(cats.find((c) => c.slug === p.category)?.name || "-")}</td><td>${(() => { const r = priceRange(p); return r.min === r.max ? rupiah(r.min) : rupiah(r.min) + " – " + rupiah(r.max); })()}${p.variants?.length ? `<br><small style="color:var(--muted)">${p.variants.length} varian</small>` : ""}</td>
      <td><span class="status ${p.active === false ? "batal" : "selesai"}">${p.active === false ? "nonaktif" : "aktif"}</span></td>
      <td><div class="row-actions"><button class="btn btn-outline btn-sm" data-edit="${esc(p.id)}" aria-label="Ubah">${icon("edit")}</button><button class="btn btn-danger btn-sm" data-del="${esc(p.id)}" aria-label="Hapus">${icon("trash")}</button></div></td></tr>`).join("")
      || `<tr><td colspan="5"><div class="empty" style="border:0">Belum ada produk. Tambahkan produk pertamamu.</div></td></tr>`}
    </tbody></table></div>`;
  $("#addP").onclick = () => productForm();
  box.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => productForm(rows.find((p) => p.id === b.dataset.edit))));
  box.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
    if (!confirm("Hapus produk ini?")) return;
    try { await deleteMyProduct(b.dataset.del); toast("Produk dihapus"); route(); } catch (e) { toast(e.message); }
  }));
}

function productForm(p = {}) {
  $("#pmBody").innerHTML = `<h3 style="color:var(--b900);margin-bottom:16px">${p.id ? "Ubah" : "Tambah"} produk</h3>
    <form id="pf" class="form-grid" novalidate>
      <div class="field full"><label>Nama produk</label><input class="input" name="name" required maxlength="100" value="${esc(p.name || "")}"></div>
      <div class="field"><label>Kategori</label><select class="input" name="category">${cats.map((c) => `<option value="${esc(c.slug)}" ${p.category === c.slug ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
      <div class="field"><label>Harga (Rp)</label><input class="input" name="price" type="number" min="0" value="${p.variants?.length ? "" : (p.price ?? "")}" placeholder="Jika tanpa varian"></div>
      <div class="field full" id="pvar"></div>
      <div class="field full" id="pimg"></div>
      <div class="field full"><label>Deskripsi</label><textarea class="input" name="description" maxlength="1000">${esc(p.description || "")}</textarea></div>
      <label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" name="active" ${p.active === false ? "" : "checked"}> Aktif (tampil di toko)</label>
      <div class="full" style="display:flex;gap:10px;justify-content:flex-end;margin-top:6px"><button type="button" class="btn btn-outline" id="pcancel">Batal</button><button class="btn btn-primary" type="submit">Simpan</button></div>
    </form>`;
  $("#pm").classList.add("on");
  $("#pcancel").onclick = () => $("#pm").classList.remove("on");
  const ved = variantEditor($("#pvar"), variantRows(p));
  const pick = imagePicker($("#pimg"), { name: "pimg", label: "Gambar produk", current: p.image_url });
  $("#pf").onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]'); btn.disabled = true; btn.textContent = "Menyimpan…";
    try {
      const f = e.target;
      await saveMyProduct(shop, {
        id: p.id, name: f.elements.name.value, price: f.price.value, category: f.category.value, variant_rows: ved.rows(),
        description: f.description.value, active: f.active.checked, image_url: await pick.resolve(1200),
      });
      $("#pm").classList.remove("on"); toast("Produk disimpan"); route();
    } catch (err) { toast(err.message || "Gagal menyimpan"); btn.disabled = false; btn.textContent = "Simpan"; }
  };
}

/* ---------- pesanan ---------- */
async function viewOrders(box) {
  const rows = await makerOrders(shop);
  box.innerHTML = rows.length ? `<div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>Pembeli &amp; alamat</th><th>Produk</th><th>Jumlah</th><th>Subtotal</th><th>Pembayaran</th><th>Status</th></tr></thead><tbody>
    ${rows.map((o) => `<tr><td>${fmtDate(o.created_at)}</td><td style="max-width:240px;font-size:.84rem"><b>${esc(o.ship_name || o.buyer_name || "-")}</b>${o.ship_phone ? ` · ${esc(o.ship_phone)}` : ""}${o.ship_address ? `<br><span style="color:var(--muted)">${esc(o.ship_address)}</span>` : ""}<br><small style="color:var(--b600);font-weight:700">${esc(shipOf(o.shipping_method)?.name || "")}</small></td>
      <td><b>${esc(o.product_name)}</b>${o.variant ? `<br><small style="color:var(--muted)">${esc(o.variant)}</small>` : ""}${o.note ? `<br><small style="color:var(--muted)">Catatan: ${esc(o.note)}</small>` : ""}</td>
      <td>${o.qty}</td><td>${rupiah(o.qty * o.price)}</td>
      <td style="font-size:.82rem"><b>${esc(payOf(o.payment_method)?.name || "-")}</b><br><span class="status ${o.payment_status === "lunas" ? "selesai" : o.payment_status === "menunggu_verifikasi" ? "diproses" : "baru"}">${esc(PAY_STATUS[o.payment_status] || "-")}</span></td>
      <td><select class="input" data-item="${esc(o.item_id)}" style="padding:8px 10px;min-width:120px" aria-label="Status pesanan">${STATUSES.map((s) => `<option ${o.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></td></tr>`).join("")}
    </tbody></table></div>` : `<div class="empty">Belum ada pesanan untuk tokomu.</div>`;
  box.querySelectorAll("[data-item]").forEach((s) => (s.onchange = async () => {
    try { await makerSetItemStatus(s.dataset.item, s.value); toast("Status diperbarui"); } catch (e) { toast(e.message); route(); }
  }));
}

/* ---------- pesan ---------- */
async function viewChat(box) {
  box.innerHTML = `<div style="display:flex;justify-content:flex-end;margin-bottom:12px"><button class="btn btn-outline btn-sm" id="toAdmin">${icon("shield")} Hubungi admin</button></div><div id="chatBox"></div>`;
  const ad = chatAdapter(user);
  chatApi = mountChat($("#chatBox"), ad, { emptyHint: "Belum ada pesan dari pembeli. Pesan baru muncul di sini secara langsung." });
  $("#toAdmin").onclick = async () => {
    try { const id = await startChat(user, "support"); await chatApi.refresh(); chatApi.open(id); } catch (e) { toast(e.message); }
  };
}


/* ---------- belum disetujui: isi info / menunggu / ditolak ---------- */
async function gate() {
  $("#pageTitle").textContent = "Pendaftaran maker";
  $("#who").textContent = user.name || "";
  const box = $("#content");
  const app = await myMakerApplication(user).catch(() => null);
  const st = user.makerStatus === "none" ? "none" : (app?.status || user.makerStatus);
  let just = null;
  try { just = JSON.parse(sessionStorage.getItem("cr_just_sent") || "null"); sessionStorage.removeItem("cr_just_sent"); } catch {}
  if (st === "pending") {
    box.innerHTML = `<div class="maker-wrap">${makerStatusCard({ status: "pending", app, email: user.email, mail: just?.mail, justSent: !!just })}
      <button class="btn btn-outline" id="refresh" type="button">Periksa status</button></div>`;
    $("#refresh").onclick = () => location.reload();
    return;
  }
  const intro = st === "rejected" ? makerStatusCard({ status: "rejected", app }) : `<div class="maker-state"><h2>Lengkapi informasi toko</h2><p>Sebelum membuka halaman maker, isi data di bawah. Admin Craftorium akan memeriksanya dan memberi kabar lewat email ${esc(user.email || "")}.</p></div>`;
  box.innerHTML = `<div class="maker-wrap">${intro}<div class="msg" id="gmsg" role="alert"></div><form id="gform" novalidate><div id="gfields"></div>
    <button class="btn btn-primary btn-block" id="gsend" type="submit">${st === "rejected" ? "Kirim ulang untuk ditinjau" : "Kirim untuk persetujuan"}</button></form></div>`;
  const mf = makerForm($("#gfields"), { shop_name: app?.shop_name, owner_name: app?.owner_name || user.name, phone: app?.phone, city: app?.city, category: app?.category, description: app?.description, social_url: app?.social_url });
  $("#gform").onsubmit = async (e) => {
    e.preventDefault();
    const m = $("#gmsg"), bad = mf.validate();
    if (bad) { m.textContent = bad; m.className = "msg show err"; return; }
    const b = $("#gsend"); b.disabled = true; b.textContent = "Mengirim…";
    try {
      const res = await submitMakerApplication(user, mf.values());
      try { sessionStorage.setItem("cr_just_sent", JSON.stringify({ mail: res.mail })); } catch {}
      location.reload();
    } catch (err) { m.textContent = err.message || String(err); m.className = "msg show err"; b.disabled = false; b.textContent = "Kirim untuk persetujuan"; }
  };
}
