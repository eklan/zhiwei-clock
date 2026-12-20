// 按鈕與選單的事件：集中在這裡處理，HTML 裡不寫 onclick / onchange。
// 這樣頁面的 CSP（index.html 的 Content-Security-Policy）才能禁止行內程式，
// 萬一有人在資料裡塞進 <img onerror=...> 之類的內容，瀏覽器也不會執行。
//
// HTML 寫法：<button data-click="函式名稱" data-arg="參數1" data-arg2="參數2">
//            <select data-change="函式名稱">
// 只有下面清單裡的函式可以被呼叫。

const CLICK_ACTIONS = {
  showHomeMenu, showStaffMenu, showClockMenu, handleClock,
  showMissedClockForm, submitMissedClock, showTodayAttendance,
  showLeaveForm, submitLeave, showOvertimeForm, submitOvertime,
  checkAnnualLeave, showLeaveReview, reviewItem,
  checkSalary,
  showClockRecords, exportClockRecords,
  showPettyCashForm, submitPettyCash, addPettyCashRow, removePettyCashRow,
  showPettyCashReport, editPettyReportItem, cancelPettyReportEdit, submitPettyReportEdit, deletePettyReportItem,
  exportPettyCashMonth,
  showOrderStats, selectOrderStatsType, sortOrderStats, showOrderEntry, incOrderQty, decOrderQty, selectOrderType, submitOrderRecords,
  clearOrderEntries, saveAllOrderRecords, removeOrderDraft, addOrderCustomRow, removeOrderCustomRow,
  showOrderModify, editOrderModify, cancelOrderModifyEdit, submitOrderModifyEdit, deleteOrderModify,
  showSalesForm, submitSales,
  showCleanForm, submitClean, fetchLastCleanRecords,
  showRulesView, toggleRule,
  closeModal, answerConfirm
};

const CHANGE_ACTIONS = {
  toggleLeaveTimeInputs, onPettyCashCategoryChange, fetchSalaryData,
  onSalesDateChange, fetchClockRecords, fetchPettyCashReport, fetchOrderStats
};

function runDataAction(actions, element, actionName) {
  const action = actions[actionName];
  if (typeof action !== "function") {
    console.warn("未登記的動作：" + actionName);
    return;
  }
  const args = [];
  if ("arg" in element.dataset) args.push(element.dataset.arg);
  if ("arg2" in element.dataset) args.push(element.dataset.arg2);
  action(...args);
}

document.addEventListener("click", function(event) {
  const element = event.target.closest("[data-click]");
  if (!element || element.disabled) return;
  runDataAction(CLICK_ACTIONS, element, element.dataset.click);
});

document.addEventListener("change", function(event) {
  const element = event.target.closest("[data-change]");
  if (!element) return;
  runDataAction(CHANGE_ACTIONS, element, element.dataset.change);
});
