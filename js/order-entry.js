// 點單紀錄（只有店長看得到，見 role.js）。
// 上方用日曆選日期（只到今天）和訂單類型（外送／外帶／內用／自取，MENU 的 S1～S4），
// MENU 每個品項一行「品項按鈕（+1）｜數量｜−（-1）」，時價品項（MENU 沒寫單價）多一格單價；
// 「單點其他」（後台標 custom）不在清單裡，改成品項下面的「＋單點其他」按鈕：
// 按一下新增一組「品名｜單價｜數量」（和買菜金的「＋新增輸入」一樣），最前面的垃圾桶可以刪掉那一組。
// 日期旁邊的「修改本日點單」（後台回報 canModify 才顯示）見 order-modify.js。
// 畫面下方固定一行三個按鈕（下面另一行是返回首頁）：
//   輸入清除：清空目前輸入的數量、單價、名稱，訂單類型回到外帶（已暫存的訂單不動）
//   暫存：把這張訂單暫存在手機（cookie，2 小時內沒有再動就清掉），清空輸入準備下一張
//   全部送出：把暫存的訂單一次送到後台，寫進「點單紀錄」「點單詳細紀錄」
// 權限、檢查、單價都在後台（orders.gs），這裡只負責畫面、暫存和顯示合計。查看統計在「點單統計」（order-stats.js）。

let oeLoadSeq = 0;
let oeMenu = [];       // 輸入區的品項（後台 MENU：itemId、name、price、custom；時價的 price 是 null）
let oeTypes = [];      // 訂單類型 [{ code, label }]
let oeType = "";       // 選了哪個訂單類型
const OE_DEFAULT_TYPE = "S2"; // 預設外帶（一開始和每次清空後）
let oeFlashTimer = null;
let oeNoteMax = 0;     // 備註最多幾個字；0 = 後台還不支援備註（不顯示備註欄）
let oeCustomSeq = 0;   // 單點其他每一組的編號（oe-custom-1、oe-custom-2…）
// 垃圾桶圖示（和買菜金一樣；暫存清單、單點其他、修改點單共用）
const OE_TRASH_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/></svg>';

// ---------- 暫存（cookie）
// 每張暫存的訂單：{ d: 日期, t: "HHmmss", k: 4 碼代碼, y: 類型, n?: 備註, i: [[itemId, qty, price?, name?]] }
// 一個 cookie 最多約 4KB，太長就切成好幾個（oe_draft0、oe_draft1…），oe_draftn 記有幾個
const OE_COOKIE = "oe_draft";
const OE_COOKIE_MAX_AGE = 2 * 60 * 60;   // 2 小時（每次暫存、刪除都重新算）
const OE_COOKIE_CHUNK = 3500;
const OE_COOKIE_MAX_CHUNKS = 15;

function oeCookiePath() {
  return location.pathname.replace(/[^/]*$/, "") || "/";
}

function readCookie(name) {
  const hit = document.cookie.split("; ").find(part => part.startsWith(name + "="));
  return hit ? hit.slice(name.length + 1) : null;
}

