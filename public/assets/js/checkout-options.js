// Pilihan pengiriman & pembayaran. Tarif ongkir juga dihitung ulang di server (fungsi checkout di Supabase).
export const SHIPPING = [
  { id: "hemat", name: "Hemat", eta: "4–7 hari kerja", cost: 10000 },
  { id: "reguler", name: "Reguler", eta: "2–4 hari kerja", cost: 15000 },
  { id: "express", name: "Express", eta: "1–2 hari kerja", cost: 30000 },
  { id: "ambil", name: "Ambil di tempat", eta: "Ambil sendiri di toko pengrajin", cost: 0 },
];
export const PAYMENTS = [
  { id: "transfer", name: "Transfer bank", hint: "Transfer ke rekening Craftorium, lalu konfirmasi" },
  { id: "qris", name: "QRIS", hint: "Scan kode QR dari e-wallet atau m-banking apa pun" },
  { id: "cod", name: "Bayar di tempat (COD)", hint: "Bayar tunai saat pesanan diterima" },
];
export const shipOf = (id) => SHIPPING.find((s) => s.id === id);
export const payOf = (id) => PAYMENTS.find((p) => p.id === id);
export const PAY_STATUS = { belum_bayar: "Belum dibayar", menunggu_verifikasi: "Menunggu verifikasi", lunas: "Lunas" };

/* ---------- harga per varian ---------- */
export const unitPrice = (product, variant) => {
  const v = product?.variant_prices?.[variant];
  return Number.isFinite(Number(v)) && v !== undefined && v !== null ? Number(v) : Number(product?.price || 0);
};
export const priceRange = (product) => {
  const vals = (product?.variants || []).map((v) => unitPrice(product, v));
  if (!vals.length) return { min: Number(product?.price || 0), max: Number(product?.price || 0) };
  return { min: Math.min(...vals), max: Math.max(...vals) };
};
/** Dari baris editor [{name, price}] → {variants, variant_prices, price (terendah)} */
export function normalizeVariants(rows, basePrice) {
  const clean = (rows || []).map((r) => ({ name: String(r.name || "").trim(), price: Math.round(Number(r.price)) })).filter((r) => r.name);
  const seen = new Set();
  for (const r of clean) {
    if (seen.has(r.name.toLowerCase())) throw new Error(`Nama varian "${r.name}" dobel`);
    seen.add(r.name.toLowerCase());
    if (!Number.isFinite(r.price) || r.price < 0) throw new Error(`Harga varian "${r.name}" tidak valid`);
  }
  if (!clean.length) {
    const p = Math.round(Number(basePrice));
    if (!Number.isFinite(p) || p < 0) throw new Error("Harga tidak valid");
    return { variants: [], variant_prices: {}, price: p };
  }
  return { variants: clean.map((r) => r.name), variant_prices: Object.fromEntries(clean.map((r) => [r.name, r.price])), price: Math.min(...clean.map((r) => r.price)) };
}
/** Varian bawaan produk lama (tanpa harga per varian) → baris editor */
export const variantRows = (p) => (p.variants || []).map((name) => ({ name, price: unitPrice(p, name) }));
