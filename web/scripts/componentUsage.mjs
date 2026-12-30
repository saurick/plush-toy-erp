import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parse } from '@babel/parser'
import { buildSampleLabels, collectControlLabel, sampleBindings } from './controlSearchLabels.mjs'

const catalog = 'src/dev-workbench/components/DevControlStandards.jsx'
const workbench = 'src/dev-workbench/'
const demoEntry = /^src\/(?:mocks\/|dev-workbench\/(?:erp-preview\/|components\/Dev(?:ControlStandards|UI.*(?:Examples?|Guide)|ProductImagePreviewExample|InteractionExamples)\.jsx$))/u

function resolveImport(files, file, source) {
  if (source === 'antd') return source
  if (!source || !/^(?:@\/|\.|\/src\/)/u.test(source)) return null
  const base = source.startsWith('@/') ? `src/${source.slice(2)}`
    : source.startsWith('/') ? source.slice(1) : path.join(path.dirname(file), source)
  return ['', '.js', '.jsx', '.mjs', '/index.js', '/index.jsx', '/index.mjs']
    .map((suffix) => base + suffix).find((candidate) => files.has(candidate))
}

function inspect(text, file) {
  const { program } = parse(text, { sourceType: 'module', plugins: ['jsx'], createImportExpressions: true })
  const imports = []
  const definitions = new Map()
  const aliases = new Map()
  const local = new Map()
  const registered = new Set()
  const add = (node, name, forwarded) => imports.push({ source: node.value, line: node.loc.start.line, name, forwarded })
  for (const node of program.body) {
    if (node.type === 'ImportDeclaration') {
      if (!node.specifiers.length) add(node.source, '')
      for (const item of node.specifiers) {
        const name = item.imported?.name ?? (item.type === 'ImportDefaultSpecifier' ? 'default' : '*')
        add(node.source, name)
        aliases.set(item.local.name, imports.at(-1))
      }
    }
    if (node.type === 'ExportAllDeclaration') add(node.source, '*', '*')
    if (node.type === 'ExportDefaultDeclaration') {
      definitions.set('default', node.declaration.id?.name ?? node.declaration.name ?? path.parse(file).name)
    }
    if (node.type === 'ExportNamedDeclaration') {
      const name = node.declaration?.id?.name
      if (name) definitions.set(name, name)
      for (const variable of node.declaration?.declarations ?? []) {
        if (variable.id.name) definitions.set(variable.id.name, variable.id.name)
      }
      for (const item of node.specifiers) {
        if (node.source) add(node.source, item.local?.name ?? '*', item.exported.name)
        else if (aliases.has(item.local.name)) imports.push({ ...aliases.get(item.local.name), forwarded: item.exported.name })
        else definitions.set(item.exported.name, item.local.name)
      }
    }
  }

  const names = new Set(definitions.values())
  const labels = new Map()
  const bindings = file === catalog || file.endsWith('/DevUIFeedbackExamples.jsx') ? sampleBindings(program, aliases) : new Map()
  function visit(node, parent, owner) {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) visit(child, parent, owner)
      return
    }
    const name = node.id?.name
    const component = name && /^[A-Z]/u.test(name) && (node.type === 'FunctionDeclaration' || node.type === 'VariableDeclarator') ? name : owner
    if (component && file.endsWith('.jsx')) collectControlLabel(labels, component, node, parent)
    if (node.type === 'ImportExpression' && node.source.type === 'StringLiteral') add(node.source, '*')
    if (names.has(node.name) && !local.has(node.name) &&
      (node.type === 'JSXIdentifier' || node.type === 'Identifier') &&
      parent.id !== node && parent.type !== 'ExportDefaultDeclaration' && parent.type !== 'ExportSpecifier' &&
      !(parent.type === 'MemberExpression' && parent.property.name === 'displayName')) {
      local.set(node.name, node.loc.start.line)
    }
    if (file === catalog && node.type === 'ObjectProperty') {
      if (node.key.name === 'component' && node.value.type === 'StringLiteral') registered.add(node.value.value)
      if (node.key.name === 'componentRefs' && node.value.type === 'ArrayExpression') {
        for (const item of node.value.elements) registered.add(item.value)
      }
    }
    for (const key of Object.keys(node)) if (key !== 'loc') visit(node[key], node, component)
  }
  visit(program)
  return { imports, definitions, local, registered, labels, bindings }
}

