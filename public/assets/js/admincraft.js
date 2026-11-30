// Pintu masuk /admincraft: login admin + PIN 6 angka, lalu memuat dasbor admin.
import { LOGO } from "./icons.js";
import { getUser, adminPinExists, adminSetPin, adminVerifyPin } from "./api.js";
import { startAdmin } from "./admin.js";

const $ = (s) => document.querySelector(s);
const OK_KEY = "cr_pin_ok";
const unlocked = (u) => { try { return sessionStorage.getItem(OK_KEY) === u.id; } catch { return false; } };
const markUnlocked = (u) => { try { sessionStorage.setItem(OK_KEY, u.id); } catch {} };

/* ---------- kotak PIN 6 angka ---------- */
function pinBoxes(el, onChange) {
  el.innerHTML = Array.from({ length: 6 }, (_, i) =>
    `<input inputmode="numeric" pattern="[0-9]*" maxlength="1" autocomplete="off" aria-label="Angka ${i + 1}">`).join("");
  const boxes = [...el.querySelectorAll("input")];
  const fill = (from, digits) => {
    digits.split("").forEach((d, k) => { if (boxes[from + k]) boxes[from + k].value = d; });
    boxes[Math.min(from + digits.length, 5)].focus();
    onChange();
  };
  boxes.forEach((b, i) => {
    b.addEventListener("input", () => {
      const d = b.value.replace(/\D/g, "");
      b.value = "";
      if (d) fill(i, d.slice(0, 6 - i)); else onChange();
    });
    b.addEventListener("keydown", (e) => {
      if (e.key === "Backspace" && !b.value && i > 0) { boxes[i - 1].value = ""; boxes[i - 1].focus(); onChange(); }
      if (e.key === "ArrowLeft" && i > 0) boxes[i - 1].focus();
      if (e.key === "ArrowRight" && i < 5) boxes[i + 1].focus();
    });
    b.addEventListener("paste", (e) => {
      e.preventDefault();
      const d = (e.clipboardData.getData("text") || "").replace(/\D/g, "").slice(0, 6);
      if (d) fill(0, d);
    });
    b.addEventListener("focus", () => b.select());
  });
  return {
    get value() { return boxes.map((b) => b.value).join(""); },
    clear() { boxes.forEach((b) => (b.value = "")); boxes[0].focus(); onChange(); },
    focus() { boxes[0].focus(); },
    shake() { el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake"); },
  };
}

function showMsg(text, type = "err") {
  const m = $("#pinMsg"); m.textContent = text; m.className = "msg show " + type;
}

function denied(text, withLogin) {
  $("#gate").hidden = true; $("#app").hidden = true;
  $("#deniedTxt").textContent = text;
  $("#denied").hidden = false;
  if (!withLogin) document.querySelector('#denied a[href="/login.html"]').hidden = true;
}

(async function init() {
  const me = await getUser();
  if (!me) return denied("Silakan masuk terlebih dahulu, lalu buka kembali /admincraft.", true);
  if (me.role !== "admin") return denied("Akun " + me.email + " bukan admin. Minta admin untuk mengubah role akunmu.", false);

  if (unlocked(me)) return open(me);

  const hasPin = await adminPinExists();
  $("#pinLogo").innerHTML = LOGO;
  $("#gate").hidden = false;

  const setup = !hasPin;
  $("#pinTitle").textContent = setup ? "Buat PIN admin" : "Masukkan PIN admin";
  $("#pinSub").textContent = setup
    ? "Buat PIN 6 angka, lalu ketik ulang untuk konfirmasi. PIN ini diminta setiap kali halaman admin dibuka."
    : "Masukkan 6 angka PIN untuk membuka halaman admin.";
  $("#gConfirm").hidden = !setup;
  $("#pinSubmit").textContent = setup ? "Simpan PIN & buka halaman admin" : "Buka halaman admin";

  const refresh = () => {
    const ready = pin.value.length === 6 && (!setup || confirm.value.length === 6);
    $("#pinSubmit").disabled = !ready;
  };
  const pin = pinBoxes(document.querySelector('[data-pin="pin"]'), refresh);
  const confirm = pinBoxes(document.querySelector('[data-pin="confirm"]'), refresh);
  pin.focus();

  $("#pinForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#pinSubmit"); btn.disabled = true;
    $("#pinMsg").className = "msg";
    try {
      if (setup) {
        if (pin.value !== confirm.value) { showMsg("Konfirmasi PIN tidak sama dengan PIN."); confirm.clear(); confirm.shake(); return; }
        await adminSetPin(pin.value, confirm.value);
      } else if (!(await adminVerifyPin(pin.value))) {
        showMsg("PIN salah. Coba lagi."); pin.clear(); pin.shake(); return;
      }
      markUnlocked(me);
      open(me);
    } catch (err) {
      showMsg(err.message || String(err)); pin.clear(); pin.shake();
    } finally { refresh(); }
  });
})().catch((e) => { console.error(e); denied("Terjadi kesalahan: " + (e.message || e), false); });

async function open(me) {
  $("#gate").hidden = true; $("#denied").hidden = true; $("#app").hidden = false;
  await startAdmin(me);
}
