const MAX_SOURCE_LENGTH = 16_000
const MAX_TEXT_LENGTH = 240
const MAX_LIST_ITEMS = 12

export const ARCHITECTURE_LAYER_GROUPS = Object.freeze({
  interaction: '交互与岗位',
  operation: '协同与业务能力',
  data: '数据与持久化',
})

function invalid(path, expected) {
  throw new Error(`${path} ${expected}`)
}

function checkObject(value, path, required, optional = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(path, '需要对象')
  for (const key of required) {
    if (!Object.hasOwn(value, key)) invalid(`${path}.${key}`, '是必填字段')
  }
  if (Object.keys(value).some((key) => !required.includes(key) && !optional.includes(key))) {
    invalid(path, '含未登记字段')
  }
}

function checkText(value, path) {
  if (typeof value !== 'string' || !value.trim()) invalid(path, '需要非空文本')
  if (value.length > MAX_TEXT_LENGTH) invalid(path, `最多 ${MAX_TEXT_LENGTH} 字符`)
}

function checkList(value, path, checkItem, limit = MAX_LIST_ITEMS) {
  if (!Array.isArray(value) || !value.length) invalid(path, '需要至少一项')
  if (value.length > limit) invalid(path, `最多 ${limit} 项`)
  value.forEach((item, index) => checkItem(item, `${path}[${index}]`))
}

function checkLayer(layer, path) {
  checkObject(layer, path, ['title', 'summary'], ['emphasis', 'group', 'extension', 'examples', 'boundary'])
  checkText(layer.title, `${path}.title`)
  checkText(layer.summary, `${path}.summary`)
  if (Object.hasOwn(layer, 'extension')) checkText(layer.extension, `${path}.extension`)
  if (Object.hasOwn(layer, 'boundary')) checkText(layer.boundary, `${path}.boundary`)
  if (Object.hasOwn(layer, 'emphasis') && typeof layer.emphasis !== 'boolean') {
    invalid(`${path}.emphasis`, '需要布尔值')
  }
  if (Object.hasOwn(layer, 'group') && (typeof layer.group !== 'string' || !Object.hasOwn(ARCHITECTURE_LAYER_GROUPS, layer.group))) {
    invalid(`${path}.group`, '需要 interaction、operation 或 data')
  }
  if (Object.hasOwn(layer, 'examples')) checkList(layer.examples, `${path}.examples`, checkText, 3)
}

function checkLayerGroups(layers) {
  if (!layers.some(({ group }) => group)) return
  const groups = new Set()
  let previous
  for (const { group } of layers) {
    if (!group) invalid('layers', '分组图的每一层都需声明 group')
    if (group === previous) continue
    if (groups.has(group)) invalid('layers', '同组各层须连续排列')
    groups.add(group)
    previous = group
  }
}

function checkTitledSummary(value, path) {
  checkObject(value, path, ['title', 'summary'])
  checkText(value.title, `${path}.title`)
  checkText(value.summary, `${path}.summary`)
}

function checkArchitectureIntegration(integration, layers) {
  checkObject(integration, 'integration', ['title', 'paths', 'client', 'entry', 'usecase', 'targetLayer', 'evidence'])
  checkText(integration.title, 'integration.title')
  const keys = ['direct', 'adapter']
  checkObject(integration.paths, 'integration.paths', keys)
  const fields = ['title', 'from', 'through', 'status', 'note']
  for (const key of keys) {
    const value = integration.paths[key]
    const path = `integration.paths.${key}`
    checkObject(value, path, [...fields, 'state'])
    for (const field of fields) checkText(value[field], `${path}.${field}`)
    if (!['existing', 'example'].includes(value.state)) invalid(`${path}.state`, '需要 existing 或 example')
  }
  const clientFields = ['direct', 'sdk', 'status']
  checkObject(integration.client, 'integration.client', clientFields)
  for (const field of clientFields) checkText(integration.client[field], `integration.client.${field}`)
  checkTitledSummary(integration.entry, 'integration.entry')
  checkTitledSummary(integration.usecase, 'integration.usecase')
  checkList(integration.evidence, 'integration.evidence', checkTitledSummary)
  checkText(integration.targetLayer, 'integration.targetLayer')
  if (layers.filter(({ title }) => title === integration.targetLayer).length !== 1) {
    invalid('integration.targetLayer', '需要对应一个明确的职责名称')
  }
}

function checkEntry(entry, path) {
  checkObject(entry, path, ['type', 'title', 'summary'], ['path'])
  if (!['human', 'system'].includes(entry.type)) invalid(`${path}.type`, '需要 human 或 system')
  checkText(entry.title, `${path}.title`)
  checkText(entry.summary, `${path}.summary`)
  if (Object.hasOwn(entry, 'path')) {
    const fields = ['rules', 'actions', 'blocked', 'output']
    checkObject(entry.path, `${path}.path`, fields)
    for (const field of fields) checkList(entry.path[field], `${path}.path.${field}`, checkText)
  }
}

export function parseDevDocsDiagram(source) {
  if (typeof source !== 'string' || source.length > MAX_SOURCE_LENGTH) {
    invalid('图示声明', `需要不超过 ${MAX_SOURCE_LENGTH} 字符的 JSON 文本`)
  }
  let diagram
  try {
    diagram = JSON.parse(source)
  } catch {
    invalid('图示声明', '需要合法 JSON')
  }
  checkObject(diagram, '图示声明', ['kind', 'title'], ['layers', 'crosscutting', 'integration', 'input', 'node', 'output', 'related', 'source'])
  if (Object.hasOwn(diagram, 'source')) {
    invalid('source', '引用请使用已登记的控制台专用视图链接')
  }
  checkText(diagram.title, 'title')
  if (diagram.kind === 'architecture') {
    checkObject(diagram, '分层架构图', ['kind', 'title', 'layers', 'crosscutting'], ['integration'])
    checkList(diagram.layers, 'layers', checkLayer)
    checkLayerGroups(diagram.layers)
    checkList(diagram.crosscutting, 'crosscutting', checkText)
    if (Object.hasOwn(diagram, 'integration')) {
      checkArchitectureIntegration(diagram.integration, diagram.layers)
    }
  } else if (diagram.kind === 'node') {
    checkObject(diagram, '业务节点图', ['kind', 'title', 'input', 'node', 'related'], ['output'])
    checkList(diagram.input, 'input', checkText)
    checkList(diagram.related, 'related', checkText)
    const { node } = diagram
    checkObject(node, 'node', ['title', 'entries'], ['rules', 'actions', 'identifier', 'transaction'])
    checkText(node.title, 'node.title')
    checkList(node.entries, 'node.entries', checkEntry)
    const hasEntryPaths = node.entries.some((entry) => entry.path)
    if (hasEntryPaths) {
      if (!node.entries.every((entry) => entry.path)) invalid('node.entries', '各入口均需声明完整的 path')
      if (Object.hasOwn(diagram, 'output')) invalid('output', '分路节点的结果归各入口 path.output')
    } else {
      checkList(diagram.output, 'output', checkText)
    }
    for (const field of ['rules', 'actions']) {
      if (!hasEntryPaths || Object.hasOwn(node, field)) checkList(node[field], `node.${field}`, checkText)
    }
    if (Object.hasOwn(node, 'identifier')) checkText(node.identifier, 'node.identifier')
    if (Object.hasOwn(node, 'transaction')) checkText(node.transaction, 'node.transaction')
  } else {
    invalid('kind', '需要 architecture 或 node')
  }
  return diagram
}
