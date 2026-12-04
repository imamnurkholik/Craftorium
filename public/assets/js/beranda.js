import { icon, LOGO } from "./icons.js";
import { initReveal, productCard, productImage, artisanCard, rupiah, esc, initials, toast, catIcon, fmtDate } from "./ui.js";
import {
  configured, getUser, signOut, updateProfile, listCategories, listProducts, listArtisans,
  getCart, addToCart, removeFromCart, checkout, myOrders, startChat, chatAdapter, subscribeChat, homeFor,
} from "./api.js";
import { mountChat, countUnread } from "./chat.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const state = { user: null, cats: [], catMap: {}, artisans: [], products: [], cart: [], cat: "all", q: "", sort: "new", min: null, max: null, voucher: "" };
const liked = new Set(JSON.parse(localStorage.getItem("cr_liked") || "[]"));

const ROUTES = [["beranda", "Beranda", "home"], ["jelajah", "Jelajah", "compass"], ["pengrajin", "Pengrajin", "users"], ["keranjang", "Keranjang", "bag"], ["pesan", "Pesan", "chat"], ["profil", "Profil", "user"]];

/* ---------- init ---------- */
(async function init() {
  state.user = await getUser();
  if (!state.user) { location.replace("/login.html"); return; }
  if (state.user.onboarded === false) { location.replace("/peran.html"); return; }
  // maker punya halaman sendiri; ?tampil=1 = melihat aplikasi sebagai pembeli
  if (state.user.role === "maker" && !new URLSearchParams(location.search).has("tampil")) { location.replace(homeFor(state.user)); return; }

  $("#logo").innerHTML = LOGO;
  $("#appNav").innerHTML = ROUTES.map(([r, t, ic]) => `<a href="#/${r}" data-r="${r}">${icon(ic)}<span>${t}</span>${r === "pesan" ? `<b class="nav-dot" id="dot-pesan" hidden></b>` : ""}</a>`).join("");
  $("#bellBtn").innerHTML = `${icon("bell")}`;
  $("#cartBtn").innerHTML = `${icon("bag")}<span class="dot" id="cartDot" hidden>0</span>`;
  $("#icSearch").innerHTML = icon("search"); $("#icSearch2").innerHTML = icon("search");
  $("#filterBtn").innerHTML = icon("sliders"); $("#filterBtn2").innerHTML = icon("sliders");
  $("#icArr").innerHTML = icon("arrow"); $("#nIcon").innerHTML = icon("sparkles");
  renderUserChip();

  try {
    [state.cats, state.artisans] = await Promise.all([listCategories(), listArtisans()]);
    state.catMap = Object.fromEntries(state.cats.map((c) => [c.slug, c.name]));
    await refreshProducts();
    await refreshCart();
  } catch (e) { console.error(e); toast("Gagal memuat data: " + (e.message || e)); }

  bind();
  route();
  watchUnread();
  addEventListener("hashchange", route);
  if (!configured) {
    const b = document.createElement("div"); b.className = "demo-banner"; b.textContent = "Mode demo — data tersimpan di browser ini saja. Hubungkan Supabase untuk data nyata.";
    document.body.prepend(b);
  }
})();

/* titik merah di menu Pesan saat ada chat belum dibaca */
function watchUnread() {
  const ad = chatAdapter(state.user);
  const upd = async () => { const n = await countUnread(ad); const d = $("#dot-pesan"); if (d) { d.textContent = n; d.hidden = n === 0; } };
  upd(); subscribeChat(upd);
}

function renderUserChip() {
  const u = state.user;
  $("#userChip").innerHTML = `<div class="avatar">${u.avatar ? `<img src="${esc(u.avatar)}" alt="">` : esc(initials(u.name))}</div><span>${esc(u.name)}</span>`;
}

async function refreshProducts() {
  state.products = await listProducts({ sort: "new" });
}
async function refreshCart() {
  state.cart = await getCart(state.user);
  const n = state.cart.reduce((s, i) => s + i.qty, 0);
  const dot = $("#cartDot"); dot.textContent = n; dot.hidden = n === 0;
}

