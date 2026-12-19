// 點單統計：所有人都看得到。上方用日曆選日期（只到今天），下面列出那一天每個品項的
// 數量和金額（「點單詳細紀錄」依 item_name 加總），接著總便當數（item_id 6～23、36）、總羹數（item_id 1～4）的
// 數量和金額，最後一列是該日總金額。外送／外帶／內用／自取各幾單（「點單紀錄」的 type）放在日期下面、表格上面。
// 店長輸入數量在另一個功能「點單紀錄」（order-entry.js）。計算都在後台（orders.gs），這裡只負責畫面。

let osRequestSeq = 0;  // 快速切換日期時，只顯示最後一次查詢的結果

function showOrderStats() {
  hideAllViews();
  document.getElementById("order-stats-view").style.display = "block";
  document.getElementById("page-subtitle").innerText = "點單統計";
  fetchOrderStats();
}

async function fetchOrderStats() {
  const date = document.getElementById("os-date").value;
  const seq = ++osRequestSeq;
  const list = document.getElementById("os-list");
  list.innerText = "查詢中...";
  showOrderStatsTypes(null);

  try {
    const result = await fetchOrderRecordsData(date);
    if (seq !== osRequestSeq) return;
    if (result.error) {
      list.innerText = result.error;
      return;
    }
    setDateInput(document.getElementById("os-date"), result.data.date);
    renderOrderStats(result.data);
  } catch (error) {
    if (seq !== osRequestSeq) return;
    list.innerText = "查詢失敗：" + error.message;
  }
}

// 日期下面的訂單類型統計；沒有資料（或查詢中）時藏起來
function showOrderStatsTypes(orderTypes) {
  const box = document.getElementById("os-types");
  if (!box) return;
  if (!orderTypes || !orderTypes.length) {
    box.innerHTML = "";
    box.style.display = "none";
    return;
  }
  box.innerHTML = orderTypes.map(type =>
    `<div class="or-sum-line"><span class="or-name">${escapeHtml(type.label)}</span><span class="or-total">${Number(type.count).toLocaleString()} 單</span></div>`
  ).join("");
  box.style.display = "block";
}

function renderOrderStats(data) {
  const list = document.getElementById("os-list");
  showOrderStatsTypes(data.hasData ? data.orderTypes : null);
  if (!data.hasData) {
    list.innerHTML = '<div class="records-empty">這一天沒有點單紀錄</div>';
    return;
  }
  const num = value => Number(value).toLocaleString();
  const row = (name, count, amount, extraClass = "") =>
    `<div class="or-item ${extraClass}"><span class="or-name">${escapeHtml(name)}</span>` +
    `<span class="or-total">${count}</span><span class="or-amount">${amount}</span></div>`;

  list.innerHTML =
    data.items.map(item => row(item.name, num(item.count), "$" + num(item.amount))).join("") +
    data.summaries.map(s => row(s.name, num(s.count), "$" + num(s.amount), "is-summary")).join("") +
    row("該日總金額", "", "$" + num(data.totalAmount), "is-customers");
}

// ---------- 點單統計、點單紀錄共用

// 查某一天的點單資料（沒帶日期就是今天）。回傳 { data } 或 { error: 要顯示的說明 }
async function fetchOrderRecordsData(date) {
  const url = gasUrl + "?action=orderRecords&userId=" + encodeURIComponent(userId) +
    (date ? "&date=" + encodeURIComponent(date) : "");
  const response = await gasFetch(url);
  const result = await response.json();
  if (!result.success) {
    return {
      error: result.status === "未知的查詢"
        ? "後台尚未更新，暫時無法使用。"
        : "查詢失敗：" + (result.status || "後台沒有說明原因")
    };
  }
  if (!isOrderRecordsData(result)) return { error: "後台尚未更新，暫時無法使用。" };
  return { data: result };
}

function isOrderRecordsData(result) {
  return !!(result && result.date && Array.isArray(result.dates) && Array.isArray(result.items) &&
    typeof result.totalAmount === "number" && Array.isArray(result.orderTypes) && Array.isArray(result.summaries));
}
