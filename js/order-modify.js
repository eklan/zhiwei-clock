// 修改本日點單（只有店長；後台 orderRecords 回傳 canModify 才在「點單紀錄」的日期旁邊顯示按鈕）。
// 列出「點單紀錄」選的那一天每一張訂單：最前面垃圾桶（刪除整張）、中間訂單資訊（和暫存清單一樣）、最後面筆（修改）。
// 按筆之後，每個品項變成一組「品項名稱｜單價｜數量」（帶入原本的 item_name、price、count），數量改成 0 就刪掉那個品項。
// 品項名稱只有「單點其他」可以改（後台列出時 nameEditable: true），其他品項的名稱欄鎖住。
// 修改、刪除前用自己的確認視窗（標題「確認修改」「確認刪除」）。
// 修改、刪除時一起帶畫面上看到的內容，有人剛改過後台會擋下；成功或失敗後台都回傳那一天最新的訂單（見 orders.gs）。

let omDate = "";         // 正在看哪一天（yyyy-MM-dd）
let omOrders = [];       // 後台 orderRecordList 的 orders
let omEditingId = null;  // 正在修改哪一張（一次一張）
let omLoadSeq = 0;
const OM_PEN_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4zM13.5 6.5l4 4"/></svg>';
const OM_MAX_NAME = 30;
const OM_MAX_PRICE = 99999;
const OM_MAX_COUNT = 999;

function showOrderModify() {
  const date = document.getElementById("oe-date").value;
  if (!date) {
    showCustomAlert("提示", "請先選擇日期", false, true);
    return;
  }
  omDate = date;
  omOrders = [];
  omEditingId = null;
  hideAllViews();
  document.getElementById("order-modify-view").style.display = "block";
  document.getElementById("page-subtitle").innerText = "修改點單";
  document.getElementById("om-title").innerText = omDayLabel(date) + " 的點單";
  loadOrderModify();
}

function omDayLabel(date) {
  const parts = date.split("-");
  return Number(parts[1]) + "/" + Number(parts[2]);
}

async function loadOrderModify() {
  const list = document.getElementById("om-list");
  const seq = ++omLoadSeq;
  list.innerHTML = '<div class="records-empty">讀取中...</div>';
  try {
    const url = gasUrl + "?action=orderRecordList&userId=" + encodeURIComponent(userId) + "&date=" + encodeURIComponent(omDate);
    const response = await gasFetch(url);
    const result = await response.json();
    if (seq !== omLoadSeq) return;
    if (!result.success || !Array.isArray(result.orders)) {
      const reason = result.status === "未知的查詢" || (result.success && !Array.isArray(result.orders))
        ? "後台尚未更新，暫時無法使用。"
        : "讀取失敗：" + (result.status || "後台沒有說明原因");
      list.innerHTML = `<div class="records-empty">${escapeHtml(reason)}</div>`;
      return;
    }
    showOrderModifyData(result.orders);
  } catch (error) {
    if (seq !== omLoadSeq) return;
    list.innerHTML = `<div class="records-empty">讀取失敗：${escapeHtml(error.message)}</div>`;
  }
}

function showOrderModifyData(orders) {
  omOrders = orders;
  omEditingId = null;
  renderOrderModify();
}

function findOrderModify(orderId) {
  return omOrders.find(o => o.orderId === orderId) || null;
}

function renderOrderModify() {
  const list = document.getElementById("om-list");
  if (!omOrders.length) {
    list.innerHTML = '<div class="records-empty">這一天沒有點單紀錄</div>';
    return;
  }
  const total = omOrders.reduce((sum, o) => sum + o.total, 0);
  list.innerHTML = `
    <div class="om-head"><span>共 ${omOrders.length} 張</span><span>$${total.toLocaleString()}</span></div>
    ${omOrders.map(omOrderHtml).join("")}`;
}

