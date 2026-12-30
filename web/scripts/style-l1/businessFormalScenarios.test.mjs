import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

function readScenarioSource(name) {
  return readFileSync(new URL(`./${name}.mjs`, import.meta.url), 'utf8')
}

test('shipment source L1 keeps selection across the 20-row server page boundary', () => {
  const source = readScenarioSource('shipmentPresentationScenarios')

  assert.match(source, /PROD-STYLE-L1-01/u)
  assert.match(source, /ant-pagination-item-2/u)
  assert.match(source, /PROD-STYLE-L1-21/u)
  assert.match(source, /已选 2 条/u)
  assert.match(source, /Number\(params\.offset\) === 20/u)
  assert.match(source, /unscopedSalesOrderItemRequests\.length/u)
  const pickerContract = source.slice(
    source.indexOf('const verifyShipmentSourceCandidateContract'),
    source.indexOf('return [')
  )
  assert.match(pickerContract, /failedPicker[\s\S]*ant-table-thead th/u)
  assert.match(
    pickerContract,
    /failedPicker\.locator\('\.ant-table-container'\)/u
  )
  assert.match(pickerContract, /sourceTable[\s\S]*SO-STYLE-L1/u)
  assert.match(pickerContract, /sourceTable[\s\S]*PROD-STYLE-L1-01/u)
  assert.match(pickerContract, /币种（跟随销售订单）/u)
  assert.match(pickerContract, /实际运费币种（自动）/u)
  assert.match(pickerContract, /sourceFacts\.innerText\(\)\)\.includes\('USD'\)/u)
  assert.match(pickerContract, /sourceFacts\.locator\('dt'\)\.filter\(\{ hasText: '币种' \}\)\.count\(\), 1/u)
  assert.match(pickerContract, /shipment-source-one-currency-modal\.png/u)
  assert.doesNotMatch(pickerContract, /expectText\(page, expectedText\)/u)
})

test('formal empty-state overrides keep requested paging metadata', () => {
  for (const [start, method, recordKey] of [
    [
      'let forceEmptyInventoryBalances',
      'list_inventory_balances',
      'inventory_balances',
    ],
    [
      'let forceEmptyQualityInspections',
      'list_quality_worklist',
      'quality_inspections',
    ],
    ['let emptiedShipmentsOnce', 'list_shipments', 'shipments'],
  ]) {
const source = readScenarioSource({ inventory_balances: 'businessCoreInventoryChecks', quality_inspections: 'businessCoreQualityChecks', shipments: 'businessCoreShipmentChecks' }[recordKey])

    const startIndex = source.indexOf(start)
    const override = source.slice(startIndex, startIndex + 1_800)
    assert.ok(startIndex >= 0, start)
    assert.match(override, new RegExp(`body\\.method === '${method}'`, 'u'))
    assert.match(override, /stylePaginatedRpcData/u)
    assert.match(override, new RegExp(`'${recordKey}'`, 'u'))
    assert.match(override, /body\.params \|\| \{\}/u)
    assert.doesNotMatch(override, /limit:\s*\d+|offset:\s*0/u)
  }
})

test('inventory SKU filter selects through its searchable control', () => {
  const source = readScenarioSource('businessCoreInventoryChecks')

  const startIndex = source.indexOf('await inventorySKUFilter.click()')
  const endIndex = source.indexOf('const inventorySKUMetrics', startIndex)
  const interaction = source.slice(startIndex, endIndex)

  assert.ok(startIndex >= 0)
  assert.ok(endIndex > startIndex)
  assert.match(interaction, /locator\('input'\)\.fill\('SKU-STYLE-L1'\)/u)
  assert.match(interaction, /keyboard\.press\('Enter'\)/u)
  assert.match(interaction, /ant-select-selection-item/u)
  assert.doesNotMatch(interaction, /ant-select-dropdown/u)
})

test('inventory transaction lineage assertions use the visible business labels', () => {
  const source = readScenarioSource('businessCoreInventoryChecks')

  assert.match(source, /expectText\(page, '已关联来源明细'\)/u)
  assert.match(source, /expectText\(page, '已关联原库存变动记录'\)/u)
  assert.doesNotMatch(source, /expectText\(page, '已关联来源行'\)/u)
  assert.doesNotMatch(source, /expectText\(page, '已关联原流水'\)/u)
})

