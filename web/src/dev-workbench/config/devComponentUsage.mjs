export const USAGE_LABELS = {
  erp: 'ERP 使用',
  workbench: '控制台专用',
  demo: '仅演示',
  unused: '未引用',
  unknown: '待核对',
}

export function componentUsage(entries, topic, variant) {
  const details = { ...topic, ...variant }
  const names = details.component ? [details.component] : [...new Set(details.componentRefs)]
  const rows = new Map()
  const missing = []
  const definitions = []
  for (const name of names) {
    const definition = entries[name]
    if (!definition) {
      missing.push(name)
      continue
    }
    if (definition.file !== 'antd') definitions.push(definition.file)
    for (const { file, line, scope } of definition.calls) {
      if (!rows.has(file)) rows.set(file, { file, scope, locations: [] })
      rows.get(file).locations.push({ name, line })
    }
  }
  const files = [...rows.values()].sort((a, b) => a.file.localeCompare(b.file))
  const formal = files.filter(({ scope }) => scope !== 'demo')
  const exampleOnly = details.consumer === null
  const status = exampleOnly ? 'demo' : missing.length ? 'unknown'
    : formal.some(({ scope }) => scope === 'erp') ? 'erp'
      : formal.length ? 'workbench' : files.length ? 'demo' : 'unused'
  return { status, exampleOnly, count: formal.length, names, files, missing, definitions }
}

// 变体单独声明演示用途时，也能通过筛选找到，不能把整个控件都标成演示。
export function filterUsage(matches, status) {
  if (!status) return matches
  return matches.flatMap(({ topic, variant, hit }) => {
    if ((variant ?? topic).usage.status === status) return [{ topic, variant, hit }]
    if (variant) return []
    const match = topic.variants?.find((item) => item.usage.status === status)
    return match ? [{ topic, variant: match, hit }] : []
  })
}
