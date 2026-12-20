// 點單統計：所有人都看得到。上方用日曆選日期（只到今天），下面五個篩選按鈕（全部／外帶／外送／內用／自取），
// 按鈕下面一行大字顯示該類型幾筆（全部時四種類型排一行（分隔線隔開），總筆數在左下角），接著列出那一天（該類型）每個品項的
// 數量和金額（「點單詳細紀錄」依 item_name 加總）、總便當數（item_id 6～23、36）、總羹數（item_id 1～4）的
// 數量和金額，最後一列是總金額。點「數量」「金額」標題可以排序：由高到低 → 由低到高 → 原本順序（item_id）。
// 店長輸入數量在另一個功能「點單紀錄」（order-entry.js）。計算都在後台（orders.gs），這裡只負責畫面。

let osRequestSeq = 0;  // 快速切換日期時，只顯示最後一次查詢的結果
let osData = null;     // 最後一次查到的資料：切換篩選、排序不用再問後台
let osFilter = "ALL";  // ALL 或 S1～S4
let osSort = { key: null, dir: "desc" };  // key: null（原本順序）/ "count" / "amount"

// 篩選按鈕的順序（照店裡習慣：外帶在外送前面）
const OS_FILTERS = [
  { code: "ALL", label: "全部" },
  { code: "S2", label: "外帶" },
  { code: "S1", label: "外送" },
  { code: "S3", label: "內用" },
  { code: "S4", label: "自取" }
];

function showOrderStats() {
  hideAllViews();
  document.getElementById("order-stats-view").style.display = "block";
  document.getElementById("page-subtitle").innerText = "點單統計";
  renderOrderStatsControls();
  fetchOrderStats();
}

async function fetchOrderStats() {
  const date = document.getElementById("os-date").value;
  const seq = ++osRequestSeq;
  osData = null;
  showOrderStatsCounts(null);
  document.getElementById("os-list").innerText = "查詢中...";

  try {
    const result = await fetchOrderRecordsData(date);
    if (seq !== osRequestSeq) return;
    if (result.error) {
      document.getElementById("os-list").innerText = result.error;
      return;
    }
    setDateInput(document.getElementById("os-date"), result.data.date);
    osData = result.data;
    renderOrderStats();
  } catch (error) {
    if (seq !== osRequestSeq) return;
    document.getElementById("os-list").innerText = "查詢失敗：" + error.message;
  }
}

function selectOrderStatsType(code) {
  if (!OS_FILTERS.some(f => f.code === code)) return;
  osFilter = code;
  renderOrderStatsControls();
  if (osData) renderOrderStats();
}

// 同一欄再點一次換方向；由低到高之後再點回到原本順序
function sortOrderStats(key) {
  if (key !== "count" && key !== "amount") return;
  if (osSort.key !== key) osSort = { key: key, dir: "desc" };
  else if (osSort.dir === "desc") osSort = { key: key, dir: "asc" };
  else osSort = { key: null, dir: "desc" };
  renderOrderStatsControls();
  if (osData) renderOrderStats();
}

// 篩選按鈕的選取狀態、標題上的排序箭頭
function renderOrderStatsControls() {
  document.querySelectorAll("#os-filters .os-filter-btn").forEach(btn => {
    const selected = btn.dataset.arg === osFilter;
    btn.classList.toggle("is-selected", selected);
    btn.setAttribute("aria-pressed", selected ? "true" : "false");
  });
  document.querySelectorAll("#order-stats-view .os-sort").forEach(btn => {
    const active = btn.dataset.arg === osSort.key;
    btn.classList.toggle("is-active", active);
    btn.querySelector(".os-sort-icon").innerText = active ? (osSort.dir === "desc" ? "▼" : "▲") : "⇅";
    btn.setAttribute("aria-label", btn.dataset.name + (active ? (osSort.dir === "desc" ? "，由高到低" : "，由低到高") : "，點一下排序"));
  });
}

// 按鈕和列表之間的筆數：選一種類型時大字一行；全部時四種類型排一行（分隔線隔開），總筆數在左下角。null 時藏起來
function showOrderStatsCounts(data) {
  const box = document.getElementById("os-counts");
  if (!box) return;
  if (!data) {
    box.innerHTML = "";
    box.style.display = "none";
    return;
  }
  const line = (label, count, extraClass = "") =>
    `<div class="os-count-line ${extraClass}">${escapeHtml(label)} ${Number(count).toLocaleString()} 筆</div>`;
  const typeOf = code => data.orderTypes.find(t => t.code === code);
  if (osFilter === "ALL") {
    const types = OS_FILTERS.filter(f => f.code !== "ALL").map(f => typeOf(f.code)).filter(Boolean);
    const total = types.reduce((sum, t) => sum + Number(t.count || 0), 0);
    // 四種類型排同一行、中間用分隔線隔開，總筆數放左下角（都不加大）
    box.innerHTML = '<div class="os-count-types">' +
      types.map(t => `<span>${escapeHtml(t.label)} ${Number(t.count).toLocaleString()} 筆</span>`).join("") +
      "</div>" + `<div class="os-count-all">總筆數 ${total.toLocaleString()} 筆</div>`;
  } else {
    const type = typeOf(osFilter);
    box.innerHTML = line(type ? type.label : "", type ? type.count : 0);
  }
  box.style.display = "block";
}

function renderOrderStats() {
  const data = osData;
  const list = document.getElementById("os-list");
  showOrderStatsCounts(data);

  // 「全部」用整天的資料；類型用後台給那個類型的資料（舊後台沒有）
  let view = data;
  let totalLabel = "該日總金額";
  if (osFilter !== "ALL") {
    view = data.orderTypes.find(t => t.code === osFilter);
    if (!view || !Array.isArray(view.items) || !Array.isArray(view.summaries) || typeof view.totalAmount !== "number") {
      list.innerHTML = '<div class="records-empty">後台尚未更新，暫時無法依類型篩選。</div>';
      return;
    }
    totalLabel = view.label + "總金額";
  }
  if (!data.hasData || !view.items.length) {
    list.innerHTML = `<div class="records-empty">${osFilter === "ALL" ? "這一天沒有點單紀錄" : "這一天沒有" + escapeHtml(view.label) + "的點單"}</div>`;
    return;
  }

  const items = view.items.slice();
  if (osSort.key) {
    const key = osSort.key;
    const sign = osSort.dir === "desc" ? -1 : 1;
    items.sort((a, b) => sign * (Number(a[key]) - Number(b[key])));  // 一樣大時維持原本順序
  }
  const num = value => Number(value).toLocaleString();
  const row = (name, count, amount, extraClass = "") =>
    `<div class="or-item ${extraClass}"><span class="or-name">${escapeHtml(name)}</span>` +
    `<span class="or-total">${count}</span><span class="or-amount">${amount}</span></div>`;

  list.innerHTML =
    items.map(item => row(item.name, num(item.count), "$" + num(item.amount))).join("") +
    view.summaries.map(s => row(s.name, num(s.count), "$" + num(s.amount), "is-summary")).join("") +
    row(totalLabel, "", "$" + num(view.totalAmount), "is-customers");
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
