// 點單紀錄（只有店長看得到，見 role.js）：一次送出就是一張訂單。
// 上方選日期（有資料的日期和今天）和訂單類型（外送／外帶／內用／自取，MENU 的 S1～S4），
// MENU 每個品項一行「品項按鈕（+1）｜數量｜−（-1）」，時價品項（MENU 沒寫單價）多一格單價。
// 按「送出紀錄」在「點單紀錄」新增一張訂單、「點單詳細紀錄」新增每個品項。查看統計在「點單統計」（order-stats.js）。
// 權限、檢查、單價都在後台（orders.gs），這裡只負責畫面和顯示合計。

let oeLoadSeq = 0;
let oeMenu = [];       // 輸入區的品項（後台 MENU：itemId、name、price；時價的 price 是 null）
let oeTypes = [];      // 訂單類型 [{ code, label }]
let oeType = "";       // 選了哪個訂單類型

function showOrderEntry() {
  hideAllViews();
  document.getElementById("order-entry-view").style.display = "block";
  document.getElementById("page-subtitle").innerText = "點單紀錄";
  loadOrderEntry();
}

// 顯示「店長才有」的點單紀錄入口（見 role.js applyRole）
function setOrderEntryEnabled(enabled) {
  const button = document.getElementById("order-entry-button");
  if (button) button.style.display = enabled ? "flex" : "none";
  const view = document.getElementById("order-entry-view");
  if (!enabled && view && view.style.display !== "none") showHomeMenu();
}

