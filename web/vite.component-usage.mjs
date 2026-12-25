import path from 'node:path'
import { scanComponentUsage } from './scripts/componentUsage.mjs'

const id = 'virtual:plush-component-usage'
const resolved = `\0${id}`

export function componentUsagePlugin() {
  const cache = new Map()
  let root
  return {
    name: 'plush-component-usage',
    configResolved(config) { root = config.root },
    resolveId(source) { return source === id ? resolved : null },
    configureServer(server) {
      // 只有再次读取样例模块时才重新生成，编辑其它业务页不触发整站刷新。
      server.watcher.on('all', (event, file) => {
        const relative = path.relative(root, file)
        if (!/^(?:src\/.*\.(?:jsx?|mjs)|[^/]+\.html)$/u.test(relative)) return
        cache.delete(relative)
        const module = server.moduleGraph.getModuleById(resolved)
        if (module) server.moduleGraph.invalidateModule(module)
      })
    },
    load(source) {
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
