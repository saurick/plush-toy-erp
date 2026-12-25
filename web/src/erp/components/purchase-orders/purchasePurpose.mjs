export const purchasePurposes = [
  { value: 'regular', label: '正常采购' },
  { value: 'supplement', label: '补料采购' },
  { value: 'stock', label: '备库采购' },
]

export function purchasePurposeLabel(value) {
  return purchasePurposes.find((item) => item.value === value)?.label || '未分类'
}
