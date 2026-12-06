// صفحة الموظفين: إضافة، إصدار رمز التفعيل، إيقاف الرمز، إيقاف الموظف، آخر نشاط، وعدد البطاقات
import { sb, esc, $, $$, rpc, modal, confirmBox, busy, toast, ago, fmtDate, showPhone, state, loadMembers, registerView } from "../lib.js";

const CODE_STATUS = {
  none: ["بدون رمز", ""],
  waiting: ["صادر — ينتظر التفعيل", "info"],
  in_use: ["مفعّل على جوال", "ok"],
  revoked: ["موقوف", "bad"],
  expired: ["منتهي", "warn"],
};

registerView("members", "الموظفون", async (view) => {
  const isOwner = state.me.member.role === "owner";
  const all = await loadMembers();
  const staff = all.filter((m) => m.role === "member");
  const admins = all.filter((m) => m.role !== "member");
  const max = state.me.org.max_members;
  const activeCount = staff.filter((m) => m.status === "active").length;

  view.innerHTML = `
    <div class="card">
      <div class="row" style="margin-bottom:12px">
        <h2 style="margin:0">الموظفون</h2>
        <span class="muted">${activeCount} من ${max} موظف نشط</span>
        <span class="spacer"></span>
        <button class="primary" id="add-member">+ إضافة موظف</button>
      </div>
      <div class="table-wrap"><table>
        <thead><tr>
          <th>الموظف</th><th>الحالة</th><th>رمز التفعيل</th><th>آخر نشاط</th>
          <th title="البطاقات اللي مسحها">اليوم</th><th>الأسبوع</th><th>الكل</th><th></th>
        </tr></thead>
        <tbody>${staff.length ? staff.map(rowHtml).join("") : `<tr><td colspan="8" class="empty">ما فيه موظفين للحين. اضغط «إضافة موظف» عشان تبدأ.</td></tr>`}</tbody>
      </table></div>
      <p class="muted" style="font-size:13px;margin-bottom:0">«اليوم» و«الأسبوع» = عدد البطاقات اللي مسحها الموظف بتوقيت الرياض. الموظف اللي يقابل عملاء وما يسجّلهم يبان هنا.</p>
    </div>

    <div class="card">
      <div class="row" style="margin-bottom:12px">
        <h3 style="margin:0">المالك والمدراء (لوحة الويب)</h3>
        <span class="spacer"></span>
        ${isOwner ? `<button id="add-admin">+ إضافة مدير</button>` : ""}
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>الاسم</th><th>الإيميل</th><th>الدور</th><th>الحالة</th><th></th></tr></thead>
        <tbody>${admins.map((m) => `
          <tr>
            <td>${esc(m.display_name)}</td>
            <td><span class="ltr">${esc(m.email ?? "")}</span></td>
            <td>${m.role === "owner" ? `<span class="badge info">المالك</span>` : `<span class="badge">مدير</span>`}</td>
            <td>${m.status === "active" ? `<span class="badge ok">نشط</span>` : `<span class="badge bad">موقوف</span>`}</td>
            <td><div class="actions">${isOwner && m.role === "admin" ? `
              <button class="small" data-reset-admin="${m.id}">كلمة مرور مؤقتة</button>
              <button class="small ${m.status === "active" ? "danger" : ""}" data-toggle="${m.id}" data-status="${m.status}">${m.status === "active" ? "إيقاف" : "تفعيل"}</button>` : ""}
            </div></td>
          </tr>`).join("")}</tbody>
      </table></div>
    </div>`;

  $("#add-member").addEventListener("click", () => editMember(null, view));
  $("#add-admin")?.addEventListener("click", () => addAdmin(view));
  $$("[data-edit]", view).forEach((b) => b.addEventListener("click", () => editMember(all.find((m) => m.id === b.dataset.edit), view)));
  $$("[data-issue]", view).forEach((b) => b.addEventListener("click", () => issueCode(all.find((m) => m.id === b.dataset.issue), view)));
  $$("[data-revoke]", view).forEach((b) => b.addEventListener("click", async () => {
    const m = all.find((x) => x.id === b.dataset.revoke);
    if (!(await confirmBox(`إيقاف رمز ${m.display_name}؟ يفقد الوصول من جواله فوراً، وبطاقاته تبقى.`, "إيقاف الرمز"))) return;
    await busy(b, async () => { await rpc("admin_revoke_code", { p_member_id: m.id }); toast("تم إيقاف الرمز"); await rerender(view); });
  }));
  $$("[data-toggle]", view).forEach((b) => b.addEventListener("click", async () => {
    const m = all.find((x) => x.id === b.dataset.toggle);
    const suspend = b.dataset.status === "active";
    if (suspend && !(await confirmBox(`إيقاف ${m.display_name}؟ يفقد الوصول فوراً وتنمسح البيانات من جواله أول ما يفتح التطبيق. بطاقاته تبقى عند الشركة.`, "إيقاف"))) return;
    await busy(b, async () => {
      await rpc("admin_set_member_status", { p_member_id: m.id, p_status: suspend ? "suspended" : "active" });
      toast(suspend ? "تم الإيقاف" : "تم التفعيل ✅");
      await rerender(view);
    });
  }));
  $$("[data-reset-admin]", view).forEach((b) => b.addEventListener("click", async () => {
    const m = all.find((x) => x.id === b.dataset.resetAdmin);
    if (!(await confirmBox(`إصدار كلمة مرور مؤقتة جديدة لـ ${m.display_name}؟ القديمة تتوقف.`, "إصدار", false))) return;
    await busy(b, async () => {
      const r = await callAdminUsers({ action: "reset", member_id: m.id });
      showPassword(r.email, r.password);
    });
  }));
});

