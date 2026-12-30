import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { parse } = createRequire(new URL('../../../web/package.json', import.meta.url))('@babel/parser')

export function syntax(source) {
  return parse(source, { sourceType: 'module', plugins: ['jsx'], createImportExpressions: true }).program
}

// 只访问语法节点，不把注释、位置和解析器附加信息当作实现证据。
export function nodes(root, type) {
  const result = []
  function visit(node) {
    if (Array.isArray(node)) return node.forEach(visit)
    if (!node?.type || node.type.endsWith('Comment')) return
    if (!type || node.type === type) result.push(node)
    for (const child of Object.values(node)) {
      if (Array.isArray(child) || child?.type) visit(child)
    }
  }
  visit(root)
  return result
}

export function name(node) {
  if (node?.type === 'MetaProperty') return 'import.meta'
  return node?.name ?? node?.value
}

export function member(node) {
  if (!['MemberExpression', 'OptionalMemberExpression'].includes(node?.type)) return name(node)
  return [member(node.object), name(node.property)].join('.')
}

export function calls(root, target) {
  return nodes(root).filter((node) => ['CallExpression', 'OptionalCallExpression'].includes(node.type) &&
    (member(node.callee) === target || name(node.callee.property) === target))
}

export function prop(object, key) {
  return object?.properties?.find((item) => name(item.key) === key)?.value
}

export function attr(element, key) {
  const field = element?.openingElement?.attributes.find((item) => name(item.name) === key)
  return field?.value?.expression ?? field?.value
}

export function elements(root, tag) {
  return nodes(root, 'JSXElement').filter((item) => !tag || name(item.openingElement.name) === tag)
}

export function imports(root) {
  return nodes(root).filter((node) => ['ImportDeclaration', 'ImportExpression', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type))
    .map((node) => node.source?.value).filter(Boolean)
}

export function hasWrite(root) {
  const unsafe = (verb) => /^(?:POST|PUT|PATCH|DELETE)$/iu.test(verb)
  const constants = new Map(nodes(root, 'VariableDeclarator').map(({ id, init }) => [id.name, init]))
  function writes(value) {
    if (value?.type === 'ConditionalExpression') return writes(value.consequent) || writes(value.alternate)
    const literal = value?.type === 'Identifier' ? constants.get(value.name) : value
    return unsafe(literal?.value) || unsafe(literal?.quasis?.[0]?.value.cooked)
  }
  return nodes(root).some((node) =>
    (node.type === 'ObjectProperty' && name(node.key) === 'method' && writes(node.value)) ||
    (node.type === 'AssignmentExpression' && name(node.left.property) === 'method' && writes(node.right)) ||
    (node.type === 'CallExpression' && name(node.callee.property) === 'open' && writes(node.arguments[0])))
}

export function assertRoute(root, route, component) {
  assert(elements(root, 'Route').some((item) =>
    attr(item, 'path')?.value === route && elements(attr(item, 'element'), component).length), route)
}

export function assertDevBridge(router) {
  const bridge = '@/dev-workbench/DevWorkbenchBridge.jsx'
  const declarations = nodes(router, 'VariableDeclarator').filter(({ init }) =>
    init?.type === 'ConditionalExpression' && member(init.test) === 'import.meta.env.DEV' &&
    init.alternate.type === 'NullLiteral' && name(init.consequent.callee) === 'lazyRoute' &&
    imports(init.consequent).includes(bridge))
  assert.equal(declarations.length, 1)
  assert.deepEqual(imports(router).filter((source) => source.includes('dev-workbench/')), [bridge])
  const key = declarations[0].id.name
  const guarded = nodes(router, 'ConditionalExpression').find(({ test, consequent }) =>
    name(test) === key && elements(consequent, 'Route').some((item) => attr(item, 'path')?.value === '/__dev/*'))
  assertRoute(guarded?.consequent, '/__dev/*', key)
}