test('inventory header keeps navigation compact without duplicate counts', () => {
  const source = readScenarioSource('inventoryPresentationScenarios')

  const startIndex = source.indexOf("name: 'inventory-visible-copy-desktop'")
  const interaction = source.slice(startIndex, source.indexOf("name: 'inventory-compact-header-dark-mobile'", startIndex))

  assert.ok(startIndex >= 0)
  assert.match(interaction, /assertBusinessHeaderCompact/u)
  assert.doesNotMatch(interaction, /expectedLabels/u)
  assert.match(interaction, /selectWarehouseView\(page, '库存批次'\)/u)
  assert.match(interaction, /selectWarehouseView\(page, '变动流水'\)/u)
  assert.match(interaction, /assertTextAbsent\(page, '查看内容'\)/u)
  assert.doesNotMatch(interaction, /expectText\(page, '查看内容'\)/u)
  assert.match(source, /name: 'inventory-compact-header-dark-mobile'/u)
  assert.match(source, /inventory-compact-header-dark-mobile\.png/u)
  assert.match(source, /inventory-compact-header-dark-mobile-header\.png/u)
})

test('product table headers keep the shared single-line browser regression', () => {
  const source = readScenarioSource('businessListPresentationScenarios')

  const startIndex = source.indexOf(
    "name: 'business-table-headers-single-line-desktop'"
  )
  const scenario = source.slice(startIndex, startIndex + 6_000)

  assert.ok(startIndex >= 0)
  assert.match(scenario, /产品单重（净重）/u)
  assert.match(scenario, /assertBusinessMainTableSortableColumns/u)
  assert.match(scenario, /assertNoHorizontalOverflow/u)
  assert.match(scenario, /tableScrollableWidth > 1/u)
  assert.match(
    scenario,
    /business-table-headers-single-line-dark-desktop\.png/u
  )
  assert.match(
    scenario,
    /business-table-headers-single-line-dark-right-edge\.png/u
  )
  assert.match(
    scenario,
    /business-table-headers-column-settings-dark\.png/u
  )
  assert.match(scenario, /beforeSettings/u)
  assert.match(scenario, /关闭列设置后焦点应回到触发按钮/u)
  assert.match(scenario, /business-table-headers-single-line-dark-narrow\.png/u)
})

test('生产异常与生产订单各有可直接运行的刷新场景', async () => {
  const { createProductionRecordScenarios } = await import('./productionRecordScenarios.mjs')
  const cases = createProductionRecordScenarios({ customerRuntimeEffectiveSession: { actions: [] } })
  for (const path of ['/erp/production/progress?display=exceptions', '/erp/production/orders']) {
    const matching = cases.filter((scenario) => scenario.path === path)
    assert.equal(matching.length, 1)
    assert.equal(typeof matching[0].verify, 'function')
  }
})

