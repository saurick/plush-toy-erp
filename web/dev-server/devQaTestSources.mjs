import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { constants, globSync } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import path from 'node:path'
import { parse } from '@babel/parser'
import { discoverNodeTests } from '../../scripts/qa/run-node-tests.mjs'
import { discoverWebUnitTests } from '../scripts/runUnitTests.mjs'

const MAX_FILE_BYTES = 2 * 1024 * 1024
const INDEX_REUSE_MS = 30_000
const SOURCE_BATCH_SIZE = 24
const RESULT_PAGE_SIZE = 25
const SOURCE_PAGE_SIZE = 64
const CASE_TYPES = ['all', 'go', 'web', 'scripts', 'browser']
const SOURCE_ID = /^[a-z0-9]{24}$/u
const SOURCE_FINGERPRINT = /^[a-f0-9]{64}$/u
const SOURCE_MISSING = new Set(['ENOENT', 'ENOTDIR', 'ELOOP'])
const TEST_METHODS = new Set(['test', 'it', 'describe', 'suite'])

function indexError(status, message) {
  return Object.assign(new Error(message), { status })
}

function staticName(node) {
  if (node?.type === 'StringLiteral') return node.value
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked
  return ''
}

function memberName(node) {
  return node?.computed ? staticName(node.property) : node?.property?.name
}

function isNodeTestModule(node) {
  return node?.type === 'CallExpression' && node.callee.name === 'require'
    && staticName(node.arguments[0]) === 'node:test'
}

function jsTestBindings(body) {
  const calls = new Map()
  const namespaces = new Set()
  for (const statement of body) {
    if (statement.type === 'ImportDeclaration' && statement.source.value === 'node:test') {
      for (const specifier of statement.specifiers) {
        if (specifier.type === 'ImportNamespaceSpecifier') namespaces.add(specifier.local.name)
        else if (specifier.type === 'ImportDefaultSpecifier') calls.set(specifier.local.name, 'test')
        else if (TEST_METHODS.has(specifier.imported.name)) calls.set(specifier.local.name, specifier.imported.name)
      }
    }
    if (statement.type !== 'VariableDeclaration') continue
    for (const { id, init } of statement.declarations) {
      if (!isNodeTestModule(init)) continue
      if (id.type === 'Identifier') {
        calls.set(id.name, 'test')
        namespaces.add(id.name)
      }
      if (id.type === 'ObjectPattern') {
        for (const property of id.properties) {
          if (TEST_METHODS.has(property.key?.name) && property.value?.type === 'Identifier') {
            calls.set(property.value.name, property.key.name)
          }
        }
      }
    }
  }
  return { calls, namespaces }
}

function jsCaseKind(callee, bindings, contexts) {
  if (callee?.type === 'Identifier') return bindings.calls.get(callee.name)
  if (callee?.type !== 'MemberExpression') return ''
  const name = memberName(callee)
  if (bindings.namespaces.has(callee.object.name) && TEST_METHODS.has(name)) return name
  if (contexts.has(callee.object.name) && name === 'test') return 'test'
  return ['skip', 'todo', 'only'].includes(name) ? jsCaseKind(callee.object, bindings, contexts) : ''
}

function astChildren(node) {
  return Object.values(node).flatMap((value) => Array.isArray(value) ? value : [value])
    .filter((value) => value && typeof value.type === 'string')
}

export function findJavaScriptTests(source) {
  const { program } = parse(source, { sourceType: 'unambiguous', plugins: ['jsx'], attachComment: false })
  const bindings = jsTestBindings(program.body)
  const pending = [{ node: program, contexts: new Set() }]
  const directCases = []
  while (pending.length) {
    const { node, contexts } = pending.pop()
    const kind = node.type === 'CallExpression' ? jsCaseKind(node.callee, bindings, contexts) : ''
    const callback = kind ? node.arguments.find((argument) =>
      ['ArrowFunctionExpression', 'FunctionExpression'].includes(argument.type)) : null
    if (kind === 'test' || kind === 'it') {
      const argument = node.arguments[0]
      const name = staticName(argument)
      directCases.push({
        title: name || (argument ? source.slice(argument.start, argument.end).split('\n')[0].slice(0, 160) : '匿名测试'),
        line: node.loc.start.line,
        column: node.loc.start.column + 1,
        dynamic: !name,
      })
    }
    for (const child of astChildren(node)) {
      const context = child === callback ? callback.params[0]?.name : undefined
      pending.push({ node: child, contexts: context ? new Set([...contexts, context]) : contexts })
    }
  }
  return directCases.sort((left, right) => left.line - right.line)
}

