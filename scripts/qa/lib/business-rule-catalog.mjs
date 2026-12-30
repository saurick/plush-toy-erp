// 只登记需要持续保护的业务约束及其测试，不在这里重新实现业务公式或状态机。
export const BUSINESS_RULE_CATEGORIES = Object.freeze([
  { value: "transaction", label: "事务与回滚" },
  { value: "quantity", label: "数量与金额" },
  { value: "consistency", label: "业务数据一致性" },
  { value: "concurrency", label: "并发与幂等" },
  { value: "boundary", label: "权限与事实边界" },
  { value: "growth", label: "数据增长与资源边界" },
]);

const source = (file, name, gate = "postgres", reading) =>
  Object.freeze({
    file: `server/internal/${file}`,
    package: `server/internal/${file.slice(0, file.lastIndexOf("/"))}`,
    name,
    gate,
    ...reading,
  });
const rule = (id, label, category, domain, standard, tests) =>
  Object.freeze({
    id,
    label,
    category,
    domain,
    standard,
    tests: Object.freeze(tests),
  });
const web = (file, name, directory = "utils") => {
  const testPath = `web/src/erp/${directory}/${file}`;
  return Object.freeze({
    file: testPath,
    package: testPath,
    name,
    gate: "web",
    ...(/\p{Script=Han}/u.test(name) ? { purpose: name } : {}),
  });
};

