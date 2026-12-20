import { createChangeTraceReader } from './productChangeTrace.mjs'
import { PRODUCT_CHANGE_API, PRODUCT_CHANGE_TRACE_API, ProductChangeError } from '../src/dev-workbench/config/devProductCoreChangeRecords.mjs'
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

export function createDevProductChangeRecordsPlugin({ projectRoot, store = createProductChangeStore(), trace = createChangeTraceReader({ projectRoot, localOnly: true }) } = {}) {
  return {
    name: 'plush-dev-product-changes',
    configureServer(server) {
      server.httpServer?.once('close', () => { store.close().catch(() => {}) })
      server.middlewares.use(async (request, response, next) => {
        const path = request.url?.split('?')[0]
        if (path !== PRODUCT_CHANGE_API && path !== PRODUCT_CHANGE_TRACE_API) return next()
        if (path === PRODUCT_CHANGE_TRACE_API && request.method !== 'GET') {
          response.setHeader('allow', 'GET')
          return send(response, 405, { code: 'invalid' })
        }
        if (!['GET', 'POST'].includes(request.method)) {
          response.setHeader('allow', 'GET, POST')
          return send(response, 405, { code: 'invalid' })
        }
        if (!isDevWorkbenchRequest(request) || request.method === 'POST' && !isSameOriginRequest(request)) {
          return send(response, 403, { code: 'forbidden' })
        }
        try {
          if (path === PRODUCT_CHANGE_TRACE_API) {
            const params = new URL(request.url, 'http://localhost').searchParams
            const id = Number(params.get('id'))
            const version = Number(params.get('version'))
            const sha = params.get('sha') ?? ''
            if ([...params.keys()].some((key) => !['id', 'version', 'sha'].includes(key) || params.getAll(key).length !== 1) ||
                ![id, version].every((n) => Number.isSafeInteger(n) && n > 0) ||
                (params.has('sha') && !/^[a-f0-9]{40}$/u.test(sha))) throw new ProductChangeError('invalid')
            const record = await store.get(id)
            if (!record) return send(response, 404, { code: 'missing' })
            return send(response, 200, await trace(record, version, sha))
          }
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
