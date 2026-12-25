// 只索引静态界面文案。表单值、表达式、接口结果和文件内容都不进入控制台索引。
const labelProps = new Set(['label', 'title', 'aria-label', 'placeholder', 'okText', 'cancelText', 'buttonText', 'importText', 'searchPlaceholder'])
const propertyName = (item) => item.key?.name ?? item.key?.value
const attribute = (element, name) => element?.attributes.find((item) => item.name?.name === name)?.value

function literals(node) {
  if (!node) return []
  if (node.type === 'JSXExpressionContainer') return literals(node.expression)
  if (node.type === 'ConditionalExpression') return [...literals(node.consequent), ...literals(node.alternate)]
  if (node.type === 'TemplateLiteral') return node.quasis.map((part) => part.value.cooked)
  return ['StringLiteral', 'JSXText'].includes(node.type) ? [node.value] : []
}

export function collectControlLabel(labels, name, node, parent) {
  if (!name) return
  let value
  if (node.type === 'JSXAttribute' && labelProps.has(node.name.name)) value = node.value
  if (node.type === 'ObjectProperty' && labelProps.has(propertyName(node))) value = node.value
  if (parent?.type === 'JSXElement' && /(?:Button|button|label|Checkbox|Radio)$/u.test(parent.openingElement.name.name)) value = node
  if (!value) return
  for (const literal of literals(value)) {
    const label = literal?.trim().replace(/\s+/gu, ' ')
    if (!label || label.length < 2 || label.length > 64 || !/[\p{L}]/u.test(label)) continue
    if (!labels.has(name)) labels.set(name, new Set())
    labels.get(name).add(label)
  }
}

const view = (expression) => expression?.body?.openingElement ?? expression?.openingElement

// 复用渲染登记，分开展示同一模块中的多个样例和变体。
export function sampleBindings(program, aliases) {
  const objects = new Map()
  for (const node of program.body) {
    for (const declaration of node.declarations ?? []) {
      if (declaration.init?.type === 'ObjectExpression') objects.set(declaration.id.name, declaration.init.properties)
      if (declaration.init?.callee?.name === 'lazyWithDynamicImportRetry') {
        const load = declaration.init.arguments[0].body
        const source = (load.callee?.object ?? load).source?.value
        const named = load.arguments?.[0]?.body?.properties?.find((item) => propertyName(item) === 'default')
        if (source) aliases.set(declaration.id.name, { source, name: named?.value.name ?? 'default' })
      }
    }
  }
  const bindings = new Map()
  const bind = (id, local, scene) => bindings.set(id, { ...aliases.get(local), local, scene })
  for (const { key, value } of objects.get('SAMPLE_COMPONENTS') ?? []) {
    const id = key.name ?? key.value
    const element = view(value)
    // 根据字段参数切换内容的样例共用渲染函数，字段由各自的登记说明提供。
    if (attribute(element, 'field') || attribute(element, 'only')) continue
    const variants = attribute(element, 'examples')?.expression?.name
    if (variants) {
      for (const item of objects.get(variants)) {
        const child = view(item.value)
        if (child && !attribute(child, 'field')) bind(`${id}:${propertyName(item)}`, child.name.name)
      }
    } else {
      const scene = attribute(element, 'sample')?.value
      bind(id, value.name ?? element?.name.name, scene)
    }
  }
  for (const group of ['STANDALONE_OVERLAYS', 'FEEDBACK_SCENES']) {
    for (const item of objects.get(group) ?? []) {
      const name = item.value.properties.find((prop) => propertyName(prop) === 'Component')?.value.name
      const label = item.value.properties.find((prop) => propertyName(prop) === 'label')?.value.value
      if (name) bindings.set(propertyName(item), { name, label })
    }
  }
  return bindings
}

export function buildSampleLabels(modules, catalog) {
  const results = {}
  const root = modules.get(catalog)
  for (const [id, { source, name, local, scene }] of root?.bindings ?? []) {
    const target = source ? root.edges.find((item) => item.source === source)?.target : catalog
    const data = modules.get(target)
    if (!data) continue
    const part = scene && data.bindings.get(scene)
    const owner = part?.name ?? (source ? data.definitions.get(name) : local)
    const words = data.labels.get(owner)
    if (words || part?.label) results[id] = [...new Set([part?.label, ...(words ?? [])].filter(Boolean))]
  }
  return results
}
