import { CUSTOMER_TRIAL_133_CONFIG_REVISION, CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION } from '../../../scripts/qa/manual-acceptance-target-policy.mjs'
import { MANUAL_ACCEPTANCE_CORE_CONTRACT } from '../../../scripts/qa/manual-acceptance-core-contract.mjs'
import { DATA_PREPARATION_PROFILE_SEMANTIC_DIGESTS } from '../../dev-server/devDataPreparationPlugin.mjs'
import { projectDataPreparationAcceptancePlan } from '../../src/dev-workbench/config/devDataPreparation.mjs'

export function dataPreparationSummary({
  repository, acceptancePlan, configRevision, profiles, currentOperations = [],
}) {
  return {
    kind: 'plush.dev-data-preparation-summary',
    status: 'success',
    generatedAt: '2026-07-29T02:00:00.000Z',
    repository,
    acceptancePlan: projectDataPreparationAcceptancePlan(acceptancePlan),
    fullAcceptance: { currentStatus: 'missing', receipts: [], unreadableCount: 0 },
    datasetContract: {
      kind: 'plush.dev-data-environment-contract',
      datasetKey: 'yoyoosun-manual-acceptance',
      dataVersion: MANUAL_ACCEPTANCE_CORE_CONTRACT.dataVersion,
      runId: MANUAL_ACCEPTANCE_CORE_CONTRACT.runId,
      semanticDigest: DATA_PREPARATION_PROFILE_SEMANTIC_DIGESTS['full-acceptance'],
      profileSemanticDigests: { ...DATA_PREPARATION_PROFILE_SEMANTIC_DIGESTS },
      simulatedOnly: true,
      realCustomerImport: false,
      unitCount: MANUAL_ACCEPTANCE_CORE_CONTRACT.units.length,
      warehouseCount: 4,
      customerTrial133: {
        target: 'customer-trial-133',
        deploymentTarget: 'demo-133',
        databaseName: 'plush_erp_demo_v1',
        databaseLifecycle: 'long-lived-registered-target',
        minimumMigration:
          MANUAL_ACCEPTANCE_CORE_CONTRACT.customerTrial133.minimumMigration,
        configRevision:
          CUSTOMER_TRIAL_133_CONFIG_REVISION,
        configProductVersion:
          CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
      },
    },
    target: {
      scenarioDemo: {
        status: 'available',
        safeTarget: '共享开发库业务场景（固定身份）',
        databaseName: 'plush_erp',
        migrationVersion:
          MANUAL_ACCEPTANCE_CORE_CONTRACT.customerTrial133.minimumMigration,
        customerConfigRevision:
          configRevision,
        customerConfigProductVersion: 'local-customer-package-test-apply',
        targetFingerprint: '9'.repeat(64),
      },
      scenarioDemo133: {
        status: 'not_proven',
        safeTarget: 'customer-trial-133:plush_erp_demo_v1',
        databaseName: 'plush_erp_demo_v1',
        migrationVersion:
          MANUAL_ACCEPTANCE_CORE_CONTRACT.customerTrial133.minimumMigration,
        customerConfigRevision:
          CUSTOMER_TRIAL_133_CONFIG_REVISION,
        customerConfigProductVersion:
          CUSTOMER_TRIAL_133_CONFIG_PRODUCT_VERSION,
        targetFingerprint: '7'.repeat(64),
      },
      fullAcceptance: {
        status: 'available',
        safeTarget: '专用隔离验收库',
        databaseName: 'isolated-per-run',
        migrationVersion: 'not-proven',
        customerConfigRevision: 'not-proven',
        customerConfigProductVersion: 'not-proven',
        targetFingerprint: 'e'.repeat(64),
      },
    },
    profiles,
    currentOperations,
    historicalOperations: [],
    unresolvedOperations: [],
    issues: [],
    boundaries: {
      developmentOnly: true,
      browserTargetInputAllowed: false,
      browserShellAccess: false,
      arbitraryPathInputAllowed: false,
      fullAcceptanceAutomaticCleanup: true,
      customerUAT: false,
    },
  }
}
