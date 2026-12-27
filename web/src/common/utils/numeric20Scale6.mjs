import { NumericContract } from '../consts/numeric.generated.mjs'

const SCALE_DIGITS = NumericContract.scale
const MAX_UNITS = NumericContract.maxUnits
export const NUMERIC_PATTERN = new RegExp(`^(\\d+)(?:\\.(\\d{1,${SCALE_DIGITS}}))?$`, 'u')

export function scaledUnits(integer, fraction = '') {
  return `${integer}${fraction.padEnd(SCALE_DIGITS, '0')}`.replace(
    /^0+(?=\d)/u,
    ''
  )
}

function numericText(value) {
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'number' && !Number.isFinite(value)) return ''
  return String(value ?? '')
    .replace(/,/gu, '')
    .trim()
}

export function numeric20Scale6Units(value) {
  const text = numericText(value)
  const match = NUMERIC_PATTERN.exec(text)
  if (!match) return null

  const integerText = match[1].replace(/^0+(?=\d)/u, '')
  if (integerText.length > NumericContract.integerDigits) return null

  const units = scaledUnits(integerText, match[2])
  return compareNumeric20Scale6Units(units, MAX_UNITS) <= 0 ? units : null
}

export function normalizedUnitText(value) {
  const text = String(value ?? '').trim()
  if (!/^\d+$/u.test(text)) return null
  return text.replace(/^0+(?=\d)/u, '')
}

export function compareNumeric20Scale6Units(left, right) {
  const normalizedLeft = normalizedUnitText(left)
  const normalizedRight = normalizedUnitText(right)
  if (normalizedLeft === null || normalizedRight === null) return null
  if (normalizedLeft.length !== normalizedRight.length) {
    return normalizedLeft.length < normalizedRight.length ? -1 : 1
  }
  if (normalizedLeft === normalizedRight) return 0
  return normalizedLeft < normalizedRight ? -1 : 1
}