export function findGoTests(source) {
  return source.split('\n').flatMap((line, index) => {
    const match = /^func\s+((?:Test|Fuzz|Example|Benchmark)(?:[\p{Lu}\d_][\p{L}\d_]*|))\s*\(/u.exec(line)
    if (!match || match[1] === 'TestMain') return []
    return [{ title: match[1], line: index + 1 }]
  })
}

async function readIndexedFile(root, file) {
  const target = await realpath(path.join(root, file))
  if (target !== path.join(root, file)) throw indexError(404, '测试源码不在登记范围内')
  const handle = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const stats = await handle.stat()
    if (!stats.isFile() || stats.size > MAX_FILE_BYTES) throw indexError(413, '测试源码超出只读范围')
    const buffer = Buffer.alloc(stats.size + 1)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    if (bytesRead > MAX_FILE_BYTES || bytesRead !== stats.size) throw indexError(409, '测试源码已变化，请重新读取')
    return buffer.toString('utf8', 0, bytesRead)
  } finally {
    await handle.close()
  }
}

function fileIndexEntry(file, kind) {
  return { file, kind, source: createHash('sha256').update(file).digest('hex').slice(0, 24) }
}

const fingerprint = (text) => createHash('sha256').update(text).digest('hex')
const workflowRegistry = 'web/scripts/style-l1/scenarios.mjs'

