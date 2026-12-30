import { BUSINESS_RULES } from './business-rule-catalog.mjs'

// 同一选择器供暂存快照、affected、推送短检查和 CI 使用。按引用路径选取，也覆盖删改前的文件。
export const SCENE_MAPPING_TESTS = [
  'scripts/qa/business-map.test.mjs',
  'scripts/qa/lib/business-test-symbols.test.mjs',
  'scripts/qa/business-rule-catalog.test.mjs',
  'web/src/dev-workbench/config/devBusinessScenes.test.mjs',
]
const namedTests = new Set(BUSINESS_RULES.flatMap(({ tests }) => tests.map(({ file }) => file)))

export function isSceneMappingInput(file) {
  return namedTests.has(file) || SCENE_MAPPING_TESTS.includes(file) ||
    /^scripts\/qa\/lib\/(?:business-test-symbols\.(?:go|mjs)|model-(?:erp-parity|go-sources)\.mjs)$/u.test(file) ||
    file === 'web/src/dev-workbench/config/devModelErpBindings.mjs' ||
    file === 'server/internal/biz/workflow_task_catalog.json' ||
    file === 'web/src/common/utils/workflowRouteRole.mjs' ||
    /^web\/src\/dev-workbench\/config\/(?:devBusiness(?:Chain\w+|Scenes|Composition|CommandBindings|Rules)|devSceneActionMapping|devProductionCycleEvidence|devFlow(?:StateCatalog|ActionRules|Proposal)|devFulfillment(?:Relations|Subflow)|devFactLedgerCatalog|devDecision\w+|(?:rpcInspection|runtimeProcessTopology)\.generated)\.mjs$/u.test(file) ||
    file === 'web/dev-server/devFlowTrials.mjs' || file === 'web/src/dev-workbench/pages/DevFlowExplorerPage.jsx' ||
    /^web\/src\/dev-workbench\/components\/flow-state\/(?:SceneActionMapping|BusinessScenarioMap|BusinessSceneLanes|BusinessFlowReceipt)\.jsx$/u.test(file) ||
    /^web\/src\/common\/consts\/(?:(?:rpcMethods|permissions|sourceActionPermissions|workflowTaskDiscovery|statuses)\.generated|purchaseSourceActions|purchaseReceiptSteps)\.mjs$/u.test(file) ||
    /^scripts\/qa\/(?:business-map|transaction-production-cycle-browser|lib\/(?:scene-mapping-gate|production-cycle-map|business-rule-catalog))\.mjs$/u.test(file) ||
    /^server\/internal\/(?:service\/jsonrpc_[\w]+|biz\/(?:customer_process_contracts|production_wip|operational_fact[\w]*|inventory_operation|purchase_\w+|sales_order\w*))(?<!_test)\.go$/u.test(file)
}

if (process.argv[1] === import.meta.filename && process.argv.slice(2).some(isSceneMappingInput)) {
  process.stdout.write(SCENE_MAPPING_TESTS.join('\n'))
}
