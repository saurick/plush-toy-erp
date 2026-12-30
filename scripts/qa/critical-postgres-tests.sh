#!/usr/bin/env bash

# One source of truth for the PostgreSQL integration families executed against
# the disposable migrated database. Fast/full skip exactly these families
# because test-critical executes them with real PostgreSQL and rejects skips.
CRITICAL_POSTGRES_TEST_PATTERN='^(TestPaymentMethodPostgres|TestBusinessDocumentSearchPostgres|TestAdminManagePostgres|TestDatabaseGovernancePostgres|TestDatabaseGovernanceWorkflowTaskEventHookRejectsMutation|TestPurchaseFollowupsPostgres|TestPurchaseReceiptPostgres|TestPurchaseReceiptAdjustmentPostgres|TestPurchaseReturnPostgres|TestPurchaseReturnFromQualityInspectionPostgres|TestQualityInspectionPostgres|TestQualityInspectionFromOutsourcingReturnPostgres|TestProductionWIPQualityInspectionPostgres|TestSourceFinanceSnapshotBackfillMigrationPostgres|TestWorkflowPostgres|TestWorkflowSourceTaskBackfillTimePostgres|TestCustomerConfigPostgres|TestMasterDataSchemaPostgres|TestProductionOrderSchemaPostgres|TestProductionOrderPostgres|TestProductionMaterialIssuePostgres|TestProductionMaterialReturnPostgres|TestProductionReworkPostgres|TestSourceDocumentPostgres|TestSourceOrderLifecyclePostgres|TestInventoryPostgres|TestInventoryLotPostgres|TestInventoryLotStatusPostgres|TestBOMPostgres|TestOperationalFactPostgres|TestOutsourcingFactFromOrderPostgres|TestOutsourcingNormalClosePostgres|TestProcessRuntimePostgres|TestFinanceBusinessSourcesPostgres|TestFinanceMonthReviewConcurrentPostgres|TestFinanceStatementPostgres|TestFinanceChinaMonthEndMigrationPostgres|TestOperationalFactRepoFinance.*Postgres|TestFinanceFactCancelAuditPostgres|TestFinanceProcessCommandPostgres|TestSalesOrderDeliveryChangePostgres|TestSalesOrderNumberPostgres|TestSalesProcessCommandPostgres)'

CRITICAL_POSTGRES_REQUIRED_PREFIXES=(
  TestPaymentMethodPostgres
  TestBusinessDocumentSearchPostgres
  TestAdminManagePostgres
  TestDatabaseGovernancePostgres
  TestDatabaseGovernanceWorkflowTaskEventHookRejectsMutation
  TestPurchaseFollowupsPostgres
  TestPurchaseReceiptPostgres
  TestPurchaseReceiptAdjustmentPostgres
  TestPurchaseReturnPostgres
  TestPurchaseReturnFromQualityInspectionPostgres
  TestQualityInspectionPostgres
  TestQualityInspectionFromOutsourcingReturnPostgres
  TestProductionWIPQualityInspectionPostgres
  TestSourceFinanceSnapshotBackfillMigrationPostgres
  TestWorkflowPostgres
  TestWorkflowSourceTaskBackfillTimePostgres
  TestCustomerConfigPostgres
  TestMasterDataSchemaPostgres
  TestProductionOrderSchemaPostgres
  TestProductionOrderPostgres
  TestProductionMaterialIssuePostgres
  TestProductionMaterialReturnPostgres
  TestProductionReworkPostgres
  TestSourceDocumentPostgres
  TestSourceOrderLifecyclePostgres
  TestInventoryPostgres
  TestInventoryLotPostgres
  TestInventoryLotStatusPostgres
  TestBOMPostgres
  TestOperationalFactPostgres
  TestOutsourcingFactFromOrderPostgres
  TestOutsourcingNormalClosePostgres
  TestProcessRuntimePostgres
  TestFinanceBusinessSourcesPostgres
  TestFinanceMonthReviewConcurrentPostgres
  TestFinanceStatementPostgres
  TestFinanceChinaMonthEndMigrationPostgres
  TestOperationalFactRepoFinance
  TestFinanceFactCancelAuditPostgres
  TestFinanceProcessCommandPostgres
  TestSalesOrderDeliveryChangePostgres
  TestSalesOrderNumberPostgres
  TestSalesProcessCommandPostgres
)

# This file is a source-only contract. ShellCheck also scans it independently,
# where the readonly exports have no local consumer.
# shellcheck disable=SC2034
readonly CRITICAL_POSTGRES_TEST_PATTERN
# shellcheck disable=SC2034
readonly -a CRITICAL_POSTGRES_REQUIRED_PREFIXES

run_verified_go_test() {
  local required_prefix="$1"
  shift
  local report_file
  report_file="$(mktemp)"
  (
    trap 'rm -f "$report_file"' EXIT
    "$@" | tee "$report_file"
    node ../scripts/qa/verify-go-test-json.mjs \
      --report "$report_file" \
      --require-prefix "$required_prefix"
  )
}
