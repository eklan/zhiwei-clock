// 買菜金報告（只有店長看得到，見 role.js）：選日期 → 列出當天每一筆（分類｜金額｜備註）。
// 每一筆後面有編輯（筆）和刪除（垃圾桶）按鈕：
//   編輯：這一筆變成和買菜金記帳一樣的欄位（分類下拉、金額整數、備註），送出前確認，規則和記帳一樣
//   刪除：確認後刪除
// 每一筆用後台給的 8 碼編號辨認。權限、檢查都在後台（petty-report.gs），這裡只負責畫面。

const PR_WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
let prRequestSeq = 0;   // 快速切換日期時，只顯示最後一次查詢的結果
let prData = null;      // 目前畫面上的報告
let prEditingId = null; // 正在編輯的那一筆
let prStartDate = null; // 從外部瀏覽器開啟時要看的日期（網址 ?open=pettyReport&date=…）

// date：要看哪一天（yyyy-MM-dd），沒帶就是下拉選單目前選的，第一次開啟是今天
function showPettyCashReport(date) {
  hideAllViews();
  document.getElementById("petty-report-view").style.display = "block";
  document.getElementById("page-subtitle").innerText = "買菜金報告";
  if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) prStartDate = date;
  fetchPettyCashReport();
}

// 顯示「店長才有」的報告入口（見 role.js applyRole）
function setPettyReportEnabled(enabled) {
  const button = document.getElementById("petty-report-button");
  if (button) button.style.display = enabled ? "flex" : "none";
  const view = document.getElementById("petty-report-view");
  if (!enabled && view && view.style.display !== "none") showHomeMenu();
}

async function fetchPettyCashReport() {
  const select = document.getElementById("pr-date-select");
  const date = prStartDate || select.value;
  prStartDate = null;
  const seq = ++prRequestSeq;
  const list = document.getElementById("pr-list");
  prData = null;
  prEditingId = null;
  updatePettyReportExportButton();
  document.getElementById("pr-summary").innerHTML = "";
  list.innerText = "查詢中...";

  try {
    const url = gasUrl + "?action=pettyCashReport" + (date ? "&date=" + encodeURIComponent(date) : "");
    const response = await gasFetch(url);
    const result = await response.json();
    if (seq !== prRequestSeq) return;

    if (!result.success) {
      list.innerText = result.status === "未知的查詢"
        ? "後台尚未更新，暫時無法使用買菜金報告。"
        : "查詢失敗：" + (result.status || "後台沒有說明原因");
      return;
    }
    if (!showPettyReportData(result)) {
      list.innerText = "後台尚未更新，暫時無法使用買菜金報告。";
    }
  } catch (error) {
    if (seq !== prRequestSeq) return;
    list.innerText = "查詢失敗：" + error.message;
  }
}

// 顯示一份報告（查詢的結果，或修改、刪除時後台一起帶回來的）。格式不對回傳 false
function showPettyReportData(result) {
  // 沒有日期清單或總結（舊版後台）、沒有編號（無法修改、刪除）：當作後台還沒更新
  if (!result || !result.date || !Array.isArray(result.dates) || !result.daySummary || !result.monthSummary ||
      typeof result.currentBalance !== "number" ||
      !Array.isArray(result.items) || !Array.isArray(result.monthItems) || result.items.some(item => !item.id)) {
    return false;
  }
  prData = result;
  prEditingId = null;
  fillPettyReportDates(result.dates, result.date);
  renderPettyCashReport();
  updatePettyReportExportButton();
  return true;
}

// 日期下拉選單：後台回傳有資料的日期（含今天，新的在前），顯示成「2026/12/12 (六)」
function fillPettyReportDates(dates, selected) {
  const select = document.getElementById("pr-date-select");
  const current = [...select.options].map(option => option.value).join();
  if (current !== dates.join()) {
    select.innerHTML = "";
    dates.forEach(date => {
      const option = document.createElement("option");
      option.value = date;
      option.textContent = prDayLabel(date);
      select.appendChild(option);
    });
  }
  select.value = selected;
}

