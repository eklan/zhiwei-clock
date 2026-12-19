// 職權：決定要不要顯示主管功能（主管審核按鈕、買菜金的「店主入金」、薪資與打卡紀錄的「選擇員工」、買菜金報告、點單紀錄）
//
// 開啟頁面時先套用這支手機上次記住的職權，主管功能馬上就出現，不用等後台；
// 同時向後台確認最新職權（店長、管理員順便帶回員工清單），有變動就更新畫面並記下來。
// 這只影響畫面顯示：真正的權限都由後台檢查，就算有人改了手機裡記住的資料，也拿不到別人的資料。

const NO_ROLE = { canReview: false, canViewAllSalary: false, canViewAllClockRecords: false, canManagePettyCash: false, canEditOrderRecords: false, staff: [] };

function roleCacheKey() {
  return "zhiwei-role:" + (isDevEnv ? "dev:" : "") + userId;
}

function loadCachedRole() {
  try {
    const raw = localStorage.getItem(roleCacheKey());
    return raw ? normalizeRole(JSON.parse(raw)) : null;
  } catch (error) {
    return null;
  }
}

function saveCachedRole(role) {
  try {
    if (role.canReview || role.canViewAllSalary || role.canViewAllClockRecords || role.canManagePettyCash || role.canEditOrderRecords) {
      localStorage.setItem(roleCacheKey(), JSON.stringify(role));
    } else {
      localStorage.removeItem(roleCacheKey());
    }
  } catch (error) {
    // 無痕模式等情況存不進去，下次開啟就等後台回應，不影響功能
  }
}

function normalizeRole(data) {
  // 員工清單：新後台放在 staff；舊後台（和舊的手機暫存）只有店長的 salaryStaff
  const staff = data && (Array.isArray(data.staff) ? data.staff : Array.isArray(data.salaryStaff) ? data.salaryStaff : []);
  return {
    canReview: !!(data && data.canReview),
    canViewAllSalary: !!(data && data.canViewAllSalary),
    // 舊後台沒有這個欄位：不顯示打卡紀錄的員工選單（舊後台也查不了別人的打卡紀錄）
    canViewAllClockRecords: !!(data && data.canViewAllClockRecords),
    // 舊後台沒有這個欄位：不顯示買菜金報告（舊後台也沒有報告功能）
    canManagePettyCash: !!(data && data.canManagePettyCash),
    // 舊後台沒有這個欄位：不顯示點單紀錄（舊後台也不能送出）
    canEditOrderRecords: !!(data && data.canEditOrderRecords),
    staff: staff || []
  };
}

function applyRole(role) {
  const reviewButton = document.getElementById("review-leave-button");
  if (reviewButton) reviewButton.style.display = role.canReview ? "flex" : "none";
  // 有主管審核時兩個並排；沒有時打卡紀錄自己佔滿一排
  const recordsButton = document.getElementById("records-menu-button");
  if (recordsButton) recordsButton.style.gridColumn = role.canReview ? "" : "span 2";

  // 「店主入金」和主管審核同樣開放給店長、管理員
  setOwnerDepositEnabled(role.canReview);
  setSalaryStaffList(role.canViewAllSalary ? role.staff : null);          // 只有店長
  setRecordsStaffList(role.canViewAllClockRecords ? role.staff : null);   // 店長、管理員
  setPettyReportEnabled(role.canManagePettyCash);                         // 只有店長
  setOrderEntryEnabled(role.canEditOrderRecords);                         // 只有店長
  layoutHomeExtraCards();
}

// 首頁最後幾個卡片（點單統計、點單紀錄、買菜金報告）兩個一排；最後一排只剩一個時佔滿一排
function layoutHomeExtraCards() {
  const cards = ["order-stats-button", "order-entry-button", "petty-report-button"]
    .map(id => document.getElementById(id))
    .filter(card => card && card.style.display !== "none");
  cards.forEach((card, i) => {
    card.style.gridColumn = (i === cards.length - 1 && cards.length % 2 === 1) ? "span 2" : "";
  });
}

// 店長用的「選擇員工」下拉選單：本人排第一，接著 extraOptions（例如「全部員工」），再來是其他員工。
// 重新產生時保留原本選的項目（還在清單裡的話），否則回到本人。
function fillStaffSelect(select, staffList, extraOptions = []) {
  const previous = select.value || userId;
  select.innerHTML = "";

  const addOption = (value, text) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    select.appendChild(option);
  };

  addOption(userId, `${userName}（本人）`);
  extraOptions.forEach(extra => addOption(extra.value, extra.text));
  staffList.forEach(function(staff) {
    if (!staff || !staff.userId || staff.userId === userId) return;
    addOption(staff.userId, staff.name + (staff.enabled ? "" : "（未啟用）"));
  });

  select.value = previous;
  if (select.value !== previous) select.value = userId;
}

async function initRole() {
  const cached = loadCachedRole();
  if (cached) applyRole(cached);

  try {
    const role = await fetchMyRole();
    applyRole(role);
    saveCachedRole(role);
  } catch (error) {
    // 連線失敗時保留上次記住的職權，後台仍會檢查權限
    console.log("職權查詢失敗", error);
  }
}

async function fetchMyRole() {
  const result = await getJson(gasUrl + "?action=myRole&userId=" + encodeURIComponent(userId));
  if (result.success) return normalizeRole(result);

  // 後台還沒更新、不認得 myRole 時，改用舊的查法
  if (result.status === "未知的查詢") return fetchRoleLegacy();

  // 後台拒絕（例如非啟用員工）：不顯示主管功能
  return NO_ROLE;
}

// 舊後台：用「待審清單」判斷能不能審核，用「薪資員工清單」判斷是不是店長（兩個同時查）
async function fetchRoleLegacy() {
  const query = "&userId=" + encodeURIComponent(userId);
  const [review, salary] = await Promise.all([
    getJson(gasUrl + "?action=pendingLeaves" + query),
    getJson(gasUrl + "?action=salaryStaffList" + query)
  ]);
  const canViewAllSalary = !!(salary.success && Array.isArray(salary.staff));
  return normalizeRole({
    canReview: review.success,
    canViewAllSalary: canViewAllSalary,
    staff: canViewAllSalary ? salary.staff : []
  });
}

async function getJson(url) {
  const response = await gasFetch(url);
  return response.json();
}
