export const PURCHASE_INBOUND_CHAIN = "purchase_to_inventory";
export const PURCHASE_INBOUND_STEP = "purchase_accepted:posts_fact:purchase_lot";
export const PURCHASE_INBOUND_REPLAY_FILE = "purchase-inbound-replay.json";
export const PURCHASE_INBOUND_RECOVERY_FILE = "purchase-inbound-recovery.json";
export const PURCHASE_INBOUND_EXPECTED_STOCK = Object.freeze({ quantity: 10, transactions: 1 });
export const PURCHASE_INBOUND_EMPTY_STOCK = Object.freeze({ quantity: 0, transactions: 0 });
export const PURCHASE_INBOUND_REPLAY_CHECKPOINTS = Object.freeze([
  Object.freeze({ key: "initial", label: "首次确认后读回" }),
  Object.freeze({ key: "replay", label: "再次确认同一笔入库" }),
  Object.freeze({ key: "readback", label: "读回库存和流水" }),
]);
export const PURCHASE_INBOUND_RECOVERY_CHECKPOINTS = Object.freeze([
  Object.freeze({ key: "ready", label: "核对首次确认前的原单" }),
  Object.freeze({ key: "response", label: "后端确认成功后丢弃浏览器响应" }),
  Object.freeze({ key: "reopen", label: "重开同一张入库单" }),
  Object.freeze({ key: "ledger", label: "核对批次库存和原单流水" }),
]);

const requestPattern = /^[A-Za-z0-9._:-]{1,128}$/u;
const positiveID = (value) => Number.isSafeInteger(value) && value > 0;
const isRequestID = (value) => typeof value === "string" && requestPattern.test(value);
const isStock = (value) => Number.isFinite(value?.quantity)
  && Number.isSafeInteger(value.transactions) && value.transactions >= 0;
const isLedgerRow = (row) => positiveID(row?.id) && Number.isFinite(row.quantity)
  && (row.direction === 1 || row.direction === -1)
  && (row.sourceID === null || positiveID(row.sourceID));
const isRepository = (value) => /^[a-f0-9]{40,64}$/u.test(value?.commit || "")
  && /^[a-f0-9]{64}$/u.test(value?.fingerprint || "");

export function normalizePurchaseInboundReplayEvidence(value) {
  const ids = [value?.firstRequestID, value?.replayRequestID].filter(Boolean);
  if (
    value?.schema !== "plush.purchase-inbound-replay/v1" ||
    !isRepository(value.repository) ||
    !positiveID(value.receiptID) ||
    !isStock(value.initial) ||
    ![value.firstRequestID, value.replayRequestID].every((id) => id === null || isRequestID(id)) ||
    new Set(ids).size !== ids.length ||
    typeof value.replayStarted !== "boolean" ||
    !(value.replayCode === null || Number.isSafeInteger(value.replayCode)) ||
    (value.replayCode !== null && (!value.replayStarted || !value.replayRequestID)) ||
    !(value.after === null || isStock(value.after)) ||
    !(value.snapshotUnchanged === null || typeof value.snapshotUnchanged === "boolean") ||
    (value.after !== null && (value.replayCode !== 0 || value.snapshotUnchanged === null)) ||
    (value.after === null && value.snapshotUnchanged !== null) ||
    !Array.isArray(value.ledger) || value.ledger.length > 50 ||
    value.ledger.length !== Math.min(value.after?.transactions ?? 0, 50) ||
    !value.ledger.every(isLedgerRow) ||
    new Set(value.ledger.map((row) => row.id)).size !== value.ledger.length ||
    !Array.isArray(value.logs) || value.logs.length > ids.length ||
    !value.logs.every((log) => ids.includes(log?.requestID)
      && log.code === (log.requestID === value.firstRequestID ? 0 : value.replayCode)
      && /^[a-f0-9]{32}$/u.test(log.traceID || "")) ||
    new Set(value.logs.map((log) => log.requestID)).size !== value.logs.length
  ) {
    throw new Error("采购入库重放证据不完整");
  }
  return value;
}