function renderPettyCashReport() {
  const list = document.getElementById("pr-list");
  const summary = document.getElementById("pr-summary");
  const items = prData.items;

  // 三行：選的那一天所在的月份、選的那一天、目前（最新一筆之後）的餘額
  summary.innerHTML = [
    ["當月總結", prData.monthSummary],
    ["當日總結", prData.daySummary]
  ].map(([label, sum]) =>
    `<div class="pr-summary-line"><span class="pr-summary-label">${label}：</span>` +
    `共 ${sum.count} 筆，支出 $${prMoney(sum.expense)}，收入 $${prMoney(sum.deposit)}</div>`
  ).join("") +
    `<div class="pr-summary-line"><span class="pr-summary-label">目前餘額：</span>$${prMoney(prData.currentBalance)}</div>`;
  if (items.length === 0) {
    list.innerHTML = '<div class="records-empty">這一天沒有買菜金紀錄</div>';
    return;
  }
  list.innerHTML = items.map(prItemHtml).join("");
}

function prItemHtml(item) {
  const id = escapeHtml(item.id);
  const isDeposit = item.type === "入金";
  return `
    <div class="pr-item" id="pr-item-${id}">
      <div class="pr-cell pr-category">
        <div class="pr-category-name">${escapeHtml(item.category)}</div>
        <div class="pr-meta">${escapeHtml(item.time)} ${escapeHtml(item.name)}</div>
      </div>
      <div class="pr-cell pr-amount ${isDeposit ? "is-deposit" : ""}">${isDeposit ? "+" : ""}$${prMoney(item.amount)}</div>
      <div class="pr-cell pr-note">${escapeHtml(item.note) || '<span class="pr-muted">－</span>'}</div>
      <div class="pr-cell pr-actions">
        <button type="button" class="pr-icon-btn" data-click="editPettyReportItem" data-arg="${id}" aria-label="編輯" title="編輯">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4zM13.5 6.5l4 4"/></svg>
        </button>
        <button type="button" class="pr-icon-btn is-danger" data-click="deletePettyReportItem" data-arg="${id}" aria-label="刪除" title="刪除">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/></svg>
        </button>
      </div>
    </div>`;
}

function findPettyReportItem(id) {
  return prData ? prData.items.find(item => item.id === id) : null;
}

// ---------- 編輯

function editPettyReportItem(id) {
  openPettyReportEditor(id, null, true);
}

// values：要填進欄位的內容（沒帶就是這筆原本的）；送出時被別人改過，重開時帶回使用者剛填的
function openPettyReportEditor(id, values, focus) {
  const item = findPettyReportItem(id);
  if (!item) return;
  if (prEditingId) cancelPettyReportEdit(); // 一次只編輯一筆

  const row = document.getElementById("pr-item-" + id);
  if (!row) return;

  // 和買菜金記帳同一組欄位（index.html 的 pc-row-template）
  const editId = "pr-edit-" + id;
  const fields = document.getElementById("pc-row-template").content.querySelector(".pc-row-fields").cloneNode(true);
  const editor = document.createElement("div");
  editor.className = "pr-edit";
  editor.id = editId;
  editor.appendChild(fields);
  const select = editor.querySelector(".pc-category");
  select.dataset.arg = editId; // 選「其他」時顯示自訂分類（onPettyCashCategoryChange）
  applyOwnerDepositOption(select);
  const fill = values || item;
  fillPettyCashFields(editor, fill.category, fill.amount, fill.note);

  const actions = document.createElement("div");
  actions.className = "pr-edit-actions";
  actions.innerHTML = `
    <button type="button" class="btn-clock btn-gray" data-click="cancelPettyReportEdit">取消</button>
    <button type="button" class="btn-clock btn-blue" data-click="submitPettyReportEdit" data-arg="${escapeHtml(id)}">送出</button>`;
  editor.appendChild(actions);

  row.replaceWith(editor);
  prEditingId = id;
  if (focus) editor.querySelector(".pc-amount").focus();
}