/* ---------- routing ---------- */
function route() {
  const r = (location.hash.replace("#/", "") || "beranda").split("?")[0];
  const name = ROUTES.some(([x]) => x === r) ? r : "beranda";
  if (name !== "pesan" && chatApi) { chatApi.destroy(); chatApi = null; }
  $$(".view").forEach((v) => v.classList.toggle("on", v.id === "v-" + name));
  $$("#appNav a").forEach((a) => a.classList.toggle("on", a.dataset.r === name));
  ({ beranda: renderHome, jelajah: renderExplore, pengrajin: renderArtisans, keranjang: renderCart, pesan: renderChat, profil: renderProfile })[name]();
  scrollTo({ top: 0, behavior: "instant" });
  initReveal($("#v-" + name));
  if (state.focusQ2 && name === "jelajah") {
    state.focusQ2 = false;
    const q2 = $("#q2"); q2.focus(); q2.setSelectionRange(q2.value.length, q2.value.length);
  }
}
const go = (r) => { location.hash = "#/" + r; };

/* ---------- filter helper ---------- */
const filtered = () => state.products.filter((p) =>
  (state.cat === "all" || p.category === state.cat) &&
  (!state.q || (p.name + " " + (p.artisan?.name || "") + " " + (p.description || "")).toLowerCase().includes(state.q.toLowerCase())) &&
  (state.min == null || p.price >= state.min) && (state.max == null || p.price <= state.max));

const sorted = (rows) => {
  const r = [...rows];
  if (state.sort === "price-asc") r.sort((a, b) => a.price - b.price);
  else if (state.sort === "price-desc") r.sort((a, b) => b.price - a.price);
  else if (state.sort === "rating") r.sort((a, b) => b.rating - a.rating);
  return r;
};

const cardHtml = (p, i = 0) => `<div data-reveal="up" style="--d:${(i % 4) * 70}ms">${productCard(p, state.catMap[p.category], { heart: true, liked: liked.has(p.id) })}</div>`;

/* ---------- views ---------- */
function renderHome() {
  $("#catRow").innerHTML = state.cats.map((c, i) =>
    `<button class="cat" data-cat="${esc(c.slug)}" data-reveal="up" style="--d:${i * 60}ms"><div class="tile">${icon(c.icon || catIcon(c.slug))}</div>${esc(c.name)}</button>`).join("");
  const rows = filtered();
  const feat = rows.filter((p) => p.featured);
  const list = (feat.length ? feat : rows).slice(0, 8);
  $("#featCount").textContent = list.length + " Item";
  $("#featGrid").innerHTML = list.length ? list.map(cardHtml).join("") : `<div class="empty" style="grid-column:1/-1">Produk tidak ditemukan.</div>`;
  $("#artRow").innerHTML = state.artisans.slice(0, 4).map((a) => `<div data-reveal="up">${artisanCard(a)}</div>`).join("");
}

function renderExplore() {
  $("#pills").innerHTML = [{ slug: "all", name: "Semua Produk", icon: null }, ...state.cats].map((c) =>
    `<button class="pill-btn ${state.cat === c.slug ? "on" : ""}" data-pill="${esc(c.slug)}">${c.icon ? icon(c.icon) : ""}${esc(c.name)}</button>`).join("");
  $("#sort").value = state.sort; $("#q2").value = state.q;
  const rows = sorted(filtered());
  $("#countTxt").textContent = rows.length + " Produk Ditemukan";
  $("#grid").innerHTML = rows.length ? rows.map(cardHtml).join("") : `<div class="empty" style="grid-column:1/-1">Belum ada produk yang cocok. Coba ubah kata kunci atau filter.</div>`;
}

let chatApi = null;
function renderChat() {
  chatApi?.destroy();
  const openId = new URLSearchParams(location.hash.split("?")[1] || "").get("c");
  $("#chatBox").innerHTML = "";
  chatApi = mountChat($("#chatBox"), chatAdapter(state.user), {
    openId, emptyHint: "Belum ada percakapan. Buka halaman Pengrajin lalu tekan Chat, atau hubungi admin.",
  });
}
async function openChat(kind, artisanId) {
  try {
    const id = await startChat(state.user, kind, artisanId);
    closeModals();
    location.hash = "#/pesan?c=" + encodeURIComponent(id);
    if (chatApi) { await chatApi.refresh(); chatApi.open(id); }
  } catch (e) { toast(e.message || "Gagal membuka chat"); }
}

