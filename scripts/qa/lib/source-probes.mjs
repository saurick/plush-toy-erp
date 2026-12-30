import { readFileSync, realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dispatcher, documentContract, documentHosts, documentProbes, productionAnchor, productionDocument, routesFile } from '../../docs/document-contracts.mjs'
import { DOCUMENT_INVENTORY_PATH, isWorkbenchDocumentPath, listInventoryDocuments } from '../../docs/workbench-documents.mjs'
import { extractMarkdownHeadings } from '../../../web/src/common/components/markdown/anchors.mjs'
import { inspectProjectSkillExecutionGuides } from '../../../web/src/dev-workbench/config/devProjectSkills.mjs'
import { markdownLinkTargets, stripFencedCode } from './markdown-links.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const { parse } = createRequire(new URL('../../../web/package.json', import.meta.url))('@babel/parser')

function readSources(directory) {
  const base = realpathSync(directory)
  const cache = new Map()
  return file => {
    if (cache.has(file)) return cache.get(file)
    const target = path.resolve(base, file)
    if (path.relative(base, target) !== file || !target.startsWith(base + path.sep) ||
        realpathSync(target) !== target || !statSync(target).isFile()) throw new Error('来源路径无效')
    const source = readFileSync(target, 'utf8')
    cache.set(file, source)
    return source
  }
}

function jsExports(source) {
  const { program } = parse(source, { sourceType: 'module', plugins: ['jsx'] })
  const names = new Map()
  for (const node of program.body) {
    if (node.type === 'ExportDefaultDeclaration') names.set('default', null)
    if (node.type !== 'ExportNamedDeclaration') continue
    const declaration = node.declaration
    if (declaration?.id) names.set(declaration.id.name, null)
    for (const item of declaration?.declarations ?? []) {
      if (item.id.type === 'Identifier') names.set(item.id.name, item.init?.value)
    }
    for (const spec of node.specifiers) names.set(spec.exported.name, null)
  }
  return names
}

// 限定为仓内直接声明和分发器的字符串 case。丢弃注释，字符串内部不能伪造声明。
function goText(source) {
  return source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|\x60[^\x60]*\x60|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/gu,
    token => /^"[\w.]+"/u.test(token) ? token : ' ')
}

