import assert from 'node:assert/strict'
import test from 'node:test'
import { DEV_FLOW_STATE_CATALOG as catalog } from './devFlowStateCatalog.mjs'
import { compareCustomerChainReadback, customerChainReview } from './devCustomerChainReview.mjs'
import { resolveCustomerConfigLocation } from '../pages/customer-config/navigation.mjs'

test('registered branches keep the purchase, exception and reversal boundaries', () => {
  const rejection = customerChainReview(catalog, 'purchase_quality_disposition')
  assert.equal(rejection.processKey, undefined)
  const replacement = rejection.cases.find(({ key }) => key.endsWith(':replacement_receipt'))
  assert.match(replacement.conditions.join('；'), /原收货尚未入库/u)
  assert.deepEqual(replacement.continuation, ['补换实点确认后建立逐行 IQC'])

  const exception = customerChainReview(catalog, 'production_exception')
  assert.equal(exception.processKey, 'production_exception_approval')
  const rejected = exception.cases.find(({ key }) => key.endsWith(':production_exception_rejected'))
  assert.match(rejected.results.join('；'), /已拒绝/u)
  assert.deepEqual(rejected.continuation, [])
  const stopped = exception.cases.find(({ key }) => key.endsWith(':scrapped_wip'))
  assert.match(stopped.conditions.join('；'), /报废且已执行/u)

  const correction = customerChainReview(catalog, 'purchase_posting_corrections')
  assert.equal(correction.processKey, undefined)
  const reversals = correction.cases.filter(({ key }) => key.includes(':reverses:'))
  assert.equal(reversals.length, 2)
  assert.equal(new Set(reversals.map(({ label }) => label)).size, 2)
  for (const reversal of reversals) {
    assert.match(reversal.conditions.join('；'), /已过账/u)
    assert.match(reversal.output, /^原事实引用/u)
    assert.deepEqual(reversal.continuation, [])
  }

  const url = new URLSearchParams({ view: 'preflight', section: 'flow', reviewChain: correction.key, reviewStep: reversals[1].key })
  assert.equal(resolveCustomerConfigLocation(url).reviewStep, reversals[1].key)
  url.set('reviewChain', rejection.key)
  assert.equal(resolveCustomerConfigLocation(url).reviewStep, '')
})

test('effective process proof requires the same customer, revision, hash and process identity', () => {
  const session = {
    customer: { key: 'yoyoosun' },
source: 'active_customer_config_revision',
configTarget: 'isolated',
    configRevision: 'registered-revision',
configHash: 'registered-hash',
  }
  const expected = { variantKey: 'exception_decision_approval', processVersion: 'v1', businessRefType: 'production_exception_decision' }
  const configuration = customerChainReview(catalog, 'production_exception')
  const active = {
    customer_key: 'yoyoosun',
process_key: configuration.processKey,
    config_revision: session.configRevision,
config_hash: session.configHash,
    variant_key: expected.variantKey,
process_version: expected.processVersion,
business_ref_type: expected.businessRefType,
    can_start_runtime: true,
can_execute_runtime_commands: false,
  }
  const check = (overrides = {}) => compareCustomerChainReadback({ customerKey: 'yoyoosun', session, expected, configuration, active, ...overrides })
  assert.deepEqual(check(), {
    status: 'active-process',
revision: session.configRevision,
target: 'isolated',
matches: true,
    variant: expected.variantKey,
version: expected.processVersion,
canStart: true,
canExecute: false,
  })
  assert.equal(check({ active: { ...active, variant_key: 'different-active-variant' } }).matches, false)
  assert.equal(check({ active: { ...active, config_hash: 'different-hash' } }).status, 'unproven')
  assert.equal(check({ active: { ...active, config_revision: 'different-revision' } }).status, 'unproven')
  assert.equal(check({ active: { ...active, customer_key: 'different-customer' } }).status, 'unproven')
  assert.equal(check({ active: { ...active, business_ref_type: '' } }).status, 'unproven')
  assert.deepEqual(check({ session: { ...session, source: 'builtin' } }), { status: 'unproven' })
  assert.deepEqual(check({ session: { ...session, customer: { key: 'different-customer' } } }), { status: 'unproven' })
  assert.deepEqual(check({ configuration: customerChainReview(catalog, 'purchase_quality_disposition') }), {
    status: 'configuration', revision: session.configRevision, target: 'isolated',
  })
})
