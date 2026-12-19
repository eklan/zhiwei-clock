// 共用：全域狀態、送出資料、畫面切換、提示視窗、載入訊息

let userName = "";
let userId = "";
let idToken = "";
let reloadOnModalClose = false;
let afterModalClose = null; // 提示視窗按「確定」後要做的事（只執行一次）

// 登入憑證（LINE ID token）：每個送到後台的請求都會附上，後台用它向 LINE 驗證身分。
// 憑證過期時要求重新載入頁面，LIFF 會重新取得新的憑證。
function isIdTokenFresh() {
  if (isLocalDev || !idToken) return true; // 沒有憑證時交給後台判斷
  const decoded = liff.getDecodedIDToken();
  return !!(decoded && decoded.exp * 1000 > Date.now() + 60 * 1000);
}

function requireFreshLogin() {
  if (isIdTokenFresh()) return true;
  reloadOnModalClose = true;
  showCustomAlert("登入已逾時", "為了安全，請按確定重新載入頁面後再操作一次。", false, true);
  return false;
}

// 讀取後台資料（GET），自動附上登入憑證
function gasFetch(url) {
  if (!requireFreshLogin()) return Promise.reject(new Error("登入已逾時"));
  const separator = url.includes("?") ? "&" : "?";
  return fetch(url + separator + "idToken=" + encodeURIComponent(idToken));
}

// 把文字裡的 HTML 特殊符號轉成一般文字。
// 後台回傳的資料（員工填的原因、備註、LINE 名稱等）要放進 innerHTML 前一律先經過這裡，
// 否則有人在欄位裡填 <img onerror=...> 這類內容，就會在別人（例如店長）的畫面上執行。
// 日曆選日期（<input type="date">，和加班申請一樣）：最多選到今天（台北時間），
// selected 是後台回傳查的是哪一天（yyyy-MM-dd），沒有就用今天
function setDateInput(input, selected) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date());
  input.max = today;
  input.value = selected || today;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

let isSubmitting = false;

// 送出中：蓋一層半透明遮罩，避免等待後台回應時重複點擊
function setSubmitting(active) {
  isSubmitting = active;
  let overlay = document.getElementById("submitting-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "submitting-overlay";
    overlay.textContent = "⏳ 送出中，請稍候...";
    overlay.style.cssText = "position:fixed; inset:0; z-index:9998; display:none; align-items:center; justify-content:center; background:rgba(255,255,255,0.6); font-size:16px; font-weight:bold; color:#333;";
    document.body.appendChild(overlay);
  }
  overlay.style.display = active ? "flex" : "none";
}

// 送一筆資料到後台（POST），不顯示提示視窗，由呼叫的地方決定怎麼告訴使用者。
// 回傳 { result } 代表後台接受；{ error } 是失敗原因；
// uncertain: true 代表連線或回應有問題，資料可能已經存到了。
async function postToAppsScript(data) {
  data.idToken = idToken;
  let result;
  try {
    // 不自訂 Content-Type（預設 text/plain），瀏覽器就不會先送預檢請求，GAS 才收得到；
    // 後台從 e.postData.contents 讀取 JSON。
    const response = await fetch(gasUrl, { method: "POST", body: JSON.stringify(data) });
    try {
      result = await response.json();
    } catch (parseError) {
      return { error: "伺服器回應異常，資料可能沒有存到。\n請先確認紀錄，沒有的話再送一次。", uncertain: true };
    }
  } catch (networkError) {
    return { error: "無法連線到伺服器，請檢查網路。\n資料可能沒有存到，請先確認紀錄，沒有的話再送一次。", uncertain: true };
  }

  if (!result || result.success === false) {
    // failed：後台的完整回應，失敗時也可能附帶資料（例如買菜金報告的最新內容）
    return { error: (result && (result.status || result.error)) || "後台沒有說明原因", failed: result || null };
  }
  return { result };
}

