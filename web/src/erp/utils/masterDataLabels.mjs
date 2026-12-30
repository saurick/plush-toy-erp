export const SUPPLIER_TYPE_OPTIONS = Object.freeze([
  { label: '原辅料供应商', value: 'material' },
  { label: '委外加工厂', value: 'outsourcing' },
  { label: '服务供应商', value: 'service' },
  { label: '供料及加工（兼营）', value: 'mixed' },
])

export const SUPPLIER_TYPE_LABELS = Object.freeze(
  Object.fromEntries(
    SUPPLIER_TYPE_OPTIONS.map((item) => [item.value, item.label])
  )
)

export const BOM_STATUS_LABELS = {
  DRAFT: '草稿',
  ACTIVE: '已启用',
  ARCHIVED: '历史版本',
}