async function rerender(view) {
  const { views } = await import("../lib.js");
  await views.members.render(view);
}

function rowHtml(m) {
  const [label, cls] = CODE_STATUS[m.code_status] ?? CODE_STATUS.none;
  const hasCode = ["waiting", "in_use"].includes(m.code_status);
  const suspended = m.status !== "active";
  return `
    <tr>
      <td><b>${esc(m.display_name)}</b>${m.phone ? `<div class="muted ltr" style="font-size:13px">${esc(showPhone(m.phone))}</div>` : ""}</td>
      <td>${suspended ? `<span class="badge bad">موقوف</span>` : `<span class="badge ok">نشط</span>`}</td>
      <td><span class="badge ${cls}">${label}</span>
        ${m.code_last4 ? `<div class="muted mono" style="font-size:12px;direction:ltr;text-align:end">CRD-••••-${esc(m.code_last4)}</div>` : ""}
        ${m.code_expires_at ? `<div class="muted" style="font-size:12px">ينتهي ${esc(fmtDate(m.code_expires_at))}</div>` : ""}</td>
      <td>${esc(ago(m.last_seen_at))}</td>
      <td><b>${m.cards_today}</b></td><td>${m.cards_week}</td><td>${m.cards_total}</td>
      <td><div class="actions">
        ${suspended ? "" : `<button class="small primary" data-issue="${m.id}">${hasCode ? "إعادة إصدار" : "إصدار رمز"}</button>`}
        ${hasCode ? `<button class="small danger" data-revoke="${m.id}">إيقاف الرمز</button>` : ""}
        <button class="small" data-edit="${m.id}">تعديل</button>
        <button class="small ${suspended ? "" : "danger"}" data-toggle="${m.id}" data-status="${m.status}">${suspended ? "تفعيل" : "إيقاف الموظف"}</button>
      </div></td>
    </tr>`;
}

function editMember(m, view) {
  const md = modal(`
    <h3>${m ? "تعديل بيانات الموظف" : "إضافة موظف"}</h3>
    <form id="member-form">
      <label>الاسم</label>
      <input name="name" required minlength="2" maxlength="80" value="${esc(m?.display_name ?? "")}">
      <label>الجوال (اختياري)</label>
      <input name="phone" inputmode="tel" dir="ltr" placeholder="05xxxxxxxx" value="${esc(m?.phone ? showPhone(m.phone) : "")}">
      <div class="foot"><button type="button" data-close>إلغاء</button><button class="primary">حفظ</button></div>
    </form>`);
  $("#member-form", md.el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const name = String(f.get("name")).trim(), phone = String(f.get("phone")).trim() || null;
    await busy($("button.primary", md.el), async () => {
      if (m) {
        await rpc("admin_update_member", { p_member_id: m.id, p_display_name: name, p_phone: phone });
        toast("تم الحفظ");
        md.close();
        await rerender(view);
      } else {
        const id = await rpc("admin_create_member", { p_display_name: name, p_phone: phone });
        md.close();
        toast("تمت الإضافة ✅");
        await rerender(view);
        // الخطوة الطبيعية بعد الإضافة: إصدار الرمز
        const nm = (await loadMembers()).find((x) => x.id === id);
        if (nm) issueCode(nm, view);
      }
    });
  });
}