function renderArtisans() {
  $("#artisanList").innerHTML = state.artisans.map((a) => {
    const prods = state.products.filter((p) => p.artisan?.id === a.id).slice(0, 4);
    return `<div data-reveal="up">${artisanCard(a)}
      <p style="margin:12px 4px 10px;color:var(--muted);font-size:.92rem">${esc(a.bio || "")}</p>
      <button class="btn btn-outline btn-sm" style="margin:0 0 16px 4px" data-chat="${esc(a.id)}">${icon("chat")} Chat dengan toko</button>
      <div class="sec-row" style="margin:0 0 12px"><h3 style="font-size:1rem">Karya Pilihan Studio Ini</h3></div>
      <div class="grid-products">${prods.length ? prods.map(cardHtml).join("") : `<div class="empty" style="grid-column:1/-1">Belum ada karya.</div>`}</div></div>`;
  }).join("");
}

const subtotal = () => state.cart.reduce((s, i) => s + i.qty * i.product.price, 0);
function renderCart() {
  const box = $("#cartBox");
  if (!state.cart.length) {
    box.innerHTML = `<div class="empty">${icon("bag")}<p style="margin:10px 0 16px">Keranjangmu masih kosong.</p><button class="btn btn-primary" data-go="jelajah">Jelajahi Produk</button></div>`;
    return;
  }
  const disc = state.voucher === "CRAFT20" ? Math.round(subtotal() * 0.2) : 0;
  box.innerHTML = `<div style="display:grid;grid-template-columns:1fr 360px;gap:22px" class="cart-layout">
    <div style="display:grid;gap:12px;align-content:start">${state.cart.map((i) => `
      <div class="cart-row">
        ${productImage(i.product, "", { badge: false })}
        <div><b>${esc(i.product.name)}</b><small>${i.variant ? "Varian: " + esc(i.variant) + " · " : ""}Jumlah: ${i.qty}</small>${i.note ? `<small>Catatan: ${esc(i.note)}</small>` : ""}<span class="price" style="font-size:.9rem">${rupiah(i.qty * i.product.price)}</span></div>
        <button class="icon-btn" data-rm="${esc(i.id)}" aria-label="Hapus">${icon("trash")}</button>
      </div>`).join("")}</div>
    <div class="panel" style="align-self:start;position:sticky;top:90px">
      <h3 style="color:var(--b900);margin-bottom:14px">Ringkasan</h3>
      <div class="field"><label for="vc">Kode voucher</label>
        <div style="display:flex;gap:8px"><input class="input" id="vc" placeholder="CRAFT20" value="${esc(state.voucher)}"><button class="btn btn-outline btn-sm" id="vcApply">Pakai</button></div></div>
      <div class="field"><label for="cnote">Catatan pesanan</label><textarea class="input" id="cnote" placeholder="Opsional"></textarea></div>
      <div style="display:flex;justify-content:space-between;font-size:.92rem;margin:6px 0"><span>Subtotal</span><b>${rupiah(subtotal())}</b></div>
      ${disc ? `<div style="display:flex;justify-content:space-between;font-size:.92rem;margin:6px 0;color:var(--ok)"><span>Diskon CRAFT20</span><b>- ${rupiah(disc)}</b></div>` : ""}
      <div style="display:flex;justify-content:space-between;font-size:1.1rem;margin:12px 0 18px;padding-top:12px;border-top:1px solid var(--line)"><span>Total</span><b class="price">${rupiah(subtotal() - disc)}</b></div>
      <button class="btn btn-primary btn-block" id="co">Checkout</button>
    </div></div>`;
  if (innerWidth < 900) box.firstElementChild.style.gridTemplateColumns = "1fr";
}