export const BUSINESS_RULES = Object.freeze([
  rule(
    "bom-material-selection",
    "BOM 物料选择与历史关联",
    "consistency",
    "masterdata",
    "BOM 新关联只选择启用物料；历史停用关联保留名称和提示，清空或替换后不再作为候选。原表关键属性冲突时禁止关联；新建必须显式操作并核对建档权限。",
    [
      web("BOMMaterialSelect.test.mjs", "下拉直接选择且无逐项核对入口，冲突仍禁用；新建必须显式点击", "components/bom"),
      web("BOMMaterialSelect.test.mjs", "找不到对应物料时仍可直接新建，不自动建档或关联其他候选", "components/bom"),
      web("BOMMaterialSelect.test.mjs", "没有建档权限仍可选择现有物料，隐藏新建入口且不暴露核对按钮", "components/bom"),
      web("BOMMaterialSelect.test.mjs", "历史停用关联保留名称和提示，清空或换选后不再成为候选", "components/bom"),
      web("BOMMaterialSelect.test.mjs", "未预载的历史停用档案按 ID 回显，搜索候选仍仅查询启用项", "components/bom"),
    ],
  ),
  rule(
    "sales-acceptance", "销售提交、受理与拒绝", "boundary", "source-documents",
    "提交建立受理与岗位任务；批准、拒绝和取消按正式分支办理，不代写生产或出货事实。",
    [
      source("biz/sales_order_test.go", "TestSalesOrderProcessDomainCommandSubmitBindsUsecase", "server"),
      source("biz/sales_order_test.go", "TestSalesOrderAcceptanceProcessSubmitCreatesBossApprovalAndPmcReview", "server"),
      source("biz/sales_order_test.go", "TestSalesOrderUsecaseLifecycleGuards", "server"),
      source("biz/process_runtime_task_reject_test.go", "TestProcessRuntimeUsecaseStandardApprovalRejectionCompletesTerminalBranch", "server"),
      source("data/process_runtime_source_order_postgres_test.go", "TestProcessRuntimePostgresSalesApprovalRejectionTerminatesSourceAndProcess"),
    ],
  ),
  rule(
    "sales-delivery-change", "未交余量改期与出货冲正", "consistency", "source-documents",
    "改期仅适用于确认时的待交余量。出货冲正后按实际范围复核，不能改写原承诺、已出货事实或重复确认。",
    [
      source("data/sales_order_delivery_change_test.go", "TestSalesOrderDeliveryChangeAffectsOnlyCurrentRemainder", "server"),
      source("data/sales_order_delivery_change_test.go", "TestSalesOrderDeliveryChangePostgresSerializesConfirmers"),
    ],
  ),
  rule(
    "engineering-readiness", "工程准备、用料审批与采购交接", "transaction", "source-documents",
    "工程完成须满足正式资料条件；用料两级审核保留任务和版本，财务审核失败不得留下采购单。",
    [
      source("data/engineering_material_auto_test.go", "TestEngineeringMaterialAutoSubmitOnEngineeringCompletion", "server"),
      source("data/engineering_material_auto_test.go", "TestEngineeringMaterialAutoSubmitWaitsForReadySources", "server"),
      source("data/engineering_material_workflow_test.go", "TestEngineeringMaterialWorkflowApprovalHandoffAndReplay", "server"),
      source("data/engineering_material_workflow_test.go", "TestEngineeringMaterialWorkflowFinanceAuditFailureRollsBackPurchaseOrders", "server"),
      source("data/engineering_material_auto_test.go", "TestSourceDocumentPostgresEngineeringMaterialAutomaticHandoff"),
    ],
  ),
  rule(
    "production-order-readiness", "生产发布、来源与冻结路线", "boundary", "fact-production",
    "生产单发布复核来源和数量并冻结路线；来源归属错误或准备失败须回滚，不能用任务完成替代发布。",
    [
      source("data/production_order_repo_test.go", "TestProductionOrderRepoAggregateLifecycleCASAndExactReplay", "server"),
      source("data/production_order_repo_test.go", "TestProductionOrderRepoReferenceOwnershipAndTransactionRollback", "server"),
      source("data/production_order_repo_test.go", "TestProductionOrderSalesSourceEligibilityIsRecheckedForCreateSaveRelease", "server"),
      source("data/production_wip_repo_test.go", "TestProductionWIPReleaseFreezesExactRouteAndRollsBackInvalidResolution", "server"),
      source("data/production_order_postgres_concurrency_test.go", "TestProductionOrderPostgresSalesEligibilityLocksAndRollsBack"),
    ],
  ),
  rule(
    "stock-reservation-source", "销售预留来源、可用量与重放", "quantity", "fact-inventory",
    "成品预留由正式销售来源显式建立并复核可用量；无效来源拒绝，相同意图重放不重复预留。",
    [
      source("data/operational_fact_reservation_source_test.go", "TestOperationalFactRepoCreateStockReservationFromSalesOrderDerivesSourceAndReplaysIntent", "server"),
      source("data/operational_fact_reservation_source_test.go", "TestOperationalFactRepoCreateStockReservationFromSalesOrderRejectsInvalidSourceState", "server"),
      source("data/operational_fact_repo_test.go", "TestOperationalFactRepo_StockReservationChecksAvailableQuantity", "server"),
    ],
  ),
  rule(
    "production-material-preparation", "物料齐套与计划调整", "quantity", "fact-production",
    "按当前有效用料、正式领料与正常委外发料核对剩余；可领和缺口受仓库范围约束。领料或分派后由 PMC 提交、生产经理复核未投入余量，批准后保留已购已领和已做的依据，按新版本复查。",
    [
      source("data/production_material_lifecycle_test.go", "TestProductionOrderPreparationGroupsDemandAndRespectsWarehouseScope", "server"),
      source("data/production_material_lifecycle_test.go", "TestProductionOrderAdjustmentReplaysAndUsesReplacementInWIPAndIssue", "server"),
      source("data/production_plan_review_test.go", "TestProductionPlanReviewApprovesOnlyRemainingDemand", "server"),
      source("data/production_plan_review_test.go", "TestProductionReplanPreservesAssignedClothAndChangesOnlyUnusedTrim", "server"),
    ],
  ),
  rule(
    "production-material-issue", "普通领料与批次扣账", "quantity", "fact-production",
    "按生产行和有效需求登记普通领料。仓库确认后按所选批次扣账，与委外合同发料共用额度。",
    [
      source("data/production_order_material_issue_test.go", "TestProductionMaterialIssueFromOrderLifecycleDerivesSourceAndReversesInventory", "server", {
        purpose: "核对领料是否继承生产单用料。确认后扣减指定批次并更新已领量，超领时草稿和库存流水不变，冲正后恢复库存和剩余用料额度。",
        scope: "内存 SQLite · 后端业务与库存读回",
      }),
      source("data/production_material_usage_postgres_test.go", "TestProductionMaterialIssuePostgresConcurrentCrossChainIssue", "postgres", {
        purpose: "普通领料与委外发料同时占用同一笔用料额度时，只允许一笔过账。核对已领量、剩余量和生产进度一致。",
        scope: "隔离 PostgreSQL · 两笔并发过账",
      }),
    ],
  ),
  rule(
    "production-rework-receipt", "按原收仓返工与补制", "quantity", "fact-production",
    "生产发起返工，仓库核对原仓、原批与实点数。另一位生产人员确认才扣回原批一次并建立补制批。各收仓单分开计算可包装量，补制另行检验与收仓。",
    [
      source("data/production_rework_source_test.go", "TestProductionReworkFromCompletionOwnsSourceQuantityAndReversal", "server"),
      source("data/production_rework_source_test.go", "TestProductionReworkPackagingHandoffUsesNetHandworkQuantity", "server"),
      source("data/production_rework_source_postgres_test.go", "TestProductionReworkPostgresConcurrentQuantityAndSourceCancellation"),
    ],
  ),
  rule(
    "production-material-return", "原批次余料退仓与冲正", "quantity", "fact-production",
    "手工全行完成后按原过账领料登记实退，仓库确认后回到原仓库和批次。累计退量受原出库数量控制，冲正保留前后库存记录。",
    [
      source("data/production_material_lifecycle_test.go", "TestProductionMaterialReturnAfterHandworkPostsAndReversesOriginalBatch", "server"),
      source("data/production_order_fact_postgres_concurrency_test.go", "TestProductionMaterialReturnPostgresSerializesConcurrentRegistrationAndPosting"),
      source("data/production_cost_test.go", "TestProductionMaterialReturnPostgresFrozenCostCorrection", "postgres", {
        purpose: "前月退料冲正后，次月成本承接一次差额，历史版和重放均保持不变。",
        scope: "隔离 PostgreSQL · 领料、退仓、跨月核对与冲正",
      }),
    ],
  ),
  rule(
    "production-completion", "在制、入库、质检与包装分工", "boundary", "fact-production",
    "完工绑定正式来源；成品入库、质量关口与包装分别满足条件，在制数量和转序保持守恒。",
    [
      source("data/production_order_fact_linkage_test.go", "TestProductionCompletionFromOrderDerivesSourceAndReplays", "server"),
      source("data/production_order_fact_linkage_test.go", "TestProductionOrderFactLinkageQuantityReversalAndCancellation", "server"),
      source("data/production_wip_quality_inspection_repo_test.go", "TestProductionWIPQualityInspectionSequentialPassAndProjection", "server"),
      source("data/production_wip_repo_test.go", "TestProductionWIPSplitTransferReworkPackagingAndCompletionGate", "server"),
      source("biz/production_wip_test.go", "TestProductionWIPPackagingConfirmationIsIndependentAndRequiredOnlyAtStart", "server"),
      source("data/production_order_fact_postgres_concurrency_test.go", "TestProductionOrderPostgresConcurrentFactReplayAndQuantityWinner"),
      source("data/production_wip_quality_inspection_repo_test.go", "TestProductionWIPQualityInspectionPostgresConcurrentDecision"),
    ],
  ),
  rule(
    "outsourcing-source-handoff", "委外发料、回货与合同应付", "quantity", "fact-outsourcing",
    "发料和回货复核订单来源、行类型和累计数量；工序验收按合同结清并独立生成应付。",
    [
      source("data/operational_fact_outsourcing_source_test.go", "TestOutsourcingFactFromOrderDerivesSourceAndRestrictsLineTypes", "server"),
      source("data/operational_fact_outsourcing_source_test.go", "TestOutsourcingFactFromOrderEnforcesPostedQuantityAndAllowsClosedSourceReversal", "server"),
      source("data/outsourcing_closure_regression_test.go", "TestOutsourcingStageNormalCloseAndPayable", "server"),
      source("data/operational_fact_finance_business_source_test.go", "TestOutsourcingReturnPayableAmountUsesStoredPrecision", "server"),
      source("data/outsourcing_closure_regression_test.go", "TestOutsourcingNormalClosePostgresStagePayable"),
    ],
  ),
  rule(
    "shipment-release", "财务放行、实际出货与取消", "transaction", "fact-shipment",
    "财务批准或拒绝写入正式放行结果；实际出货另行扣库，取消时按来源恢复库存并保留流水。",
    [
      source("biz/shipment_process_command_test.go", "TestShipmentProcessDomainCommandFinanceReleaseBindsUsecase", "server"),
      source("biz/shipment_process_command_test.go", "TestShipmentProcessDomainCommandFinanceRejectRecordsReasonAndCompletesBranch", "server"),
      source("data/operational_fact_repo_test.go", "TestOperationalFactRepo_ShipShipmentAndCancelWritesOutboundReversal", "server"),
      source("data/operational_fact_repo_test.go", "TestOperationalFactRepo_ShipmentFinanceReleaseProcessCommandUsesExistingTransaction", "server"),
    ],
  ),
  rule(
    "finance-source-posting", "应收应付来源与独立过账", "boundary", "fact-finance",
    "应收及发票以实际出货为前提，应付读取正式采购或委外来源；草稿生成与财务过账分开。",
    [
      source("data/operational_fact_repo_test.go", "TestOperationalFactUsecase_ReceivableAndInvoiceRequireShippedShipment", "server"),
      source("data/operational_fact_finance_business_source_test.go", "TestFinanceBusinessSourcesSQLite", "server"),
      source("data/operational_fact_finance_business_source_test.go", "TestFinanceBusinessSourcesPostgres"),
    ],
  ),
  rule(
    "finance-payment-flow", "首款、退款、核销与冲销", "transaction", "fact-finance",
    "收付款按方向、往来方与来源办理；首款抵扣、退款、核销和冲销分别保留原款、余额与关联。",
    [
      source("biz/exception_process_command_test.go", "TestFinancePaymentProcessCommandHandlersCanonicalizeAndExecute", "server"),
      source("biz/finance_payment_usecase_behavior_test.go", "TestFinancePaymentUsecaseCancellationAndReversalKeepAuditBoundary", "server"),
      source("data/finance_payment_balance_repo_test.go", "TestFinanceAdvanceBeforeShipmentRefundAndReversal", "server"),
      source("data/finance_payment_balance_repo_test.go", "TestFinanceAdvanceAllocationOrderScopeAndRecovery", "server"),
      source("data/operational_fact_finance_payment_repo_test.go", "TestFinancePaymentMultiAllocationAndReversal", "server"),
      source("data/operational_fact_finance_payment_repo_test.go", "TestFinancePaymentRejectsCrossCounterpartyAndOverAllocation", "server"),
      source("data/finance_payment_balance_repo_test.go", "TestOperationalFactRepoFinanceAdvanceBeforeShipmentRefundAndReversalPostgres"),
    ],
  ),
  rule(
    "finance-credit-correction", "红冲、反向红冲与未结余额", "transaction", "fact-finance",
    "账款纠正保留原记录，红冲和反向红冲重算未结余额；余额归零才结清，有依赖时拒绝取消。",
    [
      source("data/operational_fact_finance_payment_repo_test.go", "TestFinanceCreditNoteAndReversalPreserveOriginal", "server"),
      source("data/operational_fact_finance_payment_repo_test.go", "TestFinanceCreditNoteRejectsAdjustmentAfterSettlement", "server"),
      source("data/operational_fact_finance_payment_repo_test.go", "TestFinanceFactCancellationRequiresPaymentAndCreditReversal", "server"),
    ],
  ),
  rule(
    "inventory-operation-flow", "盘点复核、调拨与库存纠正", "transaction", "fact-inventory",
    "盘点及人工调整经受控复核后过账，调拨独立办理；冲正保留原流水，零差异与混合行保留审计。",
    [
      source("biz/exception_process_command_test.go", "TestInventoryAdjustmentProcessCommandHandlersEnforceOwnerAndState", "server"),
      source("data/inventory_operation_repo_test.go", "TestInventoryOperationTransferPostCancelAndReplay", "server"),
      source("data/inventory_operation_repo_test.go", "TestInventoryOperationCycleCountStaleAndManualAdjustmentGuard", "server"),
      source("data/inventory_operation_repo_test.go", "TestInventoryOperationCountZeroAndMixedLinesRetainAudit", "server"),
    ],
  ),
  rule(
    "production-exception-flow", "异常决定、显式执行与批次恢复", "boundary", "fact-production",
    "异常按正式方案审批并显式执行；返工、换厂、重做、报废与让步分别保留原批及来源，撤销后重新决定须留痕。",
    [
      source("biz/production_exception_decision_test.go", "TestProductionExceptionSubmitRequiresExplicitDecision", "server"),
      source("biz/exception_process_command_test.go", "TestProductionExceptionProcessCommandHandlersRouteExactDecision", "server"),
      source("data/production_exception_execution_test.go", "TestProductionExceptionBranchesKeepStockAndSupplierHistory", "server"),
      source("data/production_exception_execution_test.go", "TestProductionExceptionOriginalSupplierExecutesNewContract", "server"),
      source("data/production_exception_redecision_test.go", "TestProductionExceptionRedecision", "server"),
      source("data/production_wip_quality_concession_test.go", "TestProductionWIPConcessionContinuesFrozenGates", "server"),
      source("data/production_wip_variants_postgres_test.go", "TestProductionOrderPostgresShellDispositionRollbackReplayAndReversal"),
    ],
  ),
  rule(
    "purchase-rejection-flow", "首次拒收退厂与补换交接", "boundary", "fact-purchase",
    "未入库拒收退厂不扣库存，补换实点生成新待收和逐行检验；原收货与每轮补换分别留痕。",
    [
      source("data/purchase_rejection_disposition_repo_test.go", "TestPurchaseRejectionDispositionPostsWithoutInventoryAndKeepsDraftReceipt", "server"),
      source("data/purchase_rejection_disposition_repo_test.go", "TestPurchaseRejectionDispositionRejectsPostedReceiptSource", "server"),
      source("data/purchase_rejection_disposition_repo_test.go", "TestPurchaseRejectionDispositionAccumulatesAndCreatesReplacementReceipt", "server"),
      source("data/purchase_rejection_disposition_repo_test.go", "TestPurchaseReceiptPostgresReplacementCountHandoff"),
    ],
  ),
  rule(
    "outsourcing-quality-flow", "委外检验、隔离与不合格处置", "boundary", "fact-quality",
    "委外回货质检和库存处置分别办理；返厂、返工及撤销校验应付与批次依赖，冲正保留原记录。",
    [
      source("data/outsourcing_return_disposition_repo_test.go", "TestOutsourcingReturnToVendorPostsOutAndCancelsWithReversal", "server"),
      source("data/outsourcing_return_disposition_repo_test.go", "TestOutsourcingReturnToVendorBlockedByActivePayable", "server"),
      source("data/outsourcing_return_disposition_repo_test.go", "TestOutsourcingRejectedReturnReworkRequiresApproval", "server"),
      source("data/quality_inspection_outsourcing_source_test.go", "TestQualityInspectionFromOutsourcingReturnDerivesSourceAndGuardsCancellation", "server"),
      source("data/quality_inspection_outsourcing_source_test.go", "TestQualityInspectionFromOutsourcingReturnReusesLifecycle", "server"),
      source("data/outsourcing_return_disposition_repo_test.go", "TestQualityInspectionFromOutsourcingReturnPostgresDispositionClosure"),
    ],
  ),
  rule(
    "purchase-adjustment-flow", "入库调整、来源数量与冲正", "transaction", "fact-purchase",
    "数量、批次与仓库修正保留原入库；累计退货和调整量受有效来源约束，冲正恢复原影响。",
    [
      source("data/inventory_repo_purchase_receipt_adjustment_test.go", "TestInventoryRepo_PurchaseReceiptAdjustmentQuantityLifecycleAndProtection", "server"),
      source("data/inventory_repo_purchase_receipt_adjustment_test.go", "TestInventoryRepo_PurchaseReceiptAdjustmentEffectiveQuantityAndReturnLimit", "server"),
      source("data/inventory_repo_purchase_receipt_adjustment_test.go", "TestInventoryRepo_PurchaseReceiptAdjustmentCorrectionGuardsAndLotIsolation", "server"),
    ],
  ),
  rule(
    "purchase-return-flow", "采购退货、批次隔离与库存冲正", "transaction", "fact-purchase",
    "已入库退货绑定来源行与批次并校验累计数量；过账和冲正分别扣回库存，原单及原流水保留。",
    [
      source("data/inventory_repo_purchase_return_test.go", "TestInventoryRepo_PurchaseReturnLifecycle", "server"),
      source("data/inventory_repo_purchase_return_test.go", "TestInventoryRepo_PurchaseReturnLotIsolationAndReceiptItemValidation", "server"),
      source("data/inventory_repo_purchase_return_test.go", "TestInventoryRepo_PurchaseReturnReceiptItemCumulativeLimit", "server"),
      source("data/inventory_repo_purchase_return_test.go", "TestInventoryRepo_ReversalIgnoresCurrentLotStatus", "server"),
      source("data/inventory_postgres_purchase_return_test.go", "TestPurchaseReturnPostgresFlow"),
    ],
  ),
  rule(
    "purchase-source-permissions", "采购来源读取与岗位权限", "boundary", "fact-purchase",
    "按岗位授予来源只读和本岗办理权限；不附带上游编辑、审批权。仓库与品质无采购价格权限仍可带入数量和来源关联；缺少来源权限时提示，撤权后清理窗口，后端再次校验且禁止越权写入。",
    [
      source("biz/rbac_test.go", "TestBuiltinPurchaseChainSourcePermissionsKeepJobBoundaries", "server"),
      source("service/jsonrpc_sensitive_fields_test.go", "TestPurchaseSourceReadPolicyKeepsRoleQuantitiesWithoutLeakingPrices", "server"),
      source("service/jsonrpc_purchase_test.go", "TestJsonrpcDispatcher_PurchaseReceiptSourceMethodsRequirePurchaseOrderRead", "server"),
      source("service/jsonrpc_source_action_permission_test.go", "TestSourceActionReadPermissionGuardsDenyEveryMissingSourceCapabilityBeforeWrite", "server"),
      web("sourceActionAccess.test.mjs", "采购带入权限同时检查本岗、来源和敏感字段，读取不授予写入"),
      web("sourceActionAccess.test.mjs", "采购来源撤权按当前有效会话收紧，超级管理员也不能绕过客户动作限制"),
      web("sourceActionAccess.test.mjs", "采购退货调整与两类不合格处置分别检查来源，准备资料不能扩大办理权限"),
    ],
  ),
  rule(
    "purchase-approval", "采购审批任务与拒绝终点", "boundary", "workflow",
    "需人工审批时才创建采购审批任务。通过或拒绝后，服务端调用对应命令结算采购订单，库存和应付仍由各自入口办理。",
    [
      source("biz/process_runtime_test.go", "TestProcessRuntimeUsecaseStartProcessInstanceActivatesFirstWaitingApprovalNode", "server"),
      source("biz/process_runtime_task_reject_test.go", "TestProcessRuntimeUsecaseStandardApprovalRejectionCompletesTerminalBranch", "server"),
      source("data/process_runtime_source_order_postgres_test.go", "TestProcessRuntimePostgresPurchaseApprovalRejectionTerminatesSourceAndProcess"),
    ],
  ),
  rule(
    "purchase-approval-routing", "独立采购单的审批策略", "boundary", "workflow",
    "审批设置缺失或停用时阻断新流程。全部审批模式要求人工审批。金额模式仅在单据币种一致且金额严格低于正门槛时免人工审批；达到门槛、金额缺失或币种不同时仍需人工审批。免审与人工通过均走同一采购批准命令，已启动实例沿用冻结的配置版本。",
    [
      source("biz/customer_config_approval_settings_test.go", "TestDisabledApprovalBlocksNewRuntimeBeforeProcessCreation", "server"),
      source("biz/order_approval_condition_test.go", "TestOrderApprovalDecisionThresholdAndDurableBranch", "server"),
      source("biz/order_approval_condition_test.go", "TestApprovalSettingsConditionPreviewAndFrozenContract", "server"),
      source("data/order_approval_condition_test.go", "TestOrderApprovalConditionSourceTransactionAndRouting", "server", {
        purpose: "核对销售单和采购单按金额与币种进入免审或人工审批。审批回执写入失败时，订单保留草稿，流程节点无成功回执。",
        scope: "内存 SQLite · 订单与审批事务",
      }),
    ],
  ),
  rule(
    "purchase-approval-recovery", "采购批准与原意图恢复", "transaction", "workflow",
    "采购批准命令在同一事务写订单批准和命令回执。原任务动作精确重试时继续同一流程节点；已有持久回执时仅继续结算，保留原审批决定。",
    [
      source("biz/process_runtime_command_recovery_test.go", "TestProcessRuntimeUsecaseExecuteDomainCommandNodeReplaysStoredResultAfterNodeCommitFailure", "server"),
      source("service/jsonrpc_workflow_test.go", "TestJsonrpcDispatcher_LinkedProcessReconciliationFailureKeepsMutationRetryable", "server"),
    ],
  ),
  rule(
    "purchase-source-order", "采购批准与订单快照", "boundary", "source-documents",
    "收货引用已批准订单，币种和付款条件保持订单快照。维护交期保留原价和缺价状态，按采购行独立核对。",
    [
      source("biz/purchase_order_test.go", "TestPurchaseOrderUsecaseLifecycleGuards", "server"),
      source("biz/purchase_order_test.go", "TestPurchaseOrderCurrencyAndPaymentTermSnapshotContract", "server"),
      source("data/purchase_order_delivery_test.go", "TestPurchaseOrderDeliveryPreservesMissingPricesAndUsesIndependentReceipt", "server"),
    ],
  ),
  rule(
    "purchase-arrival", "分批收货与到货回滚", "transaction", "fact-purchase",
    "按采购订单行登记实收；数量进度由服务端汇总，到货失败不得遗留收货或检验事实。",
    [
      source("data/purchase_order_receipt_progress_repo_test.go", "TestPurchaseOrderReceiptProgressProjectsExactServerOwnedQuantities", "server"),
      source("data/receiving_quality_atomic_retry_postgres_test.go", "TestPurchaseReceiptPostgresArrivalFailureRollsBackAndRetries"),
    ],
  ),
  rule(
    "purchase-quality-handoff", "逐行检验与待入库交接", "boundary", "fact-quality",
    "到货逐行生成待检记录与零余额待检批次。品质按行保存判定。实点与已登记的送货标示有差异时，普通合格受阻。合格或符合条件的让步使该行待入库，待检和拒收行继续处理。品质判定只更改检验与批次状态。",
    [
      source("biz/incoming_acceptance_test.go", "TestIncomingAcceptanceExplicitQuantitiesAndIntent", "server"),
      source("data/purchase_receipt_order_quantity_test.go", "TestMaterialSupplyReceiptCreatesLineQualityGateBeforeInventoryPost", "server"),
      source("data/incoming_acceptance_test.go", "TestPurchaseReceiptPostgresIncomingAcceptance", "postgres", {
        purpose: "核对分行实收和检验记录。实点与标示不符时普通合格受阻，凭异常证据仍可让步。未检不能入库，已完成的检验记录不能被重试改写。入库后可按实收行办理退货和调整。",
        scope: "隔离 PostgreSQL · 到货、检验与库存读回",
      }),
      source("data/purchase_receipt_handoff_guards_postgres_test.go", "TestPurchaseReceiptPostgresMixedQualityPreservesAggregateOutcome"),
    ],
  ),
  rule(
    "purchase-inbound", "合格行入库与异常收尾", "transaction", "fact-purchase",
    "仓库只过账本次允许入库且尚未过账的行。验收用例中，同张收货单数量 4 合格、数量 6 拒收，过账及重复确认后均只有一条数量 4 的入库流水。多行过账失败一并回滚；其余行继续待检或办理拒收处置。",
    [
      source("data/purchase_receipt_partial_inbound_test.go", "TestPurchaseReceiptMixedQualityPostsOnlyPassedLinesAndSettlesIndependently", "server"),
      source("data/purchase_order_receipt_progress_repo_test.go", "TestPurchaseOrderReceiptProgressAcrossInspectedAndPendingLots", "server"),
      source("data/purchase_receipt_partial_inbound_test.go", "TestPurchaseReceiptReadyLinesRollbackTogetherAndRetry", "server"),
      source("data/purchase_receipt_partial_inbound_test.go", "TestPurchaseReceiptPendingLineCanPassAndPostAfterPartialInbound", "server"),
      source("data/purchase_receipt_handoff_guards_postgres_test.go", "TestPurchaseReceiptPostgresInboundCommandCompletesWithDisposedRejection"),
      source("data/purchase_flow_repair_postgres_test.go", "TestPurchaseReceiptPostgresPartialInboundKeepsExactSourceQuantities"),
      source("data/purchase_receipt_partial_inbound_test.go", "TestPurchaseReceiptPostgresSingleReceiptHandoff"),
      source("service/jsonrpc_purchase_receipt_access_test.go", "TestPurchaseReceiptJSONRPCWarehouseScopeAndIdempotentReadback", "server"),
      web("purchaseInboundFlow.test.mjs", "purchaseInboundFlow: recognizes server tasks without exposing client task builders"),
    ],
  ),
  rule(
    "purchase-payable-source", "采购应付来源、计价与过账", "boundary", "fact-finance",
    "所有收货行完成入库或拒收处置后，财务按实际入库行及有效退货、数量调整计价，拒收数量不计应付。另核对冻结结算快照与价格依据，财务独立过账。",
    [
      source("data/purchase_receipt_partial_inbound_test.go", "TestPurchaseReceiptMixedQualityPostsOnlyPassedLinesAndSettlesIndependently", "server"),
      source("data/purchase_receipt_partial_inbound_test.go", "TestPurchaseReceiptPostgresSingleReceiptHandoff"),
      source("data/operational_fact_finance_business_source_test.go", "TestPurchaseReceiptPayableRejectsMissingOrMixedOrderSnapshot", "server"),
      source("data/operational_fact_finance_business_source_test.go", "TestFinanceBusinessSourcesSQLite", "server"),
      source("data/operational_fact_finance_business_source_test.go", "TestFinanceBusinessSourcesPostgres"),
    ],
  ),
  rule(
    "consistency-money",
    "单价、金额精度与缺值",
    "consistency",
    "fact-finance",
    "录入与派生金额保持六位精度；清空单价清空派生金额，溢出拒绝，未知金额不得补零。",
    [
      source(
        "biz/line_amount_test.go",
        "TestCalculatedLineAmountStorageBoundary",
        "server",
      ),
      web(
        "sourceOrderAmounts.test.mjs",
        "business data consistency: clearing prices clears submitted and displayed amounts",
      ),
      web(
        "sourceOrderAmounts.test.mjs",
        "business data consistency: amount preview rejects derived and aggregate overflow",
      ),
      web(
        "outsourcingContractReadiness.test.mjs",
        "business data consistency: outsourcing confirmation preserves exact money and unknown price",
      ),
    ],
  ),
  rule(
    "consistency-ratios",
    "损耗率与不良比例",
    "consistency",
    "fact-quality",
    "百分数、比例和 Excel 百分比格式分别解释；超精度输入不可静默舍入，品质比例保留六位小数。",
    [
      web(
        "bomXlsxImport.test.mjs",
        "business data consistency: BOM percentage headers and excess precision retain their meaning",
      ),
      web(
        "qualityDefectRate.test.mjs",
        "business data consistency: backend precision survives quality display and edit",
      ),
    ],
  ),
  rule(
    "consistency-weights",
    "毛净重与物理单位",
    "consistency",
    "fact-shipment",
    "净重以克、毛重以千克核对，保存和过账均不得毛重小于净重；缺失重量不虚构。",
    [
      source(
        "biz/net_weight_test.go",
        "TestShipmentGrossNetWeightConsistency",
        "server",
      ),
      web(
        "shipmentWeight.test.mjs",
        "business data consistency: gross kilograms cannot be below net grams",
      ),
    ],
  ),
  rule(
    "consistency-dates",
    "业务日期与时间边界",
    "consistency",
    "rbac-api",
    "仅日期筛选覆盖上海时区整天；显式时间戳保持原瞬间，付款到期日按中国自然月月末加约定天数。",
    [
      source("biz/operational_fact_finance_source_test.go", "TestFinanceFactDueAtFromDaysUsesCanonicalMonthEnd", "server"),
      source("data/finance_china_month_end_migration_postgres_test.go", "TestFinanceChinaMonthEndMigrationPostgres"),
      source(
        "service/jsonrpc_date_filter_test.go",
        "TestBusinessDateFilterBoundaries",
        "server",
      ),
    ],
  ),
  rule(
    "consistency-snapshots",
    "币种、打印与来源快照",
    "consistency",
    "source-documents",
    "币种贯穿单据和打印；普通编辑保留快照，来源切换覆盖残值，历史缺值不得取当前主数据冒充。",
    [
      web(
        "purchaseOrderPrintDraft.test.mjs",
        "business data consistency: contract currency and source snapshots survive printing",
      ),
      source(
        "data/business_data_consistency_test.go",
        "TestBusinessDataConsistency",
        "server",
      ),
      source(
        "data/business_data_consistency_test.go",
        "TestSourceDocumentPostgresBusinessDataConsistency",
      ),
    ],
  ),
  rule(
    "consistency-allocation",
    "分批税费、应收应付与尾差",
    "consistency",
    "fact-finance",
    "税额和另计报价运费按货款占比分摊、末批结清；委外分批应付结清尾差；取消释放额度，重试保留原快照。",
    [
      source(
        "biz/commercial_allocation_test.go",
        "TestCommercialAllocationRemainder",
        "server",
      ),
      source(
        "data/business_consistency_migration_postgres_test.go",
        "TestSourceDocumentPostgresCommercialSnapshotMigration",
      ),
      source(
        "data/business_data_consistency_test.go",
        "TestBusinessDataConsistency",
        "server",
      ),
      source(
        "data/business_data_consistency_test.go",
        "TestSourceDocumentPostgresBusinessDataConsistency",
      ),
    ],
  ),
  rule(
    "sales-export-snapshot",
    "销售导出快照与完整结果",
    "growth",
    "source-documents",
    "订单集合、表头、明细数量和工程状态属于同一只读快照，稳定排序且不截断结果。",
    [
      source(
        "data/sales_order_export_postgres_test.go",
        "TestSourceDocumentPostgresSalesOrderExportSnapshot",
      ),
    ],
  ),
  rule(
    "sales-export-budget",
    "销售导出预算、准入与取消释放",
    "growth",
    "source-documents",
    "行数和未压缩数据超限时整次拒绝；准备名额与期限有界，取消或失败后释放连接并允许重试。",
    [
      source(
        "biz/sales_order_export_test.go",
        "TestSalesOrderExportAdmissionCancellationAndPreparation",
        "server",
      ),
      source(
        "biz/sales_order_export_test.go",
        "TestSalesOrderExportFailureAndDeadline",
        "server",
      ),
      source(
        "service/jsonrpc_sales_order_export_test.go",
        "TestSalesOrderExportServiceReleasesAdmissionAfterFailure",
        "server",
      ),
      source(
        "data/sales_order_export_postgres_test.go",
        "TestSourceDocumentPostgresSalesOrderExportBudgets",
      ),
      source(
        "data/sales_order_export_postgres_test.go",
        "TestSourceDocumentPostgresSalesOrderExportCancelReleasesConnection",
      ),
    ],
  ),
  rule(
    "unit-quantity",
    "单位精度与应需取整",
    "quantity",
    "master-data",
    "录入数量不静默舍入；应需量按单位精度向上取整，越界拒绝。",
    [
      source("biz/unit_quantity_test.go", "TestValidateUnitQuantity", "server"),
      source(
        "biz/unit_quantity_test.go",
        "TestRoundRequiredUnitQuantity",
        "server",
      ),
      source(
        "biz/unit_quantity_test.go",
        "FuzzRoundRequiredUnitQuantity",
        "server",
      ),
    ],
  ),
  rule(
    "material-demand",
    "算料归并与冻结数量",
    "quantity",
    "source-documents",
    "先归并再取整，库存和在途只作参考；大数与六位精度持久化保持一致。",
    [
      source(
        "data/engineering_material_calculation_test.go",
        "TestEngineeringMaterialCalculationGroupsBeforeRounding",
        "server",
      ),
      source(
        "data/engineering_material_calculation_test.go",
        "TestEngineeringMaterialCalculationRejectsGroupedOverflow",
        "server",
      ),
      source(
        "data/engineering_material_calculation_test.go",
        "TestEngineeringMaterialInventoryDoesNotReduceDemand",
        "server",
      ),
      source(
        "data/engineering_material_calculation_test.go",
        "TestSourceDocumentPostgresEngineeringMaterialQuantities",
      ),
    ],
  ),
  rule(
    "money-precision",
    "金额精度与分配输入",
    "quantity",
    "fact-finance",
    "金额按精确十进制保存；分配金额须为正且不越界，非法输入不进入存储。",
    [
      source("core/value/value_test.go", "TestMoney", "server"),
      source(
        "biz/finance_payment_usecase_behavior_test.go",
        "TestFinancePaymentUsecaseAllocationRejectsInvalidAmountsBeforeStorage",
        "server",
      ),
    ],
  ),
  rule(
    "inventory-atomicity",
    "库存多行写入与失败重试",
    "transaction",
    "fact-inventory",
    "任一行失败时余额、流水和单据共同回滚；重试只产生一组事实。",
    [
      source(
        "data/inventory_postgres_operation_recovery_test.go",
        "TestInventoryPostgresOperationMultiLineRollbackAndRetry",
      ),
      source(
        "data/inventory_postgres_operation_concurrency_test.go",
        "TestInventoryPostgresOperationFirstBalanceAndRollback",
      ),
    ],
  ),
  rule(
    "stock-capacity",
    "库存扣减与预留竞争",
    "concurrency",
    "fact-inventory",
    "并发扣减与预留不得超用同粒度可用库存；余额与流水一致。",
    [
      source(
        "data/inventory_postgres_test.go",
        "TestInventoryPostgresConcurrentOutbound",
      ),
      source(
        "data/inventory_postgres_test.go",
        "TestInventoryPostgresConcurrentReservationAndOutboundPreserveAvailableStock",
      ),
      source(
        "data/inventory_postgres_lot_bom_test.go",
        "TestInventoryLotPostgresConcurrentOutbound",
      ),
    ],
  ),
  rule(
    "purchase-replay",
    "采购入库过账、取消与重放",
    "concurrency",
    "fact-purchase",
    "相同意图返回原结果，不同内容冲突；过账、调整与取消串行保持有效依赖。",
    [
      source(
        "data/purchase_receipt_lifecycle_concurrency_test.go",
        "TestPurchaseReceiptPostgresConcurrentCommandReplayReturnsOneFactSet",
      ),
      source(
        "data/purchase_receipt_lifecycle_concurrency_test.go",
        "TestPurchaseReceiptPostgresConcurrentCommandPayloadConflictPersistsOneFactSet",
      ),
      source(
        "data/purchase_receipt_lifecycle_concurrency_test.go",
        "TestPurchaseReceiptPostgresAdjustmentPostAndReceiptCancelSerialize",
      ),
    ],
  ),
  rule(
    "receipt-adjustment",
    "入库调整累计与并发上限",
    "quantity",
    "fact-purchase",
    "调整后的有效数量不得被并发超扣；草稿改动不能穿透过账冻结。",
    [
      source(
        "data/inventory_postgres_purchase_adjustment_test.go",
        "TestPurchaseReceiptAdjustmentPostgresEffectiveReceiptQuantityAndConcurrentAdjustOut",
      ),
      source(
        "data/inventory_postgres_purchase_adjustment_test.go",
        "TestPurchaseReceiptAdjustmentPostgresChangedReplayVsPostConcurrency",
      ),
    ],
  ),
  rule(
    "source-freeze",
    "来源单据提交冻结",
    "concurrency",
    "source-documents",
    "提交后拒绝旧版本保存，保留已提交的表头、明细与数量。",
    [
      source(
        "data/source_document_postgres_concurrency_test.go",
        "TestSourceDocumentPostgresSaveSubmitConcurrency",
      ),
    ],
  ),
  rule(
    "engineering-approval",
    "用料审批与采购生成原子性",
    "transaction",
    "source-documents",
    "审批、采购结果与审计共同提交；查询保持同一快照，中途失败整批回滚，同一意图可安全重试。",
    [
      source(
        "data/engineering_material_request_repo_test.go",
        "TestSourceDocumentPostgresEngineeringMaterialConcurrentApproval",
      ),
      source(
        "data/engineering_material_workflow_test.go",
        "TestSourceDocumentPostgresEngineeringMaterialFinanceFailureAndRetry",
      ),
      source(
        "data/engineering_material_snapshot_postgres_test.go",
        "TestSourceDocumentPostgresEngineeringMaterialReadSnapshot",
      ),
    ],
  ),
  rule(
    "production-capacity",
    "生产领料与获批超领上限",
    "quantity",
    "fact-production",
    "并发领料不得超过计划量与有效超领批准量，同一命令重放不重复扣料。",
    [
      source(
        "data/production_order_postgres_concurrency_test.go",
        "TestProductionMaterialIssuePostgresConcurrentReplayAndQuantityWinner",
      ),
      source(
        "data/production_order_postgres_concurrency_test.go",
        "TestProductionMaterialIssuePostgresConcurrentOverIssueAllowanceHasOneWinnerAndExactReadback",
      ),
    ],
  ),
  rule(
    "outsourcing-capacity",
    "委外来源数量与在制分配",
    "transaction",
    "fact-outsourcing",
    "委外事实不得超来源行，WIP 分配与订单结算保持原子性。",
    [
      source(
        "data/operational_fact_outsourcing_source_postgres_test.go",
        "TestOutsourcingFactFromOrderPostgresConcurrentPostsDoNotExceedSourceLine",
      ),
      source(
        "data/outsourcing_order_wip_postgres_concurrency_test.go",
        "TestOutsourcingFactFromOrderPostgresWIPAllocationAndLifecycleSettlementStayAtomic",
      ),
    ],
  ),
  rule(
    "quality-correction",
    "质检更正与不可变重试",
    "transaction",
    "fact-quality",
    "更正、关联事实与审计保持原子性；完成后重试按原意图恢复。",
    [
      source("data/quality_inspection_correction_repo_test.go", "TestQualityInspectionCorrectionSupersedesResultAndReopensHold", "server"),
      source("data/quality_inspection_correction_repo_test.go", "TestQualityInspectionCorrectionBlocksDownstreamDisposition", "server"),
      source(
        "data/quality_inspection_correction_postgres_test.go",
        "TestQualityInspectionPostgresCorrectionAtomicityAndConcurrency",
      ),
      source(
        "data/quality_inspection_correction_postgres_test.go",
        "TestQualityInspectionPostgresCompletedCorrectionReplayUsesImmutableIntent",
      ),
    ],
  ),
  rule(
    "shipment-capacity",
    "出货累计与来源取消竞争",
    "quantity",
    "fact-shipment",
    "并发出货不得超过订单行；取消出货与下游质检创建必须保持来源有效。",
    [
      source(
        "data/inventory_postgres_test.go",
        "TestOperationalFactPostgresConcurrentShipmentsDoNotExceedSalesOrderLine",
      ),
      source(
        "data/shipment_cancellation_postgres_concurrency_test.go",
        "TestOperationalFactPostgresShipmentCancelVsFinishedGoodsQualityCreateUsesOneSourceLock",
      ),
    ],
  ),
  rule(
    "finance-atomicity",
    "收付款分配、取消与补偿",
    "transaction",
    "fact-finance",
    "并发分配不得超过未结金额；取消和补偿失败完整回滚，审计只记一次。",
    [
      source(
        "data/operational_fact_finance_payment_postgres_test.go",
        "TestOperationalFactRepoFinancePaymentPostgresAllocationRollbackAndRecovery",
      ),
      source(
        "data/operational_fact_finance_payment_postgres_test.go",
        "TestOperationalFactRepoFinancePaymentPostgresConcurrentOutstanding",
      ),
      source(
        "data/finance_fact_cancel_audit_postgres_test.go",
        "TestFinanceFactCancelAuditPostgresRollsBackWhenCompensationFails",
      ),
      source(
        "data/finance_fact_cancel_audit_postgres_test.go",
        "TestFinanceFactCancelAuditPostgresConcurrentExactReplayReturnsOneAudit",
      ),
    ],
  ),
  rule(
    "finance-read-trace",
    "财务读取权限与逐笔关联",
    "boundary",
    "fact-finance",
    "账款按所属类型授权；收付关联另需收付款读取权限。关联分页保留已冲回核销，不混入其他账款，不把读取失败当作无记录。",
    [
      source("service/jsonrpc_finance_trace_test.go", "TestFinanceTraceReadPermissionsAndFilters", "server"),
      source("service/jsonrpc_finance_trace_test.go", "TestFinanceTraceRejectsInvalidOrMissingRecord", "server"),
      source("data/finance_trace_repo_test.go", "TestFinanceTraceRelationshipSQLite", "server"),
      source("data/finance_trace_repo_test.go", "TestOperationalFactRepoFinanceTracePostgres"),
    ],
  ),
  rule(
    "finance-period-statement",
    "期间对账与资金口径",
    "consistency",
    "fact-finance",
    "期间对账按中国日期和入账、冲回时间取数，期初与期末可核对；预收预付不遗漏，核销不重复计入资金。",
    [source("data/finance_statement_repo_test.go", "TestFinanceStatementPostgres")],
  ),
  rule(
    "workflow-boundary",
    "协同终态、幂等与事实边界",
    "boundary",
    "workflow",
    "协同完成不代写库存或财务事实；并发终态只执行一次约定副作用。",
    [
      source(
        "biz/workflow_production_source_task_transition_test.go",
        "TestWorkflowUsecase_ProductionSchedulingDoneConvergesBusinessProjectionWithoutFactWrite",
        "server",
      ),
      source(
        "data/workflow_repo_postgres_concurrency_test.go",
        "TestWorkflowPostgresConflictingTerminalUpdatesApplySideEffectsOnce",
      ),
      source(
        "data/workflow_repo_postgres_concurrency_test.go",
        "TestWorkflowPostgresConcurrentDifferentIntentSameKeyConflicts",
      ),
      source(
        "data/process_runtime_postgres_concurrency_test.go",
        "TestProcessRuntimePostgresConcurrentSameIntentExecutionReconcilesOneTerminalResult",
      ),
    ],
  ),
  rule(
    "permission-boundary",
    "业务链路岗位权限与仓库范围",
    "boundary",
    "rbac-api",
    "业务链路按职责区分质量方案、超领、仓库领料与合同办理；仓库范围同时约束查询、计数、写入及重放，来源只读不授予办理权；迁移保留自定义岗位、停用状态和历史，角色设置并发保持完整。",
    [
      source("biz/role_flow_permissions_test.go", "TestRoleFlowEveryFulfillmentOwnerCanReadAndPerformSourceAction", "server"),
      source("service/jsonrpc_role_flow_permissions_test.go", "TestRoleFlowExceptionSubmissionAndWithdrawalByDecisionType", "server"),
      source("service/jsonrpc_role_flow_permissions_test.go", "TestRoleFlowMaterialIssuePostCancelRequiresWarehouseOutbound", "server"),
      source("service/jsonrpc_role_flow_permissions_test.go", "TestRoleFlowQuantityCommandsDoNotRequireCommercialRead", "server"),
      source("service/jsonrpc_role_flow_permissions_test.go", "TestRoleFlowQualityDetailRequiresItsActualSourceRead", "server"),
      source("data/role_flow_data_scope_test.go", "TestRoleFlowWIPQualityDoesNotInventWarehouseOwnership", "server"),
      source("data/role_flow_data_scope_test.go", "TestOperationalFactPostgresRoleFlowWarehouseScope"),
      source("data/role_flow_permissions_migration_postgres_test.go", "TestAdminManagePostgresRoleFlowPermissionMigration"),
      source("data/role_flow_http_postgres_test.go", "TestSourceDocumentPostgresIntegrationEveryRolePermissionBoundary"),
      source(
        "biz/inventory_usecase_behavior_test.go",
        "TestInventoryUsecaseWarehouseScopeRejectsWritesBeforeRepository",
        "server",
      ),
      source(
        "data/admin_manage_postgres_concurrency_test.go",
        "TestAdminManagePostgresConcurrentRoleSettingsKeepsOneCompleteAggregate",
        "postgres",
        { implementation: "server/internal/data/admin_manage_repo.go" },
      ),
    ],
  ),
]);

