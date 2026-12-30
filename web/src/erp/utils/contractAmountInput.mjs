// 输入时保留未完成的小数点，确认后仍由各合同的金额展示规则格式化。
export function contractAmountInput(value, { preserveTrailingDot = false } = {}) {
  const source = String(value ?? '').replace(/[^\d.]/gu, '')
  if (!source) return ''
  const [first, ...rest] = source.split('.')
  const integer = first.replace(/^0+(?=\d)/u, '') || '0'
  if (!rest.length) return integer
  const fraction = rest.join('').slice(0, 2)
  return fraction || preserveTrailingDot ? `${integer}.${fraction}` : integer
}
