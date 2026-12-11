import { readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import { isFileServingAllowed } from 'vite'
import {
  DOCUMENT_INVENTORY_PATH,
  isWorkbenchDocumentPath,
  listInventoryDocuments,
  readWorkbenchBookmarks,
} from '../scripts/docs/workbench-documents.mjs'
import { getDevDocsTitleMetadata } from './src/dev-workbench/config/devDocs.mjs'

const CATALOG_MODULE = 'virtual:plush-workbench-documents'
const CATALOG_ID = `\0${CATALOG_MODULE}`
const DOC_METADATA_QUERY = '?dev-doc-meta'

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
  return new Map(entries.filter(Boolean))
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

// Keep document titles searchable before the corresponding body is requested.
export function createDevDocsMetadataPlugin() {
  let devServer
  let build = false
  let root
  let webRoot
  let inventory
  let catalog
  const getCatalog = () => catalog ??= readCatalog(root, inventory)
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
      server.middlewares.use(async (request, response, next) => {
        const file = resolveMarkdownRequestFile(request.url, webRoot, root)
        if (!file) return next()
        try {
          if ((await getCatalog()).has(file)) return next()
          response.writeHead(403).end()
        } catch (error) {
          next(error)
        }
      })
    },
    resolveId(id) {
      if (id === CATALOG_MODULE) return CATALOG_ID
      return null
    },
    handleHotUpdate({ file, server, modules }) {
      if (file !== inventory) return
      catalog = undefined
      const catalogModule = server.moduleGraph.getModuleById(CATALOG_ID)
      return catalogModule ? [...new Set([...modules, catalogModule])] : modules
    },
    async load(id) {
      if (id !== CATALOG_ID && !id.endsWith(`.md${DOC_METADATA_QUERY}`)) return null
      const approved = await getCatalog()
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
      if (!approved.has(file) || (devServer && !isFileServingAllowed(file, devServer))) {
        throw new Error('Document is outside Vite serving permissions')
      }
      this.addWatchFile(file)
      const source = await readFile(file, 'utf8')
      const { title, titleAliases } = getDevDocsTitleMetadata(source, file)
      const bookmarks = approved.get(file).bookmark ? readWorkbenchBookmarks(source) : null
      const sourceURL = build
        ? `import.meta.ROLLUP_FILE_URL_${this.emitFile({
            type: 'asset',
            name: `${path.basename(file)}.txt`,
            source,
          })}`
        : JSON.stringify(`/@fs/${file}`)
      return `export default {
        title: ${JSON.stringify(title)},
        titleAliases: ${JSON.stringify(titleAliases)},
        bookmarks: ${JSON.stringify(bookmarks)},
        loadSource: async () => {
          const response = await fetch(${sourceURL});
          if (!response.ok) throw new Error('Document request failed');
          return response.text();
        }
      }`
    },
  }
}
