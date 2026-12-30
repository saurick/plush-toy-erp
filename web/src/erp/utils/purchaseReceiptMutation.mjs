import { PurchaseReceiptStatus } from '../../common/consts/statuses.generated.mjs'
import { NUMERIC_PATTERN, numeric20Scale6Units } from '../../common/utils/numeric20Scale6.mjs'
import {
  deepFreezeMutationValue,
  isMutationResultUnknown,
  secureMutationUUID,
  stableMutationSignature,
} from './mutationAttempt.mjs'

const MAX_IDEMPOTENCY_KEY_LENGTH = 128

function invalidResponse(message) {
  const error = new Error(message)
  error.isInvalidResponse = true
  return error
}

function positiveSafeInteger(value) {
  return Number.isSafeInteger(value) && value > 0
}

export function invoiceAllocationKey(item) {
  return JSON.stringify([item.receipt_item_id, item.invoice_no.trim()])
}

const invoiceValues = ['quantity', 'unit_price', 'amount']
const decimalText = (value) => typeof value === 'string' && NUMERIC_PATTERN.test(value)
const messages = (list) => Array.isArray(list) && list.every((value) => typeof value === 'string')

// 入库单价可能尚未核定。核对结果与行级差异必须由服务端提供，否则不能展示“相符”。
function isInvoiceLine(line) {
  return positiveSafeInteger(line?.receipt_item_id) && positiveSafeInteger(line.line_no) &&
    typeof line.order_no === 'string' && line.order_no.trim() &&
    typeof line.material === 'string' && typeof line.unit === 'string' &&
    decimalText(line.ordered) && decimalText(line.received) &&
    (line.order_price === null || decimalText(line.order_price)) &&
    (line.receipt_price === null || decimalText(line.receipt_price)) &&
    decimalText(line.invoiced) && decimalText(line.invoice_amount) &&
    messages(line.differences)
}

export function validatePurchaseInvoiceCheck(result, { receiptID, previous, submitted, revision } = {}) {
  const invalid = () => invalidResponse(submitted
    ? '发票核对结果暂时无法确认，请重试原核对。'
    : '发票核对记录不完整，请重新读取。')
  if (!Number.isSafeInteger(receiptID) || receiptID <= 0 || result?.receipt_id !== receiptID ||
      typeof result.receipt_no !== 'string' || !result.receipt_no.trim() ||
      typeof result.supplier_name !== 'string' || typeof result.currency !== 'string' ||
      typeof result.invoice_supplier !== 'string' || typeof result.invoice_currency !== 'string' ||
      !Number.isSafeInteger(result.revision) || result.revision < 0 ||
      (revision && result.revision !== revision) || !messages(result.differences) ||
      !Array.isArray(result.lines) || !result.lines.length || !result.lines.every(isInvoiceLine) ||
      !Array.isArray(result.items)) throw invalid()
  const ids = new Set(result.lines.map((line) => line.receipt_item_id))
  if (ids.size !== result.lines.length) throw invalid()
  const items = new Map()
  for (const item of result.items) {
    if (!ids.has(item?.receipt_item_id) || typeof item.invoice_no !== 'string' ||
        !item.invoice_no.trim() || !invoiceValues.every((field) =>
          decimalText(item[field]) && numeric20Scale6Units(item[field]) !== null
        ) || numeric20Scale6Units(item.quantity) === '0') throw invalid()
    const key = invoiceAllocationKey(item)
    if (items.has(key)) throw invalid()
    items.set(key, item)
  }
  if (!submitted) return result
  // 返回顺序和小数尾零可以变化。按入库行、发票号和定点数值对账，再由调用方解除原请求锁定。
  if (previous?.receipt_id !== receiptID || result.receipt_no !== previous.receipt_no || !Array.isArray(previous.lines) ||
      previous.revision !== submitted.expected_revision ||
      result.revision !== submitted.expected_revision + 1 ||
      result.invoice_supplier !== submitted.invoice_supplier ||
      result.invoice_currency !== submitted.invoice_currency ||
      previous.lines.length !== ids.size || !previous.lines.every((line) => ids.has(line.receipt_item_id)) ||
      items.size !== submitted.items.length) throw invalid()
  for (const entry of submitted.items) {
    const key = invoiceAllocationKey(entry)
    const actual = items.get(key)
    if (!actual || !invoiceValues.every((field) =>
      numeric20Scale6Units(actual[field]) === numeric20Scale6Units(entry[field])
    )) throw invalid()
    items.delete(key)
  }
  return result
}

