import {
  arrivalDifference,
  INCOMING_CHECK_PRESETS,
  initialIncomingChecks,
} from '../../utils/incomingAcceptance.mjs'
import {
  normalizeNumeric20Scale6,
  normalizePositiveNumeric20Scale6,
} from '../../utils/numeric20Scale6.mjs'

export const NO_DEFECTS_SELECTION = 'APPROX:0'
export const QUANTITY_CHECK_PRESET = 1

const presetObservations = [
  '规格与确认样一致',
  '',
  '全批外观及包装完好',
]

export function isIncomingReceiptDecision(mode, inspection) {
  return ['pass', 'reject'].includes(mode) &&
    inspection?.source_type === 'PURCHASE_RECEIPT' &&
    inspection?.inspection_type === 'INCOMING' &&
    Number(inspection.purchase_receipt_id) > 0 &&
    Number(inspection.purchase_receipt_item_id) > 0
}

export function incomingReceiptItem(inspection, receipt) {
  if (!receipt || Number(receipt.id) !== Number(inspection.purchase_receipt_id)) return null
  return receipt.items?.find((item) =>
    Number(item.id) === Number(inspection.purchase_receipt_item_id) &&
    Number(item.receipt_id) === Number(receipt.id)
  ) ?? null
}

export function incomingReceiptQuantityCheck(item, unit = '') {
  const actual = normalizePositiveNumeric20Scale6(item?.quantity)
  const declared = normalizeNumeric20Scale6(item?.declared_quantity)
  if (!actual) return { matched: false, mismatch: false, summary: '仓库实点待核对' }
  const withUnit = (amount) => [amount, unit].filter(Boolean).join(' ')
  const actualSummary = `仓库实点 ${withUnit(actual)}`
  if (!declared) {
    return { matched: false, mismatch: false, summary: `${actualSummary} · 送货标示未提供` }
  }
  const difference = arrivalDifference(actual, declared)
  const matched = difference === '一致'
  const summary = `${actualSummary} · 送货标示 ${withUnit(declared)}`
  return {
    matched,
    mismatch: !matched,
    summary: matched ? summary : `${summary} · ${withUnit(difference)}`,
    observation: matched
      ? `核对同一收货行，实点 ${withUnit(actual)}与送货标示 ${withUnit(declared)}一致`
      : '',
  }
}

export function initialReceiptDecisionChecks() {
  return initialIncomingChecks().map((item, presetIndex) => ({ ...item, presetIndex }))
}

export function recordReceiptFullCheck(item, quantityCheck) {
  const preset = INCOMING_CHECK_PRESETS[item.presetIndex]
  const originalBasis = preset && item.name === preset.name && item.requirement === preset.requirement
  const observation = originalBasis
    ? item.presetIndex === QUANTITY_CHECK_PRESET
      ? quantityCheck.observation
      : presetObservations[item.presetIndex]
    : ''
  return { ...item, result: 'PASS', scope: 'FULL', observation, note: '' }
}

export function updateReceiptCheck(item, field, value) {
  const text = (input) => String(input ?? '').trim()
  if ((field === 'name' || field === 'requirement') &&
    text(item[field]) !== text(value) && (text(item.observation) || text(item.note))) {
    return { ...item, [field]: value, result: 'NOT_CHECKED', scope: '', observation: '', note: '' }
  }
  if (field === 'result' && ['NOT_CHECKED', 'NOT_APPLICABLE'].includes(value)) {
    return { ...item, result: value, scope: '', observation: '', note: '' }
  }
  if ((field === 'result' && item.result === 'NOT_APPLICABLE') ||
    (field === 'scope' && item.scope === 'SAMPLE' && value !== 'SAMPLE')) {
    return { ...item, [field]: value, note: '' }
  }
  return { ...item, [field]: value }
}
