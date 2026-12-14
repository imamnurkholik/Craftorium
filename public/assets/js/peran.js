import { LOGO } from "./icons.js";
import { showMsg } from "./ui.js";
import { getUser, chooseRole, homeFor, signOut, submitMakerApplication } from "./api.js";
import { makerForm } from "./maker-form.js";

const $ = (s) => document.querySelector(s);
$("#logo").innerHTML = LOGO;
const role = () => document.querySelector('input[name="role"]:checked').value;
let mf = null;
const sync = () => {
  const on = role() === "maker";
  $("#makerForm").hidden = !on;
  if (on && !mf) mf = makerForm($("#makerForm"), { owner_name: user?.name || "" });
};
document.querySelectorAll('input[name="role"]').forEach((r) => r.addEventListener("change", sync));

let user = null;
getUser().then((u) => {
  if (!u) return location.replace("/login.html");
  if (u.onboarded !== false) return location.replace(homeFor(u));
  user = u;
}).catch(() => location.replace("/login.html"));

$("#form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!user) return;
  const r = role();
  if (r === "maker") { const bad = mf.validate(); if (bad) return showMsg($("#msg"), bad); }
  const info = r === "maker" ? mf.values() : null;
  const b = $("#go"); b.disabled = true; b.textContent = "Memproses…";
  try {
    await chooseRole(user, r, info?.shop_name || "");
    if (r === "maker") {
      const res = await submitMakerApplication({ ...user, role: "maker", onboarded: true }, info);
      try { sessionStorage.setItem("cr_just_sent", JSON.stringify({ mail: res.mail })); } catch {}
    }
    location.href = r === "maker" ? "/maker.html" : "/beranda.html";
  } catch (err) { showMsg($("#msg"), err.message || String(err)); b.disabled = false; b.textContent = "Lanjutkan"; }
});
$("#out").onclick = async () => { await signOut(); location.href = "/login.html"; };