function payloadWithoutIdempotencyKey(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('采购入库内容有误，请刷新页面后重新填写')
  }
  const normalized = { ...payload }
  delete normalized.idempotency_key
  return normalized
}

export function purchaseReceiptMutationUUID(
  cryptoProvider = globalThis.crypto
) {
  return secureMutationUUID(cryptoProvider)
}

export function purchaseReceiptMutationSignature(payload) {
  return stableMutationSignature(payloadWithoutIdempotencyKey(payload))
}

export function requirePurchaseReceiptIdempotencyKey(value) {
  if (typeof value !== 'string') {
    throw new Error('采购入库内容有误，请刷新页面后重新填写')
  }
  const key = value.trim()
  if (!key || [...key].length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new Error('采购入库内容有误，请刷新页面后重新填写')
  }
  return key
}

export { isMutationResultUnknown as isPurchaseReceiptMutationResultUnknown }

export function createPurchaseReceiptMutationAttemptStore({
  cryptoProvider,
} = {}) {
  const attempts = new Map()
  return {
    prepare(scope, payload) {
      const signature = purchaseReceiptMutationSignature(payload)
      const current = attempts.get(scope)
      if (current?.signature === signature) return current

      const canonicalPayload = JSON.parse(signature)
      const idempotencyKey = purchaseReceiptMutationUUID(
        cryptoProvider || globalThis.crypto
      )
      if (typeof idempotencyKey !== 'string') {
        throw new Error(
          '当前浏览器暂时无法安全提交，请刷新或升级浏览器后重试'
        )
      }
      let normalizedIdempotencyKey
      try {
        normalizedIdempotencyKey =
          requirePurchaseReceiptIdempotencyKey(idempotencyKey)
      } catch {
        throw new Error(
          '当前浏览器暂时无法安全提交，请刷新或升级浏览器后重试'
        )
      }
      const attempt = deepFreezeMutationValue({
        signature,
        params: {
          ...canonicalPayload,
          idempotency_key: normalizedIdempotencyKey,
        },
      })
      attempts.set(scope, attempt)
      return attempt
    },
    settle(scope, attempt, error) {
      const shouldRetain = Boolean(error && isMutationResultUnknown(error))
      if (!shouldRetain && attempts.get(scope) === attempt) {
        attempts.delete(scope)
      }
      return shouldRetain
    },
    peek(scope) {
      return attempts.get(scope) || null
    },
  }
}

export function validatePurchaseReceiptItem(item, expected = {}) {
  const receiptID = Number(expected.receiptID || 0)
  const materialID = Number(expected.materialID || 0)
  const warehouseID = Number(expected.warehouseID || 0)
  const unitID = Number(expected.unitID || 0)
  if (
    !item ||
    typeof item !== 'object' ||
    !positiveSafeInteger(item.id) ||
    !positiveSafeInteger(item.receipt_id) ||
    !positiveSafeInteger(item.material_id) ||
    !positiveSafeInteger(item.warehouse_id) ||
    !positiveSafeInteger(item.unit_id) ||
    !positiveSafeInteger(item.lot_id) ||
    typeof item.quantity !== 'string' ||
    !item.quantity.trim() ||
    (receiptID > 0 && item.receipt_id !== receiptID) ||
    (materialID > 0 && item.material_id !== materialID) ||
    (warehouseID > 0 && item.warehouse_id !== warehouseID) ||
    (unitID > 0 && item.unit_id !== unitID)
  ) {
    throw invalidResponse('服务器返回的入库明细信息不完整，请核对后重试')
  }
  return item
}

export function validatePurchaseReceiptDraft(receipt, expected = {}) {
  const expectedReceiptNo = String(expected.receiptNo || '').trim()
  if (
    !receipt ||
    typeof receipt !== 'object' ||
    !positiveSafeInteger(receipt.id) ||
    typeof receipt.receipt_no !== 'string' ||
    !receipt.receipt_no.trim() ||
    receipt.status !== PurchaseReceiptStatus.DRAFT ||
    !Array.isArray(receipt.items) ||
    receipt.items.length < 1 ||
    (expectedReceiptNo && receipt.receipt_no.trim() !== expectedReceiptNo)
  ) {
    throw invalidResponse('服务器返回的采购入库草稿信息不完整，请核对后重试')
  }
  receipt.items.forEach((item) =>
    validatePurchaseReceiptItem(item, { receiptID: receipt.id })
  )
  return receipt
}
