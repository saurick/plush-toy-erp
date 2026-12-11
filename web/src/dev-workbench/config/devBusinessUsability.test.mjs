import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  BUSINESS_USABILITY_CATALOG,
  BUSINESS_USABILITY_STATUS,
} from '../../erp/config/businessUsabilityCatalog.mjs'
import {
  DEV_BUSINESS_USABILITY_ALL_ROLES,
  DEV_BUSINESS_USABILITY_ALL_STATUS,
  DEV_BUSINESS_USABILITY_PAGE_SIZE,
  DEV_BUSINESS_USABILITY_QUERY_KEYS,
  DEV_BUSINESS_USABILITY_ROUTE,
  buildDevBusinessUsabilitySearch,
  buildBusinessUsabilitySummary,
  filterBusinessUsabilityEntries,
  getBusinessUsabilityRoleLabels,
  parseDevBusinessUsabilitySearch,
} from './devBusinessUsability.mjs'
import {
  buildBusinessUsabilityReview,
  parseBusinessUsabilityReview,
} from './devBusinessUsabilityReview.mjs'

test('devBusinessUsability: 只读摘要来自共享业务易用性目录', () => {
  const summary = buildBusinessUsabilitySummary()
  assert.equal(DEV_BUSINESS_USABILITY_ROUTE, '/__dev/business-usability')
  assert.equal(DEV_BUSINESS_USABILITY_PAGE_SIZE, 10)
  assert.equal(summary.total, BUSINESS_USABILITY_CATALOG.length)
  assert.equal(summary.pageHelpCount, BUSINESS_USABILITY_CATALOG.length)
  assert.equal(summary.covered, summary.total)
  assert.equal(
    summary.covered + summary.partial + summary.missing,
    summary.total
  )
  assert(summary.explanationCount > summary.pageHelpCount)
})

test('devBusinessUsability: 可按覆盖状态、岗位帮助和通俗文字筛选', () => {
  assert.equal(
    filterBusinessUsabilityEntries(BUSINESS_USABILITY_CATALOG, {
      status: BUSINESS_USABILITY_STATUS.COVERED,
    }).length,
    BUSINESS_USABILITY_CATALOG.length
  )
  assert(
    filterBusinessUsabilityEntries(BUSINESS_USABILITY_CATALOG, {
      role: 'warehouse',
    }).every((entry) => entry.roleHelpKeys.includes('warehouse'))
  )
  assert.deepEqual(
    filterBusinessUsabilityEntries(BUSINESS_USABILITY_CATALOG, {
      keyword: '可用量',
    }).map((entry) => entry.key),
    ['inventory']
  )
  assert.equal(
    filterBusinessUsabilityEntries(BUSINESS_USABILITY_CATALOG, {
      status: DEV_BUSINESS_USABILITY_ALL_STATUS,
      role: DEV_BUSINESS_USABILITY_ALL_ROLES,
    }).length,
    BUSINESS_USABILITY_CATALOG.length
  )
  assert(
    getBusinessUsabilityRoleLabels(BUSINESS_USABILITY_CATALOG[0]).every(Boolean)
  )
})

test('devBusinessUsability: URL 筛选只接受单值已登记条件并恢复规范状态', () => {
  assert.deepEqual(DEV_BUSINESS_USABILITY_QUERY_KEYS, {
    keyword: 'q',
    status: 'status',
    role: 'role',
  })
  assert.deepEqual(parseDevBusinessUsabilitySearch(''), {
    keyword: '',
    status: DEV_BUSINESS_USABILITY_ALL_STATUS,
    role: DEV_BUSINESS_USABILITY_ALL_ROLES,
    canonical: true,
  })
  assert.deepEqual(
    parseDevBusinessUsabilitySearch(
      '?q=%E5%8F%AF%E7%94%A8%E9%87%8F&status=covered&role=warehouse'
    ),
    {
      keyword: '可用量',
      status: BUSINESS_USABILITY_STATUS.COVERED,
      role: 'warehouse',
      canonical: true,
    }
  )
  for (const search of [
    '?status=unknown',
    '?role=unknown',
    '?status=covered&status=missing',
    '?role=warehouse&role=sales',
    '?q=one&q=two',
    '?legacy=1',
    '?q=%20',
  ]) {
    assert.equal(parseDevBusinessUsabilitySearch(search).canonical, false)
  }
  assert.deepEqual(
    parseDevBusinessUsabilitySearch(
      '?status=covered&status=missing&role=warehouse&legacy=1'
    ),
    {
      keyword: '',
      status: DEV_BUSINESS_USABILITY_ALL_STATUS,
      role: 'warehouse',
      canonical: false,
    }
  )
  assert.equal(
    buildDevBusinessUsabilitySearch({
      keyword: '可用量',
      status: BUSINESS_USABILITY_STATUS.COVERED,
      role: 'warehouse',
    }),
    '?q=%E5%8F%AF%E7%94%A8%E9%87%8F&status=covered&role=warehouse'
  )
  assert.equal(
    buildDevBusinessUsabilitySearch({
      status: DEV_BUSINESS_USABILITY_ALL_STATUS,
      role: DEV_BUSINESS_USABILITY_ALL_ROLES,
    }),
    ''
  )
})

test('devBusinessUsability: 覆盖目录不复制权限与岗位责任真源', () => {
  const pageSource = readFileSync(
    new URL('../pages/DevBusinessUsabilityPage.jsx', import.meta.url),
    'utf8'
  )
  assert.match(pageSource, /检查说明与边界/u)
  assert.match(pageSource, /推荐岗位来自岗位帮助，实际操作以权限为准，客户验收以验收回执为准/u)
  assert.match(pageSource, /BUSINESS_USABILITY_CATALOG/u)
  assert.match(
    pageSource,
    /rowKey="key"[\s\S]*size="small"[\s\S]*\.\.\.DEV_PAGINATION,[\s\S]*pageSize: DEV_BUSINESS_USABILITY_PAGE_SIZE/u
  )
  assert.match(pageSource, /getBusinessUsabilityRoleLabels\(entry\)/u)
  assert.match(pageSource, /entry\.helpTypeKeys\.map/u)
  assert.doesNotMatch(pageSource, /\/erp\/help-center|\/__dev\/status-flows/u)
  assert.match(pageSource, /parseDevBusinessUsabilitySearch/u)
  assert.match(pageSource, /buildDevBusinessUsabilitySearch/u)
  assert.doesNotMatch(
    pageSource,
    /JsonRpc|fetch\(|axios|effective_role_access/u
  )
})

test('devBusinessUsabilityReview: 只计算清单内的勾选，损坏记录恢复为待核对', () => {
  const updatedAt = '2026-12-04T02:00:00.000Z'
  const saved = parseBusinessUsabilityReview(JSON.stringify({
    checkedKeys: ['page-goal', 'unknown-item', 'page-goal'],
    updatedAt,
  }))
  const report = buildBusinessUsabilityReview(saved, '本地工作台清单')
  assert.equal(report.updatedAt, updatedAt)
  assert.equal(report.baseline, '本地工作台清单')
  assert.deepEqual(report.summary, { total: 8, checked: 1, pending: 7 })
  assert.deepEqual(report.items.filter((item) => item.checked).map((item) => item.key), ['page-goal'])

  for (const raw of [null, '{broken', '{"checkedKeys":["page-goal"]}']) {
    const empty = buildBusinessUsabilityReview(parseBusinessUsabilityReview(raw), '本地工作台清单')
    assert.equal(empty.updatedAt, null)
    assert.deepEqual(empty.summary, { total: 8, checked: 0, pending: 8 })
  }
})
