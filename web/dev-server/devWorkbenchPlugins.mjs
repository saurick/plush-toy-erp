import { EVIDENCE_WRITE_DENIED } from './devServerSecurity.mjs'
import { DEV_CHAIN_AUDIT_API } from '../src/dev-workbench/config/devBusinessChainAudit.mjs'
import { createDevPermissionRelationshipsPlugin } from './devPermissionRelationshipsPlugin.mjs'
import { createDevCustomerConfigPlugin } from './devCustomerConfigPlugin.mjs'
import { createDevCustomerImportDryRunPlugin } from './devCustomerImportDryRunPlugin.mjs'
import { createDevDatabaseMigrationPlugin } from './devDatabaseMigrationPlugin.mjs'
import { createDevDatabaseMigrationRecoveryController } from './devDatabaseMigrationRecoveryPlugin.mjs'
import { createDevDataPreparationPlugin, DEV_DATA_PREPARATION_API_PREFIX } from './devDataPreparationPlugin.mjs'
import { createDevDeliveryBridgePlugin } from './devDeliveryBridgePlugin.mjs'
import { createDevQaCoveragePlugin, DEV_QA_COVERAGE_API_PATH } from './devQaCoveragePlugin.mjs'
import { createDevBusinessChainAuditPlugin } from './devBusinessChainAuditPlugin.mjs'
import { createDevQaTestingPlugin, DEV_QA_TESTING_API_PATH } from './devQaTestingPlugin.mjs'
import { createDevQualityGatePlugin, DEV_QUALITY_GATE_API_PATH } from './devQualityGatePlugin.mjs'
import { createDevWebInstancePlugin } from './devWebInstancePlugin.mjs'
import { createDevOperatorAuthPlugin } from './devOperatorAuthPlugin.mjs'
import { createDevProjectSkillsPlugin } from './devProjectSkillsPlugin.mjs'
import { createDevSubagentPolicyPlugin } from './devSubagentPolicyPlugin.mjs'
import { createDevProductChangeRecordsPlugin } from './devProductChangeRecordsPlugin.mjs'
import { getCustomerPackageSourcePath } from '../../config/customers/index.mjs'
import {
  LOCAL_RUNTIME_PREFLIGHT_TIMEOUT_MS,
  runWebRuntimePreflight,
} from '../../scripts/local-runtime-preflight.mjs'

export { isDevWorkbenchRequest, normalizeDevHttpsOrigin } from './devServerSecurity.mjs'
export { createERPDesignPreviewPagePlugin } from './erpDesignPreviewPage.mjs'
export { ERP_DESIGN_PREVIEW_DOCUMENT } from '../src/dev-workbench/config/devERPDesignPreview.mjs'

// 日常检查只读取已有记录。正式服务仍供本机受控执行器使用，不向网页签发这些操作的会话。
export const EVIDENCE_READ_PLUGIN = 'plush-dev-evidence-reads'
export function restrictEvidenceWrites(request, response, next) {
  const { pathname } = new URL(request.url, 'http://localhost')
  const reports = /^\/__dev\/api\/(?:qa|data-preparation|customer-config|delivery)(?:\/|$)/u.test(pathname)
  const retired = /^\/__dev\/api\/(?:customer-import\/dry-run|customer-config\/(?:drafts|runtime-manifest|release-readiness))\/?$/u.test(pathname)
  if (!retired && (!reports || (['GET', 'HEAD'].includes(request.method) && !pathname.endsWith('/session')))) return next()
  response.writeHead(403, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(JSON.stringify(EVIDENCE_WRITE_DENIED))
}

export const DEV_WORKBENCH_SERVE_PLUGIN_NAMES = Object.freeze([
  'plush-dev-operator-auth',
  'plush-dev-web-instance',
  EVIDENCE_READ_PLUGIN,
  'plush-dev-customer-import-dry-run-api',
  'plush-dev-customer-config',
  'plush-dev-database-migration',
  'plush-dev-data-preparation',
  'plush-dev-qa-testing',
  'plush-dev-quality-gates',
  'plush-dev-qa-coverage',
  'plush-dev-business-chain-audit',
  'plush-dev-permission-relationships',
  'plush-dev-project-skills',
  'plush-dev-codex-subagents',
  'plush-dev-product-changes',
  'plush-dev-delivery-bridge',
])

export { resolveDevCustomerKey } from './devCustomerConfigPlugin.mjs'

// 只用于同步注册单个中间件的插件。鉴权、恢复、监听与只读守卫保留原启动顺序。
export function onFirstRequest(prefix, plugin) {
  return {
    ...plugin,
    configureServer(server) {
      let handle
      server.middlewares.use((request, response, next) => {
        const { pathname } = new URL(request.url || '/', 'http://localhost')
        if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) return next()
        if (!handle) {
          try {
            const handlers = []
            const post = plugin.configureServer({
              middlewares: { use: (handler) => handlers.push(handler) },
              ssrLoadModule: server.ssrLoadModule?.bind(server),
            })
            const [middleware] = handlers
            if (post || handlers.length !== 1 || typeof middleware !== 'function') throw new Error('unexpected middleware registration')
            handle = middleware
          } catch {
            response.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
            response.end(JSON.stringify({ message: '控制台服务初始化失败，请检查本机运行环境' }))
            return
          }
        }
        return handle(request, response, next)
      })
    },
  }
}

