// صفحة الإعدادات: اسم الشركة، إعدادات الخصوصية، تغيير كلمة المرور
import { esc, $, rpc, busy, toast, state, loadMe, renderChangePassword, registerView } from "../lib.js";

registerView("settings", "الإعدادات", async (view) => {
  const o = state.me.org;
  view.innerHTML = `
    <div class="card">
      <h2>إعدادات الشركة</h2>
      <form id="org-form">
        <label>اسم الشركة</label>
        <input name="name" value="${esc(o.name)}" required minlength="2" maxlength="120">
        <label style="display:flex;gap:8px;align-items:center;color:var(--text);margin-top:16px">
          <input type="checkbox" name="see_all" style="width:auto" ${o.members_see_all_cards ? "checked" : ""}>
          الموظف يشوف <b>كل</b> بطاقات الشركة (الافتراضي: يشوف البطاقات المسندة له فقط)
        </label>
        <label style="display:flex;gap:8px;align-items:center;color:var(--text)">
          <input type="checkbox" name="contacts" style="width:auto" ${o.allow_save_to_contacts ? "checked" : ""}>
          السماح بزر «حفظ في جهات الاتصال» في التطبيق
        </label>
        <p class="muted" style="font-size:13px">زر الواتساب والاتصال يشتغلون دائماً بدون ما يحفظ الرقم في جوال الموظف.</p>
        <button class="primary">حفظ</button>
      </form>
    </div>
    <div class="card">
      <h3>حسابي</h3>
      <p class="muted">${esc(state.me.member.display_name)} · <span class="ltr">${esc(state.me.member.email ?? "")}</span></p>
      <button id="change-pw">تغيير كلمة المرور</button>
    </div>
    <div class="card">
      <h3>الخطة</h3>
      <p>${o.plan === "trial" ? "تجربة" : o.plan === "business" ? "شركات" : esc(o.plan)} · الحد الأقصى ${o.max_members} موظف · الرصيد ${state.me.balance} نقطة</p>
    </div>`;

  $("#org-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    await busy($("button", e.target), async () => {
      await rpc("admin_update_settings", {
        p_name: String(f.get("name")).trim(),
        p_members_see_all_cards: f.get("see_all") === "on",
        p_allow_save_to_contacts: f.get("contacts") === "on",
      });
      await loadMe();
      toast("تم الحفظ ✅");
    });
  });
  $("#change-pw").addEventListener("click", () => renderChangePassword(false));
});