export function selectPurchaseInboundRequestLogs(text, capture) {
  const expected = new Map([
    [capture.firstRequestID, 0],
    [capture.replayRequestID, capture.replayCode],
  ].filter(([id, code]) => isRequestID(id) && Number.isSafeInteger(code)));
  const grouped = new Map();
  for (const line of text.split("\n")) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event?.msg !== "request completed" || !expected.has(event.request_id)) continue;
    const matching = grouped.get(event.request_id) || [];
    matching.push(event);
    grouped.set(event.request_id, matching);
  }
  return [...expected].flatMap(([requestID, code]) => {
    const [event, extra] = grouped.get(requestID) || [];
    if (!event || extra || event["rpc.method"] !== "post_purchase_receipt"
      || event.code !== 0 || event.rpc_result_code !== code
      || !/^[a-f0-9]{32}$/u.test(event["trace.id"] || "")) return [];
    return [{ requestID, code, traceID: event["trace.id"] }];
  });
}

export function purchaseInboundReplaySteps(evidence) {
  const [initial, replay, readback] = PURCHASE_INBOUND_REPLAY_CHECKPOINTS;
  const expected = PURCHASE_INBOUND_EXPECTED_STOCK;
  const stock = (observed) => [
    { label: "批次库存", expected: `${expected.quantity} 件`, actual: observed ? `${observed.quantity} 件` : "未读取" },
    { label: "该批次库存流水", expected: `${expected.transactions} 笔`, actual: observed ? `${observed.transactions} 笔` : "未读取" },
  ];
  const matches = (value) => value.quantity === expected.quantity && value.transactions === expected.transactions;
  return [
    { ...initial, status: matches(evidence.initial) ? "passed" : "failed", assertions: stock(evidence.initial) },
    {
      ...replay,
      status: !evidence.replayStarted ? "not_run" : evidence.replayCode === 0 ? "passed" : "failed",
      assertions: [{ label: "接口业务结果", expected: "成功", actual: evidence.replayCode === 0 ? "成功" : evidence.replayCode === null ? "未取得响应" : `返回码 ${evidence.replayCode}` }],
    },
    {
      ...readback,
      status: evidence.replayCode !== 0 ? "not_run" : evidence.after && matches(evidence.after) && evidence.snapshotUnchanged ? "passed" : "failed",
      assertions: [
        ...stock(evidence.after),
        { label: "业务事实快照", expected: "与首次确认后相同", actual: evidence.snapshotUnchanged === null ? "未读取" : evidence.snapshotUnchanged ? "与首次确认后相同" : "已发生变化" },
      ],
    },
  ];
}

export function normalizePurchaseInboundRecoveryEvidence(value) {
  const { fault, original, reopened, after, ledger, logs } = value ?? {};
  if (
    value?.schema !== "plush.purchase-inbound-recovery/v1" ||
    !isRepository(value.repository) ||
    !positiveID(value.receiptID) ||
    !/^[A-Z0-9-]{1,128}$/u.test(value.receiptNo || "") ||
    typeof value.unitName !== "string" || !value.unitName.trim() || value.unitName.length > 64 ||
    !isStock(value.before) ||
    typeof original?.status !== "string" ||
    typeof original?.canPost !== "boolean" ||
    !(fault === null || (fault?.method === "post_purchase_receipt"
      && typeof fault.injected === "boolean"
      && typeof fault.browserFailureObserved === "boolean"
      && (fault.requestID === null || isRequestID(fault.requestID))
      && (fault.backendCode === null || Number.isSafeInteger(fault.backendCode))
      && (fault.receiptID === null || positiveID(fault.receiptID)))) ||
    !(reopened === null || (positiveID(reopened?.id) && typeof reopened.number === "string"
      && typeof reopened.status === "string" && typeof reopened.itemPosted === "boolean"
      && typeof reopened.visiblePosted === "boolean")) ||
    !(after === null || isStock(after)) ||
    !Array.isArray(ledger) ||
    ledger.length !== Math.min(after?.transactions ?? 0, 50) ||
    !ledger.every(isLedgerRow) ||
    new Set(ledger.map(({ id }) => id)).size !== ledger.length ||
    !Array.isArray(logs) || logs.length > 1 ||
    !logs.every((log) => log?.requestID === fault?.requestID && log.code === 0
      && /^[a-f0-9]{32}$/u.test(log.traceID || ""))
  ) throw new Error("采购入库响应丢失证据不完整");
  return value;
}