function writeCookie(name, value, maxAge) {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${value}; Max-Age=${maxAge}; Path=${oeCookiePath()}; SameSite=Lax${secure}`;
}

function loadOrderDrafts() {
  const count = Number(readCookie(OE_COOKIE + "n"));
  if (!Number.isInteger(count) || count <= 0 || count > OE_COOKIE_MAX_CHUNKS) return [];
  let text = "";
  for (let i = 0; i < count; i++) {
    const part = readCookie(OE_COOKIE + i);
    if (part === null) return [];          // 少了一段（過期或被清掉）就當作沒有
    text += part;
  }
  try {
    const drafts = JSON.parse(decodeURIComponent(text));
    return Array.isArray(drafts) ? drafts.filter(d => d && d.d && d.t && d.k && d.y && Array.isArray(d.i)) : [];
  } catch (error) {
    return [];
  }
}

// 存進 cookie；太多存不下回傳 false（什麼都不改）
function saveOrderDrafts(drafts) {
  const oldCount = Number(readCookie(OE_COOKIE + "n")) || 0;
  const text = drafts.length ? encodeURIComponent(JSON.stringify(drafts)) : "";
  const chunks = [];
  for (let i = 0; i < text.length; i += OE_COOKIE_CHUNK) chunks.push(text.slice(i, i + OE_COOKIE_CHUNK));
  if (chunks.length > OE_COOKIE_MAX_CHUNKS) return false;

  chunks.forEach((chunk, i) => writeCookie(OE_COOKIE + i, chunk, OE_COOKIE_MAX_AGE));
  for (let i = chunks.length; i < Math.max(oldCount, OE_COOKIE_MAX_CHUNKS); i++) {
    if (readCookie(OE_COOKIE + i) !== null) writeCookie(OE_COOKIE + i, "", 0);
  }
  if (chunks.length) writeCookie(OE_COOKIE + "n", String(chunks.length), OE_COOKIE_MAX_AGE);
  else writeCookie(OE_COOKIE + "n", "", 0);
  return true;
}

function draftItemName(itemId, customName) {
  if (customName) return customName;
  const item = oeMenu.find(m => m.itemId === itemId);
  return item ? item.name : "品項 " + itemId;
}

function draftTotal(draft) {
  return draft.i.reduce((sum, line) => sum + line[1] * (line[2] !== null && line[2] !== undefined ? line[2] : (menuPrice(line[0]) || 0)), 0);
}

function menuPrice(itemId) {
  const item = oeMenu.find(m => m.itemId === itemId);
  return item && item.price !== null && item.price !== undefined ? item.price : null;
}

function draftTypeLabel(code) {
  const type = oeTypes.find(t => t.code === code);
  return type ? type.label : code;
}

// 暫存清單（在合計下面）和「全部送出」按鈕上的張數
function renderOrderDrafts() {
  const drafts = loadOrderDrafts();
  const box = document.getElementById("oe-drafts");
  const saveBtn = document.getElementById("oe-save-all");
  if (saveBtn) {
    saveBtn.innerText = drafts.length ? `全部送出（${drafts.length} 張）` : "全部送出";
    saveBtn.disabled = drafts.length === 0;
  }
  if (!box) return;
  if (!drafts.length) {
    box.innerHTML = "";
    box.style.display = "none";
    return;
  }
  const total = drafts.reduce((sum, d) => sum + draftTotal(d), 0);
  box.style.display = "block";
  box.innerHTML = `
    <div class="or-drafts-head"><span>暫存中（還沒送出）${drafts.length} 張</span><span>$${total.toLocaleString()}</span></div>
    ${drafts.map((d, n) => `
      <div class="or-draft">
        <button type="button" class="or-draft-delete" data-click="removeOrderDraft" data-arg="${escapeHtml(d.k)}" aria-label="刪除第 ${n + 1} 張" title="刪除">${OE_TRASH_SVG}</button>
        <div class="or-draft-main">
          <div class="or-draft-title">第 ${n + 1} 張　${escapeHtml(d.d.slice(5).replace("-", "/"))} ${escapeHtml(d.t.slice(0, 2) + ":" + d.t.slice(2, 4))}　${escapeHtml(draftTypeLabel(d.y))}　<b>$${draftTotal(d).toLocaleString()}</b></div>
          <div class="or-draft-items">${d.i.map(line => escapeHtml(draftItemName(line[0], line[3]) + " ×" + line[1])).join("、")}</div>
          ${d.n ? `<div class="or-draft-note">備註：${escapeHtml(String(d.n))}</div>` : ""}
        </div>
      </div>`).join("")}
    <div class="or-drafts-note">⚠️ 暫存資料只能存放兩小時，請於時間內送出紀錄</div>`;
}

function removeOrderDraft(key) {
  const drafts = loadOrderDrafts();
  const index = drafts.findIndex(d => d.k === key);
  if (index < 0) return renderOrderDrafts();
  if (!confirm(`確定要刪除暫存的第 ${index + 1} 張訂單嗎？`)) return;
  drafts.splice(index, 1);
  saveOrderDrafts(drafts);
  renderOrderDrafts();
}

function flashOrderEntry(text) {
  const el = document.getElementById("oe-flash");
  if (!el) return;
  el.innerText = text;
  el.style.display = "block";
  clearTimeout(oeFlashTimer);
  oeFlashTimer = setTimeout(() => { el.style.display = "none"; }, 3000);
}

// ---------- 畫面

function showOrderEntry() {
  hideAllViews();
  document.getElementById("order-entry-view").style.display = "block";
  document.getElementById("page-subtitle").innerText = "點單紀錄";
  renderOrderDrafts();
  loadOrderEntry();
}

// 顯示「店長才有」的點單紀錄入口（見 role.js applyRole）
function setOrderEntryEnabled(enabled) {
  const button = document.getElementById("order-entry-button");
  if (button) button.style.display = enabled ? "flex" : "none";
  const view = document.getElementById("order-entry-view");
  if (!enabled && view && view.style.display !== "none") showHomeMenu();
}

// 表單和下方的輸入清除／暫存／全部送出一起顯示／隱藏（返回首頁一直都在）
function setOrderEntryFormVisible(visible) {
  document.getElementById("oe-form").style.display = visible ? "block" : "none";
  document.getElementById("oe-actions").style.display = visible ? "block" : "none";
}

// 讀 MENU、訂單類型（每次進來都重新讀，MENU 有改就會更新）
async function loadOrderEntry() {
  const dateInput = document.getElementById("oe-date");
  const status = document.getElementById("oe-status");
  const seq = ++oeLoadSeq;
  if (!oeMenu.length) {
    status.innerText = "讀取中...";
    status.style.display = "block";
    setOrderEntryFormVisible(false);
  }

  try {
    const result = await fetchOrderRecordsData(dateInput.value);
    if (seq !== oeLoadSeq) return;
    if (result.error) {
      status.innerText = result.error;
      status.style.display = "block";
      setOrderEntryFormVisible(false);
      return;
    }
    const data = result.data;
    if (!data.canEdit || !Array.isArray(data.menu) || !data.menu.length || !Array.isArray(data.types)) {
      status.innerText = !data.canEdit ? "只有店長可以使用點單紀錄"
        : (Array.isArray(data.types) ? "MENU 沒有品項" : "後台尚未更新，暫時無法使用。");
      status.style.display = "block";
      setOrderEntryFormVisible(false);
      return;
    }
    setDateInput(dateInput, data.date);
    renderOrderTypes(data.types);
    renderOrderEntry(data.menu);
    setOrderNoteMax(data.noteMaxLength);
    document.getElementById("oe-modify-btn").style.display = data.canModify ? "" : "none";
    renderOrderDrafts();
    status.style.display = "none";
    setOrderEntryFormVisible(true);
  } catch (error) {
    if (seq !== oeLoadSeq) return;
    if (!oeMenu.length) status.innerText = "讀取失敗：" + error.message;
  }
}

// 訂單類型按鈕（一次選一個）
function renderOrderTypes(types) {
  const same = types.length === oeTypes.length && types.every((t, i) => t.code === oeTypes[i].code && t.label === oeTypes[i].label);
  if (!same) {
    oeTypes = types.slice();
    document.getElementById("oe-types").innerHTML = oeTypes.map(t =>
      `<button type="button" class="or-type-btn" data-click="selectOrderType" data-arg="${escapeHtml(t.code)}">${escapeHtml(t.label)}</button>`
    ).join("");
  }
  if (!oeTypes.some(t => t.code === oeType)) oeType = defaultOrderType();
  selectOrderType(oeType);
}

// 預設的訂單類型：外帶（MENU 沒有 S2 就不選）
function defaultOrderType() {
  return oeTypes.some(t => t.code === OE_DEFAULT_TYPE) ? OE_DEFAULT_TYPE : "";
}

function selectOrderType(code) {
  oeType = code;
  document.querySelectorAll("#oe-types .or-type-btn").forEach(button => {
    const on = button.dataset.arg === code;
    button.classList.toggle("is-selected", on);
    button.setAttribute("aria-pressed", on ? "true" : "false");
  });
}

// 品項清單有變才重畫，已經輸入的數字、單價、名稱照品項保留
function renderOrderEntry(menu) {
  const same = menu.length === oeMenu.length &&
    menu.every((m, i) => m.itemId === oeMenu[i].itemId && m.name === oeMenu[i].name &&
      m.price === oeMenu[i].price && !!m.custom === !!oeMenu[i].custom);
  if (same) return;

  const kept = {};
  document.querySelectorAll("#oe-rows .or-qty, #oe-rows .or-price").forEach(input => {
    kept[input.id] = input.value;
  });
  oeMenu = menu.slice();
  const customs = oeMenu.filter(m => m.custom);

  document.getElementById("oe-rows").innerHTML = oeMenu.filter(m => !m.custom).map(m => {
    const id = escapeHtml(m.itemId);
    const name = escapeHtml(m.name);
    const isMarket = m.price === null || m.price === undefined;
    const priceTag = isMarket ? "時價" : "$" + Number(m.price).toLocaleString();
    const itemCell = `<button type="button" class="or-item-btn" data-click="incOrderQty" data-arg="${id}">
          <span class="or-item-name">${name}</span><span class="or-item-price">${priceTag}</span>
        </button>`;
    return `
      <div class="or-entry-row${isMarket ? " has-price" : ""}">
        ${itemCell}
        ${isMarket ? `<input class="or-price" id="or-price-${id}" data-item-id="${id}" type="text" inputmode="numeric" maxlength="5"
               autocomplete="off" placeholder="單價" aria-label="${name} 單價">` : ""}
        <input class="or-qty" id="or-qty-${id}" data-item-id="${id}" type="text" inputmode="numeric" maxlength="3"
               autocomplete="off" placeholder="0" aria-label="${name} 數量">
        <button type="button" class="or-minus-btn" data-click="decOrderQty" data-arg="${id}" aria-label="${name} 減 1">−</button>
      </div>`;
  }).join("");

  // 單點其他：每個 custom 品項一顆「＋」按鈕；MENU 拿掉的品項，已經新增的那幾組也拿掉
  document.getElementById("oe-custom-add").innerHTML = customs.map(m =>
    `<button type="button" class="pc-add-row or-custom-add" data-click="addOrderCustomRow" data-arg="${escapeHtml(m.itemId)}">＋${escapeHtml(m.name)}</button>`
  ).join("");
  document.querySelectorAll("#oe-customs .or-custom-row").forEach(row => {
    if (!customs.some(m => String(m.itemId) === row.dataset.itemId)) row.remove();
  });

  Object.keys(kept).forEach(elementId => {
    const input = document.getElementById(elementId);
    if (!input) return;
    if (input.classList.contains("or-qty")) setOrderQty(input, Number(kept[elementId]) || 0);
    else input.value = input.dataset.lastValid = kept[elementId];
  });
  updateOrderTotal();
}

// 「＋單點其他」：新增一組「品名｜單價｜數量」
function addOrderCustomRow(itemId) {
  const item = oeMenu.find(m => m.custom && String(m.itemId) === String(itemId));
  if (!item) return;
  const rowId = "oe-custom-" + (++oeCustomSeq);
  const row = document.createElement("div");
  row.className = "or-custom-row";
  row.id = rowId;
  row.dataset.itemId = String(item.itemId);
  row.innerHTML = `
    <button type="button" class="pc-row-delete or-custom-delete" data-click="removeOrderCustomRow" data-arg="${rowId}" aria-label="刪除這一組" title="刪除這一組">${OE_TRASH_SVG}</button>
    <input class="or-name-input or-custom-name" type="text" maxlength="30" autocomplete="off" placeholder="品名" aria-label="品名">
    <input class="or-price or-custom-price" type="number" inputmode="numeric" min="0" max="99999" step="1" autocomplete="off" placeholder="單價" aria-label="單價">
    <input class="or-qty or-custom-qty" type="number" inputmode="numeric" min="0" max="999" step="1" autocomplete="off" placeholder="1" aria-label="數量（空白是 1）">`;
  document.getElementById("oe-customs").appendChild(row);
  row.querySelector(".or-custom-name").focus();
}

function removeOrderCustomRow(rowId) {
  const row = document.getElementById(rowId);
  if (row) row.remove();
  updateOrderTotal();
}

// 單點其他的每一組：{ row, itemId, name, customName, qty, price }（沒填單價時 price 是 null）
// 數量欄的提示是 1：有填品名或單價、數量空白時當作 1 份
function readOrderCustomRows() {
  return Array.from(document.querySelectorAll("#oe-customs .or-custom-row")).map(row => {
    const itemId = Number(row.dataset.itemId);
    const item = oeMenu.find(m => m.itemId === itemId);
    const priceInput = row.querySelector(".or-custom-price");
    const customName = row.querySelector(".or-custom-name").value.trim();
    const qtyInput = row.querySelector(".or-custom-qty");
    const price = priceInput.value !== "" ? Number(priceInput.value) : null;
    const qty = qtyInput.value === "" && (customName || price !== null) ? 1 : readOrderInt(qtyInput);
    return {
      row: row, itemId: itemId, name: customName || (item ? item.name : ""), customName: customName,
      qty: qty, price: price
    };
  });
}

function orderQtyInput(itemId) {
  return document.getElementById("or-qty-" + itemId);
}

// 輸入框裡的整數（空白當 0）
function readOrderInt(input) {
  const value = Number(input.value);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function setOrderQty(input, qty) {
  qty = Math.max(0, Math.min(999, qty));
  input.value = qty === 0 ? "" : String(qty);
  input.dataset.lastValid = input.value;
  updateOrderTotal();
}

function incOrderQty(itemId) {
  const input = orderQtyInput(itemId);
  if (input) setOrderQty(input, readOrderInt(input) + 1);
}

function decOrderQty(itemId) {
  const input = orderQtyInput(itemId);
  if (input) setOrderQty(input, readOrderInt(input) - 1);
}

// 數量、單價欄只能輸入數字；其他字元退回上一個正確的值。
// 全形數字轉半形；輸入法還在選字時不動，等選完再檢查。
function cleanOrderInput(event) {
  const input = event.target;
  if (!input.classList || !(input.classList.contains("or-qty") || input.classList.contains("or-price"))) return;
  if (event.isComposing) return;
  const max = input.classList.contains("or-qty") ? 3 : 5;
  const value = input.value.replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  if (new RegExp("^[0-9]{0," + max + "}$").test(value)) {
    if (value !== input.value) input.value = value;
    input.dataset.lastValid = value;
  } else {
    input.value = input.dataset.lastValid || "";
  }
  updateOrderTotal();
}
document.addEventListener("input", cleanOrderInput);
document.addEventListener("compositionend", cleanOrderInput);

// 有輸入數量的品項：{ itemId, name, customName, qty, price }（時價沒填單價時 price 是 null）
function collectOrderEntries() {
  const customs = readOrderCustomRows()
    .filter(entry => entry.qty > 0)
    .map(entry => ({ itemId: entry.itemId, name: entry.name, customName: entry.customName, qty: entry.qty, price: entry.price }));
  return oeMenu
    .filter(m => !m.custom)
    .map(m => {
      const input = orderQtyInput(m.itemId);
      const qty = input ? readOrderInt(input) : 0;
      let price = m.price;
      if (price === null || price === undefined) {
        const priceInput = document.getElementById("or-price-" + m.itemId);
        price = priceInput && priceInput.value !== "" ? Number(priceInput.value) : null;
      }
      return { itemId: m.itemId, name: m.name, customName: "", qty: qty, price: price };
    })
    .filter(entry => entry.qty > 0)
    .concat(customs);
}

function updateOrderTotal() {
  const total = collectOrderEntries().reduce((sum, e) => sum + e.qty * (e.price || 0), 0);
  const el = document.getElementById("oe-total");
  if (el) el.innerText = "$" + total.toLocaleString();
}

// 「輸入清除」：清空這張還沒送出的輸入（暫存的訂單不動）
// 後台有回 noteMaxLength 才顯示備註欄（舊後台不認得備註，送了也會被丟掉）
function setOrderNoteMax(value) {
  const max = Number(value);
  oeNoteMax = Number.isInteger(max) && max > 0 ? max : 0;
  const input = document.getElementById("oe-note");
  if (!input) return;
  input.style.display = oeNoteMax ? "block" : "none";
  if (oeNoteMax) input.maxLength = oeNoteMax;
  else input.value = "";
}

function readOrderNote() {
  const input = document.getElementById("oe-note");
  return oeNoteMax && input ? input.value.trim().slice(0, oeNoteMax) : "";
}

function clearOrderEntries() {
  document.querySelectorAll("#oe-rows .or-qty, #oe-rows .or-price").forEach(input => {
    input.value = "";
    input.dataset.lastValid = "";
  });
  document.getElementById("oe-customs").innerHTML = "";
  const noteInput = document.getElementById("oe-note");
  if (noteInput) noteInput.value = "";
  selectOrderType(defaultOrderType());
  updateOrderTotal();
}

// 台北時間現在幾點（HHmmss）
function taipeiTimeString() {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  }).format(new Date()).replace(/:/g, "");
}

function randomDraftKey() {
  const bytes = new Uint8Array(2);
  crypto.getRandomValues(bytes);
  return [...bytes].map(b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

// 「暫存」：這張訂單先暫存在手機，按「全部送出」才寫進資料表
async function submitOrderRecords() {
  if (!oeMenu.length || isSubmitting) return;
  await closeKeyboard(); // 數字鍵盤會擋住提示

  const date = document.getElementById("oe-date").value;
  if (!date) {
    showCustomAlert("提示", "請選擇日期", false, true);
    return;
  }
  const type = oeTypes.find(t => t.code === oeType);
  if (!type) {
    showCustomAlert("提示", "請選擇訂單類型（外送、外帶、內用、自取）", false, true);
    return;
  }
  // 單點其他填了品名或單價、數量卻填 0：提醒一下，不要默默略過（數量空白當作 1）
  const noQty = readOrderCustomRows().find(entry => entry.qty === 0 && (entry.customName || entry.price !== null));
  if (noQty) {
    showCustomAlert("提示", `「${noQty.name}」的數量是 0，請輸入數量（不要的話按最前面的垃圾桶刪掉）`, false, true);
    return;
  }
  const entries = collectOrderEntries();
  if (entries.length === 0) {
    showCustomAlert("提示", "請先輸入數量（點品項名稱可以 +1）", false, true);
    return;
  }
  const noPrice = entries.find(entry => entry.price === null);
  if (noPrice) {
    showCustomAlert("提示", `「${noPrice.name}」是時價，請輸入單價`, false, true);
    return;
  }

  const drafts = loadOrderDrafts();
  let key = randomDraftKey();
  while (drafts.some(d => d.k === key)) key = randomDraftKey();
  const draft = {
    d: date, t: taipeiTimeString(), k: key, y: type.code,
    i: entries.map(entry => {
      const line = [entry.itemId, entry.qty];
      const isMarket = menuPrice(entry.itemId) === null;
      if (isMarket || entry.customName) line.push(isMarket ? entry.price : null);
      if (entry.customName) line.push(entry.customName);
      return line;
    })
  };
  const note = readOrderNote();
  if (note) draft.n = note;
  drafts.push(draft);
  if (!saveOrderDrafts(drafts)) {
    showCustomAlert("暫存已滿", "暫存的訂單太多了，請先按「全部送出」再繼續輸入。", false, true);
    return;
  }

  clearOrderEntries();
  renderOrderDrafts();
  flashOrderEntry(`已暫存第 ${drafts.length} 張（${type.label} $${draftTotal(draft).toLocaleString()}），記得按「全部送出」`);
}

// 「全部送出」：暫存的訂單一次寫進資料表
async function saveAllOrderRecords() {
  if (isSubmitting) return;
  await closeKeyboard();
  const drafts = loadOrderDrafts();
  if (!drafts.length) {
    showCustomAlert("提示", "沒有暫存的訂單（請先按「暫存」）", false, true);
    return;
  }
  const total = drafts.reduce((sum, d) => sum + draftTotal(d), 0);
  if (!confirm(`確定要送出 ${drafts.length} 張訂單（合計 $${total.toLocaleString()}）嗎？`)) return;

  const result = await submitToAppsScript({
    action: "orderRecordAdd",
    userId: userId,
    orders: drafts.map(d => ({
      date: d.d, time: d.t, key: d.k, type: d.y, note: d.n ? String(d.n) : "",
      items: d.i.map(line => Object.assign(
        { itemId: line[0], qty: line[1] },
        line[2] !== null && line[2] !== undefined ? { price: line[2] } : {},
        line[3] ? { name: line[3] } : {}
      ))
    }))
  }, "送出失敗");
  if (!result) return; // 失敗原因已經顯示，暫存的訂單保留
  if (!Array.isArray(result.saved)) {
    showCustomAlert("送出失敗", "後台尚未更新，暫存的訂單還在，請稍後再試。", false, true);
    return;
  }

  // 送出成功的（含之前已經送出過的）從暫存拿掉；送出時有人又暫存了新的，留著
  const sentKeys = drafts.map(d => d.k);
  saveOrderDrafts(loadOrderDrafts().filter(d => sentKeys.indexOf(d.k) < 0));
  renderOrderDrafts();
  const names = result.saved.map(s => `${s.orderName}（${s.typeLabel} $${Number(s.totalAmount).toLocaleString()}）`).join("\n");
  showCustomAlert("送出成功", [result.status, names].filter(Boolean).join("\n\n"), true, false);
}
