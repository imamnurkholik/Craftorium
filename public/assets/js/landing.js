import { icon, LOGO } from "./icons.js";
import { initReveal, initCounters, productCard, artisanCard, catIcon, esc } from "./ui.js";
import { listCategories, listProducts, listArtisans, getUser, configured } from "./api.js";

const $ = (s) => document.querySelector(s);

/* ikon & logo */
$("#logo").outerHTML = LOGO.replace('href="/"', 'href="#beranda"');
$("#burger").innerHTML = icon("menu");
$("#arr1").innerHTML = icon("arrow");
$("#arr2").innerHTML = icon("arrow");
$("#ic1").innerHTML = icon("shirt");
$("#ic2").innerHTML = icon("coffee");
$("#ic3").innerHTML = icon("badge");
$("#yr").textContent = new Date().getFullYear();

/* konten statis: informasi & cara kerja */
const INFO = [
  ["palette", "Kustomisasi bebas", "Tulis nama, inisial, atau kirim desainmu. Pengrajin mengerjakan sesuai catatanmu."],
  ["badge", "Pengrajin terverifikasi", "Setiap mitra dikurasi agar kualitas bahan dan hasil akhir tetap terjaga."],
  ["package", "Satu aplikasi, banyak produk", "Kaos, mug, gantungan, stiker, dan merchandise dari berbagai kota di satu keranjang."],
  ["shield", "Akun & pesanan aman", "Masuk dengan Google atau email. Riwayat pesananmu tersimpan rapi di akun."],
];
$("#infoGrid").innerHTML = INFO.map(([ic, t, d], i) =>
  `<div class="info-card" data-reveal="up" style="--d:${i * 90}ms"><div class="tile">${icon(ic)}</div><h3>${t}</h3><p>${d}</p></div>`).join("");

const STEPS = [
  ["Pilih produk", "Jelajahi kategori dan pilih karya pengrajin favoritmu."],
  ["Tulis catatan custom", "Pilih varian atau ukuran, lalu isi tulisan atau inisial."],
  ["Checkout", "Cek keranjang dan kirim pesananmu dalam satu langkah."],
  ["Pantau & terima", "Lihat status pesanan dari diproses sampai selesai."],
];
$("#steps").innerHTML = STEPS.map(([t, d], i) =>
  `<div class="step" data-reveal="up" style="--d:${i * 100}ms"><h3>${t}</h3><p>${d}</p></div>`).join("");

/* marquee */
const words = ["Kaos Custom", "Mug Handmade", "Gantungan Akrilik", "Stiker Holografik", "Merchandise Komunitas", "Sablon Manual", "Keramik Personal"];
const mq = [...words, ...words].map((w) => `<span>${icon("sparkles")}${w}</span>`).join("");
$("#marquee").innerHTML = mq;

/* navbar: efek scroll, menu aktif, burger */
const nav = $("#nav"), menu = $("#menu"), burger = $("#burger");
const onScroll = () => nav.classList.toggle("scrolled", scrollY > 16);
onScroll(); addEventListener("scroll", onScroll, { passive: true });
burger.addEventListener("click", () => {
  const open = menu.classList.toggle("open");
  burger.setAttribute("aria-expanded", open);
  burger.innerHTML = icon(open ? "x" : "menu");
});
menu.addEventListener("click", (e) => { if (e.target.closest("a")) { menu.classList.remove("open"); burger.innerHTML = icon("menu"); } });
const links = [...menu.querySelectorAll("a")];
/* ikon + label untuk tab bar bawah (layar HP) */
const TAB_ICON = { "#beranda": "home", "#informasi": "sparkles", "#kategori": "compass", "#produk": "bag", "#pengrajin": "users", "#cara-kerja": "check", "#faq": "search" };
links.forEach((a) => { a.innerHTML = `<span class="ic">${icon(TAB_ICON[a.getAttribute("href")] || "sparkles")}</span><span class="lb">${a.textContent}</span>`; });
const centerTab = (a) => {
  if (!matchMedia("(max-width:900px)").matches) return;
  menu.scrollTo({ left: a.offsetLeft - (menu.clientWidth - a.offsetWidth) / 2, behavior: "smooth" });
};
const secs = links.map((a) => document.querySelector(a.getAttribute("href"))).filter(Boolean);
const spy = new IntersectionObserver((es) => es.forEach((en) => {
  if (en.isIntersecting) links.forEach((a) => {
    const on = a.getAttribute("href") === "#" + en.target.id;
    a.classList.toggle("active", on);
    if (on) { a.setAttribute("aria-current", "true"); centerTab(a); } else a.removeAttribute("aria-current");
  });
}), { rootMargin: "-45% 0px -50% 0px" });
secs.forEach((s) => spy.observe(s));

/* parallax lembut pada hero */
const hv = $("#heroVisual");
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  addEventListener("pointermove", (e) => {
    if (scrollY > 700) return;
    const x = (e.clientX / innerWidth - 0.5) * 14, y = (e.clientY / innerHeight - 0.5) * 14;
    hv.style.setProperty("--px", x + "px"); hv.style.setProperty("--py", y + "px");
    hv.querySelectorAll(".chip-card").forEach((c, i) => { c.style.translate = `${x * (i + 1) * 0.5}px ${y * (i + 1) * 0.5}px`; });
  }, { passive: true });
}

/* data katalog */
async function loadCatalog() {
  try {
    const [cats, prods, arts] = await Promise.all([listCategories(), listProducts({ sort: "rating" }), listArtisans()]);
    const catMap = Object.fromEntries(cats.map((c) => [c.slug, c.name]));
    $("#catRow").innerHTML = cats.map((c, i) =>
      `<a class="cat" href="/login.html" data-reveal="up" style="--d:${i * 80}ms"><div class="tile">${icon(c.icon || catIcon(c.slug))}</div>${esc(c.name)}</a>`).join("");
    $("#prodGrid").innerHTML = prods.slice(0, 8).map((p, i) =>
      `<div data-reveal="up" style="--d:${(i % 4) * 90}ms">${productCard(p, catMap[p.category])}</div>`).join("");
    $("#artisanGrid").innerHTML = arts.slice(0, 4).map((a, i) =>
      `<div data-reveal="${i % 2 ? "right" : "left"}">${artisanCard(a)}</div>`).join("");
    $("#prodGrid").addEventListener("click", (e) => { if (e.target.closest(".pcard")) location.href = "/login.html"; });
  } catch (err) {
    console.error(err);
    $("#prodGrid").innerHTML = `<div class="empty" style="grid-column:1/-1">Katalog belum dapat dimuat. Coba muat ulang halaman.</div>`;
  }
  initReveal(); initCounters();
}

/* tombol Masuk → Buka Aplikasi bila sudah login */
async function syncAuth() {
  try {
    const u = await getUser();
    if (!u) return;
    $("#navCta").innerHTML = `<a href="/beranda.html" class="btn btn-primary">Buka Aplikasi</a>` +
      (u.role === "admin" ? `<a href="/admincraft" class="btn btn-outline">Admin</a>` : "");
    $("#heroCta").href = "/beranda.html"; $("#ctaBtn").href = "/beranda.html"; $("#ctaBtn").textContent = "Buka Aplikasi";
  } catch (e) { console.warn(e); }
}

initReveal(); initCounters();
loadCatalog(); syncAuth();

if (!configured) {
  const b = document.createElement("div");
  b.className = "demo-banner";
  b.className = "demo-banner demo-float";
  b.textContent = "Mode demo: Supabase belum terhubung, data yang tampil adalah contoh.";
  document.body.appendChild(b);
}
