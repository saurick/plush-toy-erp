// 选测与实际扫描共用入口。未引用这些控件的普通页面无需为本规则扫描全部样式。
export const usesControlLayout = (source) => /SearchInput|SlidingTabList|PageViewTabs|DevTaskNav|WorkbenchViewSwitch/u.test(source)

// 只检查真正被声明命中的元素。:not、:has 内的条件和目标的祖先都不是目标。
export function targetsNode(selector, matches) {
  const lastCompound = selector.nodes.slice(
    selector.nodes.findLastIndex((node) => node.type === 'combinator') + 1
  )
  return lastCompound.some(
    (node) =>
      matches(node) ||
      (node.type === 'attribute' && node.attribute === 'class' && ['~=', '='].includes(node.operator) &&
        node.value.split(/\s+/u).some((value) => matches({ type: 'class', value }))) ||
      (node.type === 'pseudo' &&
        [':is', ':where'].includes(node.value) &&
        node.nodes.some((child) => targetsNode(child, matches)))
  )
}

// 在声明所在块解析简单常量。参数和局部变量会遮蔽外层，动态返回值留给浏览器检查。
export function layoutScope(node, parent) {
  const block = node.type === 'Program' || node.type === 'BlockStatement'
  if (!block && !node.params) return parent
  const scope = new Map(parent)
  for (const param of node.params ?? []) scope.delete(param.name)
  for (const statement of block ? node.body : []) {
    if (statement.type !== 'VariableDeclaration') continue
    for (const { id, init } of statement.declarations) {
      if (id.type !== 'Identifier') continue
      if (statement.kind === 'const') scope.set(id.name, { init, scope })
      else scope.delete(id.name)
    }
  }
  return scope
}

function layoutValues(node, scope, seen = new Set()) {
  if (!node || seen.has(node)) return []
  const binding = node.type === 'Identifier' && scope.get(node.name)
  if (binding) return layoutValues(binding.init, binding.scope, new Set(seen).add(node))
  if (node.type === 'ConditionalExpression') {
    return [...layoutValues(node.consequent, scope, seen), ...layoutValues(node.alternate, scope, seen)]
  }
  if (node.type === 'LogicalExpression') {
    return [...(node.operator === '&&' ? [] : layoutValues(node.left, scope, seen)), ...layoutValues(node.right, scope, seen)]
  }
  // 对象的字段和嵌套展开都从定义处继续解析，调用方的同名常量不参与。
  return [{ node, scope }]
}

// 两种布局检查都要看到 JSX 属性、对象展开及其可静态确定的分支。
export function layoutProperties(node, scope, seen = new Set()) {
  const entries = []
  for (const { node: value, scope: owner } of layoutValues(node, scope)) {
    if (seen.has(value)) continue
    for (const prop of value.attributes ?? value.properties ?? []) {
      if (prop.type === 'JSXSpreadAttribute' || prop.type === 'SpreadElement') {
        entries.push(...layoutProperties(prop.argument, owner, new Set(seen).add(value)))
        continue
      }
      const key = prop.name?.name ?? (prop.computed ? layoutValues(prop.key, owner)[0]?.node.value : prop.key?.name ?? prop.key?.value)
      const field = prop.value?.type === 'JSXExpressionContainer' ? prop.value.expression : prop.value
      if (field) {
        for (const item of layoutValues(field, owner)) entries.push([key, item.node, item.scope])
      } else entries.push([key, prop, owner])
    }
  }
  return entries
}
