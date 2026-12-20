import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildCustomerConfigMutationPayload,
} from '../../common/api/customerConfigTransition.mjs'

const configHash = 'a'.repeat(64)

test('mutation payload 使用 activate/rollback 各自唯一字段合同', () => {
  assert.deepEqual(
    buildCustomerConfigMutationPayload('activate', {
      customer_key: 'yoyoosun',
      revision: 'rev-2',
      expected_config_hash: configHash,
      expected_product_version: 'product-v1',
      expected_active_revision: '',
    }),
    {
      customer_key: 'yoyoosun',
      revision: 'rev-2',
      expected_config_hash: configHash,
      expected_product_version: 'product-v1',
      expected_active_revision: '',
    }
  )
  const rollback = buildCustomerConfigMutationPayload('rollback', {
    customer_key: 'yoyoosun',
    target_revision: 'rev-1',
    expected_config_hash: configHash,
    expected_product_version: 'product-v1',
    expected_active_revision: 'rev-2',
  })
  assert.equal(rollback.target_revision, 'rev-1')
  assert.equal('revision' in rollback, false)
  assert.throws(
    () =>
      buildCustomerConfigMutationPayload('rollback', {
        customer_key: 'yoyoosun',
        revision: 'rev-1',
        expected_config_hash: configHash,
        expected_product_version: 'product-v1',
        expected_active_revision: 'rev-2',
      }),
    /未支持参数/
  )
  assert.throws(
    () =>
      buildCustomerConfigMutationPayload('activate', {
        customer_key: 'yoyoosun',
        revision: 'rev-2',
        expected_config_hash: configHash,
        expected_product_version: 'product-v1',
      }),
    /缺少当前有效配置版本/
  )
})