function omOrderHtml(o) {
  const id = escapeHtml(o.orderId);
  const name = escapeHtml(o.orderName || "");
  const editing = o.orderId === omEditingId;
  return `
    <div class="om-order${editing ? " is-editing" : ""}">
      <button type="button" class="om-icon-btn is-danger" data-click="deleteOrderModify" data-arg="${id}" aria-label="刪除 ${name}" title="刪除">${OE_TRASH_SVG}</button>
      <div class="or-draft-main">
        <div class="or-draft-title">${name}　${escapeHtml(o.time || "")}　${escapeHtml(o.typeLabel || "")}　<b>$${o.total.toLocaleString()}</b></div>
        ${editing ? "" : `<div class="or-draft-items">${o.items.map(it => escapeHtml(it.name + " ×" + it.count)).join("、")}</div>`}
        ${o.note ? `<div class="or-draft-note">備註：${escapeHtml(o.note)}</div>` : ""}
      </div>
      <button type="button" class="om-icon-btn" data-click="editOrderModify" data-arg="${id}" aria-label="修改 ${name}" title="修改"${editing ? " disabled" : ""}>${OM_PEN_SVG}</button>
      ${editing ? omEditorHtml(o) : ""}
    </div>`;
}

// 每個品項一組「品項名稱｜單價｜數量」
function omEditorHtml(o) {
  return `
    <div class="om-edit" id="om-edit">
      <div class="om-line om-line-head"><span>品項名稱</span><span>單價</span><span>數量</span></div>
      ${o.items.map(it => `
        <div class="om-line">
          <input class="or-name-input om-name${it.nameEditable === true ? "" : " is-locked"}" type="text" maxlength="${OM_MAX_NAME}" autocomplete="off"
                 value="${escapeHtml(it.name)}" placeholder="品名" aria-label="品項名稱"${it.nameEditable === true ? "" : ' readonly tabindex="-1" title="只有單點其他可以改品名"'}>
          <input class="or-price om-price" type="number" inputmode="numeric" min="0" max="${OM_MAX_PRICE}" step="1" autocomplete="off"
                 value="${escapeHtml(String(it.price))}" data-last-valid="${escapeHtml(String(it.price))}" aria-label="${escapeHtml(it.name)} 單價">
          <input class="or-qty om-count" type="number" inputmode="numeric" min="0" max="${OM_MAX_COUNT}" step="1" autocomplete="off"
                 value="${escapeHtml(String(it.count))}" data-last-valid="${escapeHtml(String(it.count))}" aria-label="${escapeHtml(it.name)} 數量">
        </div>`).join("")}
      <div class="om-edit-hint">數量改成 0 就會刪掉那個品項；要刪除整張訂單請按左邊的垃圾桶。</div>
      <div class="pr-edit-actions">
        <button type="button" class="btn-clock btn-outline" data-click="cancelOrderModifyEdit">取消</button>
        <button type="button" class="btn-clock om-submit-btn" data-click="submitOrderModifyEdit" data-arg="${escapeHtml(o.orderId)}">送出修改</button>
      </div>
    </div>`;
}

function editOrderModify(orderId) {
  if (!findOrderModify(orderId)) return;
  omEditingId = orderId;   // 一次只修改一張：別張正在改的直接關掉
  renderOrderModify();
}

function cancelOrderModifyEdit() {
  omEditingId = null;
  renderOrderModify();
}

// 讀修改欄位。成功回傳 { lines: [{ name, price, count }] }，有問題回傳 { problem }
function readOrderModifyLines(order) {
  const rows = Array.from(document.querySelectorAll("#om-edit .om-line:not(.om-line-head)"));
  if (rows.length !== order.items.length) return { problem: "畫面和資料對不起來，請重新整理後再試" };
  const lines = [];
  for (let k = 0; k < rows.length; k++) {
    // 不能改名的品項一律用原本的名稱
    const name = order.items[k].nameEditable === true
      ? rows[k].querySelector(".om-name").value.replace(/[\u0000-\u001f\u007f]/g, "").trim()
      : order.items[k].name;
    const priceText = rows[k].querySelector(".om-price").value.trim();
    const countText = rows[k].querySelector(".om-count").value.trim();
    const label = `第 ${k + 1} 個品項`;
    if (!name) return { problem: `${label}：請輸入品項名稱` };
    if (name.length > OM_MAX_NAME) return { problem: `${label}：品項名稱最多 ${OM_MAX_NAME} 個字` };
    if (!/^\d+$/.test(priceText) || Number(priceText) > OM_MAX_PRICE) return { problem: `「${name}」的單價必須是 0～${OM_MAX_PRICE} 的整數` };
    if (!/^\d+$/.test(countText) || Number(countText) > OM_MAX_COUNT) return { problem: `「${name}」的數量必須是 0～${OM_MAX_COUNT} 的整數` };
    lines.push({ name: name, price: Number(priceText), count: Number(countText) });
  }
  if (!lines.some(l => l.count > 0)) return { problem: "至少要留一個品項；要刪除整張訂單請按左邊的垃圾桶" };
  return { lines: lines };
}

