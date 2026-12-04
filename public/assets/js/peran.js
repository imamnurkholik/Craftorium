import { LOGO } from "./icons.js";
import { showMsg } from "./ui.js";
import { getUser, chooseRole, homeFor, signOut } from "./api.js";

const $ = (s) => document.querySelector(s);
$("#logo").innerHTML = LOGO;
const role = () => document.querySelector('input[name="role"]:checked').value;
const sync = () => { $("#shopField").hidden = role() !== "maker"; };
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
  const r = role(), shop = $("#shop").value.trim();
  if (r === "maker" && !shop) return showMsg($("#msg"), "Isi nama toko untuk akun maker.");
  const b = $("#go"); b.disabled = true; b.textContent = "Memproses…";
  try {
    await chooseRole(user, r, shop);
    location.href = r === "maker" ? "/maker.html" : "/beranda.html";
  } catch (err) { showMsg($("#msg"), err.message || String(err)); b.disabled = false; b.textContent = "Lanjutkan"; }
});
$("#out").onclick = async () => { await signOut(); location.href = "/login.html"; };