function goBody(source, name) {
  const pattern = /^func (?:\(\w+ \*?(\w+)\) )?(\w+)\([^{]*\{/gmu
  const matches = [...source.matchAll(pattern)].filter(([, receiver, method]) =>
    (receiver ? receiver + '.' + method : method) === name)
  if (matches.length !== 1) throw new Error('Go 方法缺失或不唯一 ' + name)
  const start = matches[0].index + matches[0][0].length
  let depth = 1
  for (let i = start; i < source.length; i++) {
    if (source[i] === '{') depth++
    if (source[i] === '}' && --depth === 0) return source.slice(start, i)
  }
  throw new Error('方法体不完整')
}

function dispatchCases(source, handler, argument) {
  const body = goBody(goText(source), 'jsonrpcDispatcher.' + handler)
  const chunks = body.split(new RegExp('\\bswitch\\s+' + argument + '\\s*\\{', 'u'))
  if (chunks.length !== 2) throw new Error('缺少唯一分发语句 ' + handler)
  const cases = new Map()
  let depth = 1
  for (const [token, labels, call] of chunks[1].matchAll(/[{}]|\bcase\s+((?:"\w+"\s*,\s*)*"\w+")\s*:\s*return\s+(?:id,\s*)?\w+\.(\w+)\(/gu)) {
    if (token === '{') depth++
    if (token === '}' && --depth === 0) break
    if (depth !== 1 || !labels) continue
    for (const [, key] of labels.matchAll(/"(\w+)"/gu)) {
      if (cases.has(key)) throw new Error('分发重复 ' + key)
      cases.set(key, call)
    }
  }
  return cases
}

function checkDeclaration(source, probe) {
  const code = goText(source)
  if (probe.value === undefined) return Boolean(goBody(code, probe.name))
  const constants = [...code.matchAll(/^const\s+(?:\(([\s\S]*?)^\)|([^\n]+))/gmu)]
    .flatMap(match => (match[1] ?? match[2]).split('\n'))
    .map(line => /^\s*(\w+)\s*=\s*"([\w.]+)"\s*$/u.exec(line))
    .filter(match => match?.[1] === probe.name)
  return constants.length === 1 && constants[0][2] === probe.value
}

export function probeInspector(read) {
  const registered = new Set([...jsExports(read(routesFile))]
    .filter(([name, value]) => name.endsWith('_ROUTE') && value?.startsWith('/__dev'))
    .map(([, value]) => value))
  const known = to => typeof to === 'string' && registered.has(to.split(/[?#]/u)[0])
  const rpc = new Map()
  function methods(probe) {
    const key = [probe.domain, probe.handler, probe.file].join(':')
    if (!rpc.has(key)) {
      const domains = dispatchCases(read(dispatcher), 'Handle', 'url')
      if (domains.get(probe.domain) !== probe.handler) throw new Error('RPC 域与分发目标不符')
      rpc.set(key, dispatchCases(read(probe.file), probe.handler, 'method'))
    }
    return rpc.get(key)
  }
  function check(document, probe) {
    const { kind, name } = probe
    switch (kind) {
      case 'route': return known(name)
      case 'file': return read(probe.file).length > 0
      case 'markdown.anchor': {
        const headings = extractMarkdownHeadings(read(document), [1, 2, 3, 4, 5, 6])
        return headings.filter(h => h.id === name || h.aliases.includes(name)).length === 1
      }
      case 'skill.step': {
        const guide = inspectProjectSkillExecutionGuides(read(document))
        const topic = guide.topics.find(t => t.id === probe.topic)
        return !guide.errors.length && topic?.check.status === 'ok' && topic.nodes.some(node => node.id === name)
      }
      case 'js.export': return jsExports(read(probe.file)).has(name)
      case 'permission':
      case 'ent.table': return Boolean(probe.value) && checkDeclaration(read(probe.file), probe)
      case 'go.symbol': return checkDeclaration(read(probe.file), probe)
      case 'rpc.method': return methods(probe).has(name)
      default: throw new Error('未登记的探针类型 ' + kind)
    }
  }
  return { check, known, methods }
}

export function unknownBusinessRoutes(source, known) {
  const links = markdownLinkTargets(source)
  const inline = stripFencedCode(source).match(/\/__dev\/[A-Za-z0-9_/.-]+/gu) ?? []
  return [...new Set([...links, ...inline].filter(to => to.startsWith('/__dev/') && !known(to)))]
}

export function inspectSourceProbes(directory = root) {
  const read = readSources(directory)
  const inspector = probeInspector(read)
  const inventory = listInventoryDocuments(read(DOCUMENT_INVENTORY_PATH)).filter(d => isWorkbenchDocumentPath(d.path))
  const documents = new Set(inventory.filter(d => !d.bookmark).map(d => d.path))
  const issues = []
  const counts = {}
  const checks = []
  const roles = {}
  let supplements = 0
  for (const { label, to } of Object.values(documentHosts)) {
    if (!inspector.known(to)) issues.push(label + ' 未登记宿主 ' + to)
  }
  for (const document of documents) {
    const { contractRole, ssotHost, probeCount } = documentContract(document)
    roles[contractRole] = (roles[contractRole] ?? 0) + 1
    if (!inspector.known(ssotHost.to)) issues.push(document + ' 宿主失效')
    if (document.endsWith('/SKILL.md') && !documentProbes[document]?.some(p => p.kind === 'skill.step')) issues.push(document + ' 缺少步骤探针')
    if (probeCount && !read(document).trim()) issues.push(document + ' 缺少正文')
    if (contractRole === 'host-supplement' && document.startsWith('docs/business/')) {
      supplements++
      for (const to of unknownBusinessRoutes(read(document), inspector.known)) issues.push(document + ' 未登记路由 ' + to)
    }
  }
  for (const [document, probes] of Object.entries(documentProbes)) {
    if (!documents.has(document)) issues.push(document + ' 未登记为正文')
    for (const probe of probes) {
      counts[probe.kind] = (counts[probe.kind] ?? 0) + 1
      const check = { document, ...probe, status: 'passed' }
      checks.push(check)
      try {
        if (!inspector.check(document, probe)) throw new Error('目标不匹配')
      } catch (error) {
        check.status = 'failed'
        issues.push([document, probe.kind, probe.file, probe.name, error.message].filter(Boolean).join(' · '))
      }
    }
  }
  // 双向核对，避免只测已有条目时漏掉新方法。
  const probes = documentProbes[productionDocument].filter(p => p.kind === 'rpc.method')
  const source = read(productionDocument)
  const headings = extractMarkdownHeadings(source, [1, 2, 3, 4, 5, 6], { includeSourceLine: true })
  const start = headings.find(h => h.id === productionAnchor || h.aliases.includes(productionAnchor))
  if (start && probes.length && !checks.some(c => c.kind === 'rpc.method' && c.status === 'failed')) {
    const end = headings.find(h => h.sourceLine > start.sourceLine && h.level <= start.level)
    const section = stripFencedCode(source).split('\n').slice(start.sourceLine, end?.sourceLine).join('\n')
    const rows = [...section.matchAll(/^\|\s*\x60(\w+)\x60\s*\|/gmu)].map(m => m[1])
    const actual = inspector.methods(probes[0])
    for (const method of new Set([...actual.keys(), ...rows])) {
      if (!actual.has(method) || !probes.some(p => p.name === method) || rows.filter(m => m === method).length !== 1) issues.push(productionDocument + ' 方法登记缺失、重复或已退役 ' + method)
    }
  }
  return { status: issues.length ? 'failed' : 'passed', documents: documents.size, bound: Object.keys(documentProbes).length,
    roles, supplements, probes: checks.length, counts, checks, issues }
}
