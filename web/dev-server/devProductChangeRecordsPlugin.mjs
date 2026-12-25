import { createChangeUploads } from './productChangeUploads.mjs'
import { createChangeTraceReader } from './productChangeTrace.mjs'
import { PRODUCT_CHANGE_API, PRODUCT_CHANGE_FILE_API, PRODUCT_CHANGE_UPLOAD_API, PRODUCT_CHANGE_TRACE_API, ProductChangeError } from '../src/dev-workbench/config/devProductCoreChangeRecords.mjs'
import { createProductChangeStore } from './devProductChangeDatabase.mjs'
import { isDevWorkbenchRequest, isLocalNetworkReadRequest, isSameOriginRequest, readJsonBody } from './devServerSecurity.mjs'

const CHANGE_REQUEST_BYTES = 8 * 1024 * 1024

function send(response, status, payload) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(JSON.stringify(payload))
}

async function sendFile(request, response, store) {
  const params = new URL(request.url, 'http://localhost').searchParams
  const preview = params.get('preview') === '1'
  if (!params.has('id') || params.size !== (preview ? 2 : 1)) throw new ProductChangeError('invalid')
  const file = await store.file(params.get('id'))
  if (!file) return send(response, 404, { code: 'missing' })
  const inline = preview && (file.type.startsWith('image/') || file.type === 'application/pdf')
  const name = encodeURIComponent(file.name).replace(/'/gu, '%27')
  response.writeHead(200, {
    'content-type': file.type,
    'content-length': file.body.length,
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${name}`,
    'x-content-type-options': 'nosniff',
    'cross-origin-resource-policy': 'same-origin',
    'content-security-policy': "default-src 'none'; frame-ancestors 'self'",
    'cache-control': 'private, no-store',
    'referrer-policy': 'no-referrer',
  })
  response.end(file.body)
}

export function createDevProductChangeRecordsPlugin({ projectRoot, store = createProductChangeStore(), trace = createChangeTraceReader({ projectRoot, localOnly: true }) } = {}) {
  return {
    name: 'plush-dev-product-changes',
    configureServer(server) {
      const uploads = createChangeUploads()
      server.httpServer?.once('close', () => {
        void uploads.close()
        store.close().catch(() => {})
      })
      server.middlewares.use(async (request, response, next) => {
        const path = request.url?.split('?')[0]
        if (![PRODUCT_CHANGE_API, PRODUCT_CHANGE_TRACE_API, PRODUCT_CHANGE_FILE_API, PRODUCT_CHANGE_UPLOAD_API].includes(path)) return next()
        if (path === PRODUCT_CHANGE_UPLOAD_API && request.method !== 'POST') {
          response.setHeader('allow', 'POST')
          return send(response, 405, { code: 'invalid' })
        }
        if (path !== PRODUCT_CHANGE_API && path !== PRODUCT_CHANGE_UPLOAD_API && request.method !== 'GET') {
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
          if (path === PRODUCT_CHANGE_UPLOAD_API) return send(response, 200, await uploads.receive(request))
          if (path === PRODUCT_CHANGE_FILE_API) {
            // 局域网 HTTP 可能没有 Fetch Metadata，此时仍要求通过既有同源来源校验。
            const site = request.headers['sec-fetch-site']
            if (site !== 'same-origin' && !(site === undefined && request.headers.referer && isLocalNetworkReadRequest(request))) {
              return send(response, 403, { code: 'forbidden' })
            }
            return await sendFile(request, response, store)
          }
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
          if (request.method === 'GET') return send(response, 200, { records: await store.list(), supportsFiles: true })
          const body = await readJsonBody(request, { maxBytes: CHANGE_REQUEST_BYTES, label: 'product changes' })
            .catch(() => { throw new ProductChangeError('invalid') })
          if (body?.action === 'import') return send(response, 200, await store.importLegacy(body.records))
          return send(response, 200, { record: await uploads.save(body, store) })
        } catch (error) {
          const code = error instanceof ProductChangeError ? error.code : 'unavailable'
          const status = code === 'unavailable' ? 503 : ['conflict', 'requestConflict'].includes(code) ? 409 : 400
          return send(response, status, { code })
        }
      })
    },
  }
}
