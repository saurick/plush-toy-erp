import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  FIELD_LINKAGE_CASE_CATALOG,
  FIELD_LINKAGE_FIELD_CATALOG,
  FIELD_LINKAGE_SCENARIO_CATALOG,
  buildFieldLinkageCoverageViewModel,
} from './fieldLinkageCatalog.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '..', '..', '..', '..')

function normalizeLabel(value) {
  return String(value || '')
    .replaceAll('`', '')
    .replace(/\s+/gu, ' ')
    .trim()
}

function getRegisteredCaseIdsFromFiles() {
  const testFiles = Array.from(
    new Set(FIELD_LINKAGE_CASE_CATALOG.map((item) => item.testFile))
  )
  const caseIds = new Set()
  for (const relativePath of testFiles) {
    const absolutePath = path.join(projectRoot, relativePath)
    const content = readFileSync(absolutePath, 'utf8')
    const matches = content.match(/FL_[A-Za-z0-9_]+/gu) || []
    for (const entry of FIELD_LINKAGE_CASE_CATALOG) {
      if (entry.testFile === relativePath) {
        assert.ok(matches.includes(entry.caseId), `${relativePath} 缺少 ${entry.caseId}`)
      }
    }
    for (const caseId of matches) {
      caseIds.add(caseId)
    }
  }
  return caseIds
}

test('fieldLinkageCatalog: 核心字段已进入覆盖目录', () => {
  const requiredLabels = new Set(
    [
      '客户',
      '款式编号',
      '产品编号 / SKU',
      '产品订单编号',
      '数量',
      '单价',
      '金额',
      '主料物料字段',
      '辅材 / 包材字段',
      '回货日期',
      '出货日期',
    ].map(normalizeLabel)
  )
  const catalogLabels = new Set(
    FIELD_LINKAGE_FIELD_CATALOG.flatMap((item) =>
      (Array.isArray(item.docLabels) ? item.docLabels : [item.fieldLabel]).map(
        normalizeLabel
      )
    )
  )

  for (const label of requiredLabels) {
    assert.equal(catalogLabels.has(label), true, `${label} 未进入覆盖目录`)
  }
})

test('fieldLinkageCatalog: 字段、场景和用例目录保持自洽', () => {
  const fieldKeys = new Set()
  for (const field of FIELD_LINKAGE_FIELD_CATALOG) {
    assert.equal(fieldKeys.has(field.fieldKey), false, field.fieldKey)
    fieldKeys.add(field.fieldKey)
    assert(field.requiredScenarioKeys.length > 0, field.fieldKey)
  }

  const scenarioKeys = new Set()
  for (const scenario of FIELD_LINKAGE_SCENARIO_CATALOG) {
    assert.equal(scenarioKeys.has(scenario.key), false, scenario.key)
    scenarioKeys.add(scenario.key)
  }

  const caseIds = new Set()
  for (const item of FIELD_LINKAGE_CASE_CATALOG) {
    assert.equal(caseIds.has(item.caseId), false, item.caseId)
    caseIds.add(item.caseId)
    assert.equal(scenarioKeys.has(item.scenarioKey), true, item.caseId)
    for (const fieldKey of item.fieldKeys) {
      assert.equal(fieldKeys.has(fieldKey), true, `${item.caseId}:${fieldKey}`)
    }
    if (item.applicability === 'not_applicable') {
      assert.equal(
        String(item.notApplicableReason || '').trim().length > 0,
        true,
        item.caseId
      )
    } else {
      assert.equal(item.applicability, undefined, item.caseId)
      assert.equal(item.notApplicableReason, undefined, item.caseId)
    }
  }

  for (const field of FIELD_LINKAGE_FIELD_CATALOG) {
    for (const scenarioKey of field.requiredScenarioKeys) {
      assert.equal(scenarioKeys.has(scenarioKey), true, field.fieldKey)
    }
  }
})

test('fieldLinkageCatalog: 真实测试文件里的 FL case 与目录登记完全一致', () => {
  const catalogCaseIds = new Set(
    FIELD_LINKAGE_CASE_CATALOG.map((item) => item.caseId)
  )
  const fileCaseIds = getRegisteredCaseIdsFromFiles()

  assert.deepEqual(
    Array.from(fileCaseIds).sort(),
    Array.from(catalogCaseIds).sort()
  )
})

test('FL_contract_terms__excluded_from_non_contract_business_scope fieldLinkageCatalog: 合同条款字段本轮不作为业务表单字段', () => {
  const settlementTerms = FIELD_LINKAGE_FIELD_CATALOG.find(
    (item) => item.fieldKey === 'settlementTerms'
  )

  assert.equal(Boolean(settlementTerms), true)
  assert.equal(settlementTerms.category.includes('本轮排除'), true)
  assert.deepEqual(settlementTerms.requiredScenarioKeys, [
    'contract_terms_excluded_from_business_scope',
  ])
})

