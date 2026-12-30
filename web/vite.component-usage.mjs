import path from 'node:path'
import { scanComponentUsage } from './scripts/componentUsage.mjs'
import { diagramUsageInventory } from './scripts/style-l1/diagramGeometrySources.mjs'

const figures = 'virtual:plush-figure-usage'
const figureModule = `\0${figures}`
const id = 'virtual:plush-component-usage'
const resolved = `\0${id}`

export function componentUsagePlugin() {
  const cache = new Map()
  let root
  return {
    name: 'plush-component-usage',
    configResolved(config) { root = config.root },
    resolveId(source) { return source === id ? resolved : source === figures ? figureModule : null },
    configureServer(server) {
      // 只有再次读取样例模块时才重新生成，编辑其它业务页不触发整站刷新。
      server.watcher.on('all', (event, file) => {
        const relative = path.relative(root, file)
        if (!/^(?:src\/.*\.(?:jsx?|mjs|tsx?)|[^/]+\.html)$/u.test(relative)) return
        cache.delete(relative)
        for (const key of [resolved, figureModule]) {
          const module = server.moduleGraph.getModuleById(key)
          if (module) server.moduleGraph.invalidateModule(module)
        }
      })
    },
    load(source) {
      if (source === figureModule) {
        const { scopes, components } = scanComponentUsage(root, cache)
        const inventory = diagramUsageInventory()
        const callers = new Map(inventory.map(({ file }) => [`src/${file}`, new Map()]))
        // 调用文件只作反查依据。共享模块可以导出多种图，不能把每个引入者都算成图形入口。
        for (const definitions of components.values()) {
          for (const { file, calls } of definitions) {
            const uses = callers.get(file)
            if (!uses) continue
            for (const call of calls) {
              if (call.file !== file && call.scope !== 'demo') uses.set(`${call.file}:${call.line}`, call)
            }
          }
        }
        const rows = inventory.map((row) => ({
          ...row,
          callers: [...callers.get(`src/${row.file}`).values()],
          scope: scopes.get(`src/${row.file}`) ?? (/\.tsx?$/u.test(row.file) ? 'unknown' : 'unused'),
        }))
        return { code: `export default ${JSON.stringify(rows)}`, map: { mappings: '' } }
      }
      if (source !== resolved) return null
      const { components, registered, unused, sampleLabels } = scanComponentUsage(root, cache)
      // 同一文件可能引入十几个控件。路径只发送一次，在样例模块载入时恢复引用关系。
      const files = new Map()
      const entries = {}
      for (const name of registered) {
        const candidates = components.get(name)
        if (candidates?.length !== 1) continue
        const [definition] = candidates
        const calls = definition.calls.map(({ file, line, scope }) => {
          if (!files.has(file)) files.set(file, files.size)
          return [files.get(file), line, scope]
        })
        entries[name] = { file: definition.file, labels: definition.labels, calls }
      }
      const data = { entries, sampleLabels, unused: unused.filter(({ name, file }) => entries[name]?.file !== file) }
      const code = `const files = ${JSON.stringify([...files.keys()])}
const index = ${JSON.stringify(data)}
for (const entry of Object.values(index.entries)) {
  entry.calls = entry.calls.map(([id, line, scope]) => ({ file: files[id], line, scope }))
}
export default index`
      return { code, map: { mappings: '' } }
    },
  }
}