export const businessTestKey = (test) => `${test.package}:${test.name}`;

export function businessRuleTests(gate) {
  if (!["web", "server", "postgres"].includes(gate))
    throw new Error("unknown business rule gate");
  return [
    ...new Map(
      BUSINESS_RULES.flatMap((entry) => entry.tests)
        .filter((test) => test.gate === gate)
        .map((test) => [businessTestKey(test), test]),
    ).values(),
  ];
}

export function businessConsistencyTests(gate) {
  const ids = new Set(
    BUSINESS_RULES.filter(
      (entry) =>
        entry.category === "consistency" ||
        ["unit-quantity", "money-precision"].includes(entry.id),
    )
      .flatMap((entry) => entry.tests)
      .map(businessTestKey),
  );
  return businessRuleTests(gate).filter((entry) =>
    ids.has(businessTestKey(entry)),
  );
}

export const BUSINESS_RULE_DIAGRAMS = Object.freeze({
  consistency: {
    label: "业务数据从录入到冻结输出",
    chart: `flowchart TD
  source["唯一来源与明确单位"] --> input["精度、缺值与范围校验"]
  input --> calculate["按统一口径计算与分摊"]
  calculate --> freeze["事务内保存事实和快照"]
  freeze --> output["页面、打印和导出读取快照"]
  output --> reconcile["分批总额、清空与历史缺值回归"]`,
  },
  growth: {
    label: "有界读取与完整快照",
    chart: `flowchart LR
  request["筛选范围与稳定排序"] --> admission["有界准入与准备期限"]
  admission --> snapshot["同一只读快照核对集合与预算"]
  snapshot --> limit{"行数与数据体积在预算内"}
  limit -->|是| complete["读取完整结果与派生数量"]
  limit budgetExceeded@-.->|"否"| reject["整次拒绝，不返回部分结果"]
  complete --> release["关闭事务并释放名额"]
  reject --> release

  class reject diagramBranch
  class budgetExceeded diagramWarningWire`,
  },
  boundary: {
    label: '协同办理与事实过账边界',
    chart: `flowchart LR
  request["办理请求"] --> type{"动作归属"}
  type -->|协同任务| workflow["校验职责、权限、版本与幂等"]
  workflow --> event["记录任务状态与事件"]
  event --> done["协同完成"]
  type -->|领域命令| domain["校验业务权限、来源与状态"]
  domain --> transaction["领域事务写入事实与审计"]
  transaction --> posted["事实过账"]

  class domain,transaction,posted diagramFocus`,
  },
  transaction: {
    label: '原子写入与失败恢复',
    chart: `flowchart LR
  request["受控业务操作"] --> tx["开启事务并校验来源"]
  tx --> write["写入约定事实与审计"]
  write --> result{"全部成功"}
  result -->|是| commit["提交事务"]
  result writeFailed@-.->|"否"| rollback["完整回滚"]
  commit --> response["返回固定结果"]
  rollback --> retry["核对原因后用同一意图重试"]
  retry --> request

  class rollback,retry diagramBranch
  class writeFailed diagramWarningWire`,
  },
  quantity: {
    label: '数量真源与最终对账',
    chart: `flowchart LR
  input["来源数量与单位精度"] --> rule["按正式业务口径计算"]
  rule --> check{"精度与累计上限有效"}
  check invalidQuantity@-.->|"否"| reject(["拒绝并保持原事实"])
  check -->|是| lock["事务内锁定并重读来源"]
  lock --> validate{"重算后仍满足约束"}
  validate invalidAfterLock@-.->|"否"| reject
  validate -->|是| post["写入事实与数量快照"]
  post --> reconcile["读回余额、流水与累计量"]

  class reject diagramBranchTerminal
  class invalidQuantity,invalidAfterLock diagramWarningWire`,
  },
  concurrency: {
    label: '并发、版本冲突与幂等重放',
    chart: `flowchart LR
  intent["请求身份与业务意图"] --> guard["锁、版本及唯一约束"]
  guard --> replay{"已有同键结果"}
  replay -->|同意图| original["返回原结果"]
  replay intentConflict@-.->|"不同意图"| conflict(["拒绝冲突"])
  replay -->|无结果| validate["重读状态、权限与数量"]
  validate --> write["原子写入并记录重放结果"]
  write --> commit["提交后返回"]
  write writeFailed@-.->|"失败"| rollback["回滚后允许显式重试"]

  class rollback diagramBranch
  class conflict diagramBranchTerminal
  class original diagramFocus
  class intentConflict,writeFailed diagramWarningWire`,
  },
})
