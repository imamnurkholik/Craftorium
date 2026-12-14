// Craftorium: kirim email "pendaftaran diterima" ke maker yang baru mendaftar.
// Hanya mengirim ke email milik pendaftaran itu sendiri, satu kali per pendaftaran.
// Deploy: supabase functions deploy maker-mail --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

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
  if (req.method !== "POST") return json({ error: "Metode tidak didukung" }, 405);
  let body: any; try { body = await req.json(); } catch { return json({ error: "Permintaan tidak valid" }, 400); }
  const email = String(body?.email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Email tidak valid" }, 400);
  const { data: app } = await db.from("maker_applications").select("*").ilike("email", email).eq("status", "pending").is("receipt_sent_at", null).maybeSingle();
  if (!app) return json({ sent: false, configured: mailConfigured(), already: true });
  const html = wrap("Pendaftaran maker diterima", `<p>Halo ${esc(app.owner_name)},</p>
    <p>Terima kasih sudah mendaftar sebagai maker di Craftorium. Informasi toko <b>${esc(app.shop_name)}</b> sudah kami terima dan sekarang <b>menunggu persetujuan admin Craftorium</b>.</p>
    <p>Kami akan mengirim email lagi ke alamat ini setelah pendaftaran Anda disetujui. Setelah itu Anda bisa masuk ke halaman maker lewat <a href="${SITE}/login.html">halaman login</a>.</p>
    <p style="color:#666;font-size:13px">Ringkasan yang Anda kirim: ${esc(app.category)} · ${esc(app.city)} · ${esc(app.phone)}</p>`);
  const text = `Halo ${app.owner_name},\n\nInformasi toko ${app.shop_name} sudah kami terima dan sedang menunggu persetujuan admin Craftorium. Kami akan mengirim email lagi setelah disetujui.\n\nMasuk: ${SITE}/login.html`;
  const r = await sendMail(app.email, "Pendaftaran maker Craftorium diterima", html, text);
  if (r.sent) await db.from("maker_applications").update({ receipt_sent_at: new Date().toISOString() }).eq("user_id", app.user_id);
  return json(r);
});