// 送出資料到後台（POST），自動附上登入憑證，並等後台回應。
// 成功時回傳後台的結果；被拒絕、連線失敗或登入逾時時，顯示原因並回傳 null。
async function submitToAppsScript(data, failTitle = "送出失敗") {
  if (isSubmitting) return null;
  if (!requireFreshLogin()) return null;

  setSubmitting(true);
  let outcome;
  try {
    outcome = await postToAppsScript(data);
  } finally {
    setSubmitting(false);
  }

  if (outcome.error) {
    showCustomAlert(failTitle, outcome.error, false, true);
    return null;
  }
  return outcome.result;
}

function resetUI() {
  document.getElementById("loading").style.display = "none";
  document.getElementById("main-content").style.display = "block";
}

function hideAllViews() {
  document.getElementById("home-menu").style.display = "none";
  document.getElementById("staff-menu").style.display = "none";
  document.getElementById("clock-menu").style.display = "none";
  document.getElementById("missed-clock-form").style.display = "none";
  document.getElementById("attendance-view").style.display = "none";
  document.getElementById("leave-form").style.display = "none";
  document.getElementById("overtime-form").style.display = "none";
  document.getElementById("annual-leave-view").style.display = "none";
  document.getElementById("leave-review-view").style.display = "none";
  document.getElementById("salary-view").style.display = "none";
  document.getElementById("petty-cash-form").style.display = "none";
  document.getElementById("sales-form").style.display = "none";
  document.getElementById("clean-form").style.display = "none";
  document.getElementById("rules-view").style.display = "none";
  document.getElementById("records-view").style.display = "none";
  document.getElementById("petty-report-view").style.display = "none";
  document.getElementById("order-stats-view").style.display = "none";
  document.getElementById("order-entry-view").style.display = "none";
  document.getElementById("order-modify-view").style.display = "none";
}

function showHomeMenu() {
  hideAllViews();
  document.getElementById("home-menu").style.display = "grid";
  document.getElementById("page-subtitle").innerText = "請選擇服務項目";
}

function showStaffMenu() {
  hideAllViews();
  document.getElementById("staff-menu").style.display = "block";
  document.getElementById("page-subtitle").innerText = "員工專區";
}

// 提示視窗：按「確定」後留在原本的功能頁（送出成功或失敗都不跳回主選單）
function showCustomAlert(title, msg, isSuccess, isError = false) {
  document.getElementById("modal-title").innerText = title;
  document.getElementById("modal-msg").innerText = msg;
  document.getElementById("result-modal").style.display = "flex";
}

// 確認視窗：標題可以自己寫（瀏覽器內建的 confirm() 標題只會顯示網址）。
// await showCustomConfirm("確認刪除", "確定要…？") → 按「確定」是 true，按「取消」是 false
// options.html：msg 是 HTML（裡面的資料呼叫的人要先用 escapeHtml 處理）；options.danger：「確定」用紅色按鈕
let confirmResolver = null;

function showCustomConfirm(title, msg, okLabel = "確定", options = {}) {
  if (confirmResolver) confirmResolver(false); // 前一個還沒回答的當作取消
  document.getElementById("confirm-title").innerText = title;
  const msgEl = document.getElementById("confirm-msg");
  if (options.html) msgEl.innerHTML = msg;
  else msgEl.innerText = msg;
  const ok = document.getElementById("confirm-ok");
  ok.innerText = okLabel;
  ok.classList.toggle("btn-blue", !options.danger);
  ok.classList.toggle("btn-danger", !!options.danger);
  document.getElementById("confirm-modal").style.display = "flex";
  return new Promise(resolve => { confirmResolver = resolve; });
}

function answerConfirm(answer) {
  document.getElementById("confirm-modal").style.display = "none";
  const resolve = confirmResolver;
  confirmResolver = null;
  if (resolve) resolve(answer === "yes");
}

function closeModal() {
  document.getElementById("result-modal").style.display = "none";
  if (reloadOnModalClose) {
    location.reload();
    return;
  }
  if (afterModalClose) {
    const action = afterModalClose;
    afterModalClose = null;
    action();
  }
}

function setLoading(message) {
  document.getElementById("loading").innerText = message;
}