// 讀 MENU、訂單類型和日期清單（每次進來都重新讀，MENU 有改就會更新）
async function loadOrderEntry() {
  const select = document.getElementById("oe-date-select");
  const status = document.getElementById("oe-status");
  const form = document.getElementById("oe-form");
  const seq = ++oeLoadSeq;
  if (!oeMenu.length) {
    status.innerText = "讀取中...";
    status.style.display = "block";
    form.style.display = "none";
  }

  try {
    const result = await fetchOrderRecordsData(select.value);
    if (seq !== oeLoadSeq) return;
    if (result.error) {
      status.innerText = result.error;
      status.style.display = "block";
      form.style.display = "none";
      return;
    }
    const data = result.data;
    if (!data.canEdit || !Array.isArray(data.menu) || !data.menu.length || !Array.isArray(data.types)) {
      status.innerText = !data.canEdit ? "只有店長可以使用點單紀錄"
        : (Array.isArray(data.types) ? "MENU 沒有品項" : "後台尚未更新，暫時無法使用。");
      status.style.display = "block";
      form.style.display = "none";
      return;
    }
    fillOrderDateSelect(select, data.dates, data.date);
    renderOrderTypes(data.types);
    renderOrderEntry(data.menu);
    status.style.display = "none";
    form.style.display = "block";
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
  if (!oeTypes.some(t => t.code === oeType)) oeType = "";
  selectOrderType(oeType);
}

function selectOrderType(code) {
  oeType = code;
  document.querySelectorAll("#oe-types .or-type-btn").forEach(button => {
    const on = button.dataset.arg === code;
    button.classList.toggle("is-selected", on);
    button.setAttribute("aria-pressed", on ? "true" : "false");
  });
}

// 品項清單有變才重畫，已經輸入的數字照品項保留
function renderOrderEntry(menu) {
  const same = menu.length === oeMenu.length &&
    menu.every((m, i) => m.itemId === oeMenu[i].itemId && m.name === oeMenu[i].name && m.price === oeMenu[i].price);
  if (same) return;

  const kept = {};
  document.querySelectorAll("#oe-rows .or-qty").forEach(input => { kept[input.dataset.itemId] = input.value; });
  const keptPrice = {};
  document.querySelectorAll("#oe-rows .or-price").forEach(input => { keptPrice[input.dataset.itemId] = input.value; });
  oeMenu = menu.slice();

  document.getElementById("oe-rows").innerHTML = oeMenu.map(m => {
    const id = escapeHtml(m.itemId);
    const name = escapeHtml(m.name);
    const isMarket = m.price === null || m.price === undefined;
    const priceTag = isMarket ? "時價" : "$" + Number(m.price).toLocaleString();
    return `
      <div class="or-entry-row${isMarket ? " has-price" : ""}">
        <button type="button" class="or-item-btn" data-click="incOrderQty" data-arg="${id}">
          <span class="or-item-name">${name}</span><span class="or-item-price">${priceTag}</span>
        </button>
        ${isMarket ? `<input class="or-price" id="or-price-${id}" data-item-id="${id}" type="text" inputmode="numeric" maxlength="5"
               autocomplete="off" placeholder="單價" aria-label="${name} 單價">` : ""}
        <input class="or-qty" id="or-qty-${id}" data-item-id="${id}" type="text" inputmode="numeric" maxlength="3"
               autocomplete="off" placeholder="0" aria-label="${name} 數量">
        <button type="button" class="or-minus-btn" data-click="decOrderQty" data-arg="${id}" aria-label="${name} 減 1">−</button>
      </div>`;
  }).join("");

  Object.keys(kept).forEach(id => {
    const input = orderQtyInput(id);
    if (input) setOrderQty(input, Number(kept[id]) || 0);
  });
  Object.keys(keptPrice).forEach(id => {
    const input = document.getElementById("or-price-" + id);
    if (input) input.value = input.dataset.lastValid = keptPrice[id];
  });
  updateOrderTotal();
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

// 有輸入數量的品項：{ itemId, name, qty, price }（時價沒填單價時 price 是 null）
function collectOrderEntries() {
  return oeMenu
    .map(m => {
      const input = orderQtyInput(m.itemId);
      const qty = input ? readOrderInt(input) : 0;
      let price = m.price;
      if (price === null || price === undefined) {
        const priceInput = document.getElementById("or-price-" + m.itemId);
        price = priceInput && priceInput.value !== "" ? Number(priceInput.value) : null;
      }
      return { itemId: m.itemId, name: m.name, qty: qty, price: price };
    })
    .filter(entry => entry.qty > 0);
}

function updateOrderTotal() {
  const total = collectOrderEntries().reduce((sum, e) => sum + e.qty * (e.price || 0), 0);
  const el = document.getElementById("oe-total");
  if (el) el.innerText = "$" + total.toLocaleString();
}

function clearOrderEntries() {
  document.querySelectorAll("#oe-rows .or-qty, #oe-rows .or-price").forEach(input => {
    input.value = "";
    input.dataset.lastValid = "";
  });
  selectOrderType("");
  updateOrderTotal();
}

function orderEntryLine(entry) {
  return `${entry.name} ×${entry.qty}　$${(entry.qty * entry.price).toLocaleString()}`;
}

async function submitOrderRecords() {
  if (!oeMenu.length || isSubmitting) return;
  await closeKeyboard(); // 數字鍵盤會擋住提示和確認視窗

  const select = document.getElementById("oe-date-select");
  const date = select.value;
  if (!date) {
    showCustomAlert("提示", "請選擇日期", false, true);
    return;
  }
  const type = oeTypes.find(t => t.code === oeType);
  if (!type) {
    showCustomAlert("提示", "請選擇訂單類型（外送、外帶、內用、自取）", false, true);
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

  const total = entries.reduce((sum, e) => sum + e.qty * e.price, 0);
  const lines = entries.map(orderEntryLine).join("\n");
  const summary = `${prDayLabel(date)}　${type.label}\n\n${lines}\n\n合計 $${total.toLocaleString()}`;
  if (!confirm(`確定要送出這張訂單嗎？\n\n${summary}`)) return;

  const result = await submitToAppsScript({
    action: "orderRecordAdd",
    userId: userId,
    date: date,
    type: type.code,
    items: entries.map(entry => Object.assign(
      { itemId: entry.itemId, qty: entry.qty },
      oeMenu.find(m => m.itemId === entry.itemId).price === null ? { price: entry.price } : {}
    ))
  });
  if (!result) return; // 失敗原因已經顯示，輸入的數字保留

  clearOrderEntries();
  if (Array.isArray(result.dates)) fillOrderDateSelect(select, result.dates, date);
  showCustomAlert("送出成功", `${result.orderName || ""} ${summary}`.trim(), true, false);
}
