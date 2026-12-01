// Komponen kotak PIN 6 angka (dipakai gerbang /admincraft dan halaman Pengaturan).
/* ---------- kotak PIN 6 angka ---------- */
export function pinBoxes(el, onChange) {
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

