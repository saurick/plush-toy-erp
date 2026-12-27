import { createDevPermissionRelationshipsPlugin } from './devPermissionRelationshipsPlugin.mjs'
import { createDevCustomerConfigPlugin } from './devCustomerConfigPlugin.mjs'
import { createDevCustomerImportDryRunPlugin } from './devCustomerImportDryRunPlugin.mjs'
import { createDevDatabaseMigrationPlugin } from './devDatabaseMigrationPlugin.mjs'
import { createDevDatabaseMigrationRecoveryController } from './devDatabaseMigrationRecoveryPlugin.mjs'
import { createDevDataPreparationPlugin } from './devDataPreparationPlugin.mjs'
import { createDevDeliveryBridgePlugin } from './devDeliveryBridgePlugin.mjs'
import { createDevQaCoveragePlugin } from './devQaCoveragePlugin.mjs'
import { createDevBusinessChainAuditPlugin } from './devBusinessChainAuditPlugin.mjs'
import { createDevQaTestingPlugin } from './devQaTestingPlugin.mjs'
import { createDevQualityGatePlugin } from './devQualityGatePlugin.mjs'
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
  response.end(JSON.stringify({ status: 'blocked', message: '控制台只查阅验证记录。提交结果由 GitLab CI 提供，本机检查通过项目正式入口执行。' }))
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

export function createDevWorkbenchServePlugins({
  allowCustomerDraftCreation = false,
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
      allowDraftCreation: allowCustomerDraftCreation,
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
    createDevDataPreparationPlugin({ projectRoot }),
    createDevQaTestingPlugin({ projectRoot, localWorkbench }),
    createDevQualityGatePlugin({ projectRoot }),
    createDevQaCoveragePlugin({ projectRoot }),
    createDevBusinessChainAuditPlugin({ projectRoot }),
    createDevPermissionRelationshipsPlugin({ projectRoot }),
    createDevProjectSkillsPlugin({ projectRoot }),
    localWorkbench && createDevSubagentPolicyPlugin({ localWorkbench }),
    createDevProductChangeRecordsPlugin({ projectRoot }),
    createDevDeliveryBridgePlugin({ projectRoot }),
  ].filter(Boolean)
}