test('business-core detail and lineage checks are scoped to their surfaces', () => {
  const source = readScenarioSource('businessCoreShipmentChecks')

  assert.match(readScenarioSource('businessListPresentationScenarios'), /afterModalOpen: async \(modal\)/u)
  assert.match(readScenarioSource('businessListPresentationScenarios'), /modal[\s\S]{0,120}getByText\('PR-STYLE-L1'/u)
  assert.match(
    readScenarioSource('businessCoreQualityChecks'),
    /erp-business-selection-action-menu:visible[\s\S]{0,180}keyboard\.press\('Escape'\)/u
  )
  assert.doesNotMatch(source, /协同任务附件/u)
})

test('shipment table assertions lock the concise visible headers', () => {
  const source = readScenarioSource('businessCoreShipmentChecks')

  assert.match(source, /'总净重（克）'/u)
  assert.match(source, /'出货日期'/u)
  assert.match(source, /ant-table-thead th/u)
  assert.match(source, /getByText\(headerText, \{ exact: true \}\)/u)
  assert.match(
    source,
    /unsortableHeaders:\s*\[\s*'总净重（克）',\s*'包装信息',\s*'实际运费',\s*'唛头',\s*'备注',?\s*\]/u
  )
  assert.match(readScenarioSource('businessCoreMasterDataChecks'), /unsortableHeaders: \['规格单重（净重）'\]/u)
  assert.doesNotMatch(source, /实际 \/ 最终总净重（克）|计划出货日期 \/ 实际出货日期/u)
})

test('shipment cancellation selects the business row before invoking the action', () => {
  const source = readScenarioSource('businessCoreShipmentChecks')

  const startIndex = source.indexOf('const shipmentDraftRow')
  const interaction = source.slice(startIndex, startIndex + 1_100)

  assert.ok(startIndex >= 0)
  assert.match(interaction, /ant-table-row-selected/u)
  assert.match(interaction, /findSelectionActionButton/u)
  assert.match(interaction, /cancelShipmentDraftButton\.isDisabled\(\)/u)
  assert.match(interaction, /cancelShipmentDraftButton\.click\(\)/u)
  assert.doesNotMatch(
    interaction,
    /getByText\('SHIP-STYLE-L1', \{ exact: true \}\)\.click/u
  )
})

test('business-core selection actions remain reachable through responsive overflow', () => {
  const source = readScenarioSource('businessFormalAssertions')

  assert.match(source, /const findSelectionActionButton/u)
  assert.match(
    source,
    /locator\('button'\)\.filter\(\{ hasText: actionName \}\)/u
  )
  assert.match(source, /candidate\.innerText\(\)/u)
  assert.match(source, /getByRole\('button', \{ name: \/更多操作\/u \}\)/u)
  assert.match(source, /erp-business-selection-action-menu:visible/u)
})

test('business-core destructive draft actions confirm through visible popconfirm content', () => {
  const source = readScenarioSource('businessFormalAssertions')

  assert.match(readScenarioSource('businessCorePagesScenarios'), /actions: \[[\s\S]{0,120}'production\.fact\.cancel'/u)
  assert.match(source, /const confirmVisiblePopconfirm/u)
  assert.match(source, /getByRole\('button', \{ name: \/\^确\\s\*认\$\/u \}\)/u)
  assert.match(source, /confirmButton\.waitFor\(\{ state: 'visible' \}\)/u)
  assert.match(source, /confirmButton\.click\(\)/u)
  assert.match(source, /ant-popconfirm:visible/u)
  assert.match(readScenarioSource('businessCoreShipmentChecks'), /confirmVisiblePopconfirm\(page\)/u)
  assert.doesNotMatch(
    source,
    /\.locator\('\.ant-popover:visible'\)[\s\S]{0,160}getByRole\('button', \{ name: '确认'/u
  )
})

test('production completion report cancellation uses the current reason-required modal', () => {
  const source = readScenarioSource('businessCoreProductionChecks')

  const startIndex = source.indexOf('const cancelProductionDraftButton')
  const interaction = source.slice(startIndex, startIndex + 1_300)

  assert.ok(startIndex >= 0)
  assert.match(interaction, /'作废完工报告'/u)
  assert.match(interaction, /hasText: '作废生产完工报告'/u)
  assert.match(interaction, /\.locator\('textarea'\)/u)
  assert.match(interaction, /L1 回归：确认未过账生产草稿可追溯作废/u)
  assert.match(
    interaction,
    /getByRole\('button', \{ name: '作废完工报告' \}\)/u
  )
  assert.match(interaction, /expectText\(page, '作废生产完工报告已完成'\)/u)
  assert.doesNotMatch(interaction, /confirmVisiblePopconfirm/u)
})

test('quality table assertion includes defect-rate and WIP lineage columns', () => {
  const source = readScenarioSource('businessCoreQualityChecks')

  assert.match(source, /'估算不良比例'/u)
  assert.match(source, /'状态',\s*'判定',\s*'记录效力',\s*'检验来源',\s*'检验对象',\s*'批次'/u)
  assert.match(source, /unsortableHeaders: \['估算不良比例', '判定备注'\]/u)
  assert.doesNotMatch(source, /'检验对象 \/ 批次'/u)
})

test('production material issue scenario follows release and reference paging contracts', () => {
  const source = readScenarioSource('productionMaterialIssueScenarios')

  const scenario = source.slice(source.indexOf("name: 'production-order-source-material-issue-desktop'"))
  assert.match(scenario, /生产订单已发布，排产确认已交给计划人员（PMC）/u)
  assert.doesNotMatch(scenario, /生产订单发布成功/u)
  assert.match(
    scenario,
    /status: 'ACTIVE',[\s\S]{0,80}limit: 200,[\s\S]{0,40}offset: 0/u
  )
  assert.match(scenario, /const materialRequirementCells = detailModal/u)
  assert.match(scenario, /\.locator\('\.ant-table-cell:visible'\)/u)
  assert.match(scenario, /\.filter\(\{ hasText: \/\^8\\\.000000\$\/u \}\)/u)
  assert.doesNotMatch(
    scenario,
    /getByText\('MAT-STYLE-L1', \{ exact: false \}\)/u
  )
  assert.doesNotMatch(scenario, /limit: 500/u)
})