function cancelPettyReportEdit() {
  const id = prEditingId;
  prEditingId = null;
  if (!id) return;
  const editor = document.getElementById("pr-edit-" + id);
  const item = findPettyReportItem(id);
  if (!editor) return;
  if (!item) { editor.remove(); return; }
  const holder = document.createElement("div");
  holder.innerHTML = prItemHtml(item);
  editor.replaceWith(holder.firstElementChild);
}

async function submitPettyReportEdit(id) {
  const item = findPettyReportItem(id);
  const editor = document.getElementById("pr-edit-" + id);
  if (!item || !editor) return;
  await closeKeyboard(); // 數字鍵盤會擋住提示和確認視窗

  const fields = readPettyCashFields(editor);
  if (fields.problem) {
    showCustomAlert("提示", fields.problem, false, true);
    return;
  }

  const before = `${item.category} $${prMoney(item.amount)}${item.note ? "（" + item.note + "）" : ""}`;
  const after = `${fields.category} $${prMoney(fields.amount)}${fields.note ? "（" + fields.note + "）" : ""}`;
  if (before === after) {
    cancelPettyReportEdit();
    return;
  }
  if (!confirm(`確定要修改這筆資料嗎？\n\n${prDayLabel(item.date)} ${item.time} ${item.name}\n修改前：${before}\n修改後：${after}`)) {
    return;
  }

  const outcome = await sendPettyReportChange({
    action: "pettyCashEdit",
    id: id,
    category: fields.category,
    amount: fields.amount,
    note: fields.note
  }, item);
  if (!outcome) return;

  if (outcome.error) {
    showCustomAlert("修改失敗", outcome.error, false, true);
    // 被別人改過：畫面已換成最新內容，把剛填的重新打開，確認後可以直接再送一次
    if (outcome.conflict) {
      openPettyReportEditor(id, { category: fields.category, amount: fields.amount, note: fields.note }, false);
    }
    return;
  }
  showCustomAlert("修改成功", `${prDayLabel(item.date)} ${item.time}\n${after}`, true, false);
}

// ---------- 刪除

async function deletePettyReportItem(id) {
  const item = findPettyReportItem(id);
  if (!item) return;
  await closeKeyboard();

  const label = `${item.category} $${prMoney(item.amount)}${item.note ? "（" + item.note + "）" : ""}`;
  if (!confirm(`確定要刪除這筆資料嗎？\n\n${prDayLabel(item.date)} ${item.time} ${item.name}\n${label}\n\n刪除後無法復原。`)) {
    return;
  }

  const outcome = await sendPettyReportChange({ action: "pettyCashDelete", id: id }, item);
  if (!outcome) return;
  if (outcome.error) {
    showCustomAlert("刪除失敗", outcome.error, false, true);
    return;
  }
  showCustomAlert("刪除成功", `${prDayLabel(item.date)} ${item.time}\n${label}`, true, false);
}

// 送出修改或刪除。一起帶：
// - date：正在看的日期，後台完成後直接回傳那一天最新的報告，不用再查一次
// - expected：畫面上看到的這筆內容，後台發現有人剛改過就擋下（conflict），並回傳最新報告
// 回傳 null（正在送出或需要重新登入）或 { error?, conflict? }；畫面會換成最新報告。
async function sendPettyReportChange(data, item) {
  if (isSubmitting) return null;
  if (!requireFreshLogin()) return null;

  const seq = prRequestSeq; // 送出期間換了日期，就不用這份報告蓋掉
  data.userId = userId;
  data.date = prData.date;
  data.expected = { category: item.category, amount: item.amount, note: item.note };

  setSubmitting(true);
  let outcome;
  try {
    outcome = await postToAppsScript(data);
  } finally {
    setSubmitting(false);
  }

  const body = outcome.result || outcome.failed;
  const report = body && body.report;
  if (seq === prRequestSeq) {
    if (report && showPettyReportData(report)) {
      prRequestSeq++; // 之前還在查詢中的結果比較舊，不要再顯示
    } else if (outcome.result || outcome.uncertain || (body && /找不到/.test(body.status || ""))) {
      // 舊版後台沒有帶報告，或不確定有沒有存到：重新查詢
      fetchPettyCashReport();
    }
  }
  return { error: outcome.error, conflict: !!(body && body.conflict) };
}

