// صفحة الأقسام: إضافة، تعديل الاسم، الترتيب، الحذف
import { sb, esc, $, $$, modal, confirmBox, busy, toast, loadCategories, registerView, views } from "../lib.js";

registerView("categories", "الأقسام", async (view) => {
  const cats = await loadCategories();
  const { data: counts, error } = await sb.from("cards").select("category_id").is("deleted_at", null);
  if (error) throw error;
  const countOf = (id) => counts.filter((c) => c.category_id === id).length;
  const none = counts.filter((c) => !c.category_id).length;

  view.innerHTML = `
    <div class="card">
      <div class="row" style="margin-bottom:12px">
        <h2 style="margin:0">الأقسام</h2>
        <span class="muted">مثل: «معرض LEAP» أو «مندوب مبيعات». كل بطاقة في قسم واحد.</span>
        <span class="spacer"></span>
      </div>
      <form id="add-cat" class="row" style="margin-bottom:12px">
        <input class="grow" name="name" placeholder="اسم القسم الجديد" maxlength="60" required>
        <button class="primary">+ إضافة</button>
      </form>
      <div class="table-wrap"><table>
        <thead><tr><th style="width:90px">الترتيب</th><th>القسم</th><th>البطاقات</th><th></th></tr></thead>
        <tbody>
          ${cats.map((c, i) => `
            <tr>
              <td><div class="actions">
                <button class="small" data-up="${i}" ${i === 0 ? "disabled" : ""} aria-label="لفوق">▲</button>
                <button class="small" data-down="${i}" ${i === cats.length - 1 ? "disabled" : ""} aria-label="لتحت">▼</button>
              </div></td>
              <td><b>${esc(c.name)}</b></td>
              <td>${countOf(c.id)}</td>
              <td><div class="actions">
                <button class="small" data-rename="${c.id}">تعديل</button>
                <button class="small danger" data-del="${c.id}">حذف</button>
              </div></td>
            </tr>`).join("") || `<tr><td colspan="4" class="empty">ما فيه أقسام للحين. أضف أول قسم من فوق.</td></tr>`}
          <tr><td></td><td class="muted">بدون قسم</td><td class="muted">${none}</td><td></td></tr>
        </tbody>
      </table></div>
    </div>`;

  const again = () => views.categories.render(view);

  $("#add-cat").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = String(new FormData(e.target).get("name")).trim();
    await busy($("button", e.target), async () => {
      const { error } = await sb.from("categories").insert({ name, sort_order: (cats.at(-1)?.sort_order ?? 0) + 1 });
      if (error) throw (error.code === "23505" ? new Error("فيه قسم بنفس الاسم") : error);
      toast("تمت الإضافة ✅");
      await again();
    });
  });

  // الترتيب: نعيد ترقيم الكل بعد التبديل
  const move = async (i, j, btn) => busy(btn, async () => {
    const list = [...cats];
    [list[i], list[j]] = [list[j], list[i]];
    for (let k = 0; k < list.length; k++) {
      if (list[k].sort_order !== k + 1) {
        const { error } = await sb.from("categories").update({ sort_order: k + 1 }).eq("id", list[k].id);
        if (error) throw error;
      }
    }
    await again();
  });
  $$("[data-up]", view).forEach((b) => b.addEventListener("click", () => move(+b.dataset.up, +b.dataset.up - 1, b)));
  $$("[data-down]", view).forEach((b) => b.addEventListener("click", () => move(+b.dataset.down, +b.dataset.down + 1, b)));

  $$("[data-rename]", view).forEach((b) => b.addEventListener("click", () => {
    const c = cats.find((x) => x.id === b.dataset.rename);
    const md = modal(`<h3>تعديل اسم القسم</h3>
      <form><input name="name" value="${esc(c.name)}" required maxlength="60">
      <div class="foot"><button type="button" data-close>إلغاء</button><button class="primary">حفظ</button></div></form>`);
    $("form", md.el).addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = String(new FormData(e.target).get("name")).trim();
      await busy($("button.primary", md.el), async () => {
        const { error } = await sb.from("categories").update({ name }).eq("id", c.id);
        if (error) throw (error.code === "23505" ? new Error("فيه قسم بنفس الاسم") : error);
        md.close();
        await again();
      });
    });
  }));

  $$("[data-del]", view).forEach((b) => b.addEventListener("click", async () => {
    const c = cats.find((x) => x.id === b.dataset.del);
    const n = countOf(c.id);
    if (!(await confirmBox(`حذف قسم «${c.name}»؟${n ? ` البطاقات اللي فيه (${n}) تبقى وتصير «بدون قسم».` : ""}`, "حذف"))) return;
    await busy(b, async () => {
      const { error } = await sb.from("categories").delete().eq("id", c.id);
      if (error) throw error;
      toast("تم الحذف");
      await again();
    });
  }));
});
