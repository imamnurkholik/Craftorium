// Lapisan data: Supabase bila dikonfigurasi, localStorage (mode demo) bila belum.
import { CONFIG } from "./config.js";
import { DEMO_CATEGORIES, DEMO_ARTISANS, DEMO_PRODUCTS } from "./demo.js";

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
  };
}

async function getProfile(id) {
  const c = await sb();
  const { data } = await c.from("profiles").select("*").eq("id", id).maybeSingle();
  return data;
}

export async function signUp(email, password, fullName) {
  if (!configured) throw new Error("Supabase belum dikonfigurasi. Gunakan tombol Masuk Demo.");
  const c = await sb();
  const { data, error } = await c.auth.signUp({
    email, password,
    options: { data: { full_name: fullName }, emailRedirectTo: location.origin + "/beranda.html" },
  });
  if (error) throw error;
  return { needsConfirm: !data.session };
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

export function demoLogin(role = "customer") {
  LS.set("cr_demo_user", {
    id: "demo-" + role, email: role === "admin" ? "admin@demo.local" : "pengguna@demo.local",
    name: role === "admin" ? "Admin Demo" : "Pengguna Demo", role, avatar: null, phone: "",
  });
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
  if (!configured) return DEMO_ARTISANS;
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
  const { data, error } = await c.from("cart_items").select("*, product:products(id,name,price,image_url,category)").order("created_at");
  if (error) throw error;
  return data;
}

export async function addToCart(user, { product, variant, note, qty }) {
  if (!configured) {
    const cart = LS.get("cr_cart", []);
    cart.push({ id: uid(), product_id: product.id, variant, note, qty, product: { id: product.id, name: product.name, price: product.price, image_url: product.image_url, category: product.category } });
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

export async function checkout(note, voucher) {
  if (!configured) {
    const cart = LS.get("cr_cart", []);
    if (!cart.length) throw new Error("Keranjang kosong");
    const orders = LS.get("cr_orders", []);
    const sub = cart.reduce((s, i) => s + i.qty * i.product.price, 0);
    orders.unshift({
      id: uid(), created_at: new Date().toISOString(), status: "baru", note, voucher,
      total: voucher === "CRAFT20" ? Math.round(sub * 0.8) : sub,
      user_email: LS.get("cr_demo_user", {}).email,
      items: cart.map((i) => ({ product_name: i.product.name, variant: i.variant, qty: i.qty, price: i.product.price })),
    });
    LS.set("cr_orders", orders); LS.set("cr_cart", []);
    return;
  }
  const c = await sb();
  const { error } = await c.rpc("checkout", { p_note: note || null, p_voucher: voucher || null });
  if (error) throw error;
}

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

export async function adminUsers() {
  if (!configured) {
    return [
      { id: "demo-admin", email: "admin@demo.local", full_name: "Admin Demo", role: "admin", created_at: new Date().toISOString() },
      { id: "demo-customer", email: "pengguna@demo.local", full_name: "Pengguna Demo", role: "customer", created_at: new Date().toISOString() },
    ];
  }
  const c = await sb();
  const { data, error } = await c.from("profiles").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function setUserRole(id, role) {
  if (!configured) return;
  const c = await sb();
  const { error } = await c.from("profiles").update({ role }).eq("id", id);
  if (error) throw error;
}

export async function saveProduct(p) {
  const row = {
    name: p.name, description: p.description || null, price: Number(p.price) || 0, category: p.category || null,
    artisan_id: p.artisan_id || null, image_url: p.image_url || null,
    variants: (p.variants || "").split(",").map((s) => s.trim()).filter(Boolean),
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
