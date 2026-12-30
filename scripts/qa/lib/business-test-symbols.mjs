import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BUSINESS_RULES, businessTestKey } from './business-rule-catalog.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const parser = createRequire(new URL('../../../web/package.json', import.meta.url))('@babel/parser')
const digest = (source) => createHash('sha256').update(source).digest('hex')
const targets = BUSINESS_RULES.flatMap((rule) => rule.tests)

export function webTestNames(source) {
  const { program } = parser.parse(source, { sourceType: 'module', plugins: ['jsx'] })
  const names = []
  const bindings = new Set()
  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration' || statement.source.value !== 'node:test') continue
    for (const item of statement.specifiers) {
      if (item.type === 'ImportDefaultSpecifier' || ['test', 'it'].includes(item.imported?.name)) bindings.add(item.local.name)
    }
  }
  for (const statement of program.body) {
    const call = statement.expression
    if (call?.type !== 'CallExpression' || call.callee.type !== 'Identifier' || !bindings.has(call.callee.name)) continue
    const [title, options] = call.arguments
    const callback = call.arguments.at(-1)
    if (![2, 3].includes(call.arguments.length) ||
        !['Identifier', 'ArrowFunctionExpression', 'FunctionExpression'].includes(callback.type)) continue
    if (call.arguments.length === 3 && (options.type !== 'ObjectExpression' || options.properties.some((prop) =>
      prop.type !== 'ObjectProperty' || prop.computed ||
      ['skip', 'todo'].includes(prop.key?.name ?? prop.key?.value) && prop.value?.value !== false))) continue
    if (title.type === 'StringLiteral') names.push(title.value)
    if (title.type === 'TemplateLiteral' && !title.expressions.length) names.push(title.quasis[0].value.cooked)
  }
  return names
}

// Go receives bytes, never filenames to open. Only QA and local Vite startup invoke the compiler.
export function goTestNames(sources) {
  return new Promise((resolve, reject) => {
    const child = execFile('go', ['run', '-buildvcs=false', path.join(import.meta.dirname, 'business-test-symbols.go')],
      { cwd: root, timeout: 60000, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, GOTOOLCHAIN: 'local', GOPROXY: 'off', GOWORK: 'off' } },
      (error, output) => {
        if (error) return reject(error)
        try { resolve(JSON.parse(output)) } catch (cause) { reject(cause) }
      })
    child.stdin.on('error', reject)
    child.stdin.end(JSON.stringify(sources))
  })
}

function readTest(base, file) {
  if (!/^(?:server\/(?:[\w.-]+\/)*[\w.-]+_test\.go|web\/(?:[\w.-]+\/)*[\w.-]+\.test\.m?js)$/u.test(file) ||
      path.normalize(file) !== file) throw new Error('测试路径无效')
  const absolute = path.resolve(base, file)
  if (realpathSync(absolute) !== absolute) throw new Error('测试路径不能重定向')
  return readFileSync(absolute, 'utf8')
}

export async function indexBusinessTests(base = root, tests = targets) {
  const index = new Map()
  const go = {}
  for (const file of new Set(tests.map((test) => test.file))) {
    let source
    try { source = readTest(base, file) } catch { continue }
    const row = { digest: digest(source), names: [] }
    if (file.endsWith('.go')) go[file] = source
    else row.names = webTestNames(source)
    index.set(file, row)
  }
  if (Object.keys(go).length) {
    for (const [file, names] of Object.entries(await goTestNames(go))) index.get(file).names = names
  }
  return index
}

// Recheck bytes before reusing the startup snapshot. A changed test needs fresh AST evidence.
export function verifyBusinessTests(index, tests = targets, base) {
  const problems = []
  const verified = new Set()
  const files = new Map()
  const invalid = new Set()
  const checked = new Map()
  for (const test of tests) {
    const { file, gate, name } = test
    const key = businessTestKey(test)
    const web = gate === 'web'
    if (!checked.has(file)) {
      let row = index.get(file)
      if (base && row) {
        try { if (digest(readTest(base, file)) !== row.digest) row = null } catch { row = null }
      }
      checked.set(file, row)
    }
    const row = checked.get(file)
    const owner = JSON.stringify([file, gate])
    if ((!web && !['server', 'postgres'].includes(gate)) || web !== file.startsWith('web/') ||
        test.package !== (web ? file : path.posix.dirname(file)) ||
        (files.has(key) && files.get(key) !== owner) ||
        row?.names.filter((item) => item === name).length !== 1) {
      invalid.add(key)
      problems.push(`具名测试缺失、跳过、重复或归属不符：${file} → ${key}`)
    } else verified.add(key)
    files.set(key, owner)
  }
  for (const key of invalid) verified.delete(key)
  return { problems: [...new Set(problems)], verified }
}
