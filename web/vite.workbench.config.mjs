import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { loadDevPorts } from '../scripts/dev-ports.mjs'
import { normalizeAPIOrigin } from '../scripts/local-runtime-preflight-core.mjs'
import { resolveDevBrowserLaunchEnv, shouldSuppressDevBrowser } from './scripts/openDevBrowser.js'
import { resolveERPHMRClientPort, resolveWorkbenchDevPort } from './scripts/localPort.mjs'
import { DEV_ERP_PERMISSION_ROUTE, devERPFrontendURL } from './src/dev-workbench/config/devRoutes.mjs'
import { ERP_DESIGN_PREVIEW_DOCUMENT } from './src/dev-workbench/config/devERPDesignPreview.mjs'
import { componentUsagePlugin } from './vite.component-usage.mjs'
import { createDevDocsMetadataPlugin } from './vite.docs.mjs'
import { workbenchBuildIdentityPlugin } from './vite.workbench-identity.mjs'
import {
  DEV_WORKBENCH_PLUGIN_MODULE,
  createDevBrowserPolicy,
  createDevLinkedDependencyAssets,
  createDevLocalhostOriginNormalizer,
  createDevResolvedPortGuard,
  resolveERPViteCacheDir,
} from './vite.shared.mjs'

const root = import.meta.dirname
const projectRoot = path.resolve(root, '..')
const entry = path.join(root, 'workbench.html')
const resolve = { alias: { '@': path.join(root, 'src') } }

function createLocalWorkbenchPagePlugin(erpWebPort, isDevWorkbenchRequest) {
  const erpEntry = path.join(root, 'index.html')
  return {
    name: 'plush-local-workbench-page',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        let url
        let file
        try {
          const origin = new URL(`http://${request.headers.host || '127.0.0.1'}`)
          url = new URL(request.url || '/', origin)
          if (url.origin !== origin.origin) {
            response.writeHead(400).end()
            return
          }
          file = decodeURIComponent(url.pathname)
        } catch {
          response.writeHead(400).end()
          return
        }
        if (['GET', 'HEAD'].includes(request.method) && file === DEV_ERP_PERMISSION_ROUTE && isDevWorkbenchRequest(request)) {
          response.writeHead(302, { location: devERPFrontendURL(url, erpWebPort), 'cache-control': 'no-store' }).end()
          return
        }
        if (file === '/index.html' ||
            file.startsWith('/@fs/') && path.resolve('/', file.slice('/@fs/'.length)) === erpEntry) {
          response.writeHead(404).end()
          return
        }
        next()
      })
      return () => {
        server.middlewares.use(async (request, response, next) => {
          if (!['GET', 'HEAD'].includes(request.method)) return next()
          const { pathname } = new URL(request.url || '/', 'http://localhost')
          if (pathname === '/') {
            response.writeHead(302, { location: '/__dev', 'cache-control': 'no-store' })
            response.end()
            return
          }
          if (!/^\/__dev(?:\/|$)/u.test(pathname) || /^\/__dev\/(?:api|auth)(?:\/|$)/u.test(pathname)) return next()
          try {
            const html = await server.transformIndexHtml(request.url, await readFile(entry, 'utf8'))
            response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
            response.end(request.method === 'HEAD' ? undefined : html)
          } catch (error) {
            next(error)
          }
        })
      }
    },
  }
}

async function createLocalWorkbenchConfig(mode, command) {
  const {
    createDevWorkbenchServePlugins,
    createERPDesignPreviewPagePlugin,
    normalizeDevHttpsOrigin, isDevWorkbenchRequest,
  } = await import(DEV_WORKBENCH_PLUGIN_MODULE)
  const ports = loadDevPorts(projectRoot)
  const port = resolveWorkbenchDevPort(ports, process.env.ERP_VITE_PORT)
  const erpWebPort = ports.auxStart
  const apiOrigin = normalizeAPIOrigin(process.env.API_ORIGIN || `http://127.0.0.1:${ports.http}`)
  const env = loadEnv(mode, root, '')
  const workbenchAccess = env.PLUSH_DEV_WORKBENCH_ACCESS || 'local'
  const workbenchHttpsOrigin = normalizeDevHttpsOrigin(env.PLUSH_DEV_HTTPS_ORIGIN)
  Object.assign(process.env, resolveDevBrowserLaunchEnv())
  const suppressBrowserOpen = shouldSuppressDevBrowser()

  return {
    root,
    resolve,
    define: { 'import.meta.env.PLUSH_LOCAL_ERP_WEB_PORT': erpWebPort },
    appType: 'custom',
    cacheDir: resolveERPViteCacheDir(root, 'workbench', mode, port),
    plugins: [
      createDevBrowserPolicy(suppressBrowserOpen),
      createDevLocalhostOriginNormalizer(port),
      createDevResolvedPortGuard(port),
      createDevLinkedDependencyAssets(),
      createDevDocsMetadataPlugin(),
      componentUsagePlugin(),
      react(),
      createERPDesignPreviewPagePlugin(),
      ...createDevWorkbenchServePlugins({
        command,
        mode,
        projectRoot,
        apiOrigin,
        workbenchAccess,
        workbenchHttpsOrigin,
        allowCustomerDraftCreation: true,
        devCustomerKey: 'yoyoosun',
        localWorkbench: true,
      }),
      createLocalWorkbenchPagePlugin(erpWebPort, isDevWorkbenchRequest),
    ],
    server: {
      host: workbenchAccess === 'private-network' || workbenchHttpsOrigin ? '0.0.0.0' : '127.0.0.1',
      port,
      strictPort: true,
      allowedHosts: workbenchHttpsOrigin ? [new URL(workbenchHttpsOrigin).hostname] : [],
      open: suppressBrowserOpen ? false : `http://127.0.0.1:${port}/__dev`,
      hmr: {
        host: process.env.ERP_VITE_HMR_HOST?.trim() || undefined,
        clientPort: process.env.ERP_VITE_HMR_CLIENT_PORT?.trim()
          ? resolveERPHMRClientPort(process.env.ERP_VITE_HMR_CLIENT_PORT, port)
          : undefined,
      },
      proxy: {
        '/rpc': { target: apiOrigin, changeOrigin: true },
        '/templates': { target: apiOrigin, changeOrigin: true },
      },
    },
  optimizeDeps: { entries: ['workbench.html', ERP_DESIGN_PREVIEW_DOCUMENT.slice(1)] },
  }
}

const artifactConfig = {
  root,
  resolve,
  define: {
    'import.meta.env.PLUSH_STANDALONE_WORKBENCH': true,
  },
  plugins: [react(), createDevDocsMetadataPlugin(), componentUsagePlugin(), workbenchBuildIdentityPlugin(projectRoot)],
  build: {
    outDir: 'build-workbench',
    sourcemap: false,
    reportCompressedSize: false,
    rollupOptions: {
      input: [entry, path.join(root, ERP_DESIGN_PREVIEW_DOCUMENT)],
      output: {
        // The authenticated server exposes this one icon before login.
        assetFileNames: (asset) => asset.names.includes('favicon-dev.svg')
          ? 'favicon-dev.svg'
          : 'assets/[name]-[hash][extname]',
      },
    },
  },
}

export default defineConfig(({ command, mode, isPreview }) =>
  command === 'serve' && mode === 'development' && !isPreview
    ? createLocalWorkbenchConfig(mode, command)
    : artifactConfig
)
