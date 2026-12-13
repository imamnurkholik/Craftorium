import { icon } from "./icons.js";
import { priceRange } from "./checkout-options.js";

export const rupiah = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID");
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const initials = (name = "") => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "CR";
export const fmtDate = (d) => new Date(d).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });

const CAT_ICON = { kaos: "shirt", merchandise: "gift", gantungan: "key", mug: "coffee", stiker: "sticker" };
export const catIcon = (slug) => CAT_ICON[slug] || "palette";

export function productImage(p, catName = "", { badge = true, extra = "" } = {}) {
  const img = p.image_url
    ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy">`
    : `<div class="ph">${icon(catIcon(p.category))}<span>${esc(catName || "Custom")}</span></div>`;
  return `<div class="pimg">${img}${badge && catName ? `<span class="badge">${esc(catName)}</span>` : ""}${extra}</div>`;
}

export function productCard(p, catName = "", { heart = false, liked = false } = {}) {
  const extra = heart ? `<span class="heart ${liked ? "on" : ""}" data-heart="${esc(p.id)}">${icon("heart")}</span>` : "";
  return `<article class="pcard" tabindex="0" role="button" data-id="${esc(p.id)}" aria-label="${esc(p.name)}">
    ${productImage(p, catName, { extra })}
    <h4>${esc(p.name)}</h4>
    <div class="by">${esc(p.artisan?.name || "Pengrajin Craftorium")}</div>
    <div class="pfoot"><span class="price">${(() => { const r = priceRange(p); return (r.min !== r.max ? `<small class="from">Mulai</small> ` : "") + rupiah(r.min); })()}</span><span class="rating">${icon("star")}${Number(p.rating).toFixed(1)}</span></div>
  </article>`;
}

export function artisanCard(a) {
  const av = a.logo_url ? `<div class="avatar"><img src="${esc(a.logo_url)}" alt=""></div>` : `<div class="avatar">${esc(initials(a.name))}</div>`;
  return `<div class="artisan" role="link" tabindex="0" data-artisan="${esc(a.id)}" aria-label="Lihat profil ${esc(a.name)}">
    ${av}
    <div><b>${esc(a.name)} ${a.verified ? icon("badge") : ""}</b>${a.specialty ? `<p>${esc(a.specialty)}</p>` : ""}${a.location ? `<small>${icon("pin")}${esc(a.location)}</small>` : ""}</div>
  </div>`;
}

/* Animasi muncul saat scroll */
export function initReveal(root = document) {
  const els = [...root.querySelectorAll("[data-reveal]:not(.in)")];
  if (!("IntersectionObserver" in window)) { els.forEach((e) => e.classList.add("in")); return; }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } });
  }, { threshold: 0.14, rootMargin: "0px 0px -6% 0px" });
  els.forEach((e) => io.observe(e));
}

/* Angka berhitung naik */
export function initCounters(root = document) {
  const els = root.querySelectorAll("[data-count]");
  const run = (el) => {
    const to = Number(el.dataset.count), suf = el.dataset.suffix || "", dur = 1400, t0 = performance.now();
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(to * e).toLocaleString("id-ID") + suf;
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  const io = new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) { run(en.target); io.unobserve(en.target); } }), { threshold: 0.6 });
  els.forEach((e) => io.observe(e));
}

let toastTimer;
export function toast(msg) {
  let t = document.querySelector(".toast");
  if (!t) { t = document.createElement("div"); t.className = "toast"; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 2400);
}

export function showMsg(el, text, type = "err") {
  el.textContent = text; el.className = "msg show " + type;
}
