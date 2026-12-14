// Lapisan data: Supabase bila dikonfigurasi, localStorage (mode demo) bila belum.
import { CONFIG } from "./config.js";
import { DEMO_CATEGORIES, DEMO_ARTISANS, DEMO_PRODUCTS } from "./demo.js";
import { unitPrice, normalizeVariants, shipOf } from "./checkout-options.js";

export const configured = Boolean(
  CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY && /^https?:\/\//.test(CONFIG.SUPABASE_URL)
);

let _client = null;
export async function sb() {
  if (!configured) return null;
  if (_client) return _client;
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
  _client = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  return _client;
}

/* ---------- penyimpanan demo ---------- */
const LS = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const uid = () => Math.random().toString(36).slice(2, 10);
const DEMO_SHOP_ID = "a1"; // di mode demo, Maker Demo mengelola toko ini
const demoProducts = () => LS.get("cr_products", DEMO_PRODUCTS);

/* ---------- AUTH ---------- */
export async function getUser() {
  if (!configured) return LS.get("cr_demo_user", null);
  const c = await sb();
  const { data } = await c.auth.getSession();
  const u = data.session?.user;
  if (!u) return null;
  const prof = await getProfile(u.id);
  return {
    id: u.id,
    email: u.email,
    name: prof?.full_name || u.user_metadata?.full_name || u.user_metadata?.name || u.email?.split("@")[0],
    avatar: prof?.avatar_url || u.user_metadata?.avatar_url || null,
    role: prof?.role || "customer",
    phone: prof?.phone || "",
    onboarded: prof?.onboarded !== false,
    makerStatus: prof?.maker_status || "none",
  };
}

async function getProfile(id) {
  const c = await sb();
  const { data } = await c.from("profiles").select("*").eq("id", id).maybeSingle();
  return data;
}

export async function signUp(email, password, fullName, role = "customer", shopName = "", makerInfo = null) {
  if (!configured) throw new Error("Supabase belum dikonfigurasi. Gunakan tombol Masuk Demo.");
  const c = await sb();
  const { data, error } = await c.auth.signUp({
    email, password,
    options: {
      data: { full_name: fullName, want_role: role === "maker" ? "maker" : "customer", shop_name: shopName || null, ...(role === "maker" && makerInfo ? { maker_info: makerInfo } : {}) },
      emailRedirectTo: location.origin + "/beranda.html",
    },
  });
  if (error) throw error;
  const mail = role === "maker" && makerInfo ? await notifyMakerReceived(email).catch(() => null) : null;
  return { needsConfirm: !data.session, mail };
}

export async function signIn(email, password) {
  if (!configured) throw new Error("Supabase belum dikonfigurasi. Gunakan tombol Masuk Demo.");
  const c = await sb();
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function signInGoogle() {
  if (!configured) throw new Error("Supabase belum dikonfigurasi. Login Google aktif setelah Supabase terhubung.");
  const c = await sb();
  const { error } = await c.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: location.origin + "/beranda.html" },
  });
  if (error) throw error;
}

export async function resetPassword(email) {
  const c = await sb();
  const { error } = await c.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/login.html" });
  if (error) throw error;
}

export function demoLogin(role = "customer", extra = {}) {
  const names = { admin: "Admin Demo", maker: "Maker Demo", customer: "Pengguna Demo" };
  LS.set("cr_demo_user", {
    id: "demo-" + role, email: role + "@demo.local", name: names[role] || names.customer,
    role, avatar: null, phone: "", onboarded: true, makerStatus: role === "maker" ? "approved" : "none", ...extra,
  });
}

/** Tujuan setelah login sesuai peran. */
export const homeFor = (u) => (!u ? "/login.html" : u.onboarded === false ? "/peran.html" : u.role === "maker" ? "/maker.html" : "/beranda.html");

/** Pilih peran setelah login pertama (mis. lewat Google). */
export async function chooseRole(user, role, shopName = "") {
  if (!configured) {
    LS.set("cr_demo_user", { ...user, role, onboarded: true, makerStatus: role === "maker" ? (user.makerStatus === "approved" ? "approved" : "none") : "none" });
    return role;
  }
  const c = await sb();
  const { error } = await c.rpc("choose_role", { p_role: role, p_shop_name: shopName || null });
  if (error) throw new Error(error.message);
  return role;
}