function issueCode(m, view) {
  const hasCode = ["waiting", "in_use"].includes(m.code_status);
  const md = modal(`
    <h3>${hasCode ? "إعادة إصدار" : "إصدار"} رمز تفعيل لـ ${esc(m.display_name)}</h3>
    ${hasCode ? `<p class="note">الرمز الحالي يتوقف فوراً، والجوال المفعّل عليه يفقد الوصول لين يدخل الرمز الجديد.</p>` : ""}
    <form id="code-form">
      <label>تاريخ الانتهاء (اختياري)</label>
      <input type="date" name="exp" min="${new Date(Date.now() + 86400000).toISOString().slice(0, 10)}">
      <p class="muted" style="font-size:13px">إذا تركته فاضي، الرمز يبقى شغال لين توقفه.</p>
      <div class="foot"><button type="button" data-close>إلغاء</button><button class="primary">إصدار الرمز</button></div>
    </form>`);
  $("#code-form", md.el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const exp = new FormData(e.target).get("exp");
    await busy($("button.primary", md.el), async () => {
      const r = await rpc("admin_issue_code", { p_member_id: m.id, p_expires_at: exp ? `${exp}T23:59:59+03:00` : null });
      md.close();
      showCode(m, r.code);
      await rerender(view);
    });
  });
}

function showCode(m, code) {
  const msg = `السلام عليكم ${m.display_name}\nرمز تفعيل تطبيق «ماسح البطاقات»:\n${code}\n\nافتح التطبيق واكتب الرمز. الرمز لك أنت فقط ويشتغل على جوال واحد.`;
  const wa = `https://wa.me/${m.phone ?? ""}?text=${encodeURIComponent(msg)}`;
  const md = modal(`
    <h3>رمز التفعيل لـ ${esc(m.display_name)}</h3>
    <div class="code-box">${esc(code)}</div>
    <p class="note">⚠️ الرمز يظهر <b>مرة واحدة فقط</b>. انسخه أو أرسله الحين. لو ضاع، أصدر رمز جديد.</p>
    <div class="foot">
      <button data-copy>نسخ الرمز</button>
      <a class="btn" href="${esc(wa)}" target="_blank" rel="noopener">إرسال بالواتساب</a>
      <button class="primary" data-close>تم</button>
    </div>`);
  $("[data-copy]", md.el).addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(code); toast("تم النسخ"); } catch { toast("انسخ الرمز يدوياً"); }
  });
}

async function callAdminUsers(body) {
  const { data, error } = await sb.functions.invoke("admin-users", { body });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error ?? msg; } catch { /* تجاهل */ }
    throw new Error(msg);
  }
  return data;
}

function addAdmin(view) {
  const md = modal(`
    <h3>إضافة مدير</h3>
    <p class="muted">المدير يقدر: يضيف الموظفين، يصدر الرموز ويوقفها، يدير الأقسام، يشوف كل البطاقات ويصدّرها. ما يقدر يضيف مدراء.</p>
    <form id="admin-form">
      <label>الاسم</label><input name="name" required minlength="2">
      <label>الإيميل</label><input name="email" type="email" required dir="ltr">
      <div class="foot"><button type="button" data-close>إلغاء</button><button class="primary">إضافة</button></div>
    </form>`);
  $("#admin-form", md.el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    await busy($("button.primary", md.el), async () => {
      const r = await callAdminUsers({ action: "create", display_name: String(f.get("name")).trim(), email: String(f.get("email")).trim() });
      md.close();
      showPassword(r.email, r.password);
      await rerender(view);
    });
  });
}

function showPassword(email, password) {
  const md = modal(`
    <h3>بيانات دخول المدير</h3>
    <p>الإيميل: <span class="ltr">${esc(email)}</span></p>
    <div class="code-box">${esc(password)}</div>
    <p class="note">كلمة مرور مؤقتة تظهر <b>مرة واحدة</b>. أول ما يدخل المدير، اللوحة تطلب منه يختار كلمة مرور جديدة.</p>
    <div class="foot"><button data-copy>نسخ</button><button class="primary" data-close>تم</button></div>`);
  $("[data-copy]", md.el).addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(`${location.origin}${location.pathname}\n${email}\n${password}`); toast("تم النسخ"); } catch { toast("انسخها يدوياً"); }
  });
}
