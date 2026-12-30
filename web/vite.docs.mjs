import { createHash } from 'node:crypto'
import { readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import { isFileServingAllowed } from 'vite'
import { documentContract } from '../scripts/docs/document-contracts.mjs'
import {
  DOCUMENT_INVENTORY_PATH,
  isWorkbenchDocumentPath,
  listInventoryDocuments,
  readWorkbenchBookmarks,
} from '../scripts/docs/workbench-documents.mjs'
import { getDevDocsTitleMetadata } from './src/dev-workbench/config/devDocs.mjs'
import { createDocumentInspector, generatorUses, isRegular, publicDocumentStatus, readVerification, SYNC_RECEIPT } from '../scripts/docs/document-sync.mjs'

const CATALOG_MODULE = 'virtual:plush-workbench-documents'
const CATALOG_ID = `\0${CATALOG_MODULE}`
const DOC_METADATA_QUERY = '?dev-doc-meta'
const versionOf = (source) => createHash('sha256').update(source).digest('hex')

async function readCatalog(root, inventory) {
  const documents = listInventoryDocuments(await readFile(inventory, 'utf8'))
    .filter((document) => isWorkbenchDocumentPath(document.path))
  const entries = await Promise.all(documents.map(async (document) => {
    const file = path.join(root, document.path)
    try {
      // An exported source package can omit full-repository customer documents.
      // Catalog entries only publish files that exist under their registered path.
      return await realpath(file) === file ? [file, document] : null
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
  }))
  const catalog = new Map(entries.filter(Boolean))
  return { catalog, paths: new Set(documents.map((entry) => entry.path)) }
}

function resolveMarkdownRequestFile(requestURL, webRoot, root) {
  let pathname
  try {
    pathname = decodeURIComponent(new URL(requestURL ?? '/', 'http://localhost').pathname)
  } catch {
    return null
  }
  if (!/\.md$/iu.test(pathname)) return null
  const file = pathname.startsWith('/@fs/')
    ? path.resolve('/', pathname.slice('/@fs/'.length))
    : path.resolve(webRoot, `.${pathname}`)
  return file.startsWith(`${root}${path.sep}`) ? file : null
}

// 模型只检查入口与调用关系。按生成模块的结构选取字段，避免在 Vite 进程执行前端源码。
export function modelCallSource(source, parse) {
  const declaration = parse(source).body.find((node) =>
    node.type === 'ExportNamedDeclaration' && node.declaration?.declarations?.[0]?.id.name === 'RpcInspection'
  )
  function fields(node) {
    if (node?.callee?.object?.name !== 'Object' || node.callee.property.name !== 'freeze' ||
        node.arguments[0]?.type !== 'ObjectExpression') throw new Error('RPC inspection structure changed')
    return node.arguments[0].properties
  }
  const key = (field) => source.slice(field.key.start, field.key.end)
  const domains = fields(declaration?.declaration.declarations[0].init).map((domain) => {
    const methods = fields(domain.value).map((method) => {
      const selected = fields(method.value).filter((item) => ['entry', 'sequence'].includes(key(item)))
      if (selected.length !== 2) throw new Error('RPC inspection entry or sequence missing')
      return `${key(method)}:{${selected.map((item) => source.slice(item.start, item.end)).join(',')}}`
    })
    return `${key(domain)}:{${methods.join(',')}}`
  })
  return `export const RpcInspection = {${domains.join(',')}}`
}

// Keep document titles searchable before the corresponding body is requested.
export function createDevDocsMetadataPlugin() {
  let devServer
  let build = false
  let root
  let webRoot
  let inventory
  let catalog
  const dependencies = new Map()
  const watching = new Set()
  const getCatalog = () => catalog ??= readCatalog(root, inventory)
  function relatedModules(file) {
    const relative = path.relative(root, file)
    const ids = []
    for (const [id, sources] of dependencies) {
      if (sources.has(file) ||
          (id.endsWith(`/server/docs/api.md${DOC_METADATA_QUERY}`) && generatorUses('api', relative)) ||
          (id.includes('/server/docs/database/') && generatorUses('dictionary', relative))) ids.push(id)
    }
    if (file === inventory || isWorkbenchDocumentPath(relative)) {
      catalog = undefined
      ids.push(CATALOG_ID)
    }
    return ids.map((id) => devServer.moduleGraph.getModuleById(id)).filter(Boolean)
  }
  return {
    name: 'plush-dev-docs-metadata',
    enforce: 'pre',
    async configResolved(config) {
      build = config.command === 'build'
      webRoot = await realpath(config.root)
      root = path.dirname(webRoot)
      inventory = path.join(root, DOCUMENT_INVENTORY_PATH)
    },
    configureServer(server) {
      devServer = server
      server.watcher.add(inventory)
      // 附属来源只在 Node 侧监听，不能作为浏览器模块导入。首次生成回执、删除和恢复也会使元数据失效。
      const refresh = (file) => {
        const modules = relatedModules(file)
        for (const loaded of modules) server.moduleGraph.invalidateModule(loaded)
        if (modules.length) server.reloadModule(modules[0]).catch((error) => server.config.logger.error(error.message))
      }
      server.watcher.on('add', refresh).on('unlink', refresh)
      server.httpServer?.once('close', () => {
        server.watcher.off('add', refresh).off('unlink', refresh)
      })
      server.middlewares.use(async (request, response, next) => {
        const file = resolveMarkdownRequestFile(request.url, webRoot, root)
        if (!file) return next()
        try {
          if (!(await getCatalog()).catalog.has(file) || !isFileServingAllowed(file, server) || !isRegular(file)) {
            response.writeHead(403).end()
            return
          }
          const version = request.headers['if-match']
          if (version === undefined) return next()
          const source = await readFile(file)
          if (`"${versionOf(source)}"` !== version) {
            response.writeHead(412).end()
            return
          }
          response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ETag: version }).end(source)
        } catch (error) {
          next(error)
        }
      })
    },
    resolveId(id) {
      if (id === CATALOG_MODULE) return CATALOG_ID
      return null
    },
    handleHotUpdate({ file, modules }) {
      const affected = relatedModules(file)
      return affected.length ? [...new Set([...modules, ...affected])] : modules
    },
    transform(source, id) {
      if (id !== path.join(webRoot, 'src/dev-workbench/config/rpcInspection.generated.mjs?model-calls')) return null
      return { code: modelCallSource(source, (code) => this.parse(code)), map: null }
    },
    async load(id) {
      if (id !== CATALOG_ID && !id.endsWith(`.md${DOC_METADATA_QUERY}`)) return null
      const { catalog: approved, paths } = await getCatalog()
      if (id === CATALOG_ID) {
        this.addWatchFile(inventory)
        const imports = []
        const properties = []
        for (const [file, document] of approved) {
          const name = `document${imports.length}`
          imports.push(`import ${name} from ${JSON.stringify(`${file}${DOC_METADATA_QUERY}`)}`)
          properties.push(`${JSON.stringify(document.path)}: ${name}`)
        }
        return `${imports.join('\n')}\nexport default {\n${properties.join(',\n')}\n}`
      }
      const file = id.slice(0, -DOC_METADATA_QUERY.length)
      if (!approved.has(file) || (devServer && !isFileServingAllowed(file, devServer)) || await realpath(file) !== file) {
        throw new Error('Document is outside Vite serving permissions')
      }
      this.addWatchFile(file)
      const source = await readFile(file, 'utf8')
      const { title, titleAliases } = getDevDocsTitleMetadata(source, file)
      const document = approved.get(file)
      const bookmarks = document.bookmark ? readWorkbenchBookmarks(source) : null
      const sources = new Set()
      const watch = (target) => {
        if (!devServer || target === file) return
        sources.add(target)
        if (!watching.has(target) && (isRegular(target) || target === path.join(root, SYNC_RECEIPT))) {
          watching.add(target)
          devServer.watcher.add(target)
        }
      }
      const inspect = createDocumentInspector({
        root,
        approved: paths,
        watch,
        verification: !build && document.path.startsWith('server/docs/') ? readVerification(root, watch) : null,
      })
      const sync = bookmarks ? null : publicDocumentStatus(inspect(document.path, source))
      if (devServer) dependencies.set(id, sources)
      const sourceURL = build
        ? `import.meta.ROLLUP_FILE_URL_${this.emitFile({
            type: 'asset',
            name: `${path.basename(file)}.txt`,
            source,
          })}`
        : JSON.stringify(`/@fs/${file}`)
      const requestOptions = build ? '' : `, { headers: { 'If-Match': '${JSON.stringify(versionOf(source))}' } }`
      return `export default {
        title: ${JSON.stringify(title)},
        titleAliases: ${JSON.stringify(titleAliases)},
        bookmarks: ${JSON.stringify(bookmarks)},
        contract: ${JSON.stringify(documentContract(document.path))},
        sync: ${JSON.stringify(sync)},
        loadSource: async () => {
          const response = await fetch(${sourceURL}${requestOptions});
          if (!response.ok) throw new Error('Document request failed');
          return response.text();
        }
      }`
    },
  }
}
