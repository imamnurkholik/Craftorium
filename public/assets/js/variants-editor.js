// Editor varian + harga (dipakai maker dan admin). Setiap baris: nama varian dan harganya.
import { esc } from "./ui.js";
import { icon } from "./icons.js";

export function variantEditor(root, rows = []) {
  let list = rows.map((r) => ({ name: r.name, price: r.price }));
  const draw = () => {
    root.innerHTML = `<label>Varian &amp; harga</label>
      <p style="font-size:.8rem;color:var(--muted);margin:-2px 0 8px">Tiap varian punya harga sendiri. Kosongkan jika produk tidak punya varian, lalu isi harga di atas.</p>
      <div class="var-list">${list.map((r, i) => `<div class="var-row">
        <input class="input" data-k="name" data-i="${i}" placeholder="Nama varian, mis. XL" maxlength="40" value="${esc(r.name)}" aria-label="Nama varian ${i + 1}">
        <input class="input" data-k="price" data-i="${i}" type="number" min="0" inputmode="numeric" placeholder="Harga (Rp)" value="${r.price ?? ""}" aria-label="Harga varian ${i + 1}">
        <button type="button" class="btn btn-danger btn-sm" data-rm="${i}" aria-label="Hapus varian ${i + 1}">${icon("trash")}</button></div>`).join("")}</div>
      <button type="button" class="btn btn-outline btn-sm" id="varAdd">${icon("plus")} Tambah varian</button>`;
    root.querySelectorAll("input[data-k]").forEach((el) => el.addEventListener("input", () => { list[+el.dataset.i][el.dataset.k] = el.value; }));
    root.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => { list.splice(+b.dataset.rm, 1); draw(); }));
    root.querySelector("#varAdd").onclick = () => { list.push({ name: "", price: "" }); draw(); root.querySelectorAll('input[data-k="name"]').item(list.length - 1)?.focus(); };
  };
  draw();
  return { rows: () => list.filter((r) => String(r.name).trim() || String(r.price).trim()) };
}