async function submitOrderModifyEdit(orderId) {
  const order = findOrderModify(orderId);
  if (!order || omEditingId !== orderId) return;
  await closeKeyboard(); // 數字鍵盤會擋住提示和確認視窗

  const read = readOrderModifyLines(order);
  if (read.problem) {
    showCustomAlert("提示", read.problem, false, true);
    return;
  }
  // 確認視窗用 HTML：修改後的品項用粗體（名稱都先 escapeHtml）
  const lineText = (name, price, count) => `${escapeHtml(name)} $${price.toLocaleString()} ×${count}`;
  const changes = [];
  read.lines.forEach((l, k) => {
    const it = order.items[k];
    if (l.name === it.name && l.price === it.price && l.count === it.count) return;
    changes.push(l.count === 0
      ? `<b>刪除</b>：${lineText(it.name, it.price, it.count)}`
      : `${lineText(it.name, it.price, it.count)}\n　→ <b>${lineText(l.name, l.price, l.count)}</b>`);
  });
  if (!changes.length) {
    cancelOrderModifyEdit();
    return;
  }
  const newTotal = read.lines.reduce((sum, l) => sum + l.price * l.count, 0);
  const title = `${order.orderName}　${order.time}　${order.typeLabel}`;
  if (!await showCustomConfirm("確認修改",
    `確定要修改這張訂單嗎？\n\n${escapeHtml(title)}\n${changes.join("\n")}\n\n金額：$${order.total.toLocaleString()} → <b>$${newTotal.toLocaleString()}</b>`, "確定修改", { html: true })) {
    return;
  }

  const outcome = await sendOrderModifyChange({
    action: "orderRecordUpdate",
    orderId: orderId,
    items: order.items.map((it, k) => ({
      uuid: it.uuid, name: read.lines[k].name, price: read.lines[k].price, count: read.lines[k].count,
      expected: { name: it.name, price: it.price, count: it.count }
    }))
  });
  if (!outcome) return;
  if (outcome.error) {
    showCustomAlert("修改失敗", outcome.error, false, true);
    return;
  }
  showCustomAlert("修改成功", `${title}\n金額 $${newTotal.toLocaleString()}`, true, false);
}

async function deleteOrderModify(orderId) {
  const order = findOrderModify(orderId);
  if (!order) return;
  await closeKeyboard();

  const items = order.items.map(it => `${it.name} ×${it.count}`).join("、");
  const title = `${omDayLabel(omDate)} ${order.orderName}　${order.time}　${order.typeLabel}　$${order.total.toLocaleString()}`;
  // 點單內容放在黃底咖啡字的框裡（和暫存清單一樣），「確定刪除」用紅色按鈕
  if (!await showCustomConfirm("確認刪除",
    `確定要刪除這張訂單嗎？<div class="confirm-order">${escapeHtml(title)}\n${escapeHtml(items)}</div>刪除後無法復原。`,
    "確定刪除", { html: true, danger: true })) return;

  const outcome = await sendOrderModifyChange({
    action: "orderRecordDelete",
    orderId: orderId,
    expected: { total: order.total, lines: order.items.length }
  });
  if (!outcome) return;
  if (outcome.error) {
    showCustomAlert("刪除失敗", outcome.error, false, true);
    return;
  }
  showCustomAlert("刪除成功", title, true, false);
}

// 送出修改或刪除。回傳 null（正在送出或需要重新登入）或 { error? }；畫面換成後台回傳的最新訂單
async function sendOrderModifyChange(data) {
  if (isSubmitting) return null;
  if (!requireFreshLogin()) return null;

  const seq = omLoadSeq; // 送出期間重新讀取過，就不用這份蓋掉
  data.userId = userId;
  data.date = omDate;

  setSubmitting(true);
  let outcome;
  try {
    outcome = await postToAppsScript(data);
  } finally {
    setSubmitting(false);
  }

  const body = outcome.result || outcome.failed;
  if (seq === omLoadSeq) {
    if (body && body.date === omDate && Array.isArray(body.orders)) {
      omLoadSeq++; // 之前還在讀取中的結果比較舊，不要再顯示
      showOrderModifyData(body.orders);
    } else if (outcome.result || outcome.uncertain) {
      loadOrderModify(); // 不確定有沒有改到：重新讀取
    }
  }
  return { error: outcome.error };
}
