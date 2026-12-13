import { icon, LOGO } from "./icons.js";
import { initReveal, productCard, productImage, artisanCard, rupiah, esc, initials, toast, catIcon, fmtDate } from "./ui.js";
import {
  configured, getUser, signOut, updateProfile, listCategories, listProducts, listArtisans,
  getCart, addToCart, removeFromCart, checkout, myOrders, startChat, chatAdapter, subscribeChat, homeFor, confirmPayment, getPaySettings,
} from "./api.js";
import { mountChat, countUnread } from "./chat.js";
import { unitPrice, SHIPPING, PAYMENTS, shipOf, payOf, PAY_STATUS } from "./checkout-options.js";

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
  const name = r === "toko" || ROUTES.some(([x]) => x === r) ? r : "beranda";
  if (name !== "pesan" && chatApi) { chatApi.destroy(); chatApi = null; }
  $$(".view").forEach((v) => v.classList.toggle("on", v.id === "v-" + name));
  $$("#appNav a").forEach((a) => a.classList.toggle("on", a.dataset.r === (name === "toko" ? "pengrajin" : name)));
  ({ beranda: renderHome, jelajah: renderExplore, pengrajin: renderArtisans, toko: renderShop, keranjang: renderCart, pesan: renderChat, profil: renderProfile })[name]();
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

