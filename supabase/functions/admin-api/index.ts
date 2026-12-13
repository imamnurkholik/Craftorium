// Craftorium admin API: akses hanya dengan PIN 6 angka (tanpa akun). Token bertanda tangan HMAC, berlaku 4 jam.
// Deploy: supabase functions deploy admin-api --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(URL_, KEY, { auth: { persistSession: false } });
const enc = new TextEncoder();
const TTL = 4 * 3600;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-admin-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const b64u = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hmacKey = () => crypto.subtle.importKey("raw", enc.encode(KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

async function makeToken() {
  const exp = String(Math.floor(Date.now() / 1000) + TTL);
  const sig = b64u(await crypto.subtle.sign("HMAC", await hmacKey(), enc.encode("admin." + exp)));
  return { token: exp + "." + sig, exp: Number(exp) };
}
async function checkToken(t: string | null) {
  if (!t) return false;
  const [exp, sig] = t.split(".");
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  const expected = b64u(await crypto.subtle.sign("HMAC", await hmacKey(), enc.encode("admin." + exp)));
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

const STATUSES = ["baru", "diproses", "dikirim", "selesai", "batal"];
const fail = (msg: string, status = 400) => json({ error: msg }, status);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return fail("Metode tidak didukung", 405);
  let body: any;
  try { body = await req.json(); } catch { return fail("Permintaan tidak valid"); }
  const action = String(body?.action || "");

  try {
    if (action === "login") {
      const { data, error } = await db.rpc("gate_verify", { p_pin: String(body.pin ?? "") });
      if (error) return fail(error.message, 429);
      if (data !== true) return fail("PIN salah. Coba lagi.", 401);
      return json(await makeToken());
    }

    if (!(await checkToken(req.headers.get("x-admin-token")))) return fail("Sesi habis. Masukkan PIN lagi.", 401);

    switch (action) {
      case "stats": {
        const cnt = async (t: string) => (await db.from(t).select("*", { count: "exact", head: true })).count || 0;
        const { data: ord } = await db.from("orders").select("total,status");
        return json({
          users: await cnt("profiles"), products: await cnt("products"), orders: ord?.length || 0,
          revenue: (ord || []).filter((x) => x.status !== "batal").reduce((s, x) => s + x.total, 0),
        });
      }
      case "users": {
        const { data, error } = await db.from("profiles").select("id,email,full_name,avatar_url,phone,role,created_at").order("created_at", { ascending: false });
        if (error) throw error;
        return json(data);
      }
      case "products": {
        const { data, error } = await db.from("products").select("*, artisan:artisans(id,name)").order("created_at", { ascending: false });
        if (error) throw error;
        return json(data);
      }
      case "saveProduct": {
        const p = body.product || {};
        const name = String(p.name || "").trim();
        if (!name) return fail("Nama produk wajib diisi");
        const rows = (Array.isArray(p.variant_rows) ? p.variant_rows : [])
          .map((r: any) => ({ name: String(r?.name ?? "").trim(), price: Math.round(Number(r?.price)) })).filter((r: any) => r.name);
        if (new Set(rows.map((r: any) => r.name.toLowerCase())).size !== rows.length) return fail("Nama varian tidak boleh sama");
        if (rows.some((r: any) => !Number.isFinite(r.price) || r.price < 0)) return fail("Harga varian tidak valid");
        const price = rows.length ? Math.min(...rows.map((r: any) => r.price)) : Math.round(Number(p.price));
        if (!Number.isFinite(price) || price < 0) return fail("Harga tidak valid");
        const rating = Math.min(5, Math.max(0, Number(p.rating) || 4.8));
        const row = {
          name, price, rating,
          description: p.description ? String(p.description) : null,
          category: p.category || null, artisan_id: p.artisan_id || null,
          image_url: p.image_url ? String(p.image_url) : null,
          variants: rows.map((r: any) => r.name),
          variant_prices: Object.fromEntries(rows.map((r: any) => [r.name, r.price])),
          featured: !!p.featured, active: p.active !== false,
        };
        const q = p.id ? db.from("products").update(row).eq("id", p.id) : db.from("products").insert(row);
        const { error } = await q;
        if (error) throw error;
        return json({ ok: true });
      }
      case "deleteProduct": {
        const { error } = await db.from("products").delete().eq("id", String(body.id));
        if (error) throw error;
        return json({ ok: true });
      }
      case "orders": {
        const { data, error } = await db.from("orders").select("*, items:order_items(*)").order("created_at", { ascending: false });
        if (error) throw error;
        const ids = [...new Set((data || []).map((o) => o.user_id))];
        const { data: profs } = ids.length ? await db.from("profiles").select("id,email").in("id", ids) : { data: [] };
        const mail = new Map((profs || []).map((p) => [p.id, p.email]));
        return json((data || []).map((o) => ({ ...o, user_email: mail.get(o.user_id) || null })));
      }
      case "setOrderStatus": {
        if (!STATUSES.includes(body.status)) return fail("Status tidak valid");
        const { error } = await db.from("orders").update({ status: body.status }).eq("id", String(body.id));
        if (error) throw error;
        return json({ ok: true });
      }
      case "saveSettings": {
        const allowed = ["pay_bank_name", "pay_bank_account", "pay_bank_holder", "pay_qris_url"];
        const rows = allowed.filter((k) => k in (body.settings || {})).map((k) => ({ key: k, value: String(body.settings[k] ?? "").slice(0, 500), updated_at: new Date().toISOString() }));
        if (rows.length) { const { error } = await db.from("site_settings").upsert(rows); if (error) throw error; }
        return json({ ok: true });
      }
      case "setPaymentStatus": {
        if (!["belum_bayar", "menunggu_verifikasi", "lunas"].includes(body.status)) return fail("Status pembayaran tidak valid");
        const { error } = await db.from("orders").update({ payment_status: body.status }).eq("id", String(body.id));
        if (error) throw error;
        return json({ ok: true });
      }
      case "setPin": {
        if (!/^\d{6}$/.test(String(body.next))) return fail("PIN baru harus 6 angka");
        if (body.next !== body.confirm) return fail("Konfirmasi PIN tidak sama");
        const { error } = await db.rpc("gate_set_pin", { p_old: String(body.old ?? ""), p_new: String(body.next) });
        if (error) return fail(error.message);
        return json({ ok: true });
      }
      case "uploadImage": {
        const raw = String(body.data || "");
        if (raw.length > 4_500_000) return fail("Gambar terlalu besar");
        const bin = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
        const isJpeg = bin[0] === 0xff && bin[1] === 0xd8;
        const isPng = bin[0] === 0x89 && bin[1] === 0x50;
        const isWebp = bin[8] === 0x57 && bin[9] === 0x45;
        if (!isJpeg && !isPng && !isWebp) return fail("Format gambar tidak didukung");
        const ext = isJpeg ? "jpg" : isPng ? "png" : "webp";
        const type = isJpeg ? "image/jpeg" : isPng ? "image/png" : "image/webp";
        const path = `products/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
        const { error } = await db.storage.from("product-images").upload(path, bin, { contentType: type, cacheControl: "31536000" });
        if (error) throw error;
        return json({ url: db.storage.from("product-images").getPublicUrl(path).data.publicUrl });
      }
      case "chatList": {
        const { data, error } = await db.from("conversations").select("*, artisan:artisans(id,name)").order("last_message_at", { ascending: false }).limit(200);
        if (error) throw error;
        return json(data);
      }
      case "chatMessages": {
        const { data, error } = await db.from("messages").select("*").eq("conversation_id", String(body.id)).order("created_at").limit(500);
        if (error) throw error;
        return json(data);
      }
      case "chatSend": {
        const text = String(body.body ?? "").trim();
        if (text.length < 1 || text.length > 2000) return fail("Pesan 1-2000 karakter");
        const id = String(body.id);
        const { data: conv } = await db.from("conversations").select("id").eq("id", id).maybeSingle();
        if (!conv) return fail("Percakapan tidak ditemukan", 404);
        const { error } = await db.from("messages").insert({ conversation_id: id, sender_id: null, sender_role: "admin", body: text });
        if (error) throw error;
        const now = new Date().toISOString();
        await db.from("conversations").update({ last_message: text.slice(0, 140), last_sender_role: "admin", last_message_at: now, admin_read_at: now }).eq("id", id);
        return json({ ok: true });
      }
      case "chatRead": {
        await db.from("conversations").update({ admin_read_at: new Date().toISOString() }).eq("id", String(body.id));
        return json({ ok: true });
      }
      default:
        return fail("Aksi tidak dikenal");
    }
  } catch (e) {
    console.error(e);
    return fail((e as Error).message || "Terjadi kesalahan", 500);
  }
});
