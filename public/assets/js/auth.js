import { icon, GOOGLE_SVG } from "./icons.js";
import { initReveal, showMsg } from "./ui.js";
import { makerForm, makerStatusCard } from "./maker-form.js";
import { configured, getUser, signIn, signUp, signInGoogle, resetPassword, demoLogin, homeFor } from "./api.js";

const $ = (s) => document.querySelector(s);
$("#back").innerHTML = icon("arrow").replace('class="icon', 'style="transform:scaleX(-1)" class="icon') + " Kembali";
$("#google").innerHTML = GOOGLE_SVG + " Lanjutkan dengan Google";
initReveal();

let mode = "in";
const msg = $("#msg");

const role = () => document.querySelector('input[name="role"]:checked').value;
let mf = null;
function syncShop() {
  const on = mode === "up" && role() === "maker";
  $("#makerForm").hidden = !on;
  if (on && !mf) mf = makerForm($("#makerForm"), { owner_name: $("#name").value.trim() });
}
document.querySelectorAll('input[name="role"]').forEach((r) => r.addEventListener("change", syncShop));

function setMode(m) {
  mode = m;
  const up = m === "up";
  $("#tabIn").classList.toggle("on", !up);
  $("#tabUp").classList.toggle("on", up);
  $("#nameField").hidden = !up;
  $("#roleField").hidden = !up;
  syncShop();
  $("#forgotWrap").hidden = up;
  $("#title").textContent = up ? "Buat akun baru" : "Selamat datang kembali";
  $("#sub").textContent = up ? "Pilih peran: pembeli untuk belanja, maker untuk berjualan." : "Masuk ke akun Craftorium kamu.";
  $("#submit").textContent = up ? "Daftar" : "Masuk";
  $("#pass").autocomplete = up ? "new-password" : "current-password";
  msg.className = "msg";
}
$("#tabIn").onclick = () => setMode("in");
$("#tabUp").onclick = () => setMode("up");
if (location.hash === "#daftar") setMode("up");

const go = async () => { const u = await getUser().catch(() => null); location.href = homeFor(u); };
const busy = (b, on, label) => { b.disabled = on; if (label) b.textContent = on ? "Memproses…" : label; };

$("#form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("#email").value.trim(), pass = $("#pass").value, name = $("#name").value.trim();
  if (!email || !pass) return showMsg(msg, "Isi email dan kata sandi.");
  if (pass.length < 6) return showMsg(msg, "Kata sandi minimal 6 karakter.");
  if (mode === "up" && !name) return showMsg(msg, "Isi nama lengkap.");
  const isMaker = mode === "up" && role() === "maker";
  if (isMaker) { const bad = mf.validate(); if (bad) return showMsg(msg, bad); }
  const btn = $("#submit"), label = mode === "up" ? "Daftar" : "Masuk";
  busy(btn, true, label);
  try {
    if (mode === "up") {
      const info = isMaker ? mf.values() : null;
      const { needsConfirm, mail } = await signUp(email, pass, name, role(), info?.shop_name || "", info);
      if (isMaker) {
        $("#form").hidden = true; $("#google").hidden = true; document.querySelector(".divider").hidden = true; document.querySelector(".tabs").hidden = true;
        $("#title").textContent = "Pendaftaran maker"; $("#sub").textContent = "";
        msg.className = "msg";
        $("#form").insertAdjacentHTML("beforebegin", `<div id="makerDone">${makerStatusCard({ status: "pending", email, mail, needsConfirm, justSent: true, app: { shop_name: info.shop_name, owner_name: info.owner_name, category: info.category, city: info.city, phone: info.phone } })}<button class="btn btn-primary btn-block" id="doneBtn" type="button">${needsConfirm ? "Ke halaman masuk" : "Lanjut"}</button></div>`);
        $("#doneBtn").onclick = () => (needsConfirm ? location.reload() : go());
        return;
      }
      if (needsConfirm) { showMsg(msg, "Akun dibuat. Cek email kamu untuk konfirmasi, lalu masuk.", "ok"); busy(btn, false, label); return; }
      go();
    } else {
      await signIn(email, pass);
      go();
    }
  } catch (err) {
    const m = String(err.message || err);
    showMsg(msg, /Invalid login/i.test(m) ? "Email atau kata sandi salah." : /already registered/i.test(m) ? "Email sudah terdaftar, silakan masuk." : m);
    busy(btn, false, label);
  }
});

$("#google").onclick = async () => {
  try { await signInGoogle(); } catch (err) { showMsg(msg, err.message || String(err)); }
};

$("#forgot").onclick = async (e) => {
  e.preventDefault();
  const email = $("#email").value.trim();
  if (!email) return showMsg(msg, "Isi email dulu, lalu klik Lupa kata sandi.");
  try { await resetPassword(email); showMsg(msg, "Tautan reset kata sandi sudah dikirim ke email kamu.", "ok"); }
  catch (err) { showMsg(msg, err.message || String(err)); }
};

if (!configured) {
  $("#demoBox").hidden = false;
  $("#demoUser").onclick = () => { demoLogin("customer"); go(); };
  $("#demoMaker").onclick = () => { demoLogin("maker"); go(); };
  $("#demoNewMaker").onclick = () => { demoLogin("maker", { id: "demo-newmaker", email: "maker.baru@demo.local", name: "Maker Baru", makerStatus: "none" }); go(); };
  $("#demoAdmin").onclick = () => { location.href = "/admincraft"; };
}

// sudah login? langsung ke aplikasi
getUser().then((u) => { if (u && !location.hash.includes("error")) location.href = homeFor(u); }).catch(() => {});
