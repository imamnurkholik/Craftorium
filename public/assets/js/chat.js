// Komponen chat dipakai pembeli, maker, dan admin. Data lewat "adaptor" (lihat api.js / admin-api.js).
import { icon } from "./icons.js";
import { esc, initials, toast } from "./ui.js";

const fmtTime = (d) => {
  const t = new Date(d), now = new Date();
  const hm = t.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  if (t.toDateString() === now.toDateString()) return hm;
  return t.toLocaleDateString("id-ID", { day: "numeric", month: "short" }) + (Date.now() - t < 6 * 864e5 ? " " + hm : "");
};

export function mountChat(root, ad, { openId = null, onUnread = () => {}, emptyHint = "Belum ada percakapan." } = {}) {
  root.innerHTML = `<div class="chat">
    <aside class="chat-list" id="cList"></aside>
    <section class="chat-pane" id="cPane">
      <div class="chat-none">${icon("chat")}<p>Pilih percakapan untuk mulai mengobrol.</p></div>
    </section>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const chat = $(".chat");
  let convs = [], active = null, msgs = [], busy = false, again = false, stick = true;

  const unreadCount = () => convs.filter((c) => ad.unread(c)).length;

  function drawList() {
    $("#cList").innerHTML = convs.length
      ? convs.map((c) => `<button class="chat-item ${c.id === active ? "on" : ""} ${ad.unread(c) ? "unread" : ""}" data-id="${esc(c.id)}">
          <div class="avatar">${esc(initials(ad.title(c)))}</div>
          <div class="ci-body"><div class="ci-top"><b>${esc(ad.title(c))}</b><time>${c.last_message ? fmtTime(c.last_message_at) : ""}</time></div>
          <p>${esc(c.last_message || "Belum ada pesan")}</p></div>${ad.unread(c) ? `<i class="ci-dot" aria-label="Belum dibaca"></i>` : ""}</button>`).join("")
      : `<div class="chat-empty">${icon("chat")}<p>${esc(emptyHint)}</p></div>`;
    $("#cList").querySelectorAll("[data-id]").forEach((b) => (b.onclick = () => open(b.dataset.id)));
    onUnread(unreadCount());
  }

  function bubble(m) {
    const mine = ad.mine(m), who = ad.sender(m);
    return `<div class="msg-row ${mine ? "mine" : ""}"><div class="bubble ${m.sender_role === "admin" ? "admin" : ""}">${who && !mine ? `<small>${esc(who)}</small>` : ""}${esc(m.body).replace(/\n/g, "<br>")}<time>${fmtTime(m.created_at)}</time></div></div>`;
  }
  function drawMsgs() {
    const box = $("#cMsgs");
    if (!box) return;
    box.innerHTML = msgs.length ? msgs.map(bubble).join("") : `<div class="chat-empty">${icon("chat")}<p>Mulai percakapan dengan menulis pesan di bawah.</p></div>`;
    if (stick) box.scrollTop = box.scrollHeight;
  }

  async function open(id) {
    active = id; msgs = []; stick = true;
    const c = convs.find((x) => x.id === id);
    chat.classList.add("show-pane");
    $("#cPane").innerHTML = `<header class="chat-head"><button class="icon-btn chat-back" id="cBack" aria-label="Kembali ke daftar">${icon("arrow")}</button>
        <div class="avatar">${esc(initials(c ? ad.title(c) : "?"))}</div><div><b>${esc(c ? ad.title(c) : "")}</b><small>${esc(c ? ad.sub(c) : "")}</small></div></header>
      <div class="chat-msgs" id="cMsgs" aria-live="polite"></div>
      <form class="chat-form" id="cForm"><textarea class="input" id="cText" rows="1" maxlength="2000" placeholder="Tulis pesan…" aria-label="Tulis pesan"></textarea>
        <button class="btn btn-primary" id="cSend" type="submit" aria-label="Kirim">${icon("send")}</button></form>`;
    $("#cBack").onclick = () => { chat.classList.remove("show-pane"); active = null; drawList(); };
    $("#cMsgs").onscroll = (e) => { const b = e.target; stick = b.scrollHeight - b.scrollTop - b.clientHeight < 60; };
    const ta = $("#cText");
    ta.addEventListener("input", () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 120) + "px"; });
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#cForm").requestSubmit(); } });
    $("#cForm").onsubmit = async (e) => {
      e.preventDefault();
      const text = ta.value.trim();
      if (!text) return;
      ta.value = ""; ta.style.height = "auto"; stick = true;
      try { await ad.send(active, text); await refresh(); }
      catch (err) { ta.value = text; toast(err.message || "Pesan gagal terkirim"); }
    };
    drawList();
    await loadMsgs();
    ta.focus({ preventScroll: true });
  }

  async function loadMsgs() {
    if (!active) return;
    const id = active;
    const m = await ad.messages(id);
    if (id !== active) return;
    const changed = m.length !== msgs.length || m[m.length - 1]?.id !== msgs[msgs.length - 1]?.id;
    msgs = m;
    if (changed) drawMsgs();
    const c = convs.find((x) => x.id === id);
    if (c && ad.unread(c)) { await ad.read(id); c.__read = true; await loadList(); }
  }

  async function loadList() {
    convs = await ad.list();
    drawList();
  }

  async function refresh() {
    if (busy) { again = true; return; }
    busy = true;
    try { await loadList(); await loadMsgs(); } catch (e) { console.error(e); }
    busy = false;
    if (again) { again = false; refresh(); }
  }

  const unsub = ad.subscribe(() => refresh());
  loadList().then(() => { if (openId) open(openId); }).catch((e) => { $("#cList").innerHTML = `<div class="chat-empty"><p>Gagal memuat: ${esc(e.message || e)}</p></div>`; });

  return { open, refresh, destroy: unsub };
}

/** Jumlah percakapan belum dibaca (untuk titik notifikasi di navigasi). */
export async function countUnread(ad) { try { return (await ad.list()).filter((c) => ad.unread(c)).length; } catch { return 0; } }
