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
import { createDevProductChangeRecordsPlugin } from './devProductChangeRecordsPlugin.mjs'
import { getCustomerPackageSourcePath } from '../../config/customers/index.mjs'
import {
  LOCAL_RUNTIME_PREFLIGHT_TIMEOUT_MS,
  runWebRuntimePreflight,
} from '../../scripts/local-runtime-preflight.mjs'

export { isDevWorkbenchRequest, normalizeDevHttpsOrigin } from './devServerSecurity.mjs'
export { createERPDesignPreviewPagePlugin } from './erpDesignPreviewPage.mjs'

export const DEV_WORKBENCH_SERVE_PLUGIN_NAMES = Object.freeze([
  'plush-dev-operator-auth',
  'plush-dev-web-instance',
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
  'plush-dev-product-changes',
  'plush-dev-delivery-bridge',
])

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
    createDevCustomerImportDryRunPlugin({
      allowDraftCreation: allowCustomerDraftCreation,
      projectRoot,
      apiOrigin,
      devCustomerKey,
    }),
    createDevCustomerConfigPlugin({
      projectRoot,
      packageSourcePath: getCustomerPackageSourcePath(devCustomerKey),
    }),
    createDevDatabaseMigrationPlugin({
      projectRoot,
      apiOrigin,
      onRuntimeReady: recovery.markRuntimeReady,
      isRuntimeRecoveryActive: recovery.isActive,
    }),
    createDevDataPreparationPlugin({ projectRoot }),
    createDevQaTestingPlugin({ projectRoot }),
    createDevQualityGatePlugin({ projectRoot }),
    createDevQaCoveragePlugin({ projectRoot }),
    createDevBusinessChainAuditPlugin({ projectRoot }),
    createDevPermissionRelationshipsPlugin({ projectRoot }),
    createDevProjectSkillsPlugin({ projectRoot }),
    createDevProductChangeRecordsPlugin(),
    createDevDeliveryBridgePlugin({ projectRoot }),
  ].filter(Boolean)
}