// ---------- 匯出當月報告（xlsx）

function updatePettyReportExportButton() {
  const button = document.getElementById("pr-export-btn");
  if (button) button.disabled = !prData;
}

// 匯出所選日期那個月的每一筆。資料在查報告時已經一起帶回來（monthItems），
// 按下按鈕就直接產生檔案、開分享選單，不用再等後台（見 records.js saveBlobFile 的說明）。
function exportPettyCashMonth() {
  if (!prData) return;

  const [year, month] = prData.monthSummary.month.split("-");
  const title = `${year}年${Number(month)}月買菜金報告`;
  const sum = prData.monthSummary;
  const blob = buildXlsx({
    name: title,
    columns: [
      { header: "日期", width: 12 },
      { header: "時間", width: 8 },
      { header: "經手人", width: 16 },
      { header: "類型", width: 8 },
      { header: "分類", width: 16 },
      { header: "金額", width: 12 },
      { header: "目前餘額", width: 14 },
      { header: "備註", width: 30 },
      { header: "編號", width: 11 }
    ],
    rows: prData.monthItems.map(item => [
      item.date.replace(/-/g, "/"),
      item.time,
      item.name,
      item.type,
      item.category,
      item.amount,
      item.balance === null || item.balance === undefined ? "" : item.balance,
      item.note,
      item.id
    ]).concat([
      [],
      // 當月總結：標籤放在「分類」欄，數字對齊「金額」欄
      ["當月總結", "", "", "", "筆數", sum.count],
      ["", "", "", "", "支出", sum.expense],
      ["", "", "", "", "收入", sum.deposit]
    ])
  });

  saveBlobFile(blob, `${title}.xlsx`, openPettyReportInExternalBrowser);
}

// LINE 內建瀏覽器不能下載也不能分享時：用手機的瀏覽器開啟買菜金報告（同一天），再按一次匯出
function openPettyReportInExternalBrowser() {
  const params = new URLSearchParams();
  params.set("open", "pettyReport");
  params.set("date", prData.date);
  if (isDevEnv) params.set("env", "dev");
  const url = location.origin + location.pathname + "?" + params.toString();

  afterModalClose = function() {
    liff.openWindow({ url: url, external: true });
  };
  showCustomAlert("請改用瀏覽器下載",
    "LINE 內建瀏覽器無法直接下載檔案。\n按「確定」後會用手機的瀏覽器開啟買菜金報告，再按一次「匯出當月報告」即可。",
    false, true);
}

// ---------- 小工具

// 手機上輸入框還在聚焦時，鍵盤會蓋住確認視窗：先取消聚焦，等鍵盤收起的動畫跑完再繼續
async function closeKeyboard() {
  const el = document.activeElement;
  if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
  el.blur();
  await new Promise(resolve => setTimeout(resolve, 350));
}

function prMoney(value) {
  return Number(value).toLocaleString();
}

// "2026-12-12" → "2026/12/12 (六)"
function prDayLabel(dateStr) {
  const [year, month, day] = dateStr.split("-").map(Number);
  const weekday = PR_WEEKDAYS[new Date(year, month - 1, day).getDay()];
  return `${dateStr.replace(/-/g, "/")} (${weekday})`;
}