export function createDevWorkbenchServePlugins({
  apiOrigin,
  command,
  devCustomerKey = '',
  mode,
  projectRoot,
  recoveryMode = '',
  recoveryReason = '',
  runtimeChecks = false,
  workbenchAccess = 'local',
  workbenchHttpsOrigin = '',
  localWorkbench = false,
} = {}) {
  if (command !== 'serve' || mode !== 'development') return []
  const recovery = createDevDatabaseMigrationRecoveryController({
    mode: recoveryMode,
    reason: recoveryReason,
    apiOrigin,
    runtimeChecks,
    verifyReadiness: () =>
      runWebRuntimePreflight(
        { apiOrigin },
        {
          signal: AbortSignal.timeout(LOCAL_RUNTIME_PREFLIGHT_TIMEOUT_MS),
          writeLine: () => {},
        }
      ),
  })
  return [
    createDevOperatorAuthPlugin({
      readAccessMode: () => workbenchAccess,
      httpsOrigin: workbenchHttpsOrigin,
    }),
    createDevWebInstancePlugin({ isRecoveryActive: recovery.isActive, localWorkbench }),
    recovery.plugin,
    { name: EVIDENCE_READ_PLUGIN, configureServer(server) { server.middlewares.use(restrictEvidenceWrites) } },
    createDevCustomerImportDryRunPlugin({
      projectRoot,
    }),
    !localWorkbench && createDevCustomerConfigPlugin({
      projectRoot,
      devCustomerKey,
      packageSourcePath: getCustomerPackageSourcePath(devCustomerKey),
    }),
    createDevDatabaseMigrationPlugin({
      projectRoot,
      apiOrigin,
      onRuntimeReady: recovery.markRuntimeReady,
      isRuntimeRecoveryActive: recovery.isActive,
    }),
    onFirstRequest(DEV_DATA_PREPARATION_API_PREFIX, createDevDataPreparationPlugin({ projectRoot })),
    onFirstRequest(DEV_QA_TESTING_API_PATH, createDevQaTestingPlugin({ projectRoot, localWorkbench })),
    onFirstRequest(DEV_QUALITY_GATE_API_PATH, createDevQualityGatePlugin({ projectRoot })),
    onFirstRequest(DEV_QA_COVERAGE_API_PATH, createDevQaCoveragePlugin({ projectRoot })),
    onFirstRequest(DEV_CHAIN_AUDIT_API, createDevBusinessChainAuditPlugin({ projectRoot, localWorkbench, customerKey: devCustomerKey })),
    createDevPermissionRelationshipsPlugin({ projectRoot }),
    createDevProjectSkillsPlugin({ projectRoot }),
    localWorkbench && createDevSubagentPolicyPlugin({ localWorkbench }),
    createDevProductChangeRecordsPlugin({ projectRoot }),
    createDevDeliveryBridgePlugin({ projectRoot }),
  ].filter(Boolean)
}