async function renderProfile() {
  const u = state.user;
  $("#profCard").innerHTML = `
    <div style="display:flex;gap:14px;align-items:center;margin-bottom:18px">
      <div class="avatar" style="width:64px;height:64px">${u.avatar ? `<img src="${esc(u.avatar)}" alt="">` : esc(initials(u.name))}</div>
      <div><b style="color:var(--b900)">${esc(u.name)}</b><div style="font-size:.85rem;color:var(--muted)">${esc(u.email)}</div>
      <span class="status ${u.role === "admin" ? "selesai" : ""}">${u.role === "admin" ? "Admin" : "Pelanggan"}</span></div>
    </div>
    <form id="pf"><div class="field"><label for="pn">Nama lengkap</label><input class="input" id="pn" value="${esc(u.name)}"></div>
    <div class="field"><label for="pp">No. telepon</label><input class="input" id="pp" value="${esc(u.phone || "")}" placeholder="08xxxxxxxxxx"></div>
    <button class="btn btn-primary btn-block" type="submit">Simpan Profil</button></form>
    <button class="btn btn-danger btn-block" style="margin-top:10px" id="logout">${icon("logout")} Keluar</button>`;
  $("#pf").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await updateProfile(u, { full_name: $("#pn").value.trim(), phone: $("#pp").value.trim() });
      state.user = await getUser(); renderUserChip(); toast("Profil disimpan");
    } catch (err) { toast(err.message || "Gagal menyimpan"); }
  };
  $("#logout").onclick = async () => { await signOut(); location.href = "/"; };

  const box = $("#orders");
  box.innerHTML = `<div class="empty">Memuat…</div>`;
  try {
    const orders = await myOrders();
    box.innerHTML = orders.length ? orders.map((o) => `
      <div class="order" data-reveal="up">
        <div><b>Pesanan #${esc(String(o.id).slice(0, 8))}</b><div style="font-size:.82rem;color:var(--muted)">${fmtDate(o.created_at)} · ${(o.items || []).length} item</div></div>
        <div style="display:flex;gap:12px;align-items:center"><b class="price">${rupiah(o.total)}</b><span class="status ${esc(o.status)}">${esc(o.status)}</span></div>
      </div>`).join("") : `<div class="empty">Belum ada pesanan.</div>`;
    initReveal(box);
  } catch (e) { box.innerHTML = `<div class="empty">Gagal memuat pesanan.</div>`; }
}

/* ---------- modal produk ---------- */
function openProduct(id) {
  const p = state.products.find((x) => x.id === id); if (!p) return;
  let variant = p.variants?.[0] || "", qty = 1;
  const body = $("#pmBody");
  body.innerHTML = `<button class="icon-btn close" id="pmClose" aria-label="Tutup">${icon("x")}</button>
    <div class="detail">
      ${productImage(p, state.catMap[p.category])}
      <div>
        <h2>${esc(p.name)}</h2>
        <div class="by">Dibuat oleh ${esc(p.artisan?.name || "Pengrajin Craftorium")}</div>
        <span class="price">${rupiah(p.price)}</span>
        <p style="color:var(--muted);font-size:.92rem">${esc(p.description || "")}</p>
        ${p.variants?.length ? `<div style="margin-top:16px;font-weight:700;font-size:.85rem;color:var(--b700)">Pilih Varian / Ukuran:</div>
          <div class="chips">${p.variants.map((v, i) => `<button class="chip ${i === 0 ? "on" : ""}" data-v="${esc(v)}">${esc(v)}</button>`).join("")}</div>` : ""}
        <div class="field"><label for="pnote">Catatan Custom / Inisial</label><input class="input" id="pnote" placeholder="Contoh: Tulisan 'Rizky' di dada kiri"></div>
        <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
          <div class="qty"><button id="qm" aria-label="Kurangi">−</button><b id="qv">1</b><button id="qp" aria-label="Tambah">+</button></div>
          <button class="btn btn-primary" style="flex:1" id="addBtn">${icon("bag")} Tambah ke Keranjang</button>
        </div>
        ${p.artisan?.id ? `<button class="btn btn-outline btn-block" style="margin-top:12px" data-chat="${esc(p.artisan.id)}">${icon("chat")} Chat penjual</button>` : ""}
      </div></div>`;
  $("#pm").classList.add("on");
  $("#pmClose").onclick = closeModals;
  body.querySelectorAll(".chip").forEach((c) => c.onclick = () => { body.querySelectorAll(".chip").forEach((x) => x.classList.remove("on")); c.classList.add("on"); variant = c.dataset.v; });
  $("#qm").onclick = () => { qty = Math.max(1, qty - 1); $("#qv").textContent = qty; };
  $("#qp").onclick = () => { qty = Math.min(50, qty + 1); $("#qv").textContent = qty; };
  $("#addBtn").onclick = async () => {
    const b = $("#addBtn"); b.disabled = true;
    try {
      await addToCart(state.user, { product: p, variant, note: $("#pnote").value.trim() || null, qty });
      await refreshCart(); closeModals(); toast("Ditambahkan ke keranjang");
    } catch (e) { toast(e.message || "Gagal menambahkan"); b.disabled = false; }
  };
}
const closeModals = () => $$(".modal-back").forEach((m) => m.classList.remove("on"));

