import { PermissionCode } from '../../common/consts/permissions.generated.mjs'
import { PURCHASE_RECEIPT_STEPS } from '../../common/consts/purchaseReceiptSteps.mjs'

export const DEV_BUSINESS_CHAIN_SCENARIO_KINDS = Object.freeze([
  'happy_path',
  'interruption_recovery',
  'unauthorized',
  'wrong_state',
  'correction',
  'idempotency',
])

export const DEV_BUSINESS_CHAIN_EVIDENCE_MODES = Object.freeze([
  'dataset',
  'contract_test',
  'browser',
])

export const DEV_BUSINESS_CHAIN_DATA_STAGE_KEYS = Object.freeze([
  'role',
  'source',
  'task',
  'facts',
  'readiness',
])

const transition = (machineKey, transitionKey) =>
  Object.freeze({ machineKey, transitionKey })

const state = (machineKey, stateKey, phase) =>
  Object.freeze({ machineKey, stateKey, phase })

const processNode = (processDefinitionKey, nodeKey) =>
  Object.freeze({ processDefinitionKey, nodeKey })

// Responsibility references follow the business handoff map and existing RBAC
// roles. They describe the design; actual task assignment remains runtime-owned.
const step = (options = {}) =>
  Object.freeze({
    responsibilityMode: options.responsibilityMode || 'system',
    ownerPoolKeys: Object.freeze(options.ownerPoolKeys || []),
    capabilityKeys: Object.freeze(options.capabilityKeys || []),
    actionAccess: Object.freeze(options.actionAccess || []),
    verificationRuleIds: Object.freeze(options.verificationRuleIds || []),
    quantityRuleIds: Object.freeze(options.quantityRuleIds || []),
    sourceActionKeys: Object.freeze(options.sourceActionKeys || []),
    stateTransitionRefs: Object.freeze(options.stateTransitionRefs || []),
    stateRefs: Object.freeze(options.stateRefs || []),
    processNodeRefs: Object.freeze(options.processNodeRefs || []),
  })

const profile = (options) =>
  Object.freeze({
    happyStepKeys: Object.freeze(options.happyStepKeys),
    interruptionStepKeys: Object.freeze(options.interruptionStepKeys),
    interruptionKinds: Object.freeze(options.interruptionKinds),
    correctionStepKeys: Object.freeze(options.correctionStepKeys),
    protectedStepKey: options.protectedStepKey,
    wrongStateStepKey: options.wrongStateStepKey,
    idempotentStepKey: options.idempotentStepKey,
    dataStageKeys: Object.freeze(options.dataStageKeys),
    browserScenarioKinds: Object.freeze(options.browserScenarioKinds || []),
    interruptionTransitionRefs: Object.freeze(
      options.interruptionTransitionRefs || []
    ),
    correctionTransitionRefs: Object.freeze(
      options.correctionTransitionRefs || []
    ),
    sourceRefs: Object.freeze(options.sourceRefs),
  })

const SALES_APPROVAL_PMC = 'sales_order_acceptance/approval_pmc'
const SALES_APPROVAL_ENGINEERING =
  'sales_order_acceptance/approval_engineering_pmc'

const salesProcessNodes = (...nodeKeys) =>
  [SALES_APPROVAL_PMC, SALES_APPROVAL_ENGINEERING].flatMap((definitionKey) =>
    nodeKeys.map((nodeKey) => processNode(definitionKey, nodeKey))
  )

const salesEngineeringNode = (nodeKey) =>
  processNode(SALES_APPROVAL_ENGINEERING, nodeKey)

const PURCHASE_APPROVAL = 'material_supply/purchase_order_approval'
const SHIPMENT_APPROVAL = 'finished_goods_delivery/shipment_finance_approval'
const FINANCE_PAYMENT_APPROVAL = 'finance_payment_approval/approval_post'
const INVENTORY_ADJUSTMENT_APPROVAL =
  'inventory_adjustment_approval/manual_adjustment_approval'
const PRODUCTION_EXCEPTION_APPROVAL =
  'production_exception_approval/exception_decision_approval'

const SOURCE_DATA_REF = 'scripts/qa/manual-acceptance-source-data.mjs'
const FACT_DATA_REF = 'scripts/qa/manual-acceptance-fact-data.mjs'
const EXCEPTION_BROWSER_REF = 'scripts/qa/exception-flow-real-write-browser.mjs'

const productionPreparationAccess = Object.freeze({
  action: 'production_order.get_production_order_preparation',
  label: '物料齐套',
  roles: ['pmc', 'production', 'warehouse'],
  anyOf: [PermissionCode.PMC_PLAN_READ, PermissionCode.PRODUCTION_WIP_READ],
  additionalRead: { permission: PermissionCode.WAREHOUSE_INVENTORY_READ, label: '仓库范围内的可领量与缺口' },
})

// Submission and approval share the order command. Each decision still
// requires its own role and the base permission to change a plan.
const replanAccess = (label, role, permission, condition) => ({
  action: 'production_order.adjust_production_order_plan',
  label,
  roles: [role],
  anyOf: [permission],
  required: [PermissionCode.PMC_PLAN_UPDATE],
  condition,
})

const financePaymentPreparationAccess = Object.freeze([
  {
    action: 'operational_fact.create_finance_payment',
    label: '登记收付款草稿',
    roles: ['finance'],
    anyOf: [PermissionCode.FINANCE_PAYMENT_CREATE],
  },
  {
    action: 'customer_config.start_finance_payment_approval_process',
    label: '对该收付款单启动审批',
    roles: ['finance'],
    anyOf: [PermissionCode.FINANCE_PAYMENT_CREATE],
    sourceRead: 'customer_config.start_finance_payment_approval_process',
  },
])