/* ---------- profil toko pengrajin ---------- */
function renderShop() {
  const id = new URLSearchParams(location.hash.split("?")[1] || "").get("id");
  const a = state.artisans.find((x) => String(x.id) === id), box = $("#shopBox");
  if (!a) { box.innerHTML = `<div class="empty">Pengrajin tidak ditemukan.<p style="margin-top:12px"><button class="btn btn-primary btn-sm" data-go="pengrajin">Lihat semua pengrajin</button></p></div>`; return; }
  const prods = state.products.filter((p) => p.artisan?.id === a.id);
  const rated = prods.filter((p) => Number(p.rating) > 0);
  const avg = rated.length ? (rated.reduce((s, p) => s + Number(p.rating), 0) / rated.length).toFixed(1) : null;
  box.innerHTML = `<button class="btn btn-ghost btn-sm" data-go="pengrajin" style="margin:0 0 10px -10px">${icon("arrow").replace('class="icon', 'style="transform:scaleX(-1)" class="icon')} Semua pengrajin</button>
    <section class="shop" data-reveal="up">
      <div class="shop-banner" ${a.banner_url ? `style="background-image:url('${esc(a.banner_url)}')"` : ""}></div>
      <div class="shop-head">
        <div class="avatar shop-av">${a.logo_url ? `<img src="${esc(a.logo_url)}" alt="">` : esc(initials(a.name))}</div>
        <div class="shop-id"><h2>${esc(a.name)} ${a.verified ? icon("badge") : ""}</h2>
          ${a.specialty ? `<p>${esc(a.specialty)}</p>` : ""}${a.location ? `<small>${icon("pin")}${esc(a.location)}</small>` : ""}</div>
        <button class="btn btn-primary" data-chat="${esc(a.id)}">${icon("chat")} Chat dengan toko</button>
      </div>
      <p class="shop-bio">${esc(a.bio || "Pengrajin ini belum menulis profil singkat.")}</p>
      <div class="shop-stats"><div><b>${prods.length}</b><span>Produk</span></div>${avg ? `<div><b>${avg}</b><span>Rating rata-rata</span></div>` : ""}${a.verified ? `<div><b>Terverifikasi</b><span>oleh Craftorium</span></div>` : ""}</div>
    </section>
    <div class="sec-row"><h3>Produk dari ${esc(a.name)}</h3><span>${prods.length} produk</span></div>
    <div class="grid-products">${prods.length ? prods.map(cardHtml).join("") : `<div class="empty" style="grid-column:1/-1">Toko ini belum punya produk aktif.</div>`}</div>`;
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

const linePrice = (i) => unitPrice(i.product, i.variant);
const subtotal = () => state.cart.reduce((s, i) => s + i.qty * linePrice(i), 0);
const discount = () => (state.voucher === "CRAFT20" ? Math.round(subtotal() * 0.2) : 0);
function renderCart() {
  state.co = null;
  const box = $("#cartBox");
  if (!state.cart.length) {
    box.innerHTML = `<div class="empty">${icon("bag")}<p style="margin:10px 0 16px">Keranjangmu masih kosong.</p><button class="btn btn-primary" data-go="jelajah">Jelajahi Produk</button></div>`;
    return;
  }
  const disc = discount();
  box.innerHTML = `<div class="cart-layout">
    <div style="display:grid;gap:12px;align-content:start">${state.cart.map((i) => `
      <div class="cart-row">
        ${productImage(i.product, "", { badge: false })}
        <div><b>${esc(i.product.name)}</b><small>${i.variant ? "Varian: " + esc(i.variant) + " · " : ""}${rupiah(linePrice(i))} × ${i.qty}</small>${i.note ? `<small>Catatan: ${esc(i.note)}</small>` : ""}<span class="price" style="font-size:.9rem">${rupiah(i.qty * linePrice(i))}</span></div>
        <button class="icon-btn" data-rm="${esc(i.id)}" aria-label="Hapus">${icon("trash")}</button>
      </div>`).join("")}</div>
    <div class="panel sum-panel">
      <h3 style="color:var(--b900);margin-bottom:14px">Ringkasan</h3>
      <div class="field"><label for="vc">Kode voucher</label>
        <div style="display:flex;gap:8px"><input class="input" id="vc" placeholder="CRAFT20" value="${esc(state.voucher)}"><button class="btn btn-outline btn-sm" id="vcApply">Pakai</button></div></div>
      <div class="field"><label for="cnote">Catatan pesanan</label><textarea class="input" id="cnote" placeholder="Opsional">${esc(state.note || "")}</textarea></div>
      <div class="sum-row"><span>Subtotal</span><b>${rupiah(subtotal())}</b></div>
      ${disc ? `<div class="sum-row" style="color:var(--ok)"><span>Diskon CRAFT20</span><b>- ${rupiah(disc)}</b></div>` : ""}
      <div class="sum-row sum-total"><span>Total barang</span><b class="price">${rupiah(subtotal() - disc)}</b></div>
      <p style="font-size:.8rem;color:var(--muted);margin:-8px 0 14px">Ongkos kirim dipilih di langkah berikutnya.</p>
      <button class="btn btn-primary btn-block" id="co">Lanjut ke pengiriman</button>
    </div></div>`;
}

/* ---------- checkout bertahap: 1 pengiriman → 2 pembayaran → 3 konfirmasi ---------- */
const STEPS = ["Pengiriman", "Pembayaran", "Konfirmasi"];
function startCheckout() {
  const u = state.user;
  state.co = { step: 1, name: u.name || "", phone: u.phone || "", address: "", ship: "reguler", pay: "transfer" };
  renderCheckout();
  scrollTo({ top: 0, behavior: "smooth" });
}
function coTotals() {
  const ship = shipOf(state.co.ship)?.cost ?? 0, disc = discount();
  return { sub: subtotal(), disc, ship, total: subtotal() - disc + ship };
}
function coSummary() {
  const t = coTotals();
  return `<div class="panel sum-panel"><h3 style="color:var(--b900);margin-bottom:12px">Ringkasan pesanan</h3>
    <div class="sum-items">${state.cart.map((i) => `<div class="sum-item"><span>${esc(i.product.name)}${i.variant ? ` <small>(${esc(i.variant)})</small>` : ""} × ${i.qty}</span><b>${rupiah(i.qty * linePrice(i))}</b></div>`).join("")}</div>
    <div class="sum-row"><span>Subtotal</span><b>${rupiah(t.sub)}</b></div>
    ${t.disc ? `<div class="sum-row" style="color:var(--ok)"><span>Diskon CRAFT20</span><b>- ${rupiah(t.disc)}</b></div>` : ""}
    <div class="sum-row"><span>Ongkos kirim</span><b>${t.ship ? rupiah(t.ship) : "Gratis"}</b></div>
    <div class="sum-row sum-total"><span>Total bayar</span><b class="price">${rupiah(t.total)}</b></div></div>`;
}
function renderCheckout() {
  const co = state.co, box = $("#cartBox");
  const stepper = `<ol class="stepper" aria-label="Langkah checkout">${STEPS.map((n, i) => `<li class="${i + 1 === co.step ? "on" : i + 1 < co.step ? "done" : ""}"${i + 1 === co.step ? ' aria-current="step"' : ""}><span>${i + 1 < co.step ? icon("check") : i + 1}</span>${n}</li>`).join("")}</ol>`;
  let main = "";
  if (co.step === 1) {
    const pick = co.ship === "ambil";
    main = `<div class="panel"><h3 class="co-h">Alamat &amp; pengiriman</h3>
      <div class="msg" id="coMsg" role="alert"></div>
      <div class="field"><label for="coName">Nama penerima</label><input class="input" id="coName" autocomplete="name" value="${esc(co.name)}" ${pick ? "" : "required"}></div>
      <div class="field"><label for="coPhone">No. telepon / WhatsApp</label><input class="input" id="coPhone" type="tel" autocomplete="tel" inputmode="tel" placeholder="08xxxxxxxxxx" value="${esc(co.phone)}"></div>
      <div class="field" id="addrField" ${pick ? "hidden" : ""}><label for="coAddr">Alamat lengkap</label><textarea class="input" id="coAddr" autocomplete="street-address" placeholder="Jalan, nomor, RT/RW, kelurahan, kecamatan, kota, kode pos">${esc(co.address)}</textarea></div>
      <div class="field"><label id="shipLbl">Metode pengiriman</label>
        <div class="opt-list" role="radiogroup" aria-labelledby="shipLbl">${SHIPPING.map((o) => `<label class="role-opt"><input type="radio" name="ship" value="${o.id}" ${co.ship === o.id ? "checked" : ""}><span><span class="opt-line"><b>${o.name}</b><b>${o.cost ? rupiah(o.cost) : "Gratis"}</b></span><small>${o.eta}</small></span></label>`).join("")}</div></div>
      <div class="co-actions"><button class="btn btn-outline" id="coBack">Kembali ke keranjang</button><button class="btn btn-primary" id="coNext">Lanjut ke pembayaran</button></div></div>`;
  } else if (co.step === 2) {
    main = `<div class="panel"><h3 class="co-h">Metode pembayaran</h3>
      <div class="opt-list" role="radiogroup" aria-label="Metode pembayaran">${PAYMENTS.map((o) => `<label class="role-opt"><input type="radio" name="pay" value="${o.id}" ${co.pay === o.id ? "checked" : ""}><span><span class="opt-line"><b>${o.name}</b></span><small>${o.hint}</small></span></label>`).join("")}</div>
      <div class="co-actions"><button class="btn btn-outline" id="coBack">Kembali</button><button class="btn btn-primary" id="coNext">Lanjut ke konfirmasi</button></div></div>`;
  } else {
    const sh = shipOf(co.ship), py = payOf(co.pay);
    main = `<div class="panel"><h3 class="co-h">Periksa pesananmu</h3>
      <div class="review"><div><small>Dikirim ke</small>${co.ship === "ambil" ? `<b>Ambil di tempat</b><p>${esc(co.name || "")} ${co.phone ? "· " + esc(co.phone) : ""}</p>` : `<b>${esc(co.name)} · ${esc(co.phone)}</b><p>${esc(co.address)}</p>`}<button class="link-btn" data-step="1">Ubah</button></div>
        <div><small>Pengiriman</small><b>${sh.name} · ${sh.cost ? rupiah(sh.cost) : "Gratis"}</b><p>${sh.eta}</p><button class="link-btn" data-step="1">Ubah</button></div>
        <div><small>Pembayaran</small><b>${py.name}</b><p>${py.hint}</p><button class="link-btn" data-step="2">Ubah</button></div></div>
      <div class="co-actions"><button class="btn btn-outline" id="coBack">Kembali</button><button class="btn btn-primary" id="coPlace">Buat pesanan</button></div></div>`;
  }
  box.innerHTML = `${stepper}<div class="cart-layout"><div>${main}</div>${coSummary()}</div>`;

  const msg = (t) => { const m = $("#coMsg"); if (m) { m.textContent = t; m.className = "msg show err"; m.scrollIntoView({ block: "nearest" }); } else toast(t); };
  $("#coBack").onclick = () => { if (co.step === 1) { state.co = null; renderCart(); } else { saveStep(); co.step--; renderCheckout(); } };
  box.querySelectorAll("[data-step]").forEach((b) => (b.onclick = () => { co.step = +b.dataset.step; renderCheckout(); }));
  function saveStep() {
    if (co.step === 1) { co.name = $("#coName").value.trim(); co.phone = $("#coPhone").value.trim(); co.address = ($("#coAddr")?.value || "").trim(); co.ship = box.querySelector('input[name="ship"]:checked').value; }
    if (co.step === 2) co.pay = box.querySelector('input[name="pay"]:checked').value;
  }
  if (co.step === 1) {
    box.querySelectorAll('input[name="ship"]').forEach((r) => (r.onchange = () => { $("#addrField").hidden = r.value === "ambil" && r.checked; co.ship = r.value; box.querySelector(".sum-panel").outerHTML = coSummary(); }));
    $("#coNext").onclick = () => {
      saveStep();
      if (co.ship !== "ambil") {
        if (co.name.length < 2) return msg("Isi nama penerima.");
        if (co.phone.replace(/\D/g, "").length < 8) return msg("Isi nomor telepon yang valid.");
        if (co.address.length < 10) return msg("Isi alamat lengkap (jalan, nomor, kota, kode pos).");
      }
      co.step = 2; renderCheckout(); scrollTo({ top: 0, behavior: "smooth" });
    };
  } else if (co.step === 2) {
    $("#coNext").onclick = () => { saveStep(); co.step = 3; renderCheckout(); scrollTo({ top: 0, behavior: "smooth" }); };
  } else {
    $("#coPlace").onclick = async () => {
      const b = $("#coPlace"); b.disabled = true; b.textContent = "Membuat pesanan…";
      try {
        const id = await checkout({ note: state.note || null, voucher: state.voucher || null, ship: co.ship, pay: co.pay, name: co.name, phone: co.phone, address: co.address });
        state.voucher = ""; state.note = null; state.co = null;
        await refreshCart();
        const orders = await myOrders();
        renderOrderDone(orders.find((o) => o.id === id) || orders[0]);
      } catch (err) { toast(err.message || "Checkout gagal"); b.disabled = false; b.textContent = "Buat pesanan"; }
    };
  }
}

/* cara bayar sesuai metode (rekening & QRIS diisi admin di /admincraft → Pengaturan) */
async function payInstructions(o) {
  const st = await getPaySettings().catch(() => ({}));
  const amount = `<div class="pay-amt"><small>Total yang dibayar</small><b class="price">${rupiah(o.total)}</b></div>`;
  if (o.payment_method === "cod") return `${amount}<p>Siapkan uang tunai sesuai total saat pesanan tiba atau saat kamu mengambilnya.</p>`;
  if (o.payment_method === "qris") {
    return `${amount}${st.pay_qris_url ? `<img class="qris" src="${esc(st.pay_qris_url)}" alt="Kode QRIS Craftorium"><p>Scan dengan e-wallet atau m-banking, bayar sesuai total, lalu tekan <b>Saya sudah bayar</b>.</p>`
      : `<p>Kode QRIS belum dipasang admin. Hubungi admin lewat chat untuk mendapat kodenya.</p>`}`;
  }
  const ok = st.pay_bank_account;
  return `${amount}${ok ? `<div class="bank"><small>Transfer ke</small><b>${esc(st.pay_bank_name || "Bank")}</b><b class="acct">${esc(st.pay_bank_account)}</b><span>a.n. ${esc(st.pay_bank_holder || "Craftorium")}</span></div><p>Setelah transfer, tekan <b>Saya sudah bayar</b>.</p>`
    : `<p>Nomor rekening belum dipasang admin. Hubungi admin lewat chat untuk mendapat nomor rekeningnya.</p>`}`;
}
async function renderOrderDone(o) {
  const box = $("#cartBox");
  box.innerHTML = `<div class="panel done"><div class="done-ic">${icon("check")}</div>
    <h3>Pesanan dibuat</h3><p style="color:var(--muted)">Nomor pesanan #${esc(String(o.id).slice(0, 8))}</p>
    <div id="payBox" style="text-align:left;margin:18px 0"><div class="empty" style="border:0;padding:16px">Memuat cara pembayaran…</div></div>
    <div class="co-actions" style="justify-content:center;flex-wrap:wrap" id="doneActs"></div></div>`;
  $("#payBox").innerHTML = await payInstructions(o);
  const needConfirm = ["transfer", "qris"].includes(o.payment_method) && o.payment_status === "belum_bayar";
  $("#doneActs").innerHTML = `${needConfirm ? `<button class="btn btn-primary" id="paidBtn">Saya sudah bayar</button>` : ""}
    <button class="btn btn-outline" data-go="profil">Lihat pesanan</button><button class="btn btn-ghost" data-go="jelajah">Lanjut belanja</button>`;
  if (needConfirm) $("#paidBtn").onclick = async () => {
    try { await confirmPayment(o.id); toast("Terima kasih! Admin akan memverifikasi pembayaranmu."); go("profil"); } catch (e) { toast(e.message || "Gagal"); }
  };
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
    state.orders = orders;
    box.innerHTML = orders.length ? orders.map((o) => {
      const needPay = ["transfer", "qris"].includes(o.payment_method) && o.payment_status === "belum_bayar";
      return `<div class="order order-card" data-reveal="up">
        <div class="order-top"><div><b>Pesanan #${esc(String(o.id).slice(0, 8))}</b><div style="font-size:.82rem;color:var(--muted)">${fmtDate(o.created_at)}</div></div>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b class="price">${rupiah(o.total)}</b><span class="status ${esc(o.status)}">${esc(o.status)}</span></div></div>
        <ul class="order-items">${(o.items || []).map((i) => `<li><span>${esc(i.product_name)}${i.variant ? ` (${esc(i.variant)})` : ""} × ${i.qty}</span><span>${rupiah(i.qty * i.price)}</span></li>`).join("")}</ul>
        ${o.payment_method ? `<div class="order-meta"><span>${esc(shipOf(o.shipping_method)?.name || "-")}${o.shipping_cost ? " · " + rupiah(o.shipping_cost) : ""}</span><span>${esc(payOf(o.payment_method)?.name || "-")}</span>
          <span class="status ${o.payment_status === "lunas" ? "selesai" : o.payment_status === "menunggu_verifikasi" ? "diproses" : "baru"}">${esc(PAY_STATUS[o.payment_status] || o.payment_status)}</span></div>
        ${o.ship_address ? `<div class="order-addr">${esc(o.ship_name || "")} · ${esc(o.ship_phone || "")}<br>${esc(o.ship_address)}</div>` : ""}
        ${needPay ? `<div class="co-actions" style="justify-content:flex-start;margin-top:10px"><button class="btn btn-primary btn-sm" data-paid="${esc(o.id)}">Saya sudah bayar</button><button class="btn btn-outline btn-sm" data-how="${esc(o.id)}">Cara bayar</button></div>` : ""}` : ""}
      </div>`; }).join("") : `<div class="empty">Belum ada pesanan.</div>`;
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
        <span class="price" id="pPrice">${rupiah(unitPrice(p, variant))}</span><small id="pTotal" style="display:block;color:var(--muted);margin-top:2px;min-height:1em"></small>
        <p style="color:var(--muted);font-size:.92rem">${esc(p.description || "")}</p>
        ${p.variants?.length ? `<div style="margin-top:16px;font-weight:700;font-size:.85rem;color:var(--b700)">Pilih Varian / Ukuran:</div>
          <div class="chips">${p.variants.map((v, i) => `<button class="chip ${i === 0 ? "on" : ""}" data-v="${esc(v)}">${esc(v)}${p.variant_prices?.[v] != null ? `<small class="chip-p">${rupiah(p.variant_prices[v])}</small>` : ""}</button>`).join("")}</div>` : ""}
        <div class="field"><label for="pnote">Catatan Custom / Inisial</label><input class="input" id="pnote" placeholder="Contoh: Tulisan 'Rizky' di dada kiri"></div>
        <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
          <div class="qty"><button id="qm" aria-label="Kurangi">−</button><b id="qv">1</b><button id="qp" aria-label="Tambah">+</button></div>
          <button class="btn btn-primary" style="flex:1" id="addBtn">${icon("bag")} Tambah ke Keranjang</button>
        </div>
        ${p.artisan?.id ? `<button class="btn btn-outline btn-block" style="margin-top:12px" data-chat="${esc(p.artisan.id)}">${icon("chat")} Chat penjual</button>` : ""}
      </div></div>`;
  $("#pm").classList.add("on");
  $("#pmClose").onclick = closeModals;
  body.querySelectorAll(".chip").forEach((c) => c.onclick = () => { body.querySelectorAll(".chip").forEach((x) => x.classList.remove("on")); c.classList.add("on"); variant = c.dataset.v; upd(); });
  const upd = () => { const u = unitPrice(p, variant); $("#pPrice").textContent = rupiah(u); $("#pTotal").textContent = qty > 1 ? `${qty} × ${rupiah(u)} = ${rupiah(qty * u)}` : ""; };
  $("#qm").onclick = () => { qty = Math.max(1, qty - 1); $("#qv").textContent = qty; upd(); };
  $("#qp").onclick = () => { qty = Math.min(50, qty + 1); $("#qv").textContent = qty; upd(); };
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
    const ar = t.closest("[data-artisan]"); if (ar) return go("toko?id=" + encodeURIComponent(ar.dataset.artisan));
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
    if (t.closest("#co")) { state.note = ($("#cnote")?.value || "").trim() || null; startCheckout(); return; }
    const paid = t.closest("[data-paid]");
    if (paid) { try { await confirmPayment(paid.dataset.paid); toast("Terima kasih! Admin akan memverifikasi pembayaranmu."); renderProfile(); } catch (err) { toast(err.message || "Gagal"); } return; }
    const how = t.closest("[data-how]");
    if (how) {
      const o = (state.orders || []).find((x) => String(x.id) === how.dataset.how); if (!o) return;
      $("#pmBody").innerHTML = `<div style="padding:28px"><button class="icon-btn close" id="pmClose" aria-label="Tutup">${icon("x")}</button><h3 style="color:var(--b900);margin-bottom:12px">Cara pembayaran</h3><div id="howBox">Memuat…</div></div>`;
      $("#pm").classList.add("on"); $("#pmClose").onclick = closeModals; $("#howBox").innerHTML = await payInstructions(o); return;
    }
    if (t.classList.contains("modal-back")) closeModals();
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape") closeModals(); if ((e.key === "Enter" || e.key === " ") && e.target.classList?.contains("pcard")) { e.preventDefault(); openProduct(e.target.dataset.id); }
    if (e.key === "Enter" && e.target.dataset?.artisan) go("toko?id=" + encodeURIComponent(e.target.dataset.artisan)); });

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
