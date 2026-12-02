// /admincraft: halaman admin terpisah, hanya dengan PIN 6 angka (tanpa login akun).
import { LOGO_FULL } from "./icons.js";
import { configured, hasSession, needsSetup, setupDemoPin, gateLogin } from "./admin-api.js";
import { startAdmin } from "./admin.js";
import { pinBoxes } from "./pinboxes.js";

const $ = (s) => document.querySelector(s);
const showMsg = (text, type = "err") => { const m = $("#pinMsg"); m.textContent = text; m.className = "msg show " + type; };

async function open() {
  $("#gate").hidden = true; $("#app").hidden = false;
  await startAdmin();
}

async function showGate() {
  $("#app").hidden = true; $("#gate").hidden = false;
  $("#pinLogo").innerHTML = LOGO_FULL;
  const setup = await needsSetup();   // hanya mode demo yang perlu membuat PIN dulu
  $("#pinTitle").textContent = setup ? "Buat PIN admin" : "Masukkan PIN";
  $("#pinSub").textContent = setup
    ? "Mode demo: buat PIN 6 angka, lalu ketik ulang untuk konfirmasi."
    : "Masukkan 6 angka PIN untuk membuka halaman admin.";
  $("#gConfirm").hidden = !setup;
  $("#pinSubmit").textContent = setup ? "Simpan PIN & buka halaman admin" : "Buka halaman admin";
  $("#pinMsg").className = "msg";

  const refresh = () => { $("#pinSubmit").disabled = !(pin.value.length === 6 && (!setup || confirm.value.length === 6)); };
  const pin = pinBoxes(document.querySelector('[data-pin="pin"]'), refresh);
  const confirm = pinBoxes(document.querySelector('[data-pin="confirm"]'), refresh);
  pin.focus();

  $("#pinForm").onsubmit = async (e) => {
    e.preventDefault();
    const btn = $("#pinSubmit"); btn.disabled = true;
    $("#pinMsg").className = "msg";
    try {
      if (setup) {
        if (pin.value !== confirm.value) { showMsg("Konfirmasi PIN tidak sama dengan PIN."); confirm.clear(); confirm.shake(); return; }
        await setupDemoPin(pin.value, confirm.value);
      }
      await gateLogin(pin.value);
      await open();
    } catch (err) {
      showMsg(err.message || String(err)); pin.clear(); pin.shake();
    } finally { refresh(); }
  };
}

addEventListener("admin-expired", () => location.reload());
(hasSession() ? open() : showGate()).catch((e) => { console.error(e); showMsg(e.message || String(e)); });