export const DEV_BUSINESS_CHAIN_STEP_CONTRACT_DEFINITIONS = Object.freeze({
  sales_to_production: Object.freeze({
    steps: Object.freeze({
      'sales_order:starts_process:sales_acceptance': step({
        verificationRuleIds: ['sales-acceptance'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['sales'],
        stateTransitionRefs: [
          transition('source.sales_order', 'draft->submitted'),
        ],
        processNodeRefs: salesProcessNodes('submit_sales_order'),
      }),
      'sales_acceptance:creates_task:sales_tasks': step({
        verificationRuleIds: ['sales-acceptance', 'workflow-boundary'],
        responsibilityMode: 'human',
        stateRefs: [state('workflow.task', 'ready', 'result')],
        processNodeRefs: [
          ...salesProcessNodes('order_approval', 'order_review'),
          salesEngineeringNode('engineering_data'),
        ],
      }),
      'sales_tasks:calls_domain_command:sales_acceptance': step({
        verificationRuleIds: ['sales-acceptance'],
        responsibilityMode: 'human',
        stateTransitionRefs: [
          transition('workflow.task', 'ready->done'),
          transition('source.sales_order', 'submitted->active'),
        ],
        processNodeRefs: [
          ...salesProcessNodes('order_approval', 'activate_sales_order'),
          ...salesProcessNodes('order_review'),
          salesEngineeringNode('engineering_data'),
        ],
      }),
      'sales_acceptance:requires:effective_bom': step({
        verificationRuleIds: ['engineering-readiness'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['engineering'],
        capabilityKeys: [PermissionCode.SALES_ORDER_ENGINEERING_UPDATE, PermissionCode.BOM_ACTIVATE],
        stateRefs: [state('master.bom', 'ACTIVE', 'result')],
      }),
      'sales_order:posts_fact:stock_reservation': step({
        verificationRuleIds: ['stock-reservation-source', 'stock-capacity'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['sales', 'warehouse'],
        capabilityKeys: [PermissionCode.STOCK_RESERVATION_CREATE],
        stateRefs: [
          state('source.sales_order', 'active', 'precondition'),
          state('fact.stock_reservation', 'ACTIVE', 'result'),
        ],
      }),
      'effective_bom:calls_domain_command:material_request': step({
        verificationRuleIds: ['engineering-readiness', 'material-demand'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['engineering', 'boss', 'finance'],
        stateTransitionRefs: [
          transition(
            'source.engineering_material_request',
            'SUBMITTED->BOSS_APPROVED'
          ),
          transition(
            'source.engineering_material_request',
            'BOSS_APPROVED->APPROVED'
          ),
        ],
        stateRefs: [
          state('source.sales_order', 'active', 'precondition'),
          state('master.bom', 'ACTIVE', 'precondition'),
        ],
      }),
      'material_request:creates_source:generated_purchase_order': step({
        verificationRuleIds: ['engineering-readiness', 'engineering-approval'],
        stateRefs: [
          state(
            'source.engineering_material_request',
            'APPROVED',
            'precondition'
          ),
          state('source.purchase_order', 'approved', 'result'),
        ],
      }),
      'material_request:requires:production_order': step({
        verificationRuleIds: ['production-order-readiness'],
        stateRefs: [
          state(
            'source.engineering_material_request',
            'APPROVED',
            'precondition'
          ),
        ],
      }),
      'effective_bom:creates_source:production_order': step({
        verificationRuleIds: ['production-order-readiness'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['pmc'],
        actionAccess: [{
          action: 'production_order.create_production_order',
          label: '创建生产订单草稿',
          roles: ['pmc'],
          anyOf: [PermissionCode.PMC_PLAN_CREATE],
          sourceRead: 'production_order.create_production_order',
          condition: '按实际引用的销售明细和 BOM 核对来源读取权限。',
        }, {
          action: 'production_order.release_production_order',
          label: '发布生产订单',
          roles: ['pmc'],
          anyOf: [PermissionCode.PMC_PLAN_UPDATE],
          sourceRead: 'production_order.release_production_order',
        }],
        stateTransitionRefs: [
          transition('source.production_order', 'DRAFT->RELEASED'),
        ],
        stateRefs: [state('master.bom', 'ACTIVE', 'precondition')],
      }),
      'sales_tasks:returns:sales_order': step({
        verificationRuleIds: ['sales-acceptance'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['boss', 'engineering', 'pmc'],
        stateTransitionRefs: [
          transition('workflow.task', 'ready->rejected'),
          transition('source.sales_order', 'submitted->canceled'),
        ],
        processNodeRefs: salesProcessNodes('reject_sales_order'),
      }),
    }),
    profile: profile({
      happyStepKeys: [
        'sales_order:starts_process:sales_acceptance',
        'sales_acceptance:creates_task:sales_tasks',
        'sales_tasks:calls_domain_command:sales_acceptance',
        'sales_acceptance:requires:effective_bom',
        'sales_order:posts_fact:stock_reservation',
        'effective_bom:calls_domain_command:material_request',
        'material_request:creates_source:generated_purchase_order',
        'material_request:requires:production_order',
        'effective_bom:creates_source:production_order',
      ],
      interruptionStepKeys: [
        'sales_tasks:returns:sales_order',
        'sales_tasks:calls_domain_command:sales_acceptance',
      ],
      interruptionKinds: ['blocked', 'rejected', 'resume'],
      correctionStepKeys: ['sales_order:starts_process:sales_acceptance'],
      protectedStepKey: 'sales_order:starts_process:sales_acceptance',
      wrongStateStepKey: 'sales_tasks:calls_domain_command:sales_acceptance',
      idempotentStepKey: 'sales_order:starts_process:sales_acceptance',
      dataStageKeys: ['source', 'task', 'facts', 'readiness'],
      interruptionTransitionRefs: [
        transition('workflow.task', 'ready->blocked'),
        transition('workflow.task', 'blocked->ready'),
        transition('workflow.task', 'ready->rejected'),
      ],
      correctionTransitionRefs: [
        transition('source.sales_order', 'draft->canceled'),
        transition('source.sales_order', 'submitted->canceled'),
        transition('source.sales_order', 'active->canceled'),
      ],
      sourceRefs: [
        SOURCE_DATA_REF,
        FACT_DATA_REF,
        'server/internal/biz/sales_order_test.go',
        'server/internal/biz/process_runtime_workflow_decision_test.go',
      ],
    }),
  }),

  purchase_to_inventory: Object.freeze({
    steps: Object.freeze({
      'purchase_order:starts_process:purchase_approval': step({
        verificationRuleIds: ['purchase-source-order', 'purchase-approval-routing'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['purchase'],
        stateTransitionRefs: [
          transition('source.purchase_order', 'draft->submitted'),
        ],
        processNodeRefs: [
          processNode(PURCHASE_APPROVAL, 'submit_purchase_order'),
        ],
      }),
      'purchase_approval:creates_task:purchase_task': step({
        verificationRuleIds: ['purchase-approval', 'purchase-approval-routing'],
        responsibilityMode: 'human',
        stateRefs: [state('workflow.task', 'ready', 'result')],
        processNodeRefs: [
          processNode(PURCHASE_APPROVAL, 'purchase_order_approval'),
        ],
      }),
      'purchase_task:calls_domain_command:purchase_approval': step({
        verificationRuleIds: ['purchase-approval-recovery'],
        responsibilityMode: 'human',
        stateTransitionRefs: [
          transition('workflow.task', 'ready->done'),
          transition('source.purchase_order', 'submitted->approved'),
        ],
        processNodeRefs: [
          processNode(PURCHASE_APPROVAL, 'purchase_order_approval'),
          processNode(PURCHASE_APPROVAL, 'approve_purchase_order'),
        ],
      }),
      'purchase_order:creates_fact_draft:purchase_receipt': step({
        sourceActionKeys: ['receipt'],
        verificationRuleIds: ['purchase-arrival', 'purchase-replay', 'purchase-source-permissions'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['warehouse'],
        capabilityKeys: [PermissionCode.PURCHASE_RECEIPT_CREATE],
        stateRefs: [state('source.purchase_order', 'approved', 'precondition'), state('fact.purchase_receipt', 'DRAFT', 'result')],
      }),
      [PURCHASE_RECEIPT_STEPS.receive.key]: step({
        verificationRuleIds: ['purchase-arrival', 'purchase-replay', 'purchase-source-permissions'],
        sourceActionKeys: ['receipt'],
        ...PURCHASE_RECEIPT_STEPS.receive.responsibility,
        capabilityKeys: [PermissionCode.PURCHASE_RECEIPT_CREATE],
        stateRefs: [
          state('source.purchase_order', 'approved', 'precondition'),
          state('fact.purchase_receipt', 'DRAFT', 'result'),
        ],
      }),
      [PURCHASE_RECEIPT_STEPS.inspect.key]: step({
        verificationRuleIds: ['purchase-quality-handoff'],
        ...PURCHASE_RECEIPT_STEPS.inspect.responsibility,
        stateRefs: [
          state('fact.purchase_receipt', 'DRAFT', 'precondition'),
          state('fact.quality_inspection', 'SUBMITTED', 'result'),
        ],
      }),
      'purchase_quality:posts_fact:purchase_accepted': step({
        responsibilityMode: 'human',
        ownerPoolKeys: ['quality'],
        capabilityKeys: [PermissionCode.QUALITY_INSPECTION_UPDATE],
        verificationRuleIds: ['purchase-quality-handoff'],
        stateTransitionRefs: [transition('fact.quality_inspection', 'SUBMITTED->PASSED')],
      }),
      'purchase_quality:creates_fact_draft:purchase_quality_correction': step({
        responsibilityMode: 'human',
        ownerPoolKeys: ['quality'],
        capabilityKeys: [PermissionCode.QUALITY_EXCEPTION_HANDLE],
        verificationRuleIds: ['quality-correction'],
        stateRefs: [state('fact.quality_inspection', 'SUBMITTED', 'result')],
      }),
      'purchase_quality_correction:posts_fact:purchase_accepted': step({
        responsibilityMode: 'human',
        ownerPoolKeys: ['quality'],
        capabilityKeys: [PermissionCode.QUALITY_INSPECTION_UPDATE],
        verificationRuleIds: ['quality-correction', 'purchase-quality-handoff'],
        stateTransitionRefs: [transition('fact.quality_inspection', 'SUBMITTED->PASSED')],
      }),
      [PURCHASE_RECEIPT_STEPS.post.key]: step({
        verificationRuleIds: ['purchase-inbound'],
        ...PURCHASE_RECEIPT_STEPS.post.responsibility,
        actionAccess: [{
          action: 'purchase.post_purchase_receipt',
          label: '确认本次可入库明细',
          roles: ['warehouse'],
          anyOf: [PermissionCode.WAREHOUSE_INBOUND_CONFIRM],
        }],
        stateTransitionRefs: [
          transition('fact.purchase_receipt', 'DRAFT->POSTED'),
          transition('fact.purchase_receipt', 'POSTED->POSTED'),
        ],
        stateRefs: [
          state('fact.quality_inspection', 'PASSED', 'precondition'),
          state('fact.inventory_lot', 'ACTIVE', 'result'),
        ],
      }),
      'purchase_lot:creates_fact_draft:purchase_payable_draft': step({
        verificationRuleIds: ['purchase-payable-source', 'consistency-snapshots', 'purchase-source-permissions'],
        sourceActionKeys: ['payable'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        capabilityKeys: [PermissionCode.FINANCE_PAYABLE_CONFIRM],
        stateRefs: [
          state('fact.purchase_receipt', 'POSTED', 'precondition'),
          state('fact.finance', 'DRAFT', 'result'),
        ],
      }),
      'purchase_payable_draft:posts_fact:purchase_payable': step({
        verificationRuleIds: ['purchase-payable-source', 'finance-atomicity'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        capabilityKeys: [PermissionCode.FINANCE_PAYABLE_CONFIRM],
        stateTransitionRefs: [transition('fact.finance', 'DRAFT->POSTED')],
      }),
      'purchase_task:returns:purchase_rejected': step({
        verificationRuleIds: ['purchase-source-order', 'purchase-approval'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['boss'],
        stateTransitionRefs: [
          transition('workflow.task', 'ready->rejected'),
          transition('source.purchase_order', 'submitted->canceled'),
        ],
        processNodeRefs: [
          processNode(PURCHASE_APPROVAL, 'reject_purchase_order'),
        ],
      }),
    }),
    profile: profile({
      happyStepKeys: [
        'purchase_order:starts_process:purchase_approval',
        'purchase_approval:creates_task:purchase_task',
        'purchase_task:calls_domain_command:purchase_approval',
        'purchase_order:creates_fact_draft:purchase_receipt',
        'purchase_approval:creates_fact_draft:purchase_receipt',
        'purchase_receipt:creates_fact_draft:purchase_quality',
        'purchase_quality:posts_fact:purchase_accepted',
        'purchase_accepted:posts_fact:purchase_lot',
        'purchase_lot:creates_fact_draft:purchase_payable_draft',
        'purchase_payable_draft:posts_fact:purchase_payable',
      ],
      interruptionStepKeys: [
        'purchase_task:returns:purchase_rejected',
        'purchase_task:calls_domain_command:purchase_approval',
        'purchase_accepted:posts_fact:purchase_lot',
      ],
      interruptionKinds: ['blocked', 'rejected', 'resume'],
      correctionStepKeys: [
        'purchase_quality:creates_fact_draft:purchase_quality_correction',
        'purchase_quality_correction:posts_fact:purchase_accepted',
      ],
      protectedStepKey: 'purchase_accepted:posts_fact:purchase_lot',
      wrongStateStepKey: 'purchase_accepted:posts_fact:purchase_lot',
      idempotentStepKey: 'purchase_accepted:posts_fact:purchase_lot',
      dataStageKeys: ['source', 'facts', 'readiness'],
      interruptionTransitionRefs: [
        transition('workflow.task', 'ready->blocked'),
        transition('workflow.task', 'blocked->ready'),
        transition('source.purchase_order', 'submitted->canceled'),
        transition('fact.quality_inspection', 'SUBMITTED->REJECTED'),
      ],
      correctionTransitionRefs: [
        transition('fact.purchase_receipt', 'DRAFT->CANCELLED'),
        transition('fact.purchase_receipt', 'POSTED->CANCELLED'),
      ],
      sourceRefs: [
        SOURCE_DATA_REF,
        FACT_DATA_REF,
        'server/internal/biz/purchase_order_test.go',
        'server/internal/biz/workflow_purchase_iqc_test.go',
        'server/internal/biz/incoming_acceptance_test.go',
        'server/internal/data/incoming_acceptance_test.go',
        'web/src/erp/utils/incomingAcceptance.test.mjs',
      ],
    }),
  }),

  production_to_inventory: Object.freeze({
    steps: Object.freeze({
      'released_production_order:derives:production_preparation': step({
        verificationRuleIds: ['production-material-preparation'],
        responsibilityMode: 'human',
ownerPoolKeys: ['pmc', 'production', 'warehouse'],
        actionAccess: [productionPreparationAccess],
        stateRefs: [state('source.production_order', 'RELEASED', 'precondition')],
      }),
      'production_preparation:creates_source:production_plan_adjustment': step({
        verificationRuleIds: ['production-material-preparation'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['pmc'],
        actionAccess: [{
          action: 'production_order.adjust_production_order_plan',
          label: '直接调整计划',
          roles: ['pmc'],
          anyOf: [PermissionCode.PMC_PLAN_UPDATE],
          condition: '换料另需物料读取权限。',
        }],
        stateRefs: [state('source.production_order', 'RELEASED', 'precondition')],
      }),
      'released_production_order:creates_source:production_plan_request': step({
        verificationRuleIds: ['production-material-preparation'],
          responsibilityMode: 'human',
          ownerPoolKeys: ['pmc'],
        actionAccess: [replanAccess('PMC 提交', 'pmc', PermissionCode.PRODUCTION_REPLAN_SUBMIT, '申请换料还需物料读取权限。')],
        stateRefs: [state('source.production_order', 'RELEASED', 'precondition'), state('source.production_order', 'RELEASED', 'result')],
      }),
      'production_plan_request:calls_domain_command:production_plan_adjustment': step({
        verificationRuleIds: ['production-material-preparation'],
          responsibilityMode: 'human',
          ownerPoolKeys: ['production'],
        actionAccess: [replanAccess('生产经理批准', 'production', PermissionCode.PRODUCTION_REPLAN_APPROVE, '申请人不能自行批准。')],
        stateRefs: [state('source.production_order', 'RELEASED', 'precondition'), state('source.production_order', 'RELEASED', 'result')],
      }),
      'production_plan_request:returns:production_plan_unchanged': step({
        verificationRuleIds: ['production-material-preparation'],
          responsibilityMode: 'human',
          ownerPoolKeys: ['pmc', 'production'],
        actionAccess: [
          replanAccess('申请人撤回', 'pmc', PermissionCode.PRODUCTION_REPLAN_SUBMIT, '仅原申请人可撤回。'),
          replanAccess('生产经理驳回', 'production', PermissionCode.PRODUCTION_REPLAN_APPROVE, '申请人不能自行驳回。'),
        ],
        stateRefs: [state('source.production_order', 'RELEASED', 'precondition'), state('source.production_order', 'RELEASED', 'result')],
      }),
      'production_plan_adjustment:returns:production_preparation': step({
        verificationRuleIds: ['production-material-preparation'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['pmc', 'production', 'warehouse'],
        actionAccess: [productionPreparationAccess],
        stateRefs: [state('source.production_order', 'RELEASED', 'precondition')],
      }),
      'released_production_order:posts_fact:wip_batch': step({
        verificationRuleIds: ['production-order-readiness'],
        responsibilityMode: 'system',
        stateRefs: [
          state('source.production_order', 'RELEASED', 'precondition'),
          state('fact.production_wip_batch', 'PLANNED', 'result'),
        ],
      }),
      'production_preparation:creates_fact_draft:production_material_issue': step({
        verificationRuleIds: ['production-material-issue'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['warehouse'],
        actionAccess: [{
          action: 'operational_fact.create_production_material_issue_from_order',
          label: '登记普通领料',
          roles: ['warehouse'],
          sourceRead: 'operational_fact.create_production_material_issue_from_order',
          anyOf: [PermissionCode.PRODUCTION_MATERIAL_ISSUE_CREATE],
        }],
        stateRefs: [state('source.production_order', 'RELEASED', 'precondition'), state('fact.production', 'DRAFT', 'result')],
      }),
      'production_material_issue:posts_fact:issued_material': step({
        verificationRuleIds: ['production-material-issue'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['warehouse'],
        actionAccess: [{
          action: 'operational_fact.post_production_fact',
          label: '确认领料出库',
          roles: ['warehouse'],
          sourceRead: 'operational_fact.post_production_fact',
          anyOf: [PermissionCode.WAREHOUSE_OUTBOUND_CONFIRM],
        }],
        stateTransitionRefs: [transition('fact.production', 'DRAFT->POSTED')],
      }),
      'finished_goods_lot:creates_fact_draft:production_rework': step({
        verificationRuleIds: ['production-rework-receipt'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['production'],
        actionAccess: [{
          action: 'operational_fact.create_production_rework_from_completion',
          label: '发起按量返工',
          roles: ['production'],
          sourceRead: 'operational_fact.create_production_rework_from_completion',
          anyOf: [PermissionCode.PRODUCTION_REWORK_CREATE],
        }],
        stateRefs: [state('fact.production_wip_batch', 'ACCEPTED', 'precondition'), state('fact.production', 'DRAFT', 'result')],
      }),
      'production_rework:calls_domain_command:verified_production_rework': step({
        verificationRuleIds: ['production-rework-receipt'],
          responsibilityMode: 'human',
          ownerPoolKeys: ['warehouse'],
        actionAccess: [{
          action: 'operational_fact.confirm_production_rework_handover',
          label: '仓库核对实物',
          roles: ['warehouse'],
          anyOf: [PermissionCode.PRODUCTION_REWORK_HANDOVER],
          required: [PermissionCode.PRODUCTION_FACT_READ],
          condition: '按授权仓库核对原批和数量。核对人不能兼作生产确认人。',
        }],
        stateRefs: [state('fact.production', 'DRAFT', 'precondition'), state('fact.production', 'DRAFT', 'result')],
      }),
      'verified_production_rework:reworks:wip_batch': step({
        verificationRuleIds: ['production-rework-receipt'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['production'],
        actionAccess: [{
          action: 'operational_fact.post_production_fact',
          label: '确认返工并建立补制批',
          roles: ['production'],
          sourceRead: 'operational_fact.post_production_fact',
          anyOf: [PermissionCode.PRODUCTION_FACT_POST],
        }],
        stateTransitionRefs: [transition('fact.production', 'DRAFT->POSTED')],
        stateRefs: [state('fact.production_wip_batch', 'PLANNED', 'result')],
      }),
      'finished_goods_lot:requires:packaging_execution': step({
        verificationRuleIds: ['production-completion'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['warehouse'],
        actionAccess: [{
          action: 'production_wip.execute_production_wip_action',
          label: '按收仓单移交包装',
          roles: ['warehouse'],
          sourceRead: 'production_wip.execute_production_wip_action',
          anyOf: [PermissionCode.WAREHOUSE_PACKAGING_EXECUTE],
          condition: '手工批移交包装须指定同批已过账成品收仓单。',
        }],
        stateRefs: [state('fact.production', 'POSTED', 'precondition'), state('fact.production_wip_batch', 'ACCEPTED', 'precondition'), state('fact.production_wip_batch', 'PLANNED', 'result')],
      }),
      'finished_quality:requires:packaging_execution': step({
        verificationRuleIds: ['production-completion'],
        responsibilityMode: 'system',
        stateRefs: [state('fact.production_wip_batch', 'ACCEPTED', 'precondition')],
      }),
      'wip_batch:posts_fact:production_completion': step({
        verificationRuleIds: ['production-completion'],
        stateRefs: [state('fact.production_wip_batch', 'ACCEPTED', 'precondition')],
        responsibilityMode: 'human',
        ownerPoolKeys: ['warehouse'],
        actionAccess: [{
          action: 'operational_fact.create_production_completion_from_order',
          label: '登记成品入库草稿',
          roles: ['warehouse'],
          sourceRead: 'operational_fact.create_production_completion_from_order',
          anyOf: [PermissionCode.PRODUCTION_COMPLETION_CREATE],
        }, {
          action: 'operational_fact.post_production_fact',
          label: '确认成品入库',
          roles: ['warehouse'],
          sourceRead: 'operational_fact.post_production_fact',
          anyOf: [PermissionCode.WAREHOUSE_INBOUND_CONFIRM],
        }],
        stateTransitionRefs: [transition('fact.production', 'DRAFT->POSTED')],
      }),
      'wip_batch:creates_fact_draft:production_material_return': step({
        verificationRuleIds: ['production-material-return'],
        responsibilityMode: 'human',
ownerPoolKeys: ['warehouse'],
capabilityKeys: [PermissionCode.PRODUCTION_MATERIAL_ISSUE_CREATE],
        stateRefs: [state('fact.production', 'DRAFT', 'result')],
      }),
      'production_material_return:posts_fact:returned_material_stock': step({
        verificationRuleIds: ['production-material-return'],
        responsibilityMode: 'human',
ownerPoolKeys: ['warehouse'],
capabilityKeys: [PermissionCode.WAREHOUSE_INBOUND_CONFIRM],
        stateTransitionRefs: [transition('fact.production', 'DRAFT->POSTED')],
      }),
      'returned_material_stock:reverses:production_material_return': step({
        verificationRuleIds: ['production-material-return'],
        responsibilityMode: 'human',
ownerPoolKeys: ['warehouse'],
capabilityKeys: [PermissionCode.WAREHOUSE_INBOUND_CONFIRM],
        stateTransitionRefs: [transition('fact.production', 'POSTED->CANCELLED')],
      }),
      'production_completion:posts_fact:finished_goods_lot': step({
        verificationRuleIds: ['production-completion'],
        responsibilityMode: 'system',
        stateRefs: [state('fact.production', 'POSTED', 'precondition'), state('fact.inventory_lot', 'ACTIVE', 'result')],
      }),
      'wip_batch:requires:finished_quality': step({
        verificationRuleIds: ['production-completion'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['quality'],
        capabilityKeys: [PermissionCode.QUALITY_INSPECTION_UPDATE],
        stateTransitionRefs: [transition('fact.quality_inspection', 'SUBMITTED->PASSED')],
      }),
      'released_production_order:requires:packaging_confirmation': step({
        verificationRuleIds: ['production-completion'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['sales'],
        actionAccess: [{
          action: 'production_wip.execute_production_wip_action',
          label: '按生产行确认包材要求',
          roles: ['sales'],
          sourceRead: 'production_wip.execute_production_wip_action',
          anyOf: [PermissionCode.PRODUCTION_PACKAGING_MATERIAL_CONFIRM],
        }],
        stateTransitionRefs: [transition('fact.production_packaging_confirmation', 'PENDING->CONFIRMED')],
      }),
      'packaging_confirmation:posts_fact:packaging_execution': step({
        verificationRuleIds: ['production-completion'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['warehouse'],
        actionAccess: [{
          action: 'production_wip.execute_production_wip_action',
          label: '开始与完成查货包装',
          roles: ['warehouse'],
          sourceRead: 'production_wip.execute_production_wip_action',
          anyOf: [PermissionCode.WAREHOUSE_PACKAGING_EXECUTE],
          condition: '仓库在收仓单所属仓库的授权范围内办理包装。开始时核对同一生产行的包材要求与版本，查询、办理和重试只显示当前获准仓库的收仓明细。',
        }],
        stateRefs: [state('fact.production_packaging_confirmation', 'CONFIRMED', 'precondition'), state('fact.production_wip_batch', 'ACCEPTED', 'result')],
      }),
    }),
    profile: profile({
      happyStepKeys: [
        'released_production_order:posts_fact:wip_batch',
        'released_production_order:derives:production_preparation',
        'production_preparation:creates_fact_draft:production_material_issue',
        'production_material_issue:posts_fact:issued_material',
        'wip_batch:creates_fact_draft:production_material_return',
        'production_material_return:posts_fact:returned_material_stock',
        'wip_batch:requires:finished_quality',
        'wip_batch:posts_fact:production_completion',
        'production_completion:posts_fact:finished_goods_lot',
        'released_production_order:requires:packaging_confirmation',
        'finished_quality:requires:packaging_execution',
        'finished_goods_lot:requires:packaging_execution',
        'packaging_confirmation:posts_fact:packaging_execution',
      ],
      interruptionStepKeys: ['released_production_order:creates_source:production_plan_request', 'production_plan_request:calls_domain_command:production_plan_adjustment', 'production_plan_request:returns:production_plan_unchanged', 'production_rework:calls_domain_command:verified_production_rework', 'released_production_order:derives:production_preparation', 'production_plan_adjustment:returns:production_preparation', 'finished_goods_lot:creates_fact_draft:production_rework', 'verified_production_rework:reworks:wip_batch', 'released_production_order:requires:packaging_confirmation'],
      interruptionKinds: ['blocked', 'rejected', 'rework', 'recovery'],
      correctionStepKeys: [
        'production_preparation:creates_source:production_plan_adjustment',
        'production_plan_adjustment:returns:production_preparation',
        'returned_material_stock:reverses:production_material_return',
        'wip_batch:posts_fact:production_completion',
      ],
      protectedStepKey:
        'wip_batch:posts_fact:production_completion',
      wrongStateStepKey:
        'wip_batch:posts_fact:production_completion',
      idempotentStepKey:
        'wip_batch:posts_fact:production_completion',
      dataStageKeys: ['source', 'facts', 'readiness'],
      interruptionTransitionRefs: [
        transition('fact.production_wip_batch', 'PLANNED->CANCELLED'),
        transition('fact.production_wip_batch', 'WAITING_QUALITY->REJECTED'),
      ],
      correctionTransitionRefs: [
        transition('fact.production', 'POSTED->CANCELLED'),
      ],
      sourceRefs: [
        SOURCE_DATA_REF,
        FACT_DATA_REF,
        'server/internal/data/production_material_lifecycle_test.go',
        'server/internal/biz/production_wip_test.go',
        'server/internal/biz/operational_fact_production_completion_test.go',
      ],
    }),
  }),

  outsourcing_to_inventory: Object.freeze({
    steps: Object.freeze({
      'outsourcing_order:posts_fact:outsourcing_issue': step({
        verificationRuleIds: ['outsourcing-source-handoff', 'outsourcing-capacity'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['purchase', 'warehouse'],
        actionAccess: [{
          action: 'operational_fact.create_outsourcing_material_issue_from_order',
          label: '登记委外发料草稿',
          roles: ['warehouse'],
          anyOf: [PermissionCode.OUTSOURCING_MATERIAL_ISSUE_CREATE],
          sourceRead: 'operational_fact.create_outsourcing_material_issue_from_order',
        }],
        stateTransitionRefs: [
          transition('source.outsourcing_order', 'draft->submitted'),
          transition('source.outsourcing_order', 'submitted->confirmed'),
          transition('fact.outsourcing', 'DRAFT->POSTED'),
        ],
      }),
      'outsourcing_issue:returns:outsourcing_return': step({
        verificationRuleIds: ['outsourcing-source-handoff', 'outsourcing-capacity'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['warehouse'],
        capabilityKeys: [PermissionCode.OUTSOURCING_RETURN_RECEIPT_CREATE],
        actionAccess: [{
          action: 'operational_fact.create_outsourcing_return_receipt_from_order',
          label: '登记委外回货草稿',
          roles: ['warehouse'],
          anyOf: [PermissionCode.OUTSOURCING_RETURN_RECEIPT_CREATE],
          sourceRead: 'operational_fact.create_outsourcing_return_receipt_from_order',
        }],
        stateRefs: [
          state('source.outsourcing_order', 'confirmed', 'precondition'),
          state('fact.outsourcing', 'POSTED', 'result'),
        ],
        stateTransitionRefs: [transition('fact.outsourcing', 'DRAFT->POSTED')],
      }),
      'outsourcing_return:creates_fact_draft:outsourcing_quality': step({
        verificationRuleIds: ['outsourcing-quality-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['quality'],
        capabilityKeys: [PermissionCode.QUALITY_INSPECTION_CREATE],
        stateRefs: [
          state('fact.outsourcing', 'POSTED', 'precondition'),
          state('fact.quality_inspection', 'DRAFT', 'result'),
        ],
      }),
      'outsourcing_quality:posts_fact:outsourcing_lot': step({
        verificationRuleIds: ['outsourcing-quality-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['quality'],
        stateTransitionRefs: [
          transition('fact.quality_inspection', 'DRAFT->SUBMITTED'),
          transition('fact.quality_inspection', 'SUBMITTED->PASSED'),
          transition('fact.inventory_lot', 'ACTIVE->HOLD'),
          transition('fact.inventory_lot', 'HOLD->ACTIVE'),
        ],
        stateRefs: [state('fact.outsourcing', 'POSTED', 'precondition'), state('fact.inventory_lot', 'ACTIVE', 'result')],
      }),
      'outsourcing_lot:creates_fact_draft:outsourcing_payable_draft': step({
        verificationRuleIds: ['outsourcing-source-handoff', 'finance-source-posting'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        capabilityKeys: [PermissionCode.FINANCE_PAYABLE_CONFIRM],
        stateRefs: [
          state('fact.outsourcing', 'POSTED', 'precondition'),
          state('fact.finance', 'DRAFT', 'result'),
        ],
      }),
      'outsourcing_order:posts_fact:outsourcing_stage': step({
        verificationRuleIds: ['outsourcing-source-handoff'],
        responsibilityMode: 'human',
ownerPoolKeys: ['warehouse', 'quality'],
        actionAccess: [
          {
            action: 'production_wip.execute_production_wip_action',
            label: '仓库登记工序回货',
            roles: ['warehouse'],
            anyOf: [PermissionCode.OUTSOURCING_RETURN_RECEIPT_CREATE],
            sourceRead: 'production_wip.execute_production_wip_action',
            condition: '按冻结路线办理；包装工序适用仓库查货包装权限。',
          },
          {
            action: 'quality.pass_quality_inspection',
            label: '品质判定工序检验',
            roles: ['quality'],
            anyOf: [PermissionCode.QUALITY_INSPECTION_UPDATE],
            required: [PermissionCode.QUALITY_INSPECTION_READ],
            sourceRead: 'quality.get_quality_inspection',
            sourceCondition: 'quality_wip',
            condition: '冻结路线要求质量关口时适用。',
          },
        ],
        stateRefs: [state('source.outsourcing_order', 'confirmed', 'precondition'), state('fact.production_wip_batch', 'ACCEPTED', 'result')],
      }),
      'outsourcing_stage:creates_fact_draft:outsourcing_payable_draft': step({
        verificationRuleIds: ['outsourcing-source-handoff'],
        responsibilityMode: 'human',
ownerPoolKeys: ['finance'],
capabilityKeys: [PermissionCode.FINANCE_PAYABLE_CONFIRM],
        stateRefs: [state('fact.production_wip_batch', 'ACCEPTED', 'precondition'), state('fact.finance', 'DRAFT', 'result')],
      }),
      'outsourcing_payable_draft:posts_fact:outsourcing_payable': step({
        verificationRuleIds: ['finance-source-posting'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        capabilityKeys: [PermissionCode.FINANCE_PAYABLE_CONFIRM],
        stateTransitionRefs: [transition('fact.finance', 'DRAFT->POSTED')],
      }),
    }),
    profile: profile({
      happyStepKeys: [
        'outsourcing_order:posts_fact:outsourcing_stage',
        'outsourcing_stage:creates_fact_draft:outsourcing_payable_draft',
        'outsourcing_order:posts_fact:outsourcing_issue',
        'outsourcing_issue:returns:outsourcing_return',
        'outsourcing_return:creates_fact_draft:outsourcing_quality',
        'outsourcing_quality:posts_fact:outsourcing_lot',
        'outsourcing_lot:creates_fact_draft:outsourcing_payable_draft',
        'outsourcing_payable_draft:posts_fact:outsourcing_payable',
      ],
      interruptionStepKeys: [
        'outsourcing_return:creates_fact_draft:outsourcing_quality',
        'outsourcing_quality:posts_fact:outsourcing_lot',
      ],
      interruptionKinds: ['rejected', 'returned', 'recovery'],
      correctionStepKeys: ['outsourcing_order:posts_fact:outsourcing_issue'],
      protectedStepKey: 'outsourcing_order:posts_fact:outsourcing_issue',
      wrongStateStepKey: 'outsourcing_quality:posts_fact:outsourcing_lot',
      idempotentStepKey: 'outsourcing_order:posts_fact:outsourcing_issue',
      dataStageKeys: ['source', 'facts', 'readiness'],
      interruptionTransitionRefs: [
        transition('fact.quality_inspection', 'SUBMITTED->REJECTED'),
      ],
      correctionTransitionRefs: [
        transition('fact.outsourcing', 'POSTED->CANCELLED'),
      ],
      sourceRefs: [
        SOURCE_DATA_REF,
        FACT_DATA_REF,
        'server/internal/biz/operational_fact_outsourcing_source_test.go',
        'server/internal/biz/workflow_outsource_return_qc_test.go',
      ],
    }),
  }),

  delivery_to_settlement: Object.freeze({
    steps: Object.freeze({
      'shipment_draft:starts_process:shipment_release_process': step({
        verificationRuleIds: ['shipment-release'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['sales'],
        actionAccess: [{
          action: 'customer_config.start_finished_goods_delivery_process',
          label: '提交财务放行',
          roles: ['sales'],
          anyOf: [PermissionCode.SHIPMENT_CREATE],
          sourceRead: 'customer_config.start_finished_goods_delivery_process',
        }],
        stateRefs: [state('fact.shipment', 'DRAFT', 'precondition')],
        processNodeRefs: [
          processNode(SHIPMENT_APPROVAL, 'shipment_finance_approval'),
        ],
      }),
      'shipment_release_process:creates_task:shipment_release_task': step({
        verificationRuleIds: ['shipment-release', 'workflow-boundary'],
        responsibilityMode: 'human',
        stateRefs: [state('workflow.task', 'ready', 'result')],
        processNodeRefs: [
          processNode(SHIPMENT_APPROVAL, 'shipment_finance_approval'),
        ],
      }),
      'shipment_release_task:calls_domain_command:shipment_release': step({
        verificationRuleIds: ['shipment-release'],
        responsibilityMode: 'human',
        stateTransitionRefs: [transition('workflow.task', 'ready->done')],
        processNodeRefs: [
          processNode(SHIPMENT_APPROVAL, 'shipment_finance_release'),
        ],
      }),
      'shipment_release:posts_fact:shipped': step({
        verificationRuleIds: ['shipment-release', 'shipment-capacity'],
        stateRefs: [
          state('fact.shipment_finance_release', 'APPROVED', 'precondition'),
        ],
        responsibilityMode: 'human',
        ownerPoolKeys: ['sales'],
        stateTransitionRefs: [transition('fact.shipment', 'DRAFT->SHIPPED')],
      }),
      'shipped:creates_fact_draft:receivable_draft': step({
        verificationRuleIds: ['finance-source-posting'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        actionAccess: [
          {
            action: 'operational_fact.create_receivable_from_shipment',
            label: '生成应收草稿',
            roles: ['finance'],
            anyOf: [PermissionCode.FINANCE_RECEIVABLE_CONFIRM],
            sourceRead: 'operational_fact.create_receivable_from_shipment',
          },
          {
            action: 'operational_fact.create_invoice_from_shipment',
            label: '生成发票草稿',
            roles: ['finance'],
            anyOf: [PermissionCode.FINANCE_INVOICE_CONFIRM],
            sourceRead: 'operational_fact.create_invoice_from_shipment',
          },
        ],
        stateRefs: [
          state('fact.shipment', 'SHIPPED', 'precondition'),
          state('fact.finance', 'DRAFT', 'result'),
        ],
      }),
      'receivable_draft:posts_fact:receivable': step({
        verificationRuleIds: ['finance-source-posting'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        stateTransitionRefs: [transition('fact.finance', 'DRAFT->POSTED')],
        stateRefs: [state('fact.shipment', 'SHIPPED', 'precondition')],
      }),
      'shipped:reverses:shipment_cancelled': step({
        verificationRuleIds: ['shipment-release', 'shipment-capacity', 'sales-delivery-change'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['sales'],
        stateTransitionRefs: [
          transition('fact.shipment', 'SHIPPED->CANCELLED'),
        ],
      }),
      'shipment_release_task:returns:shipment_rejected': step({
        verificationRuleIds: ['shipment-release'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        stateTransitionRefs: [transition('workflow.task', 'ready->rejected')],
        stateRefs: [
          state('fact.shipment_finance_release', 'REJECTED', 'result'),
        ],
        processNodeRefs: [
          processNode(SHIPMENT_APPROVAL, 'shipment_finance_reject'),
        ],
      }),
    }),
    profile: profile({
      happyStepKeys: [
        'shipment_draft:starts_process:shipment_release_process',
        'shipment_release_process:creates_task:shipment_release_task',
        'shipment_release_task:calls_domain_command:shipment_release',
        'shipment_release:posts_fact:shipped',
        'shipped:creates_fact_draft:receivable_draft',
        'receivable_draft:posts_fact:receivable',
      ],
      interruptionStepKeys: [
        'shipment_release_task:returns:shipment_rejected',
        'shipment_release_task:calls_domain_command:shipment_release',
      ],
      interruptionKinds: ['blocked', 'rejected', 'resume'],
      correctionStepKeys: ['shipped:reverses:shipment_cancelled'],
      protectedStepKey: 'shipment_release:posts_fact:shipped',
      wrongStateStepKey: 'shipment_release:posts_fact:shipped',
      idempotentStepKey: 'shipment_release:posts_fact:shipped',
      dataStageKeys: ['source', 'facts', 'readiness'],
      browserScenarioKinds: ['unauthorized', 'wrong_state', 'idempotency'],
      interruptionTransitionRefs: [
        transition('workflow.task', 'ready->blocked'),
        transition('workflow.task', 'blocked->ready'),
      ],
      correctionTransitionRefs: [
        transition('fact.shipment', 'SHIPPED->CANCELLED'),
      ],
      sourceRefs: [
        SOURCE_DATA_REF,
        FACT_DATA_REF,
        EXCEPTION_BROWSER_REF,
        'server/internal/biz/workflow_shipment_release_test.go',
        'server/internal/biz/operational_fact_finance_source_test.go',
      ],
    }),
  }),

  finance_payment_and_reversal: Object.freeze({
    steps: Object.freeze({
      'payment_order:starts_process:finance_payment_process': step({
        verificationRuleIds: ['finance-payment-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        capabilityKeys: [PermissionCode.FINANCE_PAYMENT_CREATE],
        actionAccess: financePaymentPreparationAccess,
        stateRefs: [state('fact.finance_payment', 'DRAFT', 'result')],
        processNodeRefs: [processNode(FINANCE_PAYMENT_APPROVAL, 'finance_payment_approval')],
      }),
      'finance_payment:starts_process:finance_payment_process': step({
        verificationRuleIds: ['finance-payment-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        capabilityKeys: [PermissionCode.FINANCE_PAYMENT_CREATE],
        actionAccess: financePaymentPreparationAccess,
        stateRefs: [state('fact.finance_payment', 'POSTED', 'precondition'), state('fact.finance_payment', 'DRAFT', 'result')],
        processNodeRefs: [processNode(FINANCE_PAYMENT_APPROVAL, 'finance_payment_approval')],
      }),
      'finance_allocation:reverses:finance_payment': step({
        verificationRuleIds: ['finance-payment-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        capabilityKeys: [PermissionCode.FINANCE_PAYMENT_REVERSE],
        stateRefs: [state('fact.finance_allocation', 'REVERSED', 'result')],
      }),

      'open_finance_fact:starts_process:finance_payment_process': step({
        verificationRuleIds: ['finance-payment-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        actionAccess: financePaymentPreparationAccess,
        stateRefs: [
          state('fact.finance', 'POSTED', 'precondition'),
          state('fact.finance_payment', 'DRAFT', 'result'),
        ],
        processNodeRefs: [
          processNode(FINANCE_PAYMENT_APPROVAL, 'finance_payment_approval'),
        ],
      }),
      'finance_payment_process:calls_domain_command:finance_payment': step({
        verificationRuleIds: ['finance-payment-flow'],
        responsibilityMode: 'human',
        stateTransitionRefs: [
          transition('fact.finance_payment', 'DRAFT->APPROVED'),
          transition('fact.finance_payment', 'APPROVED->POSTED'),
        ],
        processNodeRefs: [
          processNode(FINANCE_PAYMENT_APPROVAL, 'approve_finance_payment'),
          processNode(FINANCE_PAYMENT_APPROVAL, 'post_finance_payment'),
        ],
      }),
      'finance_payment:posts_fact:finance_allocation': step({
        verificationRuleIds: ['finance-payment-flow', 'finance-atomicity'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        capabilityKeys: [PermissionCode.FINANCE_PAYMENT_POST],
        stateRefs: [
          state('fact.finance_payment', 'POSTED', 'precondition'),
          state('fact.finance_allocation', 'POSTED', 'result'),
        ],
      }),
      'finance_allocation:derives:settled_finance_fact': step({
        verificationRuleIds: ['finance-payment-flow'],
        responsibilityMode: 'derived',
        stateTransitionRefs: [transition('fact.finance', 'POSTED->SETTLED')],
      }),
      'finance_payment:reverses:open_finance_fact': step({
        verificationRuleIds: ['finance-payment-flow', 'finance-atomicity'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        stateTransitionRefs: [
          transition('fact.finance_payment', 'POSTED->REVERSED'),
        ],
        stateRefs: [state('fact.finance', 'POSTED', 'result')],
      }),
      'open_finance_fact:posts_fact:finance_credit_note': step({
        verificationRuleIds: ['finance-credit-correction'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        capabilityKeys: [PermissionCode.FINANCE_CREDIT_NOTE_CREATE],
        stateRefs: [
          state('fact.finance', 'POSTED', 'precondition'),
          state('fact.finance_credit_note', 'POSTED', 'result'),
        ],
      }),
      'finance_credit_note:posts_fact:settled_finance_fact': step({
        verificationRuleIds: ['finance-credit-correction'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        stateTransitionRefs: [transition('fact.finance', 'POSTED->SETTLED')],
      }),
      'finance_credit_note:reverses:open_finance_fact': step({
        verificationRuleIds: ['finance-credit-correction'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        capabilityKeys: [PermissionCode.FINANCE_CREDIT_NOTE_REVERSE],
        stateRefs: [
          state('fact.finance_credit_note', 'POSTED', 'precondition'),
          state('fact.finance_credit_note', 'REVERSED', 'result'),
          state('fact.finance', 'POSTED', 'result'),
        ],
      }),
      'finance_allocation:derives:open_finance_fact': step({
        verificationRuleIds: ['finance-payment-flow'],
        responsibilityMode: 'derived',
        stateRefs: [
          state('fact.finance_allocation', 'POSTED', 'precondition'),
          state('fact.finance', 'POSTED', 'result'),
        ],
      }),
      'finance_credit_note:derives:open_finance_fact': step({
        verificationRuleIds: ['finance-credit-correction'],
        responsibilityMode: 'derived',
        stateRefs: [
          state('fact.finance_credit_note', 'POSTED', 'precondition'),
          state('fact.finance', 'POSTED', 'result'),
        ],
      }),
    }),
    profile: profile({
      happyStepKeys: [
        'payment_order:starts_process:finance_payment_process',
        'finance_payment:starts_process:finance_payment_process',
        'open_finance_fact:starts_process:finance_payment_process',
        'finance_payment_process:calls_domain_command:finance_payment',
        'finance_payment:posts_fact:finance_allocation',
        'finance_allocation:derives:settled_finance_fact',
        'finance_allocation:derives:open_finance_fact',
        'open_finance_fact:posts_fact:finance_credit_note',
        'finance_credit_note:posts_fact:settled_finance_fact',
        'finance_credit_note:derives:open_finance_fact',
      ],
      interruptionStepKeys: [
        'finance_payment_process:calls_domain_command:finance_payment',
      ],
      interruptionKinds: ['blocked', 'rejected', 'resume'],
      correctionStepKeys: [
        'finance_allocation:reverses:finance_payment',
        'finance_payment:reverses:open_finance_fact',
        'finance_credit_note:reverses:open_finance_fact',
      ],
      protectedStepKey:
        'finance_payment_process:calls_domain_command:finance_payment',
      wrongStateStepKey:
        'finance_payment_process:calls_domain_command:finance_payment',
      idempotentStepKey:
        'finance_payment_process:calls_domain_command:finance_payment',
      dataStageKeys: ['facts', 'readiness'],
      browserScenarioKinds: ['unauthorized', 'wrong_state', 'idempotency'],
      interruptionTransitionRefs: [
        transition('workflow.task', 'ready->blocked'),
        transition('workflow.task', 'blocked->ready'),
        transition('fact.finance_payment', 'DRAFT->REJECTED'),
      ],
      correctionTransitionRefs: [
        transition('fact.finance_payment', 'POSTED->REVERSED'),
        transition('fact.finance', 'SETTLED->POSTED'),
      ],
      sourceRefs: [
        FACT_DATA_REF,
        EXCEPTION_BROWSER_REF,
        'server/internal/biz/operational_fact_finance_source_test.go',
        'server/internal/biz/workflow_payable_reconciliation_test.go',
      ],
    }),
  }),

  inventory_adjustment: Object.freeze({
    steps: Object.freeze({
      'inventory_operation:starts_process:inventory_adjustment_process': step({
        verificationRuleIds: ['inventory-operation-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['warehouse'],
        stateTransitionRefs: [
          transition('fact.inventory_operation', 'DRAFT->SUBMITTED'),
        ],
        processNodeRefs: [
          processNode(
            INVENTORY_ADJUSTMENT_APPROVAL,
            'submit_inventory_adjustment'
          ),
        ],
      }),
      'inventory_adjustment_process:creates_task:inventory_adjustment_task':
        step({
          verificationRuleIds: ['inventory-operation-flow', 'workflow-boundary'],
          responsibilityMode: 'human',
          stateRefs: [state('workflow.task', 'ready', 'result')],
          processNodeRefs: [
            processNode(
              INVENTORY_ADJUSTMENT_APPROVAL,
              'inventory_adjustment_approval'
            ),
          ],
        }),
      'inventory_adjustment_task:calls_domain_command:inventory_adjustment_process':
        step({
          verificationRuleIds: ['inventory-operation-flow'],
          responsibilityMode: 'human',
          ownerPoolKeys: ['boss'],
          stateTransitionRefs: [
            transition('workflow.task', 'ready->done'),
            transition('fact.inventory_operation', 'SUBMITTED->APPROVED'),
          ],
          processNodeRefs: [
            processNode(
              INVENTORY_ADJUSTMENT_APPROVAL,
              'approve_inventory_adjustment'
            ),
          ],
        }),
      'inventory_adjustment_process:posts_fact:adjusted_inventory_lot': step({
        verificationRuleIds: ['inventory-operation-flow', 'inventory-atomicity'],
        quantityRuleIds: ['inventory-operation-flow'],
        responsibilityMode: 'human',
        stateTransitionRefs: [
          transition('fact.inventory_operation', 'APPROVED->POSTED'),
        ],
        stateRefs: [state('fact.inventory_lot', 'ACTIVE', 'result')],
        processNodeRefs: [
          processNode(
            INVENTORY_ADJUSTMENT_APPROVAL,
            'post_inventory_adjustment'
          ),
        ],
      }),
      'inventory_operation:posts_fact:adjusted_inventory_lot': step({
        verificationRuleIds: ['inventory-operation-flow', 'inventory-atomicity'],
        quantityRuleIds: ['inventory-operation-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['warehouse'],
        stateTransitionRefs: [
          transition('fact.inventory_operation', 'DRAFT->POSTED'),
        ],
        stateRefs: [state('fact.inventory_lot', 'ACTIVE', 'result')],
      }),
      'adjusted_inventory_lot:reverses:inventory_operation': step({
        verificationRuleIds: ['inventory-operation-flow'],
        quantityRuleIds: ['inventory-operation-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['warehouse'],
        stateTransitionRefs: [
          transition('fact.inventory_operation', 'POSTED->CANCELLED'),
        ],
      }),
      'inventory_adjustment_task:returns:inventory_operation': step({
        verificationRuleIds: ['inventory-operation-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['boss'],
        stateTransitionRefs: [
          transition('workflow.task', 'ready->rejected'),
          transition('fact.inventory_operation', 'SUBMITTED->REJECTED'),
        ],
        processNodeRefs: [
          processNode(
            INVENTORY_ADJUSTMENT_APPROVAL,
            'reject_inventory_adjustment'
          ),
        ],
      }),
    }),
    profile: profile({
      happyStepKeys: [
        'inventory_operation:starts_process:inventory_adjustment_process',
        'inventory_adjustment_process:creates_task:inventory_adjustment_task',
        'inventory_adjustment_task:calls_domain_command:inventory_adjustment_process',
        'inventory_adjustment_process:posts_fact:adjusted_inventory_lot',
        'inventory_operation:posts_fact:adjusted_inventory_lot',
      ],
      interruptionStepKeys: [
        'inventory_adjustment_task:returns:inventory_operation',
        'inventory_adjustment_task:calls_domain_command:inventory_adjustment_process',
      ],
      interruptionKinds: ['blocked', 'rejected', 'resume'],
      correctionStepKeys: [
        'inventory_adjustment_process:posts_fact:adjusted_inventory_lot',
        'adjusted_inventory_lot:reverses:inventory_operation',
      ],
      protectedStepKey:
        'inventory_adjustment_process:posts_fact:adjusted_inventory_lot',
      wrongStateStepKey:
        'inventory_adjustment_process:posts_fact:adjusted_inventory_lot',
      idempotentStepKey:
        'inventory_adjustment_process:posts_fact:adjusted_inventory_lot',
      dataStageKeys: ['facts', 'readiness'],
      browserScenarioKinds: ['unauthorized', 'wrong_state', 'idempotency'],
      interruptionTransitionRefs: [
        transition('workflow.task', 'ready->blocked'),
        transition('workflow.task', 'blocked->ready'),
        transition('fact.inventory_operation', 'SUBMITTED->REJECTED'),
      ],
      correctionTransitionRefs: [
        transition('fact.inventory_operation', 'POSTED->CANCELLED'),
      ],
      sourceRefs: [
        FACT_DATA_REF,
        EXCEPTION_BROWSER_REF,
        'server/internal/biz/inventory_operation_test.go',
        'server/internal/biz/inventory_process_command_test.go',
      ],
    }),
  }),

  production_exception: Object.freeze({
    steps: Object.freeze({
      'production_exception_decision:starts_process:production_exception_process':
        step({
          verificationRuleIds: ['production-exception-flow'],
          responsibilityMode: 'human',
          stateRefs: [
            state(
              'source.production_exception_decision',
              'SUBMITTED',
              'result'
            ),
          ],
          ownerPoolKeys: ['sales', 'production'],
          actionAccess: [
            { action: 'operational_fact.submit_production_exception',
              label: '不合格处置',
              roles: ['sales'],
              anyOf: [PermissionCode.PRODUCTION_EXCEPTION_SUBMIT],
              sourceRead: 'operational_fact.submit_production_exception',
              sourceCondition: 'production_exception_wip' },
            { action: 'operational_fact.submit_production_exception',
              label: '申请超领',
              roles: ['production'],
              anyOf: [PermissionCode.PRODUCTION_OVER_ISSUE_SUBMIT],
              sourceRead: 'operational_fact.submit_production_exception',
              sourceCondition: 'production_exception_over_issue' },
          ],
          processNodeRefs: [processNode(PRODUCTION_EXCEPTION_APPROVAL, 'production_exception_decision_approval')],
        }),
      'production_exception_process:creates_task:production_exception_task':
        step({
          verificationRuleIds: ['production-exception-flow', 'workflow-boundary'],
          responsibilityMode: 'human',
          stateRefs: [state('workflow.task', 'ready', 'result')],
          processNodeRefs: [
            processNode(
              PRODUCTION_EXCEPTION_APPROVAL,
              'production_exception_decision_approval'
            ),
          ],
        }),
      'production_exception_task:returns:production_exception_rejected': step({
        verificationRuleIds: ['production-exception-flow'],
        responsibilityMode: 'human',
        stateTransitionRefs: [
          transition(
            'source.production_exception_decision',
            'SUBMITTED->REJECTED'
          ),
          transition(
            'source.production_exception_decision',
            'SUBMITTED->CANCELLED'
          ),
          transition('workflow.task', 'ready->rejected'),
        ],
        processNodeRefs: [
          processNode(
            PRODUCTION_EXCEPTION_APPROVAL,
            'reject_production_exception'
          ),
        ],
      }),
      'production_exception_task:returns:production_exception_over_issue': step(
        {
          verificationRuleIds: ['production-exception-flow', 'production-capacity'],
          responsibilityMode: 'human',
          stateTransitionRefs: [
            transition(
              'source.production_exception_decision',
              'SUBMITTED->APPROVED'
            ),
          ],
          processNodeRefs: [
            processNode(
              PRODUCTION_EXCEPTION_APPROVAL,
              'approve_production_exception'
            ),
          ],
        }
      ),
      'production_exception_task:creates_task:production_exception_execution_task':
        step({
          verificationRuleIds: ['production-exception-flow'],
          responsibilityMode: 'human',
          stateTransitionRefs: [
            transition(
              'source.production_exception_decision',
              'SUBMITTED->APPROVED'
            ),
          ],
          stateRefs: [state('workflow.task', 'ready', 'result')],
          processNodeRefs: [
            processNode(
              PRODUCTION_EXCEPTION_APPROVAL,
              'production_exception_execution'
            ),
            processNode(PRODUCTION_EXCEPTION_APPROVAL, 'warehouse_exception_execution'),
          ],
        }),
      'production_exception_execution_task:calls_domain_command:production_exception_execution':
        step({
          verificationRuleIds: ['production-exception-flow'],
          responsibilityMode: 'human',
          stateTransitionRefs: [
            transition('workflow.task', 'ready->done'),
            transition(
              'source.production_exception_execution',
              'PENDING->APPLIED'
            ),
          ],
          processNodeRefs: [
            processNode(
              PRODUCTION_EXCEPTION_APPROVAL,
              'execute_production_exception'
            ),
            processNode(PRODUCTION_EXCEPTION_APPROVAL, 'execute_warehouse_production_exception'),
          ],
        }),
      'production_exception_execution:reworks:scrapped_wip': step({
        verificationRuleIds: ['production-exception-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['production', 'warehouse'],
        capabilityKeys: [PermissionCode.PRODUCTION_EXCEPTION_EXECUTE],
        stateRefs: [state('source.production_exception_execution', 'APPLIED', 'precondition'), state('fact.production_wip_batch', 'CANCELLED', 'result')],
      }),
      'production_exception_execution:reworks:affected_wip': step({
        verificationRuleIds: ['production-exception-flow', 'production-completion'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['production', 'warehouse'],
        capabilityKeys: [PermissionCode.PRODUCTION_EXCEPTION_EXECUTE],
        stateRefs: [
          state(
            'source.production_exception_execution',
            'APPLIED',
            'precondition'
          ),
        ],
      }),
      'affected_wip:derives:affected_production_fact': step({
        verificationRuleIds: ['production-exception-flow', 'production-completion'],
        responsibilityMode: 'derived',
        stateTransitionRefs: [transition('fact.production', 'DRAFT->POSTED')],
      }),
      'production_exception_over_issue:derives:affected_production_fact': step({
        verificationRuleIds: ['production-capacity', 'production-exception-flow'],
        responsibilityMode: 'derived',
        stateTransitionRefs: [transition('fact.production', 'DRAFT->POSTED')],
        stateRefs: [
          state(
            'source.production_exception_decision',
            'APPROVED',
            'precondition'
          ),
        ],
      }),
    }),
    profile: profile({
      happyStepKeys: [
        'production_exception_decision:starts_process:production_exception_process',
        'production_exception_process:creates_task:production_exception_task',
        'production_exception_task:returns:production_exception_over_issue',
        'production_exception_task:creates_task:production_exception_execution_task',
        'production_exception_execution_task:calls_domain_command:production_exception_execution',
        'production_exception_execution:reworks:affected_wip',
        'affected_wip:derives:affected_production_fact',
        'production_exception_over_issue:derives:affected_production_fact',
      ],
      interruptionStepKeys: [
        'production_exception_task:returns:production_exception_rejected',
        'production_exception_execution:reworks:scrapped_wip',
      ],
      interruptionKinds: ['blocked', 'rejected', 'resume'],
      correctionStepKeys: [
        'production_exception_execution_task:calls_domain_command:production_exception_execution',
      ],
      protectedStepKey:
        'production_exception_execution_task:calls_domain_command:production_exception_execution',
      wrongStateStepKey:
        'production_exception_execution_task:calls_domain_command:production_exception_execution',
      idempotentStepKey:
        'production_exception_execution_task:calls_domain_command:production_exception_execution',
      dataStageKeys: ['facts', 'readiness'],
      browserScenarioKinds: ['unauthorized', 'wrong_state', 'idempotency'],
      interruptionTransitionRefs: [
        transition('workflow.task', 'ready->blocked'),
        transition('workflow.task', 'blocked->ready'),
        transition(
          'source.production_exception_decision',
          'SUBMITTED->REJECTED'
        ),
      ],
      correctionTransitionRefs: [
        transition(
          'source.production_exception_execution',
          'PENDING->REVERSED'
        ),
        transition(
          'source.production_exception_execution',
          'APPLIED->REVERSED'
        ),
      ],
      sourceRefs: [
        FACT_DATA_REF,
        EXCEPTION_BROWSER_REF,
        'server/internal/biz/production_exception_decision_test.go',
        'server/internal/biz/process_runtime_workflow_decision_test.go',
      ],
    }),
  }),

  purchase_quality_disposition: Object.freeze({
    steps: Object.freeze({
      [PURCHASE_RECEIPT_STEPS.reject.key]: step(
        {
          sourceActionKeys: ['rejectionDisposition'],
          verificationRuleIds: ['purchase-source-permissions', 'purchase-rejection-flow'],
          ...PURCHASE_RECEIPT_STEPS.reject.responsibility,
          capabilityKeys: [PermissionCode.PURCHASE_RETURN_CREATE],
          stateRefs: [
            state('fact.quality_inspection', 'REJECTED', 'precondition'),
            state('fact.purchase_receipt', 'DRAFT', 'precondition'),
            state('fact.purchase_rejection_disposition', 'DRAFT', 'result'),
          ],
        }
      ),
      'purchase_disposition:returns:vendor_return_result': step({
        verificationRuleIds: ['purchase-rejection-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['purchase', 'warehouse'],
        stateTransitionRefs: [
          transition('fact.purchase_rejection_disposition', 'DRAFT->POSTED'),
        ],
        stateRefs: [state('fact.purchase_receipt', 'DRAFT', 'precondition')],
      }),
      'purchase_disposition:creates_fact_draft:replacement_receipt': step({
        verificationRuleIds: ['purchase-rejection-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['warehouse'],
        capabilityKeys: [PermissionCode.PURCHASE_RETURN_POST, PermissionCode.PURCHASE_RECEIPT_CREATE],
        stateTransitionRefs: [
          transition('fact.purchase_rejection_disposition', 'DRAFT->POSTED'),
        ],
        stateRefs: [
          state('fact.purchase_receipt', 'DRAFT', 'precondition'),
          state('fact.purchase_receipt', 'DRAFT', 'result'),
        ],
      }),
      'replacement_receipt:creates_fact_draft:replacement_quality': step({
        verificationRuleIds: ['purchase-rejection-flow', 'purchase-quality-handoff'],
        stateRefs: [
          state('fact.purchase_receipt', 'DRAFT', 'precondition'),
          state('fact.quality_inspection', 'SUBMITTED', 'result'),
        ],
      }),
    }),
    profile: profile({
      happyStepKeys: [
        'rejected_purchase_quality:creates_fact_draft:purchase_disposition',
        'purchase_disposition:returns:vendor_return_result',
        'purchase_disposition:creates_fact_draft:replacement_receipt',
        'replacement_receipt:creates_fact_draft:replacement_quality',
      ],
      interruptionStepKeys: [
        'rejected_purchase_quality:creates_fact_draft:purchase_disposition',
      ],
      interruptionKinds: ['rejected', 'recovery'],
      correctionStepKeys: [
        'purchase_disposition:returns:vendor_return_result',
        'purchase_disposition:creates_fact_draft:replacement_receipt',
      ],
      protectedStepKey:
        'rejected_purchase_quality:creates_fact_draft:purchase_disposition',
      wrongStateStepKey: 'purchase_disposition:returns:vendor_return_result',
      idempotentStepKey:
        'purchase_disposition:creates_fact_draft:replacement_receipt',
      dataStageKeys: ['facts', 'readiness'],
      interruptionTransitionRefs: [
        transition('fact.quality_inspection', 'SUBMITTED->REJECTED'),
      ],
      correctionTransitionRefs: [
        transition('fact.purchase_rejection_disposition', 'POSTED->CANCELLED'),
      ],
      sourceRefs: [
        FACT_DATA_REF,
        'server/internal/data/purchase_rejection_disposition_repo.go',
        'server/internal/biz/purchase_rejection_disposition.go',
      ],
    }),
  }),

  outsourcing_quality_disposition: Object.freeze({
    steps: Object.freeze({
      'rejected_outsourcing_quality:creates_fact_draft:outsourcing_disposition':
        step({
          verificationRuleIds: ['outsourcing-quality-flow'],
          quantityRuleIds: ['outsourcing-quality-flow'],
          responsibilityMode: 'human',
          ownerPoolKeys: ['quality'],
          actionAccess: [{
            action: 'operational_fact.create_outsourcing_return_disposition',
            label: '创建委外处置草稿',
            roles: ['quality'],
            anyOf: [PermissionCode.QUALITY_EXCEPTION_HANDLE],
            sourceRead: 'operational_fact.create_outsourcing_return_disposition',
            condition: '来源为仍有效且已判拒收的委外回货检验。',
          }],
          stateRefs: [
            state('fact.quality_inspection', 'REJECTED', 'precondition'),
            state('fact.outsourcing_return_disposition', 'DRAFT', 'result'),
          ],
        }),
      'outsourcing_disposition:returns:outsourcing_correction': step({
        verificationRuleIds: ['outsourcing-quality-flow'],
        quantityRuleIds: ['outsourcing-quality-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['warehouse'],
        stateTransitionRefs: [
          transition('fact.outsourcing_return_disposition', 'DRAFT->POSTED'),
        ],
      }),
      'outsourcing_correction:posts_fact:outsourcing_quarantine_lot': step({
        verificationRuleIds: ['outsourcing-quality-flow'],
        responsibilityMode: 'system',
        stateRefs: [
          state(
            'fact.outsourcing_return_disposition',
            'POSTED',
            'precondition'
          ),
          state('fact.inventory_lot', 'HOLD', 'result'),
        ],
      }),
    }),
    profile: profile({
      happyStepKeys: [
        'rejected_outsourcing_quality:creates_fact_draft:outsourcing_disposition',
        'outsourcing_disposition:returns:outsourcing_correction',
        'outsourcing_correction:posts_fact:outsourcing_quarantine_lot',
      ],
      interruptionStepKeys: [
        'rejected_outsourcing_quality:creates_fact_draft:outsourcing_disposition',
      ],
      interruptionKinds: ['rejected', 'returned', 'recovery'],
      correctionStepKeys: [
        'outsourcing_disposition:returns:outsourcing_correction',
      ],
      protectedStepKey:
        'outsourcing_disposition:returns:outsourcing_correction',
      wrongStateStepKey:
        'outsourcing_disposition:returns:outsourcing_correction',
      idempotentStepKey:
        'outsourcing_disposition:returns:outsourcing_correction',
      dataStageKeys: ['facts', 'readiness'],
      interruptionTransitionRefs: [
        transition('fact.quality_inspection', 'SUBMITTED->REJECTED'),
      ],
      correctionTransitionRefs: [
        transition('fact.outsourcing_return_disposition', 'POSTED->CANCELLED'),
      ],
      sourceRefs: [
        FACT_DATA_REF,
        'server/internal/biz/outsourcing_return_disposition_test.go',
        'server/internal/biz/workflow_outsource_return_qc_test.go',
      ],
    }),
  }),

  purchase_posting_corrections: Object.freeze({
    steps: Object.freeze({
      'posted_purchase_receipt:returns:purchase_return_correction': step({
        sourceActionKeys: ['receiptReturn', 'qualityReturn'],
        verificationRuleIds: ['purchase-source-permissions', 'purchase-return-flow'],
        capabilityKeys: [PermissionCode.PURCHASE_RETURN_CREATE],
        responsibilityMode: 'human',
        ownerPoolKeys: ['purchase', 'warehouse'],
        stateRefs: [state('fact.purchase_receipt', 'POSTED', 'precondition'), state('fact.purchase_return', 'DRAFT', 'result')],
      }),
      'posted_purchase_receipt:creates_fact_draft:purchase_adjustment_correction':
        step({
          sourceActionKeys: ['receiptAdjustment'],
          verificationRuleIds: ['purchase-source-permissions', 'receipt-adjustment', 'purchase-adjustment-flow'],
          capabilityKeys: [PermissionCode.PURCHASE_RECEIPT_ADJUSTMENT_CREATE],
          responsibilityMode: 'human',
          ownerPoolKeys: ['purchase', 'warehouse'],
          stateRefs: [state('fact.purchase_receipt', 'POSTED', 'precondition'), state('fact.purchase_receipt_adjustment', 'DRAFT', 'result')],
        }),
      'purchase_return_correction:posts_fact:corrected_purchase_inventory':
        step({
          verificationRuleIds: ['purchase-return-flow'],
          responsibilityMode: 'human',
          ownerPoolKeys: ['purchase', 'warehouse'],
          stateTransitionRefs: [
            transition('fact.purchase_return', 'DRAFT->POSTED'),
          ],
          stateRefs: [state('fact.inventory_lot', 'ACTIVE', 'result')],
        }),
      'purchase_adjustment_correction:posts_fact:corrected_purchase_inventory':
        step({
          verificationRuleIds: ['receipt-adjustment', 'purchase-adjustment-flow'],
          responsibilityMode: 'human',
          ownerPoolKeys: ['purchase', 'warehouse'],
          stateTransitionRefs: [
            transition('fact.purchase_receipt_adjustment', 'DRAFT->POSTED'),
          ],
          stateRefs: [state('fact.inventory_lot', 'ACTIVE', 'result')],
        }),
      'corrected_purchase_inventory:creates_fact_draft:corrected_purchase_finance': step({
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        sourceActionKeys: ['payable'],
        capabilityKeys: [PermissionCode.FINANCE_PAYABLE_CONFIRM],
        verificationRuleIds: ['purchase-payable-source'],
        stateRefs: [state('fact.finance', 'DRAFT', 'result')],
      }),
      'corrected_purchase_inventory:posts_fact:purchase_finance_adjustment': step({
        responsibilityMode: 'human',
        ownerPoolKeys: ['finance'],
        capabilityKeys: [PermissionCode.FINANCE_CREDIT_NOTE_CREATE],
        verificationRuleIds: ['purchase-payable-source', 'finance-atomicity'],
        stateRefs: [state('fact.finance_credit_note', 'POSTED', 'result')],
      }),
      'purchase_finance_adjustment:derives:corrected_purchase_finance': step({
        responsibilityMode: 'derived',
        verificationRuleIds: ['purchase-payable-source', 'finance-atomicity'],
        stateRefs: [state('fact.finance_credit_note', 'POSTED', 'precondition')],
      }),
      'purchase_return_correction:reverses:posted_purchase_receipt': step({
        verificationRuleIds: ['purchase-return-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['purchase', 'warehouse'],
        stateTransitionRefs: [
          transition('fact.purchase_return', 'POSTED->CANCELLED'),
        ],
      }),
      'purchase_adjustment_correction:reverses:posted_purchase_receipt': step({
        verificationRuleIds: ['receipt-adjustment', 'purchase-adjustment-flow'],
        responsibilityMode: 'human',
        ownerPoolKeys: ['purchase', 'warehouse'],
        stateTransitionRefs: [
          transition('fact.purchase_receipt_adjustment', 'POSTED->CANCELLED'),
        ],
      }),
    }),
    profile: profile({
      happyStepKeys: [
        'posted_purchase_receipt:returns:purchase_return_correction',
        'posted_purchase_receipt:creates_fact_draft:purchase_adjustment_correction',
        'purchase_return_correction:posts_fact:corrected_purchase_inventory',
        'purchase_adjustment_correction:posts_fact:corrected_purchase_inventory',
        'corrected_purchase_inventory:creates_fact_draft:corrected_purchase_finance',
        'corrected_purchase_inventory:posts_fact:purchase_finance_adjustment',
        'purchase_finance_adjustment:derives:corrected_purchase_finance',
      ],
      interruptionStepKeys: [
        'posted_purchase_receipt:returns:purchase_return_correction',
        'posted_purchase_receipt:creates_fact_draft:purchase_adjustment_correction',
      ],
      interruptionKinds: ['retry', 'recovery'],
      correctionStepKeys: [
        'purchase_return_correction:reverses:posted_purchase_receipt',
        'purchase_adjustment_correction:reverses:posted_purchase_receipt',
      ],
      protectedStepKey:
        'posted_purchase_receipt:returns:purchase_return_correction',
      wrongStateStepKey:
        'posted_purchase_receipt:returns:purchase_return_correction',
      idempotentStepKey:
        'posted_purchase_receipt:returns:purchase_return_correction',
      dataStageKeys: ['facts', 'readiness'],
      interruptionTransitionRefs: [
        transition('fact.purchase_return', 'DRAFT->CANCELLED'),
        transition('fact.purchase_receipt_adjustment', 'DRAFT->CANCELLED'),
      ],
      correctionTransitionRefs: [
        transition('fact.purchase_return', 'POSTED->CANCELLED'),
        transition('fact.purchase_receipt_adjustment', 'POSTED->CANCELLED'),
      ],
      sourceRefs: [
        FACT_DATA_REF,
        'server/internal/biz/inventory_operation_test.go',
        'server/internal/biz/operational_fact_finance_source_test.go',
      ],
    }),
  }),
})
