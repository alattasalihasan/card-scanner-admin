// صفحة البطاقات: جدول + بحث + فلاتر + صورة البطاقة + تعديل + إسناد/نقل + حذف/استرجاع + تصدير Excel/CSV
import { sb, esc, $, $$, rpc, modal, confirmBox, busy, toast, fmtDate, fmtDateTime, showPhone, state, loadMembers, loadCategories, registerView, views } from "../lib.js";

const PAGE = 50;
const SOURCES = { local: "مسح", ai: "ذكاء اصطناعي", import: "استيراد", manual: "يدوي" };
const ui = { q: "", cat: "", member: "", from: "", to: "", deleted: false, page: 0, selected: new Set() };

// الأرقام العربية/الهندية ← لاتينية، والجوال بأي صيغة يطابق 9665…
const latin = (s) => String(s ?? "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
function phoneKey(q) {
  const d = latin(q).replace(/\D/g, "");
  if (/^05\d{8}$/.test(d)) return "966" + d.slice(1);
  if (/^5\d{8}$/.test(d)) return "966" + d;
  if (/^009665\d{8}$/.test(d)) return d.slice(2);
  return d;
}

async function fetchAllCards() {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("cards").select("*").order("created_at", { ascending: false }).range(from, from + 999);
    if (error) throw error;
    all.push(...data);
    if (data.length < 1000) break;
  }
  return all;
}

function filterCards(cards) {
  const q = latin(ui.q).trim().toLowerCase();
  const pk = phoneKey(ui.q);
  const fromTs = ui.from ? new Date(ui.from + "T00:00:00+03:00").getTime() : null;
  const toTs = ui.to ? new Date(ui.to + "T23:59:59+03:00").getTime() : null;
  return cards.filter((c) => {
    if (ui.deleted ? !c.deleted_at : c.deleted_at) return false;
    if (ui.cat === "none" ? c.category_id : ui.cat && c.category_id !== ui.cat) return false;
    if (ui.member && c.assigned_to !== ui.member) return false;
    const t = new Date(c.created_at).getTime();
    if (fromTs && t < fromTs) return false;
    if (toTs && t > toTs) return false;
    if (!q) return true;
    const hay = latin([c.full_name, c.job_title, c.company, c.website, c.address, c.notes, ...(c.emails || [])].join(" ")).toLowerCase();
    if (hay.includes(q)) return true;
    return pk.length >= 4 && (c.phones || []).some((p) => p.includes(pk));
  });
}

const memberName = (id) => state.members.find((m) => m.id === id)?.display_name ?? "—";
const catName = (id) => state.categories.find((c) => c.id === id)?.name ?? "";