// 从不同入口到达同一个模块时，正式路径优先。演示引用不能把共享组件变成控制台专用。
export function scanComponentUsage(root, cache = new Map()) {
  const files = new Set(globSync('src/**/*.{js,mjs,jsx}', { cwd: root })
    .filter((file) => !/\.(?:test|spec)\.|\/__tests__\//u.test(file)).sort())
  const read = (file) => readFileSync(path.join(root, file), 'utf8')
  const modules = new Map()
  for (const file of cache.keys()) if (!files.has(file)) cache.delete(file)
  for (const file of files) {
    if (!cache.has(file)) cache.set(file, inspect(read(file), file))
    const parsed = cache.get(file)
    const edges = parsed.imports.map((item) => ({
      ...item, target: resolveImport(files, file, item.source),
    })).filter((item) => item.target)
    modules.set(file, { ...parsed, edges })
  }

  const roots = new Set()
  for (const html of globSync('*.html', { cwd: root })) {
    for (const [, entry] of read(html).matchAll(/<script\b[^>]*\bsrc=["']\/(src\/[^"']+)["']/gu)) {
      if (!files.has(entry)) throw new Error(`找不到入口 ${entry}`)
      roots.add(entry)
    }
  }
  if (!roots.size) throw new Error('未找到前端入口')
  const scopes = new Map()
  const priority = { erp: 3, workbench: 2, demo: 1 }
  function reach(file, scope) {
    if (file === 'antd') return
    const next = demoEntry.test(file) ? 'demo' : scope
    if (priority[scopes.get(file)] >= priority[next]) return
    scopes.set(file, next)
    for (const { target } of modules.get(file).edges) {
      reach(target, next === 'erp' && target.startsWith(workbench) ? 'workbench' : next)
    }
  }
  for (const entry of roots) reach(entry, entry.startsWith(workbench) ? 'workbench' : 'erp')

  const references = new Map()
  const external = new Set()
  function record(target, name, caller, seen = new Set()) {
    const key = `${target}#${name}`
    if (seen.has(key)) return
    seen.add(key)
    if (!references.has(key)) references.set(key, new Map())
    const refs = references.get(key)
    if (!refs.has(caller.file)) refs.set(caller.file, caller)
    if (target === 'antd') {
      external.add(name)
      return
    }
    for (const edge of modules.get(target).edges) {
      if (!edge.forwarded) continue
      if (edge.forwarded === name || edge.forwarded === '*' || name === '*') {
        record(edge.target, edge.name === '*' ? name : edge.name, caller, seen)
      }
    }
  }
  for (const [file, scope] of scopes) {
    for (const { target, name, line, forwarded } of modules.get(file).edges) {
      if (!forwarded && name) record(target, name, { file, line, scope })
    }
  }

  const unused = []
  const components = new Map()
  function collect(file, key, name, localLine) {
    const calls = new Map(references.get(`${file}#*`))
    for (const [caller, call] of references.get(`${file}#${key}`) ?? []) calls.set(caller, call)
    if (!calls.size && localLine && scopes.has(file)) {
      calls.set(file, { file, line: localLine, scope: scopes.get(file) })
    }
    if (!components.has(name)) components.set(name, [])
    components.get(name).push({ file, calls: [...calls.values()], labels: [...(modules.get(file)?.labels.get(name) ?? [])] })
    return calls.size
  }
  for (const [file, { definitions, local }] of modules) {
    const jsx = file.endsWith('.jsx')
    if (jsx && !scopes.has(file)) {
      const names = new Set([...definitions.values()].filter((name) => /^[A-Z]/u.test(name)))
      if (!names.size) names.add(path.parse(file).name)
      for (const name of names) unused.push({ file, name })
    }
    for (const [key, name] of definitions) {
      if (!name || !/^[A-Z]|^use[A-Z]|^(?:notification|message)$/u.test(name)) continue
      const count = collect(file, key, name, local.get(name))
      if (!count && jsx && scopes.has(file) && !roots.has(file) && /^[A-Z][a-zA-Z0-9]*[a-z]/u.test(name)) {
        unused.push({ file, name })
      }
    }
  }
  for (const name of external) collect('antd', name, name)
  return { components, unused, scopes, sampleLabels: buildSampleLabels(modules, catalog), registered: modules.get(catalog)?.registered ?? new Set() }
}
