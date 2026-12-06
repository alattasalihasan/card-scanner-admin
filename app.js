// لوحة المدير — ماسح البطاقات: الدخول والهيكل والتنقل بين الصفحات
import { sb, esc, $, $$, errMsg, rpc, modal, state, views, loadMe, renderChangePassword } from "./lib.js";
// الصفحات (كل ملف يسجّل صفحته بالترتيب)
import "./views/members.js";
import "./views/cards.js";
import "./views/categories.js";
import "./views/activity.js";
import "./views/settings.js";

// ---------- الصفحات ----------

function currentView() {
  const k = location.hash.replace(/^#\/?/, "") || "members";
  return views[k] ? k : "members";
}

async function renderShell() {
  const me = state.me;
  const tabs = Object.entries(views)
    .filter(([, v]) => !v.ownerOnly || me.member.role === "owner")
    .map(([k, v]) => `<a href="#/${k}" data-tab="${k}">${esc(v.label)}</a>`).join("");
  $("#app").innerHTML = `
    <header class="top">
      <div class="bar">
        <span class="brand">ماسح البطاقات</span>
        <span class="muted">· ${esc(me.org.name)}</span>
        <span class="balance" id="balance">الرصيد: ${esc(me.balance)} نقطة</span>
        <span class="spacer"></span>
        <span class="muted">${esc(me.member.display_name)} (${me.member.role === "owner" ? "المالك" : "مدير"})</span>
        <button class="small" id="logout">خروج</button>
      </div>
      <nav class="tabs">${tabs}</nav>
    </header>
    <main id="view"></main>`;
  $("#logout").addEventListener("click", async () => { await sb.auth.signOut(); location.hash = ""; start(); });
  await renderView();
}

async function renderView() {
  const k = currentView();
  $$("nav.tabs a").forEach((a) => a.classList.toggle("active", a.dataset.tab === k));
  const view = $("#view");
  if (!view) return;
  view.innerHTML = `<div class="center muted">جاري التحميل…</div>`;
  try { await views[k].render(view); }
  catch (e) { console.error(e); view.innerHTML = `<div class="card error">${esc(errMsg(e))}</div>`; }
}
window.addEventListener("hashchange", () => { if (state.me) renderView(); });

function renderLogin(message = "") {
  $("#app").innerHTML = `
    <div class="card login">
      <h1>لوحة المدير</h1>
      <p class="muted">ماسح البطاقات — دخول المالك والمدراء</p>
      <form id="login-form">
        <label for="email">الإيميل</label>
        <input id="email" type="email" autocomplete="username" required dir="ltr">
        <label for="password">كلمة المرور</label>
        <input id="password" type="password" autocomplete="current-password" required dir="ltr">
        <div class="error" id="login-error">${esc(message)}</div>
        <button class="primary" style="width:100%;margin-top:8px">دخول</button>
      </form>
    </div>`;
  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("button", e.target);
    btn.disabled = true;
    $("#login-error").textContent = "";
    const { error } = await sb.auth.signInWithPassword({ email: $("#email").value.trim(), password: $("#password").value });
    btn.disabled = false;
    if (error) { $("#login-error").textContent = errMsg(error); return; }
    start();
  });
  $("#email").focus();
}

async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return renderLogin();
  if (session.user.is_anonymous) { await sb.auth.signOut(); return renderLogin(); }
  try {
    const me = await loadMe();
    if (!me) {
      await sb.auth.signOut();
      return renderLogin("هذا الحساب ما له صلاحية على اللوحة. راجع مالك الشركة.");
    }
  } catch (e) {
    return renderLogin(errMsg(e));
  }
  if (session.user.user_metadata?.must_change_password) {
    $("#app").innerHTML = `<div class="center muted">…</div>`;
    const ok = await renderChangePassword(true);
    if (!ok) return;
  }
  await renderShell();
}

start();