export async function signOut() {
  if (!configured) { LS.del("cr_demo_user"); return; }
  const c = await sb();
  await c.auth.signOut();
}

export async function updateProfile(user, patch) {
  if (!configured) { LS.set("cr_demo_user", { ...user, name: patch.full_name ?? user.name, phone: patch.phone ?? user.phone }); return; }
  const c = await sb();
  const { error } = await c.from("profiles").update(patch).eq("id", user.id);
  if (error) throw error;
}

/* ---------- KATALOG ---------- */
export async function listCategories() {
  if (!configured) return DEMO_CATEGORIES;
  const c = await sb();
  const { data, error } = await c.from("categories").select("*").order("sort_order");
  if (error || !data?.length) return DEMO_CATEGORIES;
  return data;
}

export async function listArtisans() {
  if (!configured) return DEMO_ARTISANS.map((a) => (a.id === DEMO_SHOP_ID ? { ...a, ...LS.get("cr_shop", {}) } : a));
  const c = await sb();
  const { data } = await c.from("artisans").select("*").order("created_at");
  return data?.length ? data : DEMO_ARTISANS;
}

export async function listProducts({ category = "all", q = "", sort = "new", includeInactive = false } = {}) {
  let rows;
  if (!configured) {
    rows = demoProducts().filter((p) => includeInactive || p.active !== false);
  } else {
    const c = await sb();
    let query = c.from("products").select("*, artisan:artisans(id,name,location)");
    if (!includeInactive) query = query.eq("active", true);
    const { data, error } = await query.order("created_at", { ascending: false });
    if (error) throw error;
    rows = data.length || includeInactive ? data : DEMO_PRODUCTS;
  }
  if (category !== "all") rows = rows.filter((p) => p.category === category);
  if (q) {
    const s = q.toLowerCase();
    rows = rows.filter((p) => (p.name + " " + (p.artisan?.name || "") + " " + (p.description || "")).toLowerCase().includes(s));
  }
  if (sort === "price-asc") rows = [...rows].sort((a, b) => a.price - b.price);
  if (sort === "price-desc") rows = [...rows].sort((a, b) => b.price - a.price);
  if (sort === "rating") rows = [...rows].sort((a, b) => b.rating - a.rating);
  return rows;
}

/* ---------- KERANJANG & PESANAN ---------- */
export async function getCart(user) {
  if (!configured) return LS.get("cr_cart", []);
  const c = await sb();
  const { data, error } = await c.from("cart_items").select("*, product:products(id,name,price,image_url,category,variants,variant_prices)").order("created_at");
  if (error) throw error;
  return data;
}

export async function addToCart(user, { product, variant, note, qty }) {
  if (!configured) {
    const cart = LS.get("cr_cart", []);
    cart.push({ id: uid(), product_id: product.id, variant, note, qty, product: { id: product.id, name: product.name, price: product.price, image_url: product.image_url, category: product.category, variants: product.variants, variant_prices: product.variant_prices } });
    LS.set("cr_cart", cart);
    return;
  }
  const c = await sb();
  const { error } = await c.from("cart_items").insert({ product_id: product.id, variant, note, qty });
  if (error) throw error;
}

export async function removeFromCart(id) {
  if (!configured) { LS.set("cr_cart", LS.get("cr_cart", []).filter((i) => i.id !== id)); return; }
  const c = await sb();
  const { error } = await c.from("cart_items").delete().eq("id", id);
  if (error) throw error;
}