export function purchaseInboundRecoverySteps(evidence) {
  const [ready, response, reopen, ledgerReadback] = PURCHASE_INBOUND_RECOVERY_CHECKPOINTS;
  const { before, original, fault, reopened, after, ledger, receiptID, receiptNo, unitName } = evidence;
  const expected = PURCHASE_INBOUND_EXPECTED_STOCK;
  const inventory = (stock, want) => [
    { label: "批次库存", expected: `${want.quantity} ${unitName}`, actual: stock ? `${stock.quantity} ${unitName}` : "未读取" },
    { label: "库存流水", expected: `${want.transactions} 笔`, actual: stock ? `${stock.transactions} 笔` : "未读取" },
  ];
  const state = (value) => ({ DRAFT: "草稿", POSTED: "已过账" })[value] || value || "未读取";
  const result = (label, expected, actual) => ({ label, expected, actual });
  const sameReceipt = reopened?.id === receiptID && reopened.number === receiptNo;
  const linked = ledger.length === 1 && ledger[0].sourceID === receiptID && ledger[0].sourceType === "PURCHASE_RECEIPT"
    && ledger[0].direction === 1 && ledger[0].quantity === expected.quantity;
  const step = (checkpoint, passed, assertions) => ({
    ...checkpoint, status: passed === null ? "not_run" : passed ? "passed" : "failed", assertions,
  });
  return [
    step(ready, original.status === "DRAFT" && original.canPost
      && before.quantity === 0 && before.transactions === 0, [
      result("原单状态", "草稿", state(original.status)),
      result("合格行可确认", "是", original.canPost ? "是" : "否"),
      ...inventory(before, PURCHASE_INBOUND_EMPTY_STOCK),
    ]),
    step(response, fault === null ? null :
      fault.backendCode === 0 && fault.injected && fault.browserFailureObserved && fault.receiptID === receiptID && isRequestID(fault.requestID), [
      result("后端业务结果", "成功", fault?.backendCode === 0 ? "成功" : fault?.backendCode == null ? "未取得响应" : `返回码 ${fault.backendCode}`),
      result("浏览器响应", "已丢弃", fault?.injected ? "已丢弃" : "未证明"),
      result("浏览器确认请求失败且未收到业务响应", "是", fault?.browserFailureObserved ? "是" : "未证明"),
      result("确认的入库单", `#${receiptID}`, fault?.receiptID ? `#${fault.receiptID}` : "未读取"),
    ]),
    step(reopen, reopened === null ? null :
      sameReceipt && reopened.status === "POSTED" && reopened.itemPosted && reopened.visiblePosted, [
      result("原单", `${receiptNo} · #${receiptID}`, reopened ? `${reopened.number} · #${reopened.id}` : "未读取"),
      result("服务端原单状态", "已过账", state(reopened?.status)),
      result("原入库行已入库", "是", reopened ? reopened.itemPosted ? "是" : "否" : "未读取"),
      result("页面显示已过账", "是", reopened ? reopened.visiblePosted ? "是" : "否" : "未读取"),
    ]),
    step(ledgerReadback, after === null ? null :
      after.quantity === expected.quantity && after.transactions === expected.transactions && linked, [
      ...inventory(after, expected),
      result("唯一流水来源及增量", `原单 #${receiptID} · 增加 ${expected.quantity} ${unitName}`,
        linked ? `原单 #${receiptID} · 增加 ${expected.quantity} ${unitName}` : after ? "与原单或增量不符" : "未读取"),
    ]),
  ];
}