async function signedUrls(paths) {
  const list = [...new Set(paths.filter(Boolean))];
  if (!list.length) return {};
  const { data, error } = await sb.storage.from("card-images").createSignedUrls(list, 3600);
  if (error) return {};
  return Object.fromEntries(data.filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
}

registerView("cards", "البطاقات", async (view) => {
  const [cards] = await Promise.all([fetchAllCards(), loadMembers(), loadCategories()]);
  const employees = state.members;
  const rows = filterCards(cards);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  ui.page = Math.min(ui.page, pages - 1);
  const pageRows = rows.slice(ui.page * PAGE, (ui.page + 1) * PAGE);
  for (const id of [...ui.selected]) if (!rows.some((r) => r.id === id)) ui.selected.delete(id);
  const urls = await signedUrls(pageRows.map((c) => c.image_path));
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${cur === v ? "selected" : ""}>${esc(label)}</option>`;

  view.innerHTML = `
    <div class="card">
      <div class="row" style="margin-bottom:12px">
        <h2 style="margin:0">البطاقات</h2>
        <span class="muted">${rows.length} بطاقة${ui.deleted ? " محذوفة" : ""}</span>
        <span class="spacer"></span>
        <button id="transfer">نقل بطاقات موظف لموظف</button>
        <button id="export-xlsx" class="primary">تصدير Excel</button>
        <button id="export-csv">CSV</button>
      </div>
      <form id="filters" class="row inline" style="margin-bottom:12px">
        <input class="grow" name="q" placeholder="بحث: اسم، شركة، إيميل، جوال بأي صيغة…" value="${esc(ui.q)}">
        <select name="cat" aria-label="القسم">${opt("", "كل الأقسام", ui.cat)}${opt("none", "بدون قسم", ui.cat)}${state.categories.map((c) => opt(c.id, c.name, ui.cat)).join("")}</select>
        <select name="member" aria-label="الموظف">${opt("", "كل الموظفين", ui.member)}${employees.map((m) => opt(m.id, m.display_name, ui.member)).join("")}</select>
        <label class="muted">من <input type="date" name="from" value="${esc(ui.from)}"></label>
        <label class="muted">إلى <input type="date" name="to" value="${esc(ui.to)}"></label>
        <label><input type="checkbox" name="deleted" ${ui.deleted ? "checked" : ""}> المحذوفة</label>
      </form>
      <div class="row" id="bulk" style="margin-bottom:8px; ${ui.selected.size ? "" : "display:none"}">
        <b id="sel-count">${ui.selected.size} محددة</b>
        ${ui.deleted
          ? `<button id="restore" class="primary">استرجاع</button>`
          : `<button id="assign">إسناد لموظف</button><button id="set-cat">تغيير القسم</button><button id="delete" class="danger">حذف</button>`}
        <button id="clear-sel" class="small">إلغاء التحديد</button>
      </div>
      <div class="table-wrap"><table>
        <thead><tr>
          <th style="width:32px"><input type="checkbox" id="sel-all" aria-label="تحديد الكل" ${pageRows.length && pageRows.every((c) => ui.selected.has(c.id)) ? "checked" : ""}></th>
          <th></th><th>الاسم</th><th>الشركة</th><th>الجوال</th><th>القسم</th><th>الموظف</th><th>المصدر</th><th>التاريخ</th>
        </tr></thead>
        <tbody>
          ${pageRows.map((c) => `
            <tr data-open="${c.id}" style="cursor:pointer">
              <td><input type="checkbox" data-sel="${c.id}" ${ui.selected.has(c.id) ? "checked" : ""} aria-label="تحديد"></td>
              <td>${urls[c.image_path] ? `<img class="thumb" src="${esc(urls[c.image_path])}" alt="">` : ""}</td>
              <td><b>${esc(c.full_name || "—")}</b>${c.job_title ? `<div class="muted">${esc(c.job_title)}</div>` : ""}</td>
              <td>${esc(c.company || "")}</td>
              <td><span class="ltr">${(c.phones || []).map((p) => esc(showPhone(p))).join("<br>")}</span></td>
              <td>${esc(catName(c.category_id))}</td>
              <td>${esc(memberName(c.assigned_to))}</td>
              <td><span class="badge">${esc(SOURCES[c.source] || c.source)}</span></td>
              <td class="muted">${esc(fmtDate(c.created_at))}</td>
            </tr>`).join("") || `<tr><td colspan="9" class="empty">${cards.length ? "ما فيه نتائج بهذا البحث." : "ما فيه بطاقات للحين. أول ما يمسح الموظفين بطاقات بتطلع هنا."}</td></tr>`}
        </tbody>
      </table></div>
      ${pages > 1 ? `<div class="row" style="margin-top:12px; justify-content:center">
        <button class="small" id="prev" ${ui.page === 0 ? "disabled" : ""}>السابق</button>
        <span class="muted">صفحة ${ui.page + 1} من ${pages}</span>
        <button class="small" id="next" ${ui.page >= pages - 1 ? "disabled" : ""}>التالي</button></div>` : ""}
    </div>`;

  const again = () => views.cards.render(view);

  // الفلاتر (البحث يتأخر شوي عشان ما يعيد مع كل حرف)
  let timer;
  const form = $("#filters");
  const apply = () => {
    const f = new FormData(form);
    Object.assign(ui, { q: f.get("q"), cat: f.get("cat"), member: f.get("member"), from: f.get("from"), to: f.get("to"), deleted: f.get("deleted") === "on", page: 0 });
    ui.selected.clear();
    again().then(() => { const i = $("#filters input[name=q]"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); });
  };
  form.addEventListener("input", (e) => { clearTimeout(timer); timer = setTimeout(apply, e.target.name === "q" ? 350 : 0); });
  form.addEventListener("submit", (e) => { e.preventDefault(); apply(); });
  $("#prev")?.addEventListener("click", () => { ui.page--; again(); });
  $("#next")?.addEventListener("click", () => { ui.page++; again(); });

  // التحديد
  const syncBulk = () => { $("#bulk").style.display = ui.selected.size ? "" : "none"; $("#sel-count").textContent = `${ui.selected.size} محددة`; };
  $$("[data-sel]", view).forEach((cb) => {
    cb.addEventListener("click", (e) => e.stopPropagation());
    cb.addEventListener("change", () => { cb.checked ? ui.selected.add(cb.dataset.sel) : ui.selected.delete(cb.dataset.sel); syncBulk(); });
  });
  $("#sel-all").addEventListener("change", (e) => {
    pageRows.forEach((c) => e.target.checked ? ui.selected.add(c.id) : ui.selected.delete(c.id));
    $$("[data-sel]", view).forEach((cb) => { cb.checked = e.target.checked; });
    syncBulk();
  });
  $("#clear-sel").addEventListener("click", () => { ui.selected.clear(); again(); });

  const ids = () => [...ui.selected];
  $("#delete")?.addEventListener("click", async (e) => {
    if (!await confirmBox(`حذف ${ui.selected.size} بطاقة؟ (تقدر تسترجعها من «المحذوفة»)`, "حذف")) return;
    await busy(e.target, async () => { const n = await rpc("admin_delete_cards", { p_card_ids: ids(), p_restore: false }); toast(`انحذفت ${n} بطاقة`); ui.selected.clear(); await again(); });
  });
  $("#restore")?.addEventListener("click", (e) => busy(e.target, async () => {
    const n = await rpc("admin_delete_cards", { p_card_ids: ids(), p_restore: true });
    toast(`رجعت ${n} بطاقة ✅`); ui.selected.clear(); await again();
  }));
  $("#assign")?.addEventListener("click", () => pickMember(`إسناد ${ui.selected.size} بطاقة إلى:`, async (memberId) => {
    const n = await rpc("admin_assign_cards", { p_card_ids: ids(), p_member_id: memberId });
    toast(`انسندت ${n} بطاقة ✅`); ui.selected.clear(); await again();
  }));
  $("#set-cat")?.addEventListener("click", () => {
    const md = modal(`<h3>نقل ${ui.selected.size} بطاقة إلى قسم</h3>
      <form><select name="cat"><option value="">بدون قسم</option>${state.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select>
      <div class="foot"><button type="button" data-close>إلغاء</button><button class="primary">نقل</button></div></form>`);
    $("form", md.el).addEventListener("submit", async (e) => {
      e.preventDefault();
      await busy($("button.primary", md.el), async () => {
        const { error } = await sb.from("cards").update({ category_id: new FormData(e.target).get("cat") || null }).in("id", ids());
        if (error) throw error;
        toast("تم ✅"); md.close(); ui.selected.clear(); await again();
      });
    });
  });

  // نقل كل بطاقات موظف لموظف ثاني (مثلاً لما يطلع موظف)
  $("#transfer").addEventListener("click", () => {
    const opts = employees.map((m) => `<option value="${m.id}">${esc(m.display_name)}${m.status !== "active" ? " (موقوف)" : ""}</option>`).join("");
    const md = modal(`<h3>نقل كل بطاقات موظف لموظف ثاني</h3>
      <form><label>من</label><select name="from">${opts}</select>
      <label>إلى</label><select name="to">${opts}</select>
      <p class="note">مفيد لما يطلع موظف: بطاقاته تنتقل للموظف الجديد ويقدر يتواصل معهم.</p>
      <div class="foot"><button type="button" data-close>إلغاء</button><button class="primary">نقل</button></div></form>`);
    $("form", md.el).addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      if (f.get("from") === f.get("to")) return toast("اختر موظفين مختلفين");
      await busy($("button.primary", md.el), async () => {
        const n = await rpc("admin_transfer_cards", { p_from_member: f.get("from"), p_to_member: f.get("to") });
        toast(`انتقلت ${n} بطاقة ✅`); md.close(); await again();
      });
    });
  });

  // التصدير
  $("#export-xlsx").addEventListener("click", (e) => busy(e.target, () => exportRows(rows, "xlsx")));
  $("#export-csv").addEventListener("click", (e) => busy(e.target, () => exportRows(rows, "csv")));

  // تفاصيل البطاقة
  $$("[data-open]", view).forEach((tr) => tr.addEventListener("click", () => openCard(cards.find((c) => c.id === tr.dataset.open), again)));

  function pickMember(title, onPick) {
    const md = modal(`<h3>${esc(title)}</h3>
      <form><select name="m">${employees.filter((m) => m.status === "active").map((m) => `<option value="${m.id}">${esc(m.display_name)}</option>`).join("")}</select>
      <div class="foot"><button type="button" data-close>إلغاء</button><button class="primary">تأكيد</button></div></form>`);
    $("form", md.el).addEventListener("submit", async (e) => {
      e.preventDefault();
      await busy($("button.primary", md.el), async () => { await onPick(new FormData(e.target).get("m")); md.close(); });
    });
  }
});

async function openCard(c, again) {
  const urls = await signedUrls([c.image_path]);
  const img = urls[c.image_path];
  const field = (label, name, value, ltr = false) =>
    `<label>${label}</label><input name="${name}" value="${esc(value ?? "")}" ${ltr ? 'dir="ltr"' : ""}>`;
  const md = modal(`
    <h3>${esc(c.full_name || "بطاقة")}</h3>
    ${img ? `<a href="${esc(img)}" target="_blank" rel="noopener"><img class="big-img" src="${esc(img)}" alt="صورة البطاقة"></a>` : `<p class="muted">ما فيه صورة (بطاقة يدوية)</p>`}
    <form>
      ${field("الاسم", "full_name", c.full_name)}
      ${field("المسمى", "job_title", c.job_title)}
      ${field("الشركة", "company", c.company)}
      ${field("الجوالات (افصل بفاصلة)", "phones", (c.phones || []).map(showPhone).join(", "), true)}
      ${field("الإيميلات (افصل بفاصلة)", "emails", (c.emails || []).join(", "), true)}
      ${field("الموقع", "website", c.website, true)}
      ${field("العنوان", "address", c.address)}
      <label>ملاحظات</label><textarea name="notes" rows="2">${esc(c.notes ?? "")}</textarea>
      <label>القسم</label><select name="category_id"><option value="">بدون قسم</option>${state.categories.map((k) => `<option value="${k.id}" ${k.id === c.category_id ? "selected" : ""}>${esc(k.name)}</option>`).join("")}</select>
      <p class="muted">الموظف: ${esc(memberName(c.assigned_to))} · أضافها: ${esc(memberName(c.created_by))} · ${esc(fmtDateTime(c.created_at))} · ${esc(SOURCES[c.source] || c.source)}</p>
      ${c.raw_text ? `<details><summary class="muted">النص الكامل المقروء من البطاقة</summary><pre class="note" style="white-space:pre-wrap">${esc(c.raw_text)}</pre></details>` : ""}
      <div class="foot"><button type="button" data-close>إغلاق</button>${c.deleted_at ? "" : `<button class="primary">حفظ التعديل</button>`}</div>
    </form>`);
  $("form", md.el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const list = (k) => String(f.get(k) || "").split(/[,،\n]/).map((s) => s.trim()).filter(Boolean);
    const val = (k) => String(f.get(k) || "").trim() || null;
    await busy($("button.primary", md.el), async () => {
      const { error } = await sb.from("cards").update({
        full_name: val("full_name"), job_title: val("job_title"), company: val("company"),
        phones: list("phones").map(latin), emails: list("emails").map((x) => x.toLowerCase()),
        website: val("website"), address: val("address"), notes: val("notes"), category_id: val("category_id"),
        updated_at: new Date().toISOString(),
      }).eq("id", c.id);
      if (error) throw error;
      toast("انحفظ ✅"); md.close(); await again();
    });
  });
}

// ---------- التصدير ----------
let xlsxLoading;
function loadXlsx() {
  if (window.XLSX) return Promise.resolve();
  return xlsxLoading ??= new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "vendor/xlsx.full.min.js";
    s.onload = ok; s.onerror = () => fail(new Error("تعذر تحميل مكتبة Excel"));
    document.head.appendChild(s);
  });
}

async function exportRows(rows, format) {
  if (!rows.length) return toast("ما فيه بطاقات للتصدير");
  const data = rows.map((c) => ({
    "الاسم": c.full_name ?? "", "المسمى": c.job_title ?? "", "الشركة": c.company ?? "",
    "الجوال": (c.phones || []).map(showPhone).join(" ، "), "الإيميل": (c.emails || []).join(" ، "),
    "الموقع": c.website ?? "", "العنوان": c.address ?? "", "ملاحظات": c.notes ?? "",
    "القسم": catName(c.category_id), "الموظف": memberName(c.assigned_to),
    "المصدر": SOURCES[c.source] || c.source, "التاريخ": fmtDate(c.created_at),
  }));
  const name = `بطاقات-${new Date().toISOString().slice(0, 10)}`;
  if (format === "xlsx") {
    await loadXlsx();
    const ws = window.XLSX.utils.json_to_sheet(data);
    ws["!cols"] = Object.keys(data[0]).map((k) => ({ wch: Math.min(40, Math.max(k.length, ...data.map((r) => String(r[k]).length)) + 2) }));
    const wb = window.XLSX.utils.book_new();
    wb.Workbook = { Views: [{ RTL: true }] };
    window.XLSX.utils.book_append_sheet(wb, ws, "البطاقات");
    window.XLSX.writeFile(wb, `${name}.xlsx`);
  } else {
    const cols = Object.keys(data[0]);
    const cell = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
    const csv = "﻿" + [cols.join(","), ...data.map((r) => cols.map((k) => cell(r[k])).join(","))].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `${name}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  await rpc("admin_log_export", { p_rows: rows.length, p_format: format, p_filter: { q: ui.q, cat: ui.cat, member: ui.member, from: ui.from, to: ui.to, deleted: ui.deleted } });
  toast(`تم تصدير ${rows.length} بطاقة ✅`);
}
