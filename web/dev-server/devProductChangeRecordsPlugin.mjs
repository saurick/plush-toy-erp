import { PRODUCT_CHANGE_API, ProductChangeError } from '../src/dev-workbench/config/devProductCoreChangeRecords.mjs'
import { createProductChangeStore } from './devProductChangeDatabase.mjs'
import { isDevWorkbenchRequest, isSameOriginRequest, readJsonBody } from './devServerSecurity.mjs'

const CHANGE_REQUEST_BYTES = 8 * 1024 * 1024

function send(response, status, payload) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(JSON.stringify(payload))
}

export function createDevProductChangeRecordsPlugin({ store = createProductChangeStore() } = {}) {
  return {
    name: 'plush-dev-product-changes',
    configureServer(server) {
      server.httpServer?.once('close', () => { store.close().catch(() => {}) })
      server.middlewares.use(async (request, response, next) => {
        if (request.url?.split('?')[0] !== PRODUCT_CHANGE_API) return next()
        if (!['GET', 'POST'].includes(request.method)) {
          response.setHeader('allow', 'GET, POST')
          return send(response, 405, { code: 'invalid' })
        }
        if (!isDevWorkbenchRequest(request) || request.method === 'POST' && !isSameOriginRequest(request)) {
          return send(response, 403, { code: 'forbidden' })
        }
        try {
          if (request.method === 'GET') return send(response, 200, { records: await store.list() })
          const body = await readJsonBody(request, { maxBytes: CHANGE_REQUEST_BYTES, label: 'product changes' })
            .catch(() => { throw new ProductChangeError('invalid') })
          if (body?.action === 'import') return send(response, 200, await store.importLegacy(body.records))
          return send(response, 200, { record: await store.save(body) })
        } catch (error) {
          const code = error instanceof ProductChangeError ? error.code : 'unavailable'
          const status = code === 'unavailable' ? 503 : ['conflict', 'requestConflict'].includes(code) ? 409 : 400
          return send(response, status, { code })
        }
      })
    },
  }
}
