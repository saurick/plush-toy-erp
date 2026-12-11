import { readFile } from 'node:fs/promises'
import {
  ERP_DESIGN_PREVIEW_DOCUMENT,
  isERPDesignPreviewDocument,
} from '../src/dev-workbench/config/devERPDesignPreview.mjs'
import { isDevWorkbenchRequest } from './devServerSecurity.mjs'

const entry = new URL(`..${ERP_DESIGN_PREVIEW_DOCUMENT}`, import.meta.url)

export const erpDesignPreviewHeaders = {
  'cache-control': 'no-store',
  'referrer-policy': 'same-origin',
  'content-security-policy': [
    "default-src 'none'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    "connect-src 'none'",
    "frame-ancestors 'self'",
    "form-action 'none'",
    "base-uri 'none'",
    // React forms receive submit events, while form-action blocks document submissions.
    'sandbox allow-scripts allow-same-origin allow-forms',
  ].join('; '),
}

export function blocksERPDesignPreviewRequest(request, pathname) {
  const referer = URL.parse(request.headers.referer ?? '')
  if (!referer || !isERPDesignPreviewDocument(referer.pathname)) return false
  return (
    !['GET', 'HEAD'].includes(request.method) ||
    (request.headers['sec-fetch-mode'] === 'navigate' &&
      !isERPDesignPreviewDocument(pathname)) ||
    /^\/(?:rpc|templates|__dev\/api)(?:\/|$)/u.test(pathname)
  )
}

export function createERPDesignPreviewPagePlugin() {
  return {
    name: 'plush-dev-erp-design-preview',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const url = URL.parse(request.url, 'http://localhost')
        if (!url) return next()
        if (blocksERPDesignPreviewRequest(request, url.pathname)) {
          response.writeHead(403).end()
          return
        }
        if (!isERPDesignPreviewDocument(url.pathname)) return next()
        if (
          !['GET', 'HEAD'].includes(request.method) ||
          !isDevWorkbenchRequest(request)
        ) {
          response.writeHead(404).end()
          return
        }
        try {
          const html = await server.transformIndexHtml(
            ERP_DESIGN_PREVIEW_DOCUMENT,
            await readFile(entry, 'utf8')
          )
          response.writeHead(200, {
            'content-type': 'text/html; charset=utf-8',
            ...erpDesignPreviewHeaders,
          })
          response.end(request.method === 'HEAD' ? undefined : html)
        } catch (error) {
          next(error)
        }
      })
    },
  }
}
