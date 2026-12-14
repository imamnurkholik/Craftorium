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

// ---- Email (SMTP, mis. Gmail App Password). Rahasia diset di Supabase: SMTP_USER, SMTP_PASS, (opsional) SMTP_FROM_NAME, SMTP_HOST, SMTP_PORT
const SITE = "https://craftorium-web.vercel.app";
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const mailConfigured = () => !!(Deno.env.get("SMTP_USER") && Deno.env.get("SMTP_PASS"));
async function sendMail(to: string, subject: string, html: string, text: string) {
  if (!mailConfigured()) return { sent: false, configured: false };
  try {
    const { SMTPClient } = await import("https://deno.land/x/denomailer@1.6.0/mod.ts");
    const user = Deno.env.get("SMTP_USER")!;
    const client = new SMTPClient({
      connection: {
        hostname: Deno.env.get("SMTP_HOST") || "smtp.gmail.com",
        port: Number(Deno.env.get("SMTP_PORT") || 465), tls: true,
        auth: { username: user, password: Deno.env.get("SMTP_PASS")! },
      },
    });
    await client.send({ from: `${Deno.env.get("SMTP_FROM_NAME") || "Craftorium"} <${user}>`, to, subject, content: text, html });
    await client.close();
    return { sent: true, configured: true };
  } catch (e) {
    console.error("mail error", (e as Error).message);
    return { sent: false, configured: true, error: "Email gagal dikirim" };
  }
}
const wrap = (title: string, body: string) => `<div style="font-family:Arial,sans-serif;background:#faf6f0;padding:24px"><div style="max-width:520px;margin:auto;background:#fff;border-radius:14px;padding:28px;color:#2b2118"><h2 style="margin:0 0 12px;color:#8a4b2a">${title}</h2>${body}<hr style="border:none;border-top:1px solid #eee;margin:24px 0"><p style="font-size:12px;color:#888;margin:0">Craftorium — marketplace karya pengrajin lokal.</p></div></div>`;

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
        const { data, error } = await db.from("profiles").select("id,email,full_name,avatar_url,phone,role,maker_status,created_at").order("created_at", { ascending: false });
        if (error) throw error;
        return json(data);
      }
      case "updateUser": {
        const id = String(body.id || "");
        const { data: cur } = await db.from("profiles").select("id,role,full_name,email").eq("id", id).maybeSingle();
        if (!cur) return fail("Pengguna tidak ditemukan", 404);
        if (cur.role === "admin") return fail("Akun admin tidak bisa diubah dari sini");
        const name = String(body.full_name ?? "").trim();
        if (name.length < 2) return fail("Nama minimal 2 karakter");
        const role = String(body.role ?? cur.role);
        if (!["customer", "maker"].includes(role)) return fail("Peran tidak valid");
        const patch: Record<string, unknown> = { full_name: name, phone: String(body.phone ?? "").trim() || null, role };
        if (role === "maker" && cur.role !== "maker") patch.maker_status = "approved";
        if (role === "customer") patch.maker_status = "none";
        const { error } = await db.from("profiles").update(patch).eq("id", id);
        if (error) throw error;
        if (role === "maker") {
          const { data: a } = await db.from("artisans").select("id").eq("owner_id", id).maybeSingle();
          if (a) await db.from("artisans").update({ active: true }).eq("id", a.id);
          else await db.from("artisans").insert({ name: name + " Studio", owner_id: id, active: true });
          await db.from("maker_applications").update({ status: "approved", decided_at: new Date().toISOString() }).eq("user_id", id).eq("status", "pending");
        } else if (cur.role === "maker") {
          await db.from("artisans").update({ active: false }).eq("owner_id", id);
        }
        return json({ ok: true });
      }
      case "deleteUser": {
        const id = String(body.id || "");
        const { data: cur } = await db.from("profiles").select("id,role").eq("id", id).maybeSingle();
        if (!cur) return fail("Pengguna tidak ditemukan", 404);
        if (cur.role === "admin") return fail("Akun admin tidak bisa dihapus");
        const { data: shops } = await db.from("artisans").select("id").eq("owner_id", id);
        const sids = (shops || []).map((x) => x.id);
        if (sids.length) {
          await db.from("products").delete().in("artisan_id", sids);
          await db.from("artisans").delete().in("id", sids);
        }
        const { error } = await db.auth.admin.deleteUser(id);
        if (error) throw error;
        return json({ ok: true });
      }
      case "applications": {
        const st = String(body.status || "");
        let q = db.from("maker_applications").select("*").order("created_at", { ascending: false }).limit(300);
        if (["pending", "approved", "rejected"].includes(st)) q = q.eq("status", st);
        const { data, error } = await q;
        if (error) throw error;
        return json({ rows: data || [], mail_configured: mailConfigured() });
      }
      case "reviewApplication": {
        const uid = String(body.user_id || "");
        const decision = String(body.decision || "");
        if (!["approved", "rejected"].includes(decision)) return fail("Keputusan tidak valid");
        const note = String(body.note ?? "").trim().slice(0, 500);
        if (decision === "rejected" && note.length < 3) return fail("Tulis alasan penolakan agar maker tahu apa yang harus diperbaiki");
        const { data: app } = await db.from("maker_applications").select("*").eq("user_id", uid).maybeSingle();
        if (!app) return fail("Pendaftaran tidak ditemukan", 404);
        const now = new Date().toISOString();
        await db.from("maker_applications").update({ status: decision, admin_note: note || null, decided_at: now, updated_at: now }).eq("user_id", uid);
        await db.from("profiles").update({ maker_status: decision }).eq("id", uid);
        if (decision === "approved") {
          const { data: a } = await db.from("artisans").select("id").eq("owner_id", uid).maybeSingle();
          if (a) await db.from("artisans").update({ active: true, name: app.shop_name, specialty: app.category, location: app.city, bio: app.description }).eq("id", a.id);
          else await db.from("artisans").insert({ name: app.shop_name, specialty: app.category, location: app.city, bio: app.description, owner_id: uid, active: true });
        }
        const ok = decision === "approved";
        const html = wrap(ok ? "Pendaftaran maker disetujui" : "Pendaftaran maker belum disetujui",
          ok ? `<p>Halo ${esc(app.owner_name)},</p><p>Kabar baik! Pendaftaran toko <b>${esc(app.shop_name)}</b> sudah <b>disetujui</b> admin Craftorium.</p>
             <p><a href="${SITE}/login.html" style="display:inline-block;background:#8a4b2a;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Masuk ke halaman maker</a></p>
             <p>Setelah masuk, Anda bisa melengkapi profil toko dan menambahkan produk.</p>`
             : `<p>Halo ${esc(app.owner_name)},</p><p>Maaf, pendaftaran toko <b>${esc(app.shop_name)}</b> belum bisa kami setujui.</p>
             <p><b>Catatan admin:</b> ${esc(note)}</p><p>Anda bisa memperbaiki informasi dan mengirim ulang lewat <a href="${SITE}/login.html">halaman login</a>.</p>`);
        const text = ok ? `Pendaftaran toko ${app.shop_name} disetujui. Masuk: ${SITE}/login.html` : `Pendaftaran toko ${app.shop_name} belum disetujui. Catatan admin: ${note}. Kirim ulang: ${SITE}/login.html`;
        const mail = await sendMail(app.email, ok ? "Pendaftaran maker Craftorium disetujui" : "Pendaftaran maker Craftorium belum disetujui", html, text);
        return json({ ok: true, mail });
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
