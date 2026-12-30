import { readFileSync, readdirSync, realpathSync } from 'node:fs'
import path from 'node:path'

// 分发层可能通过匿名嵌入获得方法。只认实际接收者或其嵌入链，排除测试替身和同名方法。
export function goDeclarations(root) {
  const read = (file) => {
    const target = path.resolve(root, file)
    if (realpathSync(target) !== target) throw new Error('Go 来源路径无效')
    return readFileSync(target, 'utf8')
  }
  const methods = new Map()
  const embedded = new Map()
  const dir = 'server/internal/biz/'
  for (const file of readdirSync(path.resolve(root, dir), { recursive: true })) {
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
