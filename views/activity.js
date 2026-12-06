// صفحة النشاط: ملخص + متابعة كل موظف + سجل الرصيد + سجل العمليات
import { sb, esc, $, rpc, busy, toast, ago, fmtDateTime, state, loadMembers, refreshBalance, registerView, views } from "../lib.js";

const ACTIONS = {
  member_created: "أضاف موظف",
  member_updated: "عدّل بيانات موظف",
  member_suspended: "أوقف موظف",
  member_reactivated: "أعاد تفعيل موظف",
  member_activated: "فعّل التطبيق على جواله",
  code_issued: "أصدر رمز تفعيل",
  code_revoked: "أوقف رمز تفعيل",
  admin_added: "أضاف مدير",
  admin_password_reset: "أعاد تعيين كلمة مرور مدير",
  settings_updated: "غيّر إعدادات الشركة",
  cards_assigned: "أسند بطاقات",
  cards_transferred: "نقل بطاقات بين موظفين",
  cards_deleted: "حذف بطاقات",
  cards_restored: "استرجع بطاقات",
  cards_exported: "صدّر بطاقات",
  credits_adjusted: "عدّل الرصيد",
  org_created: "أنشأ حساب الشركة",
};
const REASONS = { trial_bonus: "رصيد تجربة", ai_scan: "مسح ذكاء اصطناعي", purchase: "شراء", refund: "استرجاع", manual_adjust: "تعديل يدوي" };

function describe(a, name) {
  const d = a.details || {};
  const bits = [];
  if (a.target_id && name(a.target_id) !== "—") bits.push(name(a.target_id));
  if (d.count != null) bits.push(`${d.count} بطاقة`);
  if (d.rows != null) bits.push(`${d.rows} بطاقة`);
  if (d.format) bits.push(String(d.format).toUpperCase());
  if (d.email) bits.push(d.email);
  if (d.delta != null) bits.push(`${d.delta > 0 ? "+" : ""}${d.delta}`);
  if (d.note) bits.push(d.note);
  return bits.join(" · ");
}

registerView("activity", "النشاط والرصيد", async (view) => {
  const [members, ledger, audit] = await Promise.all([
    loadMembers(),
    sb.from("credit_ledger").select("*").order("created_at", { ascending: false }).limit(50),
    sb.from("audit_log").select("*").order("created_at", { ascending: false }).limit(150),
  ]);
  if (ledger.error) throw ledger.error;
  if (audit.error) throw audit.error;
  await refreshBalance();
  const me = state.me;
  const name = (id) => members.find((m) => m.id === id)?.display_name ?? "—";
  const staff = members.filter((m) => m.role === "member");
  const sum = (k) => members.reduce((s, m) => s + Number(m[k] || 0), 0);
  const maxWeek = Math.max(1, ...staff.map((m) => Number(m.cards_week)));
  const isOwner = me.member.role === "owner";

  view.innerHTML = `
    <div class="stats" style="margin-bottom:16px">
      <div class="stat"><span class="muted">الرصيد</span><b>${esc(me.balance)}</b><span class="muted">نقطة</span></div>
      <div class="stat"><span class="muted">بطاقات اليوم</span><b>${sum("cards_today")}</b></div>
      <div class="stat"><span class="muted">آخر 7 أيام</span><b>${sum("cards_week")}</b></div>
      <div class="stat"><span class="muted">كل البطاقات</span><b>${sum("cards_total")}</b></div>
      <div class="stat"><span class="muted">موظفين نشطين</span><b>${staff.filter((m) => m.status === "active").length}</b></div>
    </div>

    <div class="card">
      <h2>متابعة الموظفين</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>الموظف</th><th>الحالة</th><th>آخر مرة فتح التطبيق</th><th>اليوم</th><th>آخر 7 أيام</th><th>الكل</th></tr></thead>
        <tbody>${staff.map((m) => `
          <tr>
            <td><b>${esc(m.display_name)}</b></td>
            <td>${m.status === "active" ? `<span class="badge ok">نشط</span>` : `<span class="badge bad">موقوف</span>`}</td>
            <td class="muted" title="${esc(fmtDateTime(m.last_seen_at))}">${m.last_seen_at ? esc(ago(m.last_seen_at)) : "ما فتحه للحين"}</td>
            <td>${m.cards_today}</td>
            <td><div class="row" style="flex-wrap:nowrap;gap:8px"><div class="bar-cell grow"><span style="width:${Math.round((Number(m.cards_week) / maxWeek) * 100)}%"></span></div><b>${m.cards_week}</b></div></td>
            <td>${m.cards_total}</td>
          </tr>`).join("") || `<tr><td colspan="6" class="empty">ما فيه موظفين للحين.</td></tr>`}
        </tbody>
      </table></div>
    </div>

    <div class="card">
      <div class="row" style="margin-bottom:8px"><h2 style="margin:0">سجل الرصيد</h2><span class="spacer"></span>
        ${isOwner ? `<form id="adjust" class="row inline"><input name="delta" type="number" placeholder="+50 أو -10" style="width:120px" required dir="ltr">
          <input name="note" placeholder="سبب (اختياري)" maxlength="120"><button class="small">تعديل الرصيد</button></form>` : ""}
      </div>
      <p class="muted" style="margin-top:0">كل مسح بالذكاء الاصطناعي يخصم نقطة (الميزة مؤجلة حالياً). المسح العادي على الجوال مجاني.</p>
      <div class="table-wrap"><table>
        <thead><tr><th>التاريخ</th><th>النوع</th><th>التغيير</th><th>الموظف</th><th>ملاحظة</th></tr></thead>
        <tbody>${ledger.data.map((l) => `
          <tr>
            <td class="muted">${esc(fmtDateTime(l.created_at))}</td>
            <td>${esc(REASONS[l.reason] || l.reason)}</td>
            <td><b class="ltr" style="color:${l.delta >= 0 ? "var(--ok)" : "var(--danger)"}">${l.delta > 0 ? "+" : ""}${l.delta}</b></td>
            <td>${esc(l.member_id ? name(l.member_id) : "")}</td>
            <td class="muted">${esc(l.note || "")}</td>
          </tr>`).join("") || `<tr><td colspan="5" class="empty">ما فيه حركات.</td></tr>`}
        </tbody>
      </table></div>
    </div>

    <div class="card">
      <h2>سجل العمليات</h2>
      <p class="muted" style="margin-top:0">مين سوّى وش ومتى — آخر 150 عملية.</p>
      <div class="table-wrap"><table>
        <thead><tr><th>متى</th><th>مين</th><th>وش سوّى</th><th>التفاصيل</th></tr></thead>
        <tbody>${audit.data.map((a) => `
          <tr>
            <td class="muted" title="${esc(fmtDateTime(a.created_at))}">${esc(ago(a.created_at))}</td>
            <td>${esc(name(a.actor_id))}</td>
            <td>${esc(ACTIONS[a.action] || a.action)}</td>
            <td class="muted">${esc(describe(a, name))}</td>
          </tr>`).join("") || `<tr><td colspan="4" class="empty">ما فيه عمليات.</td></tr>`}
        </tbody>
      </table></div>
    </div>`;

  $("#adjust")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const delta = parseInt(String(f.get("delta")), 10);
    if (!delta) return toast("اكتب رقم غير الصفر");
    await busy($("button", e.target), async () => {
      const bal = await rpc("admin_adjust_credits", { p_delta: delta, p_note: String(f.get("note") || "").trim() || null });
      toast(`الرصيد الحين: ${bal} ✅`);
      await views.activity.render(view);
    });
  });
});
