import { getPermissionEntryMenu } from './permissionMenuProjection.mjs'

export const PERMISSION_MATRIX_COLUMNS = [
  { key: 'read', label: '查看' },
  { key: 'create', label: '新建' },
  { key: 'update', label: '编辑' },
  { key: 'other', label: '其他业务操作' },
]

export function getPermissionMatrixColumn(item = {}) {
  return ['read', 'create', 'update'].includes(item.action)
    ? item.action
    : 'other'
}

export function isSensitivePermission(item = {}) {
  return (
    ['system', 'mobile', 'debug'].includes(item.module) ||
    /(?:^|_)(activate|approve|cancel|clear|cleanup|confirm|disable|handle|manage|post|reject|reverse|revoke|seed|ship)(?:_|$)/u.test(
      item.action || ''
    )
  )
}

const resourceKey = (item) => item.resource || item.key
const labelPriority = (item) =>
  ['read', 'create', 'update'].indexOf(item.action) < 0
    ? 3
    : ['read', 'create', 'update'].indexOf(item.action)

// Labels come from the complete API group, so filtering cannot rename a row.
export function buildPermissionMatrixRows(items = [], allItems = items) {
  const labels = new Map()
  const byResource = new Map()
  for (const item of [...allItems].sort(
    (left, right) => labelPriority(left) - labelPriority(right)
  )) {
    const key = resourceKey(item)
    const resource = byResource.get(key) || { columns: new Set(), items: [] }
    resource.columns.add(getPermissionMatrixColumn(item))
    resource.items.push(item)
    byResource.set(key, resource)
    if (!labels.has(key)) {
      const label = item.resource
        ? item.label.replace(
            /^(查看|创建|登记|维护|更新|确认|提交|审批|处理|发起|清空|恢复|释放|分配)\s*/u,
            ''
          )
        : item.label
      labels.set(key, label || item.label)
    }
  }
  const rows = new Map()
  for (const item of items) {
    const key = resourceKey(item)
    const row = rows.get(key) || {
      key,
      label: labels.get(key) || item.label,
      availableColumns: [...byResource.get(key).columns],
      allItems: byResource.get(key).items,
      items: [],
      cells: Object.fromEntries(
        PERMISSION_MATRIX_COLUMNS.map((column) => [column.key, []])
      ),
    }
    row.items.push(item)
    row.cells[getPermissionMatrixColumn(item)].push(item)
    rows.set(key, row)
  }
  return [...rows.values()]
}

// 筛选只改变可操作的结果。目录计数和对象名称始终取完整业务域。
export function buildPermissionSections(
  groups,
  matches,
  selected,
  changes,
  filters
) {
  const matchesByGroup = new Map(
    matches.map((group) => [group.key, group.items])
  )
  return groups.map((group) => {
    const items = (matchesByGroup.get(group.key) || []).filter(
      (item) =>
        (!filters.selected || selected.has(item.key)) &&
        (!filters.sensitive || isSensitivePermission(item)) &&
        (!filters.changed || changes.has(item.key))
    )
    const rows =
      group.key === 'field'
        ? [{ key: group.key, label: group.title, items, allItems: group.items }]
        : buildPermissionMatrixRows(items, group.items)
    return {
      ...group,
      items,
      allItems: group.items,
      rows,
      selected: group.items.filter((item) => selected.has(item.key)).length,
      changed: group.items.some((item) => changes.has(item.key)),
    }
  })
}

// 同一功能只提供一个勾选框。跨页面用途作为说明，不能据此把所有入口一并开启。
export function groupObjectPermissions(items) {
  const pages = new Map()
  const independent = []
  for (const item of items) {
    const entry = getPermissionEntryMenu(item)
    const menu = entry || item.menuLinks[0]
    if (!menu) {
      independent.push(item)
      continue
    }
    const group = pages.get(menu.key) || { menu, entries: [], actions: [] }
    if (entry) group.entries.push(item)
    else group.actions.push(item)
    pages.set(menu.key, group)
  }
  return { pages: [...pages.values()], independent }
}
