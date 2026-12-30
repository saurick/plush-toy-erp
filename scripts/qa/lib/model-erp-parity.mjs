import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { verifyDesktopRoutes } from '../../../web/scripts/test/erpRoutes.mjs'
import { auditBusinessFormulasAgainstDoc } from '../../../web/src/dev-workbench/config/devBusinessFormulas.mjs'
import { registeredCommandRequests } from '../../../web/src/dev-workbench/config/devBusinessCommandBindings.mjs'
import {
  bindingReferences,
  summarizeModelErpParity,
} from '../../../web/src/dev-workbench/config/devModelErpBindings.mjs'

const root = new URL('../../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

// 分发层可能通过匿名嵌入获得方法。只认实际接收者或其嵌入链，排除测试替身和同名方法。
function goDeclarations() {
  const methods = new Map()
  const embedded = new Map()
  const dir = 'server/internal/biz/'
  for (const file of readdirSync(new URL(dir, root), { recursive: true })) {
    if (!file.endsWith('.go') || file.endsWith('_test.go')) continue
    const source = read(dir + file).replace(/\/\*[\s\S]*?\*\/|\x60[^\x60]*\x60/g, '')
    for (const [, receiver, method] of source.matchAll(/^func \(\w+ \*?(\w+Usecase)\) (\w+)\(/gm)) {
      methods.set(`${receiver}.${method}`, dir + file)
    }
    for (const [, receiver, body] of source.matchAll(/^type (\w+Usecase) struct \{([^}]*)\}/gm)) {
      embedded.set(
        receiver,
        [...body.matchAll(/^\s*\*?(\w+Usecase)\s*$/gm)].map((m) => m[1])
      )
    }
  }
  function resolve(target, seen = new Set()) {
    if (methods.has(target)) return methods.get(target)
    if (seen.has(target)) return null
    seen.add(target)
    const [receiver, method] = target.split('.')
    const matches = (embedded.get(receiver) || [])
      .map((type) => resolve(`${type}.${method}`, seen))
      .filter(Boolean)
    return matches.length === 1 ? matches[0] : null
  }
  return resolve
}

export async function verifyErpSources({ bindings, chains, reverse }) {
  const problems = []
  const resolve = goDeclarations()
  const targets = new Set(registeredCommandRequests().map((r) => r.target))
  const references = new Map(bindings.map((b) => [b.id, new Set(bindingReferences(b))]))
  const keys = new Set(chains.map((chain) => `chain:${chain.key}`))
  for (const [key, positions] of Object.entries(reverse)) {
    for (const position of positions) {
      if (keys.has(position) || position.startsWith('scene:')) continue
      if (!references.get(position)?.has(key)) problems.push(`失效反向引用：${key} → ${position}`)
    }
  }
  const schemas = new Map()
  const pages = new Set(chains.map((chain) => chain.erpEntry?.path))
  const sourceRefs = new Set()
  for (const b of bindings) {
    for (const item of b.erpEntry) pages.add(item?.path)
    for (const ref of b.sourceRefs) sourceRefs.add(ref)
    for (const method of b.goTarget) targets.add(method)
    for (const { path, table } of b.storage.schemas) {
      if (!schemas.has(path)) {
        const type =
          existsSync(new URL(path, root)) && read(path).match(/^type (\w+) struct\s*\{\s*ent\.Schema/m)?.[1]
        const name = type && type.toLowerCase()
        const file = `server/internal/data/model/ent/${name}/${name}.go`
        const model = name && existsSync(new URL(file, root)) ? read(file) : ''
        schemas.set(path, model?.match(/^\s*Table\s*=\s*"([^"]+)"/m)?.[1])
      }
      if (schemas.get(path) !== table) problems.push(`Ent 表不符：${b.id} → ${path} → ${table}`)
    }
    for (const key of references.get(b.id)) {
      if (!reverse[key]?.includes(b.id)) problems.push(`缺少反向引用：${key} → ${b.id}`)
    }
  }
  problems.push(...await verifyDesktopRoutes(pages))
  for (const ref of sourceRefs) if (!existsSync(new URL(ref, root))) problems.push(`失效来源：${ref}`)
  const goSources = {}
  for (const target of targets) {
    goSources[target] = resolve(target)
    if (!goSources[target]) problems.push(`未找到 Go 方法：${target}`)
  }
  return { problems: [...new Set(problems)], goSources, routes: pages.size, schemas: schemas.size }
}

export async function auditModelErpParity(catalog, library, composition) {
  const report = summarizeModelErpParity(catalog, library, composition)
  const { bindings, chains, reverse, ...summary } = report
  const sources = await verifyErpSources({ bindings, chains, reverse })
  const { formulasVerified, formulasTotal, forbiddenDerivations, problems } = auditBusinessFormulasAgainstDoc(read('docs/business/业务公式与计算口径.md'))
  return { ...summary, ...sources, formulasVerified, formulasTotal, forbiddenDerivations,
    problems: [...summary.problems, ...sources.problems, ...problems], chains, reverse }
}