test('fieldLinkageCatalog: 销售订单打印未接通边界在覆盖报告中显式标记为不适用', () => {
  const report = buildFieldLinkageCoverageViewModel({
    cases: [
      {
        caseId:
          'FL_sales_order_order_no__print_is_not_applicable_without_template',
        status: 'pass',
      },
    ],
  })
  const orderNo = report.fields.find((item) => item.fieldKey === 'orderNo')
  const scenario = orderNo.scenarios.find(
    (item) => item.scenarioKey === 'print_business_draft_blocks_raw_id_fallback'
  )

  assert.equal(scenario.status, 'not_applicable')
  assert.match(scenario.notApplicableReason, /未接|不包含销售订单/u)
  assert.equal(orderNo.notApplicableScenarios, 1)
  assert.equal(report.summary.notApplicableScenarios, 1)
})

test('fieldLinkageCatalog: 覆盖报告视图能区分已覆盖、部分覆盖和未覆盖字段', () => {
  const skippedSingleCase = FIELD_LINKAGE_CASE_CATALOG.find(
    (candidate, index) =>
      index >= 3 &&
      candidate.fieldKeys.some(
        (fieldKey) =>
          FIELD_LINKAGE_CASE_CATALOG.filter(
            (item) =>
              item.scenarioKey === candidate.scenarioKey &&
              item.fieldKeys.includes(fieldKey)
          ).length === 1
      )
  )
  assert(skippedSingleCase, '目录至少需要一个单 case field scenario')
  const report = buildFieldLinkageCoverageViewModel({
    generatedAt: '2026-04-24T10:00:00+08:00',
    cases: [
      ...FIELD_LINKAGE_CASE_CATALOG.slice(0, 3).map((item) => ({
        caseId: item.caseId,
        status: 'pass',
        durationMs: 1,
        failureMessages: [],
      })),
      {
        caseId: skippedSingleCase.caseId,
        status: 'skip',
        durationMs: 1,
        failureMessages: [],
      },
    ],
  })

  assert.equal(report.summary.totalFields, FIELD_LINKAGE_FIELD_CATALOG.length)
  assert(report.summary.partialFields > 0)
  assert(report.summary.missingFields > 0)
  assert.equal(report.cases[0].status, 'pass')
  assert.equal(
    report.summary.totalScenarios,
    report.summary.passedScenarios +
      report.summary.failedScenarios +
      report.summary.skippedScenarios +
      report.summary.notApplicableScenarios +
      report.summary.missingScenarios
  )
  for (const field of report.fields) {
    assert.equal(
      field.totalScenarios,
      field.passedScenarios +
        field.failedScenarios +
        field.skippedScenarios +
        field.notApplicableScenarios +
        field.missingScenarios,
      field.fieldKey
    )
  }
})

test('fieldLinkageCatalog: 多用例场景仅在所有关联用例通过时通过', () => {
  const target = FIELD_LINKAGE_FIELD_CATALOG.flatMap((field) =>
    field.requiredScenarioKeys.map((scenarioKey) => ({ field, scenarioKey }))
  ).find(({ field, scenarioKey }) => {
    const caseCount = FIELD_LINKAGE_CASE_CATALOG.filter(
      (item) =>
        item.scenarioKey === scenarioKey &&
        item.fieldKeys.includes(field.fieldKey)
    ).length
    return caseCount >= 2
  })
  assert(target, '目录至少需要一个关联多个 case 的 field scenario')

  const relatedCases = FIELD_LINKAGE_CASE_CATALOG.filter(
    (item) =>
      item.scenarioKey === target.scenarioKey &&
      item.fieldKeys.includes(target.field.fieldKey)
  )
  const scenarioStatus = (statusByCaseId) => {
    const report = buildFieldLinkageCoverageViewModel({
      cases: relatedCases.flatMap((item) => {
        const status = statusByCaseId.get(item.caseId)
        return status ? [{ caseId: item.caseId, status }] : []
      }),
    })
    return report.fields
      .find((field) => field.fieldKey === target.field.fieldKey)
      .scenarios.find((scenario) => scenario.scenarioKey === target.scenarioKey)
      .status
  }

  const allPass = new Map(relatedCases.map((item) => [item.caseId, 'pass']))
  assert.equal(scenarioStatus(allPass), 'pass')

  const passAndSkip = new Map(allPass)
  passAndSkip.set(relatedCases[0].caseId, 'skip')
  assert.equal(scenarioStatus(passAndSkip), 'skip')

  const passAndMissing = new Map(allPass)
  passAndMissing.delete(relatedCases[0].caseId)
  assert.equal(scenarioStatus(passAndMissing), 'missing')
})
