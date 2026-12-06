// لوحة المدير — أدوات مشتركة لكل الصفحات
// صفحة واحدة بدون أدوات بناء. كل الصلاحيات تتحقق في قاعدة البيانات (RLS + دوال admin_*).
const { supabaseUrl, supabaseKey } = window.APP_CONFIG;
export const sb = window.supabase.createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true },
});

// ---------- أدوات صغيرة ----------
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function toast(msg, ms = 2600) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), ms);
}

/** رسالة خطأ بشرية */
export function errMsg(e) {
  const m = e?.message || e?.error || String(e ?? "");
  if (/Failed to fetch|NetworkError|network/i.test(m)) return "تعذر الاتصال. تأكد من الإنترنت وحاول مرة ثانية.";
  if (/Invalid login credentials/i.test(m)) return "الإيميل أو كلمة المرور غير صحيحة.";
  if (/JWT|not authenticated|401/i.test(m)) return "انتهت الجلسة. سجّل دخولك مرة ثانية.";
  if (/permission denied|42501/i.test(m)) return "ما عندك صلاحية لهذا الإجراء.";
  return m || "صار خطأ. حاول مرة ثانية.";
}

/** استدعاء دالة في قاعدة البيانات */
export async function rpc(name, args = {}) {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw error;
  return data;
}

const rtf = new Intl.RelativeTimeFormat("ar", { numeric: "auto" });
export function ago(ts) {
  if (!ts) return "—";
  const s = (new Date(ts).getTime() - Date.now()) / 1000;
  const a = Math.abs(s);
  if (a < 60) return "الآن";
  if (a < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (a < 86400) return rtf.format(Math.round(s / 3600), "hour");
  if (a < 86400 * 30) return rtf.format(Math.round(s / 86400), "day");
  return fmtDate(ts);
}
export const fmtDate = (ts) => ts ? new Date(ts).toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { year: "numeric", month: "short", day: "numeric", timeZone: "Asia/Riyadh" }) : "—";
export const fmtDateTime = (ts) => ts ? new Date(ts).toLocaleString("ar-SA-u-ca-gregory-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" }) : "—";

/** 9665xxxxxxxx ← 05xxxxxxxx للعرض */
export function showPhone(p) {
  if (!p) return "";
  const s = String(p);
  if (/^9665\d{8}$/.test(s)) return "0" + s.slice(3);
  return /^[1-9]\d{7,}$/.test(s) ? "+" + s : s; // دولي بدون + ← نضيفها، والمحلي (يبدأ بـ 0) كما هو
}

/** نافذة. ترجع عنصر النافذة؛ close() يقفلها */
export function modal(html, { onClose } = {}) {
  const root = $("#modal-root");
  const bg = document.createElement("div");
  bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => { bg.remove(); document.removeEventListener("keydown", onKey); onClose?.(); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  bg.addEventListener("click", (e) => { if (e.target === bg) close(); });
  $$("[data-close]", bg).forEach((b) => b.addEventListener("click", close));
  document.addEventListener("keydown", onKey);
  root.appendChild(bg);
  $("input, select, textarea", bg)?.focus();
  return { el: bg, close };
}

export function confirmBox(text, okLabel = "تأكيد", danger = true) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal(`<h3>${esc(text)}</h3>
      <div class="foot"><button data-close>إلغاء</button><button class="${danger ? "danger" : "primary"}" data-ok>${esc(okLabel)}</button></div>`,
      { onClose: () => { if (!done) resolve(false); } });
    $("[data-ok]", m.el).addEventListener("click", () => { done = true; m.close(); resolve(true); });
  });
}

/** يمنع الضغط المزدوج ويعرض الخطأ */
export async function busy(btn, fn) {
  if (btn) btn.disabled = true;
  try { return await fn(); }
  catch (e) { toast(errMsg(e), 4000); console.error(e); }
  finally { if (btn) btn.disabled = false; }
}

// ---------- الحالة ----------
export const state = { me: null, members: [], categories: [] };

export async function loadMe() {
  state.me = await rpc("admin_me");
  return state.me;
}
export async function refreshBalance() {
  try { state.me = await rpc("admin_me"); $("#balance").textContent = `الرصيد: ${state.me.balance} نقطة`; } catch { /* تجاهل */ }
}
export async function loadMembers() {
  state.members = await rpc("admin_list_members");
  return state.members;
}
export async function loadCategories() {
  const { data, error } = await sb.from("categories").select("*").order("sort_order").order("name");
  if (error) throw error;
  state.categories = data;
  return data;
}

// ---------- سجل الصفحات ----------
export const views = {};
export function registerView(key, label, render, opts = {}) { views[key] = { label, render, ...opts }; }

/** أول دخول بكلمة مرور مؤقتة ← لازم يختار كلمة مرور جديدة */
export function renderChangePassword(forced) {
  return new Promise((resolve) => {
    const m = modal(`
      <h3>${forced ? "اختر كلمة مرور جديدة" : "تغيير كلمة المرور"}</h3>
      ${forced ? `<p class="note">هذي أول مرة تدخل، أو كلمة مرورك مؤقتة. اختر كلمة مرور جديدة قوية (10 أحرف على الأقل).</p>` : ""}
      <form id="pw-form">
        <label>كلمة المرور الجديدة</label>
        <input id="pw1" type="password" autocomplete="new-password" minlength="10" required dir="ltr">
        <label>أعد كتابتها</label>
        <input id="pw2" type="password" autocomplete="new-password" minlength="10" required dir="ltr">
        <div class="error" id="pw-error"></div>
        <div class="foot">${forced ? `<button type="button" data-logout>خروج</button>` : `<button type="button" data-close>إلغاء</button>`}
          <button class="primary">حفظ</button></div>
      </form>`, { onClose: () => resolve(false) });
    $("[data-logout]", m.el)?.addEventListener("click", async () => { await sb.auth.signOut(); location.reload(); });
    if (forced) m.el.onclick = null;
    $("#pw-form", m.el).addEventListener("submit", async (e) => {
      e.preventDefault();
      const a = $("#pw1", m.el).value, b = $("#pw2", m.el).value;
      if (a !== b) { $("#pw-error", m.el).textContent = "الكلمتين غير متطابقتين."; return; }
      if (a.length < 10 || !/[A-Za-z]/.test(a) || !/\d/.test(a)) {
        $("#pw-error", m.el).textContent = "لازم 10 أحرف على الأقل، فيها حروف وأرقام."; return;
      }
      const btn = $("button.primary", m.el);
      btn.disabled = true;
      const { error } = await sb.auth.updateUser({ password: a, data: { must_change_password: false } });
      btn.disabled = false;
      if (error) { $("#pw-error", m.el).textContent = /different|same/i.test(error.message) ? "اختر كلمة مرور مختلفة عن القديمة." : errMsg(error); return; }
      toast("تم حفظ كلمة المرور ✅");
      m.close();
      resolve(true);
    });
  });
}

