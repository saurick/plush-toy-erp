import {
  DEV_BUSINESS_CHAIN_AUDIT_ROUTE,
  DEV_CUSTOMER_CONFIG_ROUTE,
  DEV_DATABASE_MIGRATION_ROUTE,
  DEV_DELIVERY_ROUTE,
  DEV_FLOW_EXPLORER_ROUTE,
  DEV_TESTING_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
  devFlowExplorerChainURL,
} from './devRoutes.mjs'

const purchaseChain = 'purchase_to_inventory'
const rejectionChain = 'purchase_quality_disposition'
const rejectionStep = 'rejected_purchase_quality:creates_fact_draft:purchase_disposition'

function destination(route, query) {
  return query ? { pathname: route, search: `?${new URLSearchParams(query)}` } : { pathname: route }
}

function rules(query) {
  return destination(DEV_TESTING_ROUTE, { view: 'coverage', coverage: 'rules', ...query })
}

export const DEV_WORKBENCH_JOURNEYS = [
  {
    key: 'purchase-rejection',
    label: '追查采购拒收',
    description: '沿到货、质检与拒收处置，核对退厂、补换和实际证据。',
    steps: [
      { label: '采购链', to: devFlowExplorerChainURL(purchaseChain) },
      {
        label: '拒收处置',
        to: devFlowExplorerChainURL(rejectionChain, 'rejected_purchase_quality'),
        detail: {
          label: '处置规则与验证',
          to: destination(DEV_FLOW_EXPLORER_ROUTE, { chain: rejectionChain, step: rejectionStep }),
        },
      },
      {
        label: '正式规则',
        to: rules({ ruleQuery: '首次拒收退厂与补换交接' }),
        detail: { label: '规则与具名测试', to: rules({ rule: 'purchase-rejection-flow' }) },
      },
      {
        label: '证据与缺口',
        to: destination(DEV_BUSINESS_CHAIN_AUDIT_ROUTE, { view: 'evidence', chain: rejectionChain, step: rejectionStep }),
      },
    ],
  },
  {
    key: 'customer-configuration',
    label: '实施客户配置',
    description: '查看候选配置、流程与岗位差异，核对本地校验条件。',
    steps: [
      { label: '候选配置', to: destination(DEV_CUSTOMER_CONFIG_ROUTE), customerScoped: true },
      { label: '关系与差异', to: destination(DEV_CUSTOMER_CONFIG_ROUTE, { view: 'preflight', section: 'flow' }), customerScoped: true },
      { label: '本地预检', to: destination(DEV_CUSTOMER_CONFIG_ROUTE, { view: 'import' }), customerScoped: true },
    ],
  },
  {
    key: 'case-evidence',
    label: '核对用例与执行证据',
    description: '从具名规则用例进入业务覆盖，再查实际执行回执。',
    steps: [
      {
        label: '测试用例',
        to: rules({ ruleQuery: '合格行入库与异常收尾' }),
        detail: { label: '查看用例与来源', to: rules({ rule: 'purchase-inbound' }) },
      },
      { label: '业务覆盖', to: destination(DEV_TESTING_ROUTE, { view: 'coverage', coverage: 'business', coverageDomain: 'fact-purchase' }) },
      { label: '执行回执', to: destination(DEV_TESTING_ROUTE, { view: 'archive', section: 'receipts' }) },
    ],
  },
  {
    key: 'delivery-readiness',
    label: '准备交付并核验环境',
    description: '核对交付条件、固定制品、运行与目标环境的证据。',
    steps: [
      { label: '准备清单', to: destination(DEV_DELIVERY_ROUTE), customerScoped: true },
      { label: '版本与制品', to: destination(DEV_VERSION_CENTER_ROUTE), customerScoped: true },
      { label: '运行与数据结构', to: destination(DEV_DATABASE_MIGRATION_ROUTE, { view: 'runtime' }) },
      { label: '目标环境核验', to: destination(DEV_TESTING_ROUTE, { view: 'server', section: 'targets' }) },
    ],
  },
]
