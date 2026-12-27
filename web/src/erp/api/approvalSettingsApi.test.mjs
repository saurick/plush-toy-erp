import assert from 'node:assert/strict'
import test from 'node:test'

import * as approvalSettingsApi from './approvalSettingsApi.mjs'
import { mockRpc } from '../../../scripts/test/rpcApiTestHarness.mjs'

test('approval settings API uses fixed strict revision contract', async (t) => {
  const setResponse = mockRpc(t)
  const calls = []
  const api = approvalSettingsApi
  setResponse(async (method, params) => {
    calls.push({ method, params })
    return {
      data:
        method === 'publish_approval_settings' ||
        method === 'apply_approval_settings'
          ? {
              revision: {
                customer_key: params.customer_key,
                revision: params.revision,
                config_hash: 'hash-2',
                product_version: 'v1',
                status:
                  method === 'apply_approval_settings' ? 'active' : 'published',
              },
            }
          : {
              approval_settings: {
                items: (params.items || []).map((item) => ({
                  ...item,
                  configured: true,
                })),
              },
            },
    }
  })
  const input = {
    customer_key: 'yoyoosun',
    revision: 'approval-rev-2',
    expected_active_revision: 'approval-rev-1',
    expected_active_hash: 'a'.repeat(64),
    items: [
      {
        approval_key: 'sales_order',
        condition: { mode: 'all', amount: '', currency: '' },
        enabled: true,
        members: [
          {
            role_key: 'sales',
            user_id: 0,
            strategy: 'primary',
            enabled: true,
          },
        ],
      },
    ],
  }
  await api.previewApprovalSettings(input)
  await api.publishApprovalSettings(input)
  await api.applyApprovalSettings(input)
  assert.deepEqual(
    calls.map((call) => call.method),
    [
      'preview_approval_settings',
      'publish_approval_settings',
      'apply_approval_settings',
    ]
  )
  assert.deepEqual(calls[0].params, input)
  assert.deepEqual(calls[2].params, input)
})

test('approval settings API rejects missing CAS and invalid members locally', async (t) => {
  const setResponse = mockRpc(t)
  const api = approvalSettingsApi
  setResponse(async () => {
    throw new Error('RPC must not be called')
  })
  assert.throws(
    () =>
      api.buildApprovalSettingsRevisionPayload({
        revision: 'r2',
        items: [
          {
            approval_key: 'sales_order',
            enabled: true,
            members: [],
          },
        ],
      }),
    /当前生效版本/
  )
  assert.throws(
    () =>
      api.buildApprovalSettingsRevisionPayload({
        revision: 'r2',
        expected_active_revision: 'r1',
        expected_active_hash: 'hash',
        items: [
          {
            approval_key: 'sales_order',
            enabled: true,
            members: [
              {
                role_key: '',
                user_id: 1,
                strategy: 'primary',
                enabled: true,
              },
            ],
          },
        ],
      }),
    /审批岗位/
  )
})

test('approval settings API fails closed when a successful response has no payload', async (t) => {
  const setResponse = mockRpc(t)
  const api = approvalSettingsApi
  setResponse(async () => ({ data: null }))
  await assert.rejects(() => api.getApprovalSettings(), /审批责任数据不完整/)
  await assert.rejects(
    () =>
      api.previewApprovalSettings({
        revision: 'r2',
        expected_active_revision: 'r1',
        expected_active_hash: 'hash',
        items: [
          {
            approval_key: 'sales_order',
            enabled: true,
            members: [],
          },
        ],
      }),
    /审批责任数据不完整/
  )
})

test('approval settings API requires explicit configured state', async (t) => {
  const setResponse = mockRpc(t)
  const api = approvalSettingsApi
  setResponse(async () => ({
    data: {
      approval_settings: {
        items: [
          {
            approval_key: 'sales_order',
            enabled: false,
          },
        ],
      },
    },
  }))
  await assert.rejects(() => api.getApprovalSettings(), /审批责任数据不完整/)
})

test('approval settings API marks incomplete mutation receipts as uncertain', async (t) => {
  const setResponse = mockRpc(t)
  const api = approvalSettingsApi
  setResponse(async (method) => ({
    data: {
      revision:
        method === 'apply_approval_settings'
          ? {
              customer_key: 'yoyoosun',
              revision: 'r2',
              config_hash: 'hash-2',
              product_version: 'v1',
              status: 'published',
            }
          : { revision: 'r2' },
    },
  }))
  const input = {
    customer_key: 'yoyoosun',
    revision: 'r2',
    expected_active_revision: 'r1',
    expected_active_hash: 'hash',
    items: [
      {
        approval_key: 'sales_order',
        enabled: true,
        members: [],
      },
    ],
  }
  await assert.rejects(
    () => api.publishApprovalSettings(input),
    (error) =>
      error?.isInvalidResponse === true &&
      /审批责任发布结果不完整/.test(error.message)
  )
  await assert.rejects(
    () => api.applyApprovalSettings(input),
    (error) =>
      error?.isInvalidResponse === true &&
      /审批责任生效回执不完整/.test(error.message)
  )
})