function browserScenarioLines(source, byName, file) {
  const matches = source.matchAll(/\bname:\s*(['"])([a-z0-9_-]+)\1/gu)
  for (const match of matches) {
    const entry = byName.get(match[2])
    if (entry && !entry.origin) {
      entry.origin = { ...file, line: source.slice(0, match.index).split('\n').length }
    }
  }
}

async function browserCases(root, files) {
  const registry = { ...fileIndexEntry(workflowRegistry, 'browser'), version: fingerprint(await readIndexedFile(root, workflowRegistry)) }
  const { createStyleL1Scenarios } = await import('../scripts/style-l1/scenarios.mjs')
  const scenarios = createStyleL1Scenarios({ assert, path, outputDir: '' })
  const byName = new Map(scenarios.map(({ name }) => [name, { title: name }]))
  for (const file of globSync('web/scripts/style-l1/*.mjs', { cwd: root }).sort()) {
    if (file.endsWith('.test.mjs')) continue
    const source = await readIndexedFile(root, file)
    browserScenarioLines(source, byName, { ...fileIndexEntry(file, 'browser'), version: fingerprint(source) })
  }
  return [...byName.values()].map(({ title, origin }) => {
    const entry = origin || registry
    files.set(entry.source, entry)
    return { ...entry, title, line: origin?.line || 1, catalogOnly: !origin }
  })
}

async function buildFileIndex(root) {
  const [scripts, web] = await Promise.all([
    discoverNodeTests(path.join(root, 'scripts')),
    discoverWebUnitTests(path.join(root, 'web')),
  ])
  const go = globSync('server/**/*_test.go', { cwd: root, exclude: ['server/**/vendor/**'] })
  const testFiles = [
    ...go.map((file) => fileIndexEntry(file, 'go')),
    ...web.map((file) => fileIndexEntry(`web/${file}`, 'web')),
    ...scripts.map((file) => fileIndexEntry(path.relative(root, file), 'scripts')),
  ].sort((left, right) => left.file.localeCompare(right.file))
  const files = new Map()
  const items = []
  const unavailable = []
  for (let offset = 0; offset < testFiles.length; offset += SOURCE_BATCH_SIZE) {
    const batch = testFiles.slice(offset, offset + SOURCE_BATCH_SIZE)
    const indexed = await Promise.all(batch.map(async (file) => {
      try {
        const text = await readIndexedFile(root, file.file)
        const item = { ...file, version: fingerprint(text) }
        files.set(file.source, item)
        let cases
        try {
          cases = file.kind === 'go' ? findGoTests(text) : findJavaScriptTests(text)
        } catch {
          unavailable.push(file.file)
          cases = []
        }
        return cases.length ? cases.map((entry) => ({ ...item, ...entry }))
          : [{ ...item, title: path.basename(file.file), line: 1, catalogOnly: true }]
      } catch {
        unavailable.push(file.file)
        return []
      }
    }))
    items.push(...indexed.flat())
  }
  let browserAvailable = true
  try {
    items.push(...await browserCases(root, files))
  } catch {
    browserAvailable = false
  }
  return { files, items, unavailable: unavailable.length, browserAvailable }
}

function readQuery(params, allowed) {
  if ([...params.keys()].some((key) => !allowed.includes(key) || params.getAll(key).length !== 1)) {
    throw indexError(400, '测试源码查询参数无效')
  }
}

function queryNumber(params, key, limit) {
  const text = params.get(key)
  if (text === null) return 1
  if (!/^\d{1,6}$/u.test(text) || Number(text) < 1 || Number(text) > limit) {
    throw indexError(400, '测试源码查询范围无效')
  }
  return Number(text)
}

export function createDevQaTestSourceIndex({ projectRoot, now = Date.now } = {}) {
  const requestedRoot = path.resolve(projectRoot || process.cwd())
  let cache = null
  let pending = null
  const readIndex = async () => {
    if (cache && now() - cache.time < INDEX_REUSE_MS) return cache
    pending ||= (async () => {
      const root = await realpath(requestedRoot)
      const index = await buildFileIndex(root)
      cache = { ...index, root, time: now() }
      return cache
    })().finally(() => { pending = null })
    return pending
  }
  return {
    async list(params) {
      readQuery(params, ['kind', 'q', 'page'])
      const kind = params.get('kind') || 'all'
      const query = (params.get('q') || '').trim().toLocaleLowerCase()
      if (!CASE_TYPES.includes(kind) || query.length > 200) throw indexError(400, '测试用例查询参数无效')
      const index = await readIndex()
      const words = query.split(/\s+/u).filter(Boolean)
      const allItems = index.items.filter((item) => {
        if (kind !== 'all' && item.kind !== kind) return false
        if (!words.length) return true
        const lookup = `${item.title} ${item.file}`.toLocaleLowerCase()
        return words.every((word) => lookup.includes(word))
      })
      const page = Math.min(queryNumber(params, 'page', 25_000), Math.max(1, Math.ceil(allItems.length / RESULT_PAGE_SIZE)))
      const start = (page - 1) * RESULT_PAGE_SIZE
      return {
        kind: 'plush.dev-testing-source-index',
        items: allItems.slice(start, start + RESULT_PAGE_SIZE),
        total: allItems.length,
        page,
        pageSize: RESULT_PAGE_SIZE,
        unavailable: index.unavailable,
        browserAvailable: index.browserAvailable,
      }
    },
    async read(params) {
      readQuery(params, ['source', 'line', 'version'])
      const id = params.get('source') || ''
      if (!SOURCE_ID.test(id)) throw indexError(404, '测试源码不在登记范围内')
      const version = params.get('version') || ''
      if (!SOURCE_FINGERPRINT.test(version)) throw indexError(400, '缺少所选源码的目录版本')
      const requestedLine = queryNumber(params, 'line', 300_000)
      const index = await readIndex()
      const file = index.files.get(id)
      if (!file) throw indexError(404, '测试源码不在登记范围内')
      try {
        const text = await readIndexedFile(index.root, file.file)
        if (version !== file.version || version !== fingerprint(text)) {
          cache = null
          throw indexError(409, '测试源码已变化，请重新读取目录并定位用例')
        }
        const lines = text.split(/\r?\n/u)
        const line = Math.min(requestedLine, lines.length)
        const from = Math.max(1, line - 6)
        const show = lines.slice(from - 1, from - 1 + SOURCE_PAGE_SIZE)
        return { ...file, line, from, totalLines: lines.length, rows: show.map((value) => value.slice(0, 1_000)) }
      } catch (error) {
        if (SOURCE_MISSING.has(error?.code)) throw indexError(404, '测试源码已移除，请重新读取目录')
        throw error
      }
    },
  }
}