export async function checkout(o = {}) {
  const { note = null, voucher = null, ship = "reguler", pay = "transfer", name = "", phone = "", address = "" } = o;
  if (!configured) {
    const cart = LS.get("cr_cart", []);
    if (!cart.length) throw new Error("Keranjang kosong");
    if (ship !== "ambil" && (name.trim().length < 2 || phone.trim().length < 8 || address.trim().length < 10)) throw new Error("Lengkapi nama, nomor telepon, dan alamat lengkap");
    const orders = LS.get("cr_orders", []);
    const items = cart.map((i) => ({
      id: uid(), product_id: i.product_id, product_name: i.product.name, variant: i.variant, note: i.note, qty: i.qty, price: unitPrice(i.product, i.variant), status: "baru",
      artisan_id: (demoProducts().find((p) => p.id === i.product_id)?.artisan || {}).id || null,
    }));
    const sub = items.reduce((s, i) => s + i.qty * i.price, 0), cost = shipOf(ship)?.cost ?? 0;
    const u = LS.get("cr_demo_user", {});
    const order = {
      id: uid(), created_at: new Date().toISOString(), status: "baru", note, voucher: voucher === "CRAFT20" ? voucher : null,
      subtotal: sub, shipping_cost: cost, total: (voucher === "CRAFT20" ? Math.round(sub * 0.8) : sub) + cost,
      shipping_method: ship, payment_method: pay, payment_status: "belum_bayar",
      ship_name: name.trim() || null, ship_phone: phone.trim() || null, ship_address: address.trim() || null,
      user_email: u.email, user_id: u.id, user_name: u.name, items,
    };
    LS.set("cr_orders", [order, ...orders]); LS.set("cr_cart", []);
    return order.id;
  }
  const c = await sb();
  const { data, error } = await c.rpc("checkout", {
    p_note: note || null, p_voucher: voucher || null, p_ship_method: ship, p_pay_method: pay,
    p_name: name || null, p_phone: phone || null, p_address: address || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function confirmPayment(orderId) {
  if (!configured) { LS.set("cr_orders", LS.get("cr_orders", []).map((o) => (o.id === orderId && o.payment_status === "belum_bayar" ? { ...o, payment_status: "menunggu_verifikasi" } : o))); return; }
  const c = await sb();
  const { error } = await c.rpc("confirm_payment", { p_order: orderId });
  if (error) throw new Error(error.message);
}

/** Info pembayaran (rekening & QRIS) yang diisi admin di /admincraft → Pengaturan. */
export async function getPaySettings() {
  if (!configured) return LS.get("cr_pay", {});
  const c = await sb();
  const { data } = await c.from("site_settings").select("key,value");
  return Object.fromEntries((data || []).map((r) => [r.key, r.value]));
}
export const demoSavePaySettings = (v) => LS.set("cr_pay", v);

export async function myOrders() {
  if (!configured) return LS.get("cr_orders", []);
  const c = await sb();
  const { data, error } = await c.from("orders").select("*, items:order_items(*)").order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

/* ---------- ADMIN ---------- */
export async function adminStats() {
  if (!configured) {
    const o = LS.get("cr_orders", []);
    return { users: 3, products: demoProducts().length, orders: o.length, revenue: o.filter((x) => x.status !== "batal").reduce((s, x) => s + x.total, 0) };
  }
  const c = await sb();
  const count = async (t) => (await c.from(t).select("*", { count: "exact", head: true })).count || 0;
  const { data: ord } = await c.from("orders").select("total,status");
  return {
    users: await count("profiles"), products: await count("products"), orders: ord?.length || 0,
    revenue: (ord || []).filter((x) => x.status !== "batal").reduce((s, x) => s + x.total, 0),
  };
}

const DEMO_USERS_SEED = [
  { id: "demo-admin", email: "admin@demo.local", full_name: "Admin Demo", role: "admin", maker_status: "none", phone: "", created_at: new Date().toISOString() },
  { id: "demo-customer", email: "pengguna@demo.local", full_name: "Pengguna Demo", role: "customer", maker_status: "none", phone: "0812000111", created_at: new Date().toISOString() },
  { id: "demo-maker", email: "maker@demo.local", full_name: "Maker Demo", role: "maker", maker_status: "approved", phone: "0812000222", created_at: new Date().toISOString() },
];
const demoUsers = () => LS.get("cr_demo_users", DEMO_USERS_SEED);
export async function adminUsers() {
  if (!configured) return demoUsers();
  const c = await sb();
  const { data, error } = await c.from("profiles").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

/* ---------- admin: edit/hapus pengguna (mode demo) ---------- */
export async function demoUpdateUser(id, patch) {
  const list = demoUsers();
  const cur = list.find((u) => u.id === id);
  if (!cur) throw new Error("Pengguna tidak ditemukan");
  if (cur.role === "admin") throw new Error("Akun admin tidak bisa diubah dari sini");
  const name = String(patch.full_name || "").trim();
  if (name.length < 2) throw new Error("Nama minimal 2 karakter");
  if (!["customer", "maker"].includes(patch.role)) throw new Error("Peran tidak valid");
  const next = { ...cur, full_name: name, phone: String(patch.phone || "").trim(), role: patch.role, maker_status: patch.role === "maker" ? (cur.role === "maker" ? cur.maker_status : "approved") : "none" };
  LS.set("cr_demo_users", list.map((u) => (u.id === id ? next : u)));
}
export async function demoDeleteUser(id) {
  const list = demoUsers();
  const cur = list.find((u) => u.id === id);
  if (!cur) throw new Error("Pengguna tidak ditemukan");
  if (cur.role === "admin") throw new Error("Akun admin tidak bisa dihapus");
  LS.set("cr_demo_users", list.filter((u) => u.id !== id));
  LS.set("cr_maker_apps", demoApps().filter((a) => a.user_id !== id));
}

/* ---------- pendaftaran maker ---------- */
const DEMO_APPS_SEED = [{
  user_id: "demo-app-1", email: "dewi@example.com", shop_name: "Anyaman Dewi", owner_name: "Dewi Anggraini", phone: "081355577788",
  city: "Tasikmalaya", category: "Anyaman bambu", description: "Kami membuat tas dan keranjang anyaman bambu secara manual bersama 6 pengrajin ibu rumah tangga.",
  social_url: "https://instagram.com/anyamandewi", status: "pending", admin_note: null, created_at: new Date().toISOString(),
}];
const demoApps = () => LS.get("cr_maker_apps", DEMO_APPS_SEED);

export async function notifyMakerReceived(email) {
  if (!configured) return { sent: false, configured: false, demo: true };
  try {
    const res = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/maker-mail`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: CONFIG.SUPABASE_ANON_KEY },
      body: JSON.stringify({ email }),
    });
    return await res.json();
  } catch { return { sent: false, configured: false }; }
}

/** Kirim informasi pendukung maker. Mengembalikan {status, mail}. */
export async function submitMakerApplication(user, info) {
  if (!configured) {
    const app = { user_id: user.id, email: user.email, shop_name: info.shop_name, owner_name: info.owner_name, phone: info.phone, city: info.city,
      category: info.category, description: info.description, social_url: info.social_url || null, status: "pending", admin_note: null, created_at: new Date().toISOString() };
    LS.set("cr_maker_apps", [app, ...demoApps().filter((a) => a.user_id !== user.id)]);
    LS.set("cr_demo_user", { ...user, makerStatus: "pending" });
    return { status: "pending", mail: { sent: false, configured: false, demo: true } };
  }
  const c = await sb();
  const { error } = await c.rpc("submit_maker_application", {
    p_shop_name: info.shop_name, p_owner_name: info.owner_name, p_phone: info.phone, p_city: info.city,
    p_category: info.category, p_description: info.description, p_social_url: info.social_url || null,
  });
  if (error) throw new Error(error.message);
  const mail = await notifyMakerReceived(user.email);
  return { status: "pending", mail };
}

export async function myMakerApplication(user) {
  if (!configured) return demoApps().find((a) => a.user_id === user.id) || null;
  const c = await sb();
  const { data } = await c.from("maker_applications").select("*").eq("user_id", user.id).maybeSingle();
  return data;
}

export async function demoApplications(status) { return { rows: demoApps().filter((a) => !status || a.status === status), mail_configured: false }; }
export async function demoReviewApplication(user_id, decision, note) {
  if (decision === "rejected" && String(note || "").trim().length < 3) throw new Error("Tulis alasan penolakan agar maker tahu apa yang harus diperbaiki");
  LS.set("cr_maker_apps", demoApps().map((a) => (a.user_id === user_id ? { ...a, status: decision, admin_note: note || null } : a)));
  const cu = LS.get("cr_demo_user", null);
  if (cu && cu.id === user_id) LS.set("cr_demo_user", { ...cu, makerStatus: decision });
  return { ok: true, mail: { sent: false, configured: false, demo: true } };
}

export async function setUserRole(id, role) {
  if (!configured) return;
  const c = await sb();
  const { error } = await c.from("profiles").update({ role }).eq("id", id);
  if (error) throw error;
}

export async function saveProduct(p) {
  const v = normalizeVariants(p.variant_rows, p.price);
  const row = {
    name: p.name, description: p.description || null, price: v.price, category: p.category || null,
    artisan_id: p.artisan_id || null, image_url: p.image_url || null,
    variants: v.variants, variant_prices: v.variant_prices,
    rating: Number(p.rating) || 4.8, featured: !!p.featured, active: p.active !== false,
  };
  if (!configured) {
    const list = demoProducts();
    const art = DEMO_ARTISANS.find((a) => a.id === p.artisan_id);
    const full = { ...row, artisan: art ? { id: art.id, name: art.name } : null };
    if (p.id) LS.set("cr_products", list.map((x) => (x.id === p.id ? { ...x, ...full } : x)));
    else LS.set("cr_products", [{ id: uid(), ...full }, ...list]);
    return;
  }
  const c = await sb();
  const { error } = p.id ? await c.from("products").update(row).eq("id", p.id) : await c.from("products").insert(row);
  if (error) throw error;
}

export async function deleteProduct(id) {
  if (!configured) { LS.set("cr_products", demoProducts().filter((x) => x.id !== id)); return; }
  const c = await sb();
  const { error } = await c.from("products").delete().eq("id", id);
  if (error) throw error;
}

export async function adminOrders() {
  if (!configured) return LS.get("cr_orders", []);
  const c = await sb();
  const { data, error } = await c.from("orders").select("*, items:order_items(*)").order("created_at", { ascending: false });
  if (error) throw error;
  const users = await adminUsers();
  const map = Object.fromEntries(users.map((u) => [u.id, u.email]));
  return data.map((o) => ({ ...o, user_email: map[o.user_id] || "-" }));
}

export async function setOrderStatus(id, status) {
  if (!configured) { LS.set("cr_orders", LS.get("cr_orders", []).map((o) => (o.id === id ? { ...o, status } : o))); return; }
  const c = await sb();
  const { error } = await c.from("orders").update({ status }).eq("id", id);
  if (error) throw error;
}

/* ---------- PIN HALAMAN ADMIN (/admincraft) ---------- */
const demoPin = () => LS.get("cr_admin_pin", null);

export async function adminPinExists() {
  if (!configured) return Boolean(demoPin());
  const c = await sb();
  const { data, error } = await c.rpc("admin_pin_status");
  if (error) throw error;
  return Boolean(data);
}

export async function adminSetPin(pin, confirm, oldPin = null) {
  if (!/^\d{6}$/.test(pin)) throw new Error("PIN harus 6 angka");
  if (pin !== confirm) throw new Error("Konfirmasi PIN tidak sama");
  if (!configured) {
    if (demoPin() && demoPin() !== oldPin) throw new Error("PIN lama salah");
    return LS.set("cr_admin_pin", pin);
  }
  const c = await sb();
  const { error } = await c.rpc("admin_set_pin", { p_pin: pin, p_confirm: confirm, p_old: oldPin });
  if (error) throw new Error(error.message);
}

export async function adminVerifyPin(pin) {
  if (!configured) return demoPin() === pin;
  const c = await sb();
  const { data, error } = await c.rpc("admin_verify_pin", { p_pin: pin });
  if (error) throw new Error(error.message);
  return data === true;
}

/* ---------- UNGGAH GAMBAR PRODUK ---------- */
// Perkecil di browser (maks. sisi 1200px, JPEG) supaya cepat diunggah dan hemat kuota.
export async function shrinkImage(file, max, quality) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas");
  cv.width = Math.round(bmp.width * scale); cv.height = Math.round(bmp.height * scale);
  const ctx = cv.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("Gagal memproses gambar"))), "image/jpeg", quality));
}

export async function uploadProductImage(file) {
  if (!file.type.startsWith("image/")) throw new Error("File harus berupa gambar (JPG, PNG, WebP)");
  if (file.size > 15 * 1024 * 1024) throw new Error("Ukuran gambar maksimal 15 MB");
  if (!configured) {
    const blob = await shrinkImage(file, 600, 0.75);
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
  }
  const blob = await shrinkImage(file, 1200, 0.85);
  const c = await sb();
  const path = `products/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await c.storage.from("product-images").upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000" });
  if (error) throw new Error(error.message);
  return c.storage.from("product-images").getPublicUrl(path).data.publicUrl;
}


/* =====================================================================
   MAKER: toko & produk milik sendiri
   ===================================================================== */
export async function myShop(user) {
  if (!configured) return { ...DEMO_ARTISANS.find((a) => a.id === DEMO_SHOP_ID), ...LS.get("cr_shop", {}) };
  const c = await sb();
  const { data, error } = await c.from("artisans").select("*").eq("owner_id", user.id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function saveShop(user, shop, patch) {
  const row = {
    name: String(patch.name || "").trim(), specialty: patch.specialty?.trim() || null, location: patch.location?.trim() || null,
    bio: patch.bio?.trim() || null, logo_url: patch.logo_url || null, banner_url: patch.banner_url || null,
  };
  if (!row.name) throw new Error("Nama toko wajib diisi");
  if (!configured) { LS.set("cr_shop", row); return; }
  const c = await sb();
  const { error } = await c.from("artisans").update({ ...row, updated_at: new Date().toISOString() }).eq("id", shop.id);
  if (error) throw error;
}

export async function myProducts(shop) {
  if (!configured) return demoProducts().filter((p) => p.artisan?.id === shop.id);
  const c = await sb();
  const { data, error } = await c.from("products").select("*").eq("artisan_id", shop.id).order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function saveMyProduct(shop, p) {
  const v = normalizeVariants(p.variant_rows, p.price);
  const row = {
    name: String(p.name || "").trim(), description: p.description?.trim() || null, price: v.price,
    category: p.category || null, image_url: p.image_url || null,
    variants: v.variants, variant_prices: v.variant_prices, active: p.active !== false,
  };
  if (!row.name) throw new Error("Nama produk wajib diisi");
  if (!configured) {
    const list = demoProducts();
    const full = { ...row, artisan: { id: shop.id, name: shop.name }, rating: 4.8, featured: false };
    if (p.id) LS.set("cr_products", list.map((x) => (x.id === p.id ? { ...x, ...full } : x)));
    else LS.set("cr_products", [{ id: uid(), ...full }, ...list]);
    return;
  }
  const c = await sb();
  const { error } = p.id ? await c.from("products").update(row).eq("id", p.id) : await c.from("products").insert({ ...row, artisan_id: shop.id });
  if (error) throw error;
}

export const deleteMyProduct = (id) => deleteProduct(id);

/** Unggah gambar toko/produk ke folder milik maker: shops/<user-id>/ */
export async function uploadShopImage(user, file, max = 1200) {
  if (!file.type.startsWith("image/")) throw new Error("File harus berupa gambar (JPG, PNG, WebP)");
  if (file.size > 15 * 1024 * 1024) throw new Error("Ukuran gambar maksimal 15 MB");
  if (!configured) {
    const blob = await shrinkImage(file, 600, 0.75);
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
  }
  const blob = await shrinkImage(file, max, 0.85);
  const c = await sb();
  const path = `shops/${user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await c.storage.from("product-images").upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000" });
  if (error) throw new Error(error.message);
  return c.storage.from("product-images").getPublicUrl(path).data.publicUrl;
}

export async function makerOrders(shop) {
  if (!configured) {
    return LS.get("cr_orders", []).flatMap((o) => (o.items || []).filter((i) => i.artisan_id === shop.id).map((i) => ({
      item_id: i.id, order_id: o.id, created_at: o.created_at, buyer_name: o.user_name || o.user_email || "Pembeli",
      product_name: i.product_name, variant: i.variant, note: i.note, qty: i.qty, price: i.price, status: i.status || "baru", order_note: o.note,
      ship_name: o.ship_name, ship_phone: o.ship_phone, ship_address: o.ship_address, shipping_method: o.shipping_method, payment_method: o.payment_method, payment_status: o.payment_status,
    })));
  }
  const c = await sb();
  const { data, error } = await c.rpc("maker_orders");
  if (error) throw error;
  return data;
}

export async function makerSetItemStatus(itemId, status) {
  if (!configured) {
    LS.set("cr_orders", LS.get("cr_orders", []).map((o) => ({ ...o, items: (o.items || []).map((i) => (i.id === itemId ? { ...i, status } : i)) })));
    return;
  }
  const c = await sb();
  const { error } = await c.rpc("maker_set_item_status", { p_item: itemId, p_status: status });
  if (error) throw new Error(error.message);
}

/* =====================================================================
   CHAT realtime (pembeli ↔ maker ↔ admin)
   Supabase: tabel conversations/messages + Realtime. Demo: localStorage + BroadcastChannel.
   ===================================================================== */
const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("cr_chat") : null;
const demoNotify = () => { try { bc?.postMessage("x"); } catch {} };

const demoOwner = (artisanId) => (artisanId === DEMO_SHOP_ID ? "demo-maker" : null);
const demoConvs = () => LS.get("cr_convs", []);
const demoMsgs = () => LS.get("cr_msgs", []);

export const chatRoleOf = (conv, user) => (conv.user_id === user.id ? "buyer" : "maker");
export const chatUnread = (conv, user) => {
  const mine = chatRoleOf(conv, user);
  const readAt = mine === "buyer" ? conv.user_read_at : conv.maker_read_at;
  return !!conv.last_sender_role && conv.last_sender_role !== mine && (!readAt || new Date(readAt) < new Date(conv.last_message_at));
};

/** Mulai (atau buka lagi) percakapan: kind 'shop' (dengan toko) atau 'support' (dengan admin). */
export async function startChat(user, kind, artisanId = null) {
  if (!configured) {
    if (kind === "shop") {
      const owner = demoOwner(artisanId);
      if (!owner) throw new Error("Toko ini belum punya pengelola, hubungi admin.");
      if (owner === user.id) throw new Error("Tidak bisa chat dengan tokomu sendiri.");
    }
    const list = demoConvs();
    let c = list.find((x) => x.kind === kind && x.user_id === user.id && (kind === "support" || x.artisan_id === artisanId));
    if (!c) {
      c = { id: uid(), kind, user_id: user.id, artisan_id: kind === "shop" ? artisanId : null, user_name: user.name, last_message: null, last_sender_role: null, last_message_at: new Date().toISOString(), user_read_at: new Date().toISOString(), maker_read_at: null, admin_read_at: null };
      LS.set("cr_convs", [...list, c]);
    }
    return c.id;
  }
  const c = await sb();
  const { data, error } = await c.rpc("start_conversation", { p_kind: kind, p_artisan: artisanId });
  if (error) throw new Error(error.message);
  return data;
}

export async function listConversations(user) {
  if (!configured) {
    const arts = await listArtisans();
    return demoConvs()
      .filter((c) => c.user_id === user.id || (c.kind === "shop" && demoOwner(c.artisan_id) === user.id))
      .map((c) => ({ ...c, artisan: arts.find((a) => a.id === c.artisan_id) || null }))
      .sort((a, b) => new Date(b.last_message_at) - new Date(a.last_message_at));
  }
  const c = await sb();
  const { data, error } = await c.from("conversations").select("*, artisan:artisans(id,name)").order("last_message_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function listMessages(convId) {
  if (!configured) return demoMsgs().filter((m) => m.conversation_id === convId).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const c = await sb();
  const { data, error } = await c.from("messages").select("*").eq("conversation_id", convId).order("created_at").limit(500);
  if (error) throw error;
  return data;
}

export async function sendChat(user, convId, body) {
  const text = String(body || "").trim();
  if (!text) throw new Error("Tulis pesan dulu");
  if (text.length > 2000) throw new Error("Pesan maksimal 2000 karakter");
  if (!configured) {
    const list = demoConvs(), conv = list.find((x) => x.id === convId);
    if (!conv) throw new Error("Percakapan tidak ditemukan");
    const role = conv.user_id === user.id ? "buyer" : demoOwner(conv.artisan_id) === user.id ? "maker" : null;
    if (!role) throw new Error("Tidak punya akses ke percakapan ini");
    const now = new Date().toISOString();
    LS.set("cr_msgs", [...demoMsgs(), { id: uid(), conversation_id: convId, sender_id: user.id, sender_role: role, body: text, created_at: now }]);
    LS.set("cr_convs", list.map((x) => (x.id === convId ? { ...x, last_message: text.slice(0, 140), last_sender_role: role, last_message_at: now, ...(role === "buyer" ? { user_read_at: now } : { maker_read_at: now }) } : x)));
    demoNotify();
    return;
  }
  const c = await sb();
  const { error } = await c.rpc("send_message", { p_conv: convId, p_body: text });
  if (error) throw new Error(error.message);
}

export async function markChatRead(user, convId) {
  if (!configured) {
    LS.set("cr_convs", demoConvs().map((x) => {
      if (x.id !== convId) return x;
      return x.user_id === user.id ? { ...x, user_read_at: new Date().toISOString() } : { ...x, maker_read_at: new Date().toISOString() };
    }));
    demoNotify();
    return;
  }
  const c = await sb();
  await c.rpc("mark_read", { p_conv: convId });
}

/** Berlangganan perubahan chat. Mengembalikan fungsi untuk berhenti. */
export function subscribeChat(onChange) {
  if (!configured) {
    const h = () => onChange();
    bc?.addEventListener("message", h);
    const st = (e) => { if (e.key === "cr_msgs" || e.key === "cr_convs") onChange(); };
    addEventListener("storage", st);
    return () => { bc?.removeEventListener("message", h); removeEventListener("storage", st); };
  }
  let ch, timer, dead = false;
  sb().then((c) => {
    if (dead) return;
    ch = c.channel("chat-" + Math.random().toString(36).slice(2, 8))
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => onChange())
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, () => onChange())
      .subscribe();
  });
  timer = setInterval(() => { if (!document.hidden) onChange(); }, 20000); // cadangan bila koneksi realtime terputus
  return () => { dead = true; clearInterval(timer); if (ch) _client?.removeChannel(ch); };
}

/** Adaptor untuk komponen chat milik pembeli/maker. */
export function chatAdapter(user) {
  return {
    list: () => listConversations(user),
    messages: (id) => listMessages(id),
    send: (id, body) => sendChat(user, id, body),
    read: (id) => markChatRead(user, id),
    subscribe: subscribeChat,
    unread: (c) => chatUnread(c, user),
    title: (c) => (c.kind === "support" ? "Admin Craftorium" : c.user_id === user.id ? c.artisan?.name || "Toko" : c.user_name || "Pembeli"),
    sub: (c) => (c.kind === "support" ? "Bantuan & pertanyaan" : c.user_id === user.id ? "Toko pengrajin" : "Pembeli"),
    mine: (m) => m.sender_id === user.id,
    sender: (m) => (m.sender_role === "admin" ? "Admin" : ""),
  };
}

/* ---- chat admin (mode demo; mode Supabase lewat edge function admin-api) ---- */
export async function demoAdminChatList() {
  const arts = await listArtisans();
  return demoConvs().map((c) => ({ ...c, artisan: arts.find((a) => a.id === c.artisan_id) || null })).sort((a, b) => new Date(b.last_message_at) - new Date(a.last_message_at));
}
export const demoAdminChatMessages = (id) => demoMsgs().filter((m) => m.conversation_id === id).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
export function demoAdminChatSend(id, text) {
  const now = new Date().toISOString();
  LS.set("cr_msgs", [...demoMsgs(), { id: uid(), conversation_id: id, sender_id: null, sender_role: "admin", body: String(text).trim(), created_at: now }]);
  LS.set("cr_convs", demoConvs().map((c) => (c.id === id ? { ...c, last_message: String(text).trim().slice(0, 140), last_sender_role: "admin", last_message_at: now, admin_read_at: now } : c)));
  demoNotify();
}
export function demoAdminChatRead(id) {
  LS.set("cr_convs", demoConvs().map((c) => (c.id === id ? { ...c, admin_read_at: new Date().toISOString() } : c)));
  demoNotify();
}

export async function demoSetPaymentStatus(id, payment_status) {
  LS.set("cr_orders", LS.get("cr_orders", []).map((o) => (o.id === id ? { ...o, payment_status } : o)));
}