/* ---------- event ---------- */
function bind() {
  document.addEventListener("click", async (e) => {
    const t = e.target;
    const heart = t.closest("[data-heart]");
    if (heart) {
      e.stopPropagation();
      const id = heart.dataset.heart; liked.has(id) ? liked.delete(id) : liked.add(id);
      localStorage.setItem("cr_liked", JSON.stringify([...liked])); heart.classList.toggle("on"); return;
    }
    const ch = t.closest("[data-chat]"); if (ch) return openChat("shop", ch.dataset.chat);
    if (t.closest("[data-support]")) return openChat("support");
    const card = t.closest(".pcard"); if (card) return openProduct(card.dataset.id);
    const g = t.closest("[data-go]"); if (g) return go(g.dataset.go);
    const cat = t.closest("[data-cat]"); if (cat) { state.cat = cat.dataset.cat; return go("jelajah"); }
    const pill = t.closest("[data-pill]"); if (pill) { state.cat = pill.dataset.pill; return renderExplore(); }
    const rm = t.closest("[data-rm]");
    if (rm) { await removeFromCart(rm.dataset.rm); await refreshCart(); return renderCart(); }
    if (t.closest("#vcApply")) {
      const v = $("#vc").value.trim().toUpperCase();
      if (v && v !== "CRAFT20") { toast("Kode voucher tidak dikenali"); return; }
      state.voucher = v; renderCart(); if (v) toast("Voucher dipakai"); return;
    }
    if (t.closest("#co")) {
      const b = t.closest("#co"); b.disabled = true;
      try {
        await checkout($("#cnote").value.trim() || null, state.voucher || null);
        state.voucher = ""; await refreshCart(); toast("Pesanan berhasil dibuat"); go("profil");
      } catch (err) { toast(err.message || "Checkout gagal"); b.disabled = false; }
      return;
    }
    if (t.classList.contains("modal-back")) closeModals();
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape") closeModals(); if ((e.key === "Enter" || e.key === " ") && e.target.classList?.contains("pcard")) { e.preventDefault(); openProduct(e.target.dataset.id); } });

  $("#cartBtn").onclick = () => go("keranjang");
  $("#bellBtn").onclick = () => $("#nm").classList.add("on");
  $("#nClose").onclick = closeModals;
  const openF = () => { $("#pmin").value = state.min ?? ""; $("#pmax").value = state.max ?? ""; $("#fm").classList.add("on"); };
  $("#filterBtn").onclick = openF; $("#filterBtn2").onclick = openF;
  $("#fApply").onclick = () => { state.min = $("#pmin").value === "" ? null : +$("#pmin").value; state.max = $("#pmax").value === "" ? null : +$("#pmax").value; closeModals(); route(); };
  $("#fReset").onclick = () => { state.min = state.max = null; closeModals(); route(); };
  $("#sort").onchange = (e) => { state.sort = e.target.value; renderExplore(); };

  // pencarian: di Beranda → pindah ke Jelajah saat mengetik
  $("#q").addEventListener("input", (e) => { state.q = e.target.value; if (state.q) { state.focusQ2 = true; go("jelajah"); } else renderHome(); });
  $("#q2").addEventListener("input", (e) => {
    state.q = e.target.value;
    const rows = sorted(filtered());
    $("#countTxt").textContent = rows.length + " Produk Ditemukan";
    $("#grid").innerHTML = rows.length ? rows.map(cardHtml).join("") : `<div class="empty" style="grid-column:1/-1">Belum ada produk yang cocok.</div>`;
    initReveal($("#grid"));
  });
}
