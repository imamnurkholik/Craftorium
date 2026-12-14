// Lapisan data khusus halaman /admincraft: akses hanya dengan PIN (tanpa akun).
// Terhubung ke Supabase Edge Function "admin-api"; tanpa Supabase memakai data demo di browser.
import { CONFIG } from "./config.js";
import * as base from "./api.js";

export const configured = base.configured;
const SKEY = "cr_admin_session";
const ENDPOINT = `${CONFIG.SUPABASE_URL}/functions/v1/admin-api`;

const read = () => { try { return JSON.parse(sessionStorage.getItem(SKEY) || "null"); } catch { return null; } };
const write = (v) => { try { v ? sessionStorage.setItem(SKEY, JSON.stringify(v)) : sessionStorage.removeItem(SKEY); } catch {} };

export const hasSession = () => { const s = read(); return !!s && s.exp * 1000 > Date.now(); };
export const logoutAdmin = () => write(null);

async function call(action, payload = {}, { auth = true } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth) headers["x-admin-token"] = read()?.token || "";
  let res;
  try { res = await fetch(ENDPOINT, { method: "POST", headers, body: JSON.stringify({ action, ...payload }) }); }
  catch { throw new Error("Tidak bisa terhubung ke server. Periksa koneksi internet."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && auth) { write(null); dispatchEvent(new Event("admin-expired")); }
    throw new Error(data.error || "Terjadi kesalahan");
  }
  return data;
}

/* ---------- gerbang PIN ---------- */
// Mode demo: PIN dibuat sendiri di browser. Mode Supabase: PIN sudah ada di server.
export const needsSetup = async () => (configured ? false : !(await base.adminPinExists()));

export async function setupDemoPin(pin, confirm) { await base.adminSetPin(pin, confirm); }

export async function gateLogin(pin) {
  if (!/^\d{6}$/.test(pin)) throw new Error("PIN harus 6 angka");
  if (!configured) {
    if (!(await base.adminVerifyPin(pin))) throw new Error("PIN salah. Coba lagi.");
    return write({ token: "demo", exp: Math.floor(Date.now() / 1000) + 4 * 3600 });
  }
  const r = await call("login", { pin }, { auth: false });
  write({ token: r.token, exp: r.exp });
}

export async function changePin(oldPin, next, confirm) {
  if (!/^\d{6}$/.test(next)) throw new Error("PIN baru harus 6 angka");
  if (next !== confirm) throw new Error("Konfirmasi PIN tidak sama");
  if (!configured) return base.adminSetPin(next, confirm, oldPin);
  await call("setPin", { old: oldPin, next, confirm });
}

/* ---------- data ---------- */
export const adminStats = () => (configured ? call("stats") : base.adminStats());
export const adminUsers = () => (configured ? call("users") : base.adminUsers());
export const adminProducts = () => (configured ? call("products") : base.listProducts({ includeInactive: true }));
export const adminUpdateUser = (id, patch) => (configured ? call("updateUser", { id, ...patch }) : base.demoUpdateUser(id, patch));
export const adminDeleteUser = (id) => (configured ? call("deleteUser", { id }) : base.demoDeleteUser(id));
export const adminApplications = (status = "") => (configured ? call("applications", { status }) : base.demoApplications(status));
export const adminReviewApplication = (user_id, decision, note = "") =>
  (configured ? call("reviewApplication", { user_id, decision, note }) : base.demoReviewApplication(user_id, decision, note));
export const adminOrders = () => (configured ? call("orders") : base.adminOrders());
export const saveProduct = (product) => (configured ? call("saveProduct", { product }) : base.saveProduct(product));
export const deleteProduct = (id) => (configured ? call("deleteProduct", { id }) : base.deleteProduct(id));
export const getPaySettings = () => base.getPaySettings();
export const savePaySettings = async (settings) => (configured ? call("saveSettings", { settings }) : base.demoSavePaySettings(settings));
export const setPaymentStatus = (id, status) => (configured ? call("setPaymentStatus", { id, status }) : base.demoSetPaymentStatus(id, status));
export const setOrderStatus = (id, status) => (configured ? call("setOrderStatus", { id, status }) : base.setOrderStatus(id, status));

export async function uploadProductImage(file) {
  if (!file.type.startsWith("image/")) throw new Error("File harus berupa gambar (JPG, PNG, WebP)");
  if (file.size > 15 * 1024 * 1024) throw new Error("Ukuran gambar maksimal 15 MB");
  if (!configured) return base.uploadProductImage(file);
  const blob = await base.shrinkImage(file, 1200, 0.85);
  const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
  return (await call("uploadImage", { data: String(dataUrl).split(",")[1] })).url;
}

/* ---------- chat (admin masuk ke semua percakapan) ---------- */
export function chatAdapterAdmin() {
  return {
    list: () => (configured ? call("chatList") : base.demoAdminChatList()),
    messages: async (id) => (configured ? call("chatMessages", { id }) : base.demoAdminChatMessages(id)),
    send: async (id, body) => {
      const text = String(body || "").trim();
      if (!text) throw new Error("Tulis pesan dulu");
      return configured ? call("chatSend", { id, body: text }) : base.demoAdminChatSend(id, text);
    },
    read: async (id) => (configured ? call("chatRead", { id }) : base.demoAdminChatRead(id)),
    // Supabase: polling 3 detik lewat edge function; demo: event antar tab
    subscribe: (cb) => {
      if (!configured) return base.subscribeChat(cb);
      const t = setInterval(() => { if (!document.hidden && hasSession()) cb(); }, 3000);
      return () => clearInterval(t);
    },
    unread: (c) => !!c.last_sender_role && c.last_sender_role !== "admin" && (!c.admin_read_at || new Date(c.admin_read_at) < new Date(c.last_message_at)),
    title: (c) => (c.kind === "support" ? c.user_name || "Pengguna" : `${c.user_name || "Pembeli"} ↔ ${c.artisan?.name || "Toko"}`),
    sub: (c) => (c.kind === "support" ? "Bantuan ke admin" : "Pembeli dan maker, admin ikut memantau"),
    mine: (m) => m.sender_role === "admin",
    sender: (m) => (m.sender_role === "buyer" ? "Pembeli" : m.sender_role === "maker" ? "Maker" : ""),
  };
}
