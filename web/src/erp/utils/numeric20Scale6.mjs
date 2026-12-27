import { NumericContract } from '../../common/consts/numeric.generated.mjs'

import {
  NUMERIC_PATTERN,
  compareNumeric20Scale6Units,
  normalizedUnitText,
  numeric20Scale6Units,
  scaledUnits,
} from '../../common/utils/numeric20Scale6.mjs'

export { compareNumeric20Scale6Units, numeric20Scale6Units }

const SCALE_DIGITS = NumericContract.scale
const ZERO_UNITS = '0'

// Quantity fields accept a leading decimal point, but never grouping separators.
// Keep their input bound while sharing the storage precision and scaled arithmetic.
export function numeric20Scale6QuantityUnits(value) {
  const text = String(value ?? '').trim()
  if (
    text.length > NumericContract.integerDigits + SCALE_DIGITS + 1 ||
    text.includes(',')
  ) {
    return null
  }
  return numeric20Scale6Units(text.startsWith('.') ? `0${text}` : text)
}

// Aggregates may exceed one persisted value; their wire text remains canonical.
export function numeric20Scale6AggregateUnits(value) {
  if (typeof value !== 'string') return null
  const match = NUMERIC_PATTERN.exec(value)
  if (
    !match ||
    match[0] !== value ||
    (match[1].length > 1 && match[1].startsWith('0'))
  ) {
    return null
  }
  return scaledUnits(match[1], match[2])
}

export function numeric20Scale6TextFromUnits(value) {
  const units = normalizedUnitText(value)
  if (units === null) return ''
  const padded = units.padStart(SCALE_DIGITS + 1, '0')
  const integerText =
    padded.slice(0, -SCALE_DIGITS).replace(/^0+(?=\d)/u, '') || '0'
  const fractionText = padded.slice(-SCALE_DIGITS).replace(/0+$/u, '')
  return fractionText ? `${integerText}.${fractionText}` : integerText
}

function fixedScaleTextFromUnits(value, fractionDigits) {
  const units = String(value ?? '')
  if (!/^\d+$/u.test(units)) return ''
  if (fractionDigits <= 0) return units.replace(/^0+(?=\d)/u, '')
  const padded = units.padStart(fractionDigits + 1, '0')
  const integerText =
    padded.slice(0, -fractionDigits).replace(/^0+(?=\d)/u, '') || '0'
  return `${integerText}.${padded.slice(-fractionDigits)}`
}

export function multiplyNumeric20Scale6Values(left, right, fractionDigits = 2) {
  const leftUnits = numeric20Scale6Units(left)
  const rightUnits = numeric20Scale6Units(right)
  if (leftUnits === null || rightUnits === null) return ''

  const safeFractionDigits = Math.max(
    0,
    Math.min(SCALE_DIGITS * 2, Math.trunc(Number(fractionDigits) || 0))
  )
  const productUnits = BigInt(leftUnits) * BigInt(rightUnits)
  const divisor = BigInt(10) ** BigInt(SCALE_DIGITS * 2 - safeFractionDigits)
  const roundedUnits = (productUnits + divisor / BigInt(2)) / divisor
  return fixedScaleTextFromUnits(roundedUnits.toString(), safeFractionDigits)
}

export function compareNumeric20Scale6Values(left, right) {
  return compareNumeric20Scale6Units(
    numeric20Scale6Units(left) ?? ZERO_UNITS,
    numeric20Scale6Units(right) ?? ZERO_UNITS
  )
}

export function addNumeric20Scale6Units(left, right) {
  const normalizedLeft = normalizedUnitText(left)
  const normalizedRight = normalizedUnitText(right)
  if (normalizedLeft === null || normalizedRight === null) return null
  let leftIndex = normalizedLeft.length - 1
  let rightIndex = normalizedRight.length - 1
  let carry = 0
  let result = ''
  while (leftIndex >= 0 || rightIndex >= 0 || carry > 0) {
    const sum =
      Number(normalizedLeft[leftIndex] || 0) +
      Number(normalizedRight[rightIndex] || 0) +
      carry
    result = `${sum % 10}${result}`
    carry = Math.floor(sum / 10)
    leftIndex -= 1
    rightIndex -= 1
  }
  return result.replace(/^0+(?=\d)/u, '')
}

export function subtractNumeric20Scale6Units(left, right) {
  const comparison = compareNumeric20Scale6Units(left, right)
  if (comparison === null) return null
  if (comparison <= 0) return ZERO_UNITS

  const normalizedLeft = normalizedUnitText(left)
  const normalizedRight = normalizedUnitText(right).padStart(
    normalizedLeft.length,
    '0'
  )
  let borrow = 0
  let result = ''
  for (let index = normalizedLeft.length - 1; index >= 0; index -= 1) {
    let digit = Number(normalizedLeft[index]) - borrow
    const subtrahend = Number(normalizedRight[index])
    if (digit < subtrahend) {
      digit += 10
      borrow = 1
    } else {
      borrow = 0
    }
    result = `${digit - subtrahend}${result}`
  }
  return result.replace(/^0+(?=\d)/u, '')
}

export function minNumeric20Scale6Units(left, right) {
  const comparison = compareNumeric20Scale6Units(left, right)
  if (comparison === null) return null
  return comparison <= 0 ? normalizedUnitText(left) : normalizedUnitText(right)
}

export function isPositiveNumeric20Scale6Units(value) {
  return compareNumeric20Scale6Units(value, ZERO_UNITS) === 1
}

export function normalizeNumeric20Scale6(value) {
  const units = numeric20Scale6Units(value)
  return units === null ? '' : numeric20Scale6TextFromUnits(units)
}

export function normalizePositiveNumeric20Scale6(value) {
  const units = numeric20Scale6Units(value)
  return units !== null && isPositiveNumeric20Scale6Units(units)
    ? numeric20Scale6TextFromUnits(units)
    : ''
}

export function formatNumeric20Scale6(value) {
  return normalizeNumeric20Scale6(value) || '0'
}

export function sumNumeric20Scale6Values(values = []) {
  const totalUnits = (Array.isArray(values) ? values : []).reduce(
    (total, value) =>
      addNumeric20Scale6Units(total, numeric20Scale6Units(value) ?? ZERO_UNITS),
    ZERO_UNITS
  )
  return numeric20Scale6TextFromUnits(totalUnits)
}

export function formatNumeric20Scale6Summary(value, minimumFractionDigits = 0) {
  const canonical = String(value ?? '').trim()
  const match = /^(\d+)(?:\.(\d{1,6}))?$/u.exec(canonical)
  const safeMinimum = Math.max(
    0,
    Math.min(SCALE_DIGITS, Number(minimumFractionDigits) || 0)
  )
  if (!match) {
    return safeMinimum > 0 ? `0.${'0'.repeat(safeMinimum)}` : '0'
  }
  const integerText = match[1].replace(/^0+(?=\d)/u, '')
  const fractionText = match[2] || ''
  const paddedFraction = fractionText.padEnd(safeMinimum, '0')
  return paddedFraction ? `${integerText}.${paddedFraction}` : integerText
}

export function positiveUnitsText(value) {
  return isPositiveNumeric20Scale6Units(value)
    ? numeric20Scale6TextFromUnits(value)
    : ''
}
