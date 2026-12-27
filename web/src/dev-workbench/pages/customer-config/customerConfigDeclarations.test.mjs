import assert from 'node:assert/strict'
import test from 'node:test'
import { buildCustomerConfigDevOverviewFromSearch } from '../../config/devCustomerConfig.mjs'
import { buildCustomerConfigDeclarations } from './customerConfigDeclarations.mjs'
import { customerConfigTaskSearch, resolveCustomerConfigLocation } from './navigation.mjs'

test('声明保留真实字段、记录条件和含义，区分未声明与空值', () => {
  const overview = buildCustomerConfigDevOverviewFromSearch('customer=yoyoosun')
  const { sources, rows } = buildCustomerConfigDeclarations(overview)
  assert.equal(sources.length, 3)
  assert.deepEqual(rows.filter(({ path }) => path.endsWith('.buyerCompany')).map(({ value, conditions, label }) => ({ value, conditions, label })), [
    { value: '"永绅"', conditions: ['templateKey = material-purchase-contract'], label: '采购合同 · 买方 / 委托方名称' },
    { value: '"永绅"', conditions: ['templateKey = processing-contract'], label: '加工合同 · 买方 / 委托方名称' },
  ])
  assert(rows.some(({ path, value }) => path.endsWith('.buyerPhone') && value === '""'))
  assert(rows.some(({ path, value, description }) => path === 'extensionPoints' && value === '[]' && description === '这个客户包目前没有登记扩展。'))
  assert(rows.some(({ path, value }) => path === 'desktopMenu.routeOnlyItemKeys' && JSON.parse(value).includes('production-scheduling')))
  assert(rows.some(({ path, description }) => path.endsWith('.decision') && /进入人工评审/u.test(description || '')))
  assert.equal(rows.some(({ path }) => path.startsWith('moduleStates')), false)
})

test('工程参考包只展示自身声明并保留 false', () => {
  const overview = buildCustomerConfigDevOverviewFromSearch('customer=reference-customer')
  const { sources, rows } = buildCustomerConfigDeclarations(overview)
  assert.equal(sources.length, 1)
  const visibility = rows.find(({ path }) => path === 'fieldPolicyOverrides[0].visible')
  assert.equal(visibility.value, 'false')
  assert.equal(visibility.trace.kind, 'manifest')
  assert.match(visibility.trace.use, /列表与 CSV/u)
  assert.deepEqual(visibility.conditions, ['surfaceKey = suppliers.default', 'fieldKey = supplier_type'])
  assert(rows.some(({ path, value }) => path === 'processPolicies' && value === '[]'))
  assert.equal(rows.some(({ path }) => path === 'brand.brandMark'), false)
})

test('旧声明深链定位声明页签，保留客户与字段筛选，其他任务清除声明详情', () => {
  for (const origin of ['', '&view=preflight', '&view=preflight&section=flow']) {
    const review = resolveCustomerConfigLocation(`customer=reference-customer&fieldScope=all&detail=export${origin}`)
    assert.equal(review.activeDetail, '')
    assert.equal(review.activeSection, 'declarations')
    assert.equal(review.canonicalSearch, 'customer=reference-customer&fieldScope=all&view=preflight&section=declarations')
    assert.equal(resolveCustomerConfigLocation(review.canonicalSearch).canonicalSearch, review.canonicalSearch)
    assert.equal(customerConfigTaskSearch(review.canonicalSearch, 'review', 'fields'), 'customer=reference-customer&fieldScope=all&view=preflight&section=fields')
  }
  const validation = resolveCustomerConfigLocation('view=import&detail=export')
  assert.equal(validation.activeDetail, '')
  assert.equal(validation.activeTask, 'validation')
  assert.equal(validation.activeSection, 'validation')
})
