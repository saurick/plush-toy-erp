import assert from 'node:assert/strict'
import test from 'node:test'

import { referenceCustomerPackage } from '../../../../config/customers/reference-customer/customerPackage.mjs'
import { buildRuntimePreviewManifest } from '../../../../scripts/qa/customer-config-runtime-manifest.mjs'
import {
  attachEffectiveSessionToAdminProfile,
  attachUnavailableEffectiveSessionToAdminProfile,
  applyEffectiveFieldPolicyFlags,
  effectiveSessionAllowsAction,
  filterColumnsByEffectiveFieldPolicy,
  getEffectiveFieldPolicy,
  resolveDefaultFieldPolicySurface,
  resolveEffectiveSessionPageAccess,
} from './adminProfileSync.mjs'

test('adminProfileSync: super admin 与普通账号的业务动作都只认后端 effective session', () => {
  const syncFailedProfile = attachUnavailableEffectiveSessionToAdminProfile({
    id: 1,
    username: 'admin',
    is_super_admin: true,
    permissions: ['sales_order.create', 'workflow.task.complete'],
    menus: [
      { key: 'global-dashboard', path: '/erp/dashboard' },
      { key: 'permission-center', path: '/erp/system/permissions' },
    ],
  })
  const activeProfile = attachEffectiveSessionToAdminProfile(
    {
      id: 2,
      username: 'super',
      is_super_admin: true,
      permissions: ['sales_order.create', 'workflow.task.complete'],
      menus: [],
    },
    {
      pages: ['global-dashboard'],
      actions: ['workflow.task.read'],
      fieldPolicies: {},
      workPools: [],
      source: 'active_customer_config_revision',
    }
  )

  assert.deepEqual(
    resolveEffectiveSessionPageAccess(syncFailedProfile, 'global-dashboard', {
      isLocalDev: true,
    }),
    { allowed: false, reason: 'effective_session_page_blocked' }
  )
  assert.deepEqual(
    resolveEffectiveSessionPageAccess(syncFailedProfile, 'global-dashboard', {
      isSuperAdmin: true,
      isLocalDev: false,
    }),
    { allowed: false, reason: 'effective_session_page_blocked' }
  )
  assert.equal(
    effectiveSessionAllowsAction(syncFailedProfile, 'sales_order.create'),
    false
  )
  assert.equal(
    effectiveSessionAllowsAction(syncFailedProfile, 'workflow.task.complete'),
    false
  )
  assert.equal(
    effectiveSessionAllowsAction(activeProfile, 'workflow.task.read'),
    true
  )
  assert.equal(
    effectiveSessionAllowsAction(activeProfile, 'workflow.task.complete'),
    false
  )
  assert.equal(
    effectiveSessionAllowsAction(activeProfile, 'sales_order.create'),
    false
  )
  assert.equal(
    effectiveSessionAllowsAction(
      { is_super_admin: true },
      'unknown.future.action'
    ),
    false
  )
  assert.equal(
    effectiveSessionAllowsAction(
      {
        permissions: ['sales_order.create', 'workflow.task.complete'],
        effective_session: {
          source: 'active_customer_config_revision',
          actions: ['workflow.task.read'],
        },
      },
      'sales_order.create'
    ),
    false
  )
})

test('adminProfileSync: 没有 effective session 时普通账号不回退旧 RBAC 动作', () => {
  const profile = { permissions: ['sales_order.create'] }
  assert.deepEqual(
    resolveEffectiveSessionPageAccess(profile, 'global-dashboard', {
      isLocalDev: false,
    }),
    { allowed: false, reason: 'effective_session_pages_missing' }
  )
  assert.equal(
    effectiveSessionAllowsAction(profile, 'sales_order.create'),
    false
  )
  assert.equal(
    effectiveSessionAllowsAction(
      { is_super_admin: true, permissions: ['sales_order.create'] },
      'sales_order.create'
    ),
    false
  )
  assert.deepEqual(
    filterColumnsByEffectiveFieldPolicy(
      [{ dataIndex: 'order_no' }, { dataIndex: 'customer_order_no' }],
      profile,
      'sales_orders.default'
    ),
    [{ dataIndex: 'order_no' }, { dataIndex: 'customer_order_no' }]
  )
})

test('adminProfileSync: 委外来源动作与事实权限必须来自后端 effective session', () => {
  const actions = [
    'outsourcing.fact.read',
    'outsourcing.material_issue.create',
    'outsourcing.return_receipt.create',
    'outsourcing.fact.post',
    'outsourcing.fact.cancel',
  ]
  for (const permission of actions) {
    assert.equal(
      effectiveSessionAllowsAction(
        { is_super_admin: true, effective_session: { actions } },
        permission
      ),
      true,
      permission
    )
  }
})

test('adminProfileSync: 生产领料只登记精确来源动作权限', () => {
  assert.equal(
    effectiveSessionAllowsAction(
      {
        is_super_admin: true,
        effective_session: { actions: ['production.material_issue.create'] },
      },
      'production.material_issue.create'
    ),
    true
  )
  assert.equal(
    effectiveSessionAllowsAction(
      {
        permissions: ['pmc.plan.update', 'warehouse.adjustment.create'],
        effective_session: {
          actions: ['pmc.plan.update', 'warehouse.adjustment.create'],
        },
      },
      'production.material_issue.create'
    ),
    false
  )
})

test('adminProfileSync: field policy 收窄列表列但不改写列定义真源', () => {
  const adminProfile = {
    effective_session: {
      field_policies: {
        'sales_orders.default': {
          source_no: { visible: false },
          expected_ship_date: { visible: true },
        },
      },
    },
  }
  const columns = [
    { dataIndex: 'order_no' },
    { dataIndex: 'customer_order_no', effectiveFieldKey: 'source_no' },
    {
      dataIndex: 'planned_delivery_date',
      effectiveFieldKey: 'expected_ship_date',
    },
  ]

  assert.deepEqual(
    filterColumnsByEffectiveFieldPolicy(
      columns,
      adminProfile,
      'sales_orders.default'
    ),
    [columns[0], columns[2]]
  )
})

test('adminProfileSync: super admin 不受 field policy 隐藏列收窄', () => {
  const adminProfile = {
    is_super_admin: true,
    effective_session: {
      field_policies: {
        'sales_orders.default': {
          source_no: { visible: false },
        },
      },
    },
  }
  const columns = [
    { dataIndex: 'order_no' },
    { dataIndex: 'customer_order_no', effectiveFieldKey: 'source_no' },
  ]

  assert.deepEqual(
    filterColumnsByEffectiveFieldPolicy(
      columns,
      adminProfile,
      'sales_orders.default'
    ),
    columns
  )
})

test('adminProfileSync: master data field policy 可映射客户和供应商页面已有列', () => {
  const adminProfile = {
    effective_session: {
      field_policies: {
        'customers.default': {
          customer_code: { visible: false },
          display_name: { visible: true },
          tax_no: { visible: false },
        },
        'suppliers.default': {
          supplier_code: { visible: true },
          supplier_type: { visible: false },
        },
      },
    },
  }

  const customerColumns = [
    { dataIndex: 'code', effectiveFieldKey: 'customer_code' },
    { dataIndex: 'name' },
    { dataIndex: 'short_name', effectiveFieldKey: 'display_name' },
    { dataIndex: 'tax_no', effectiveFieldKey: 'tax_no' },
  ]
  const supplierColumns = [
    { dataIndex: 'code', effectiveFieldKey: 'supplier_code' },
    { dataIndex: 'supplier_type', effectiveFieldKey: 'supplier_type' },
    { dataIndex: 'tax_no' },
  ]

  assert.deepEqual(
    filterColumnsByEffectiveFieldPolicy(
      customerColumns,
      adminProfile,
      'customers.default'
    ).map((column) => column.dataIndex),
    ['name', 'short_name', 'tax_no']
  )
  assert.deepEqual(
    filterColumnsByEffectiveFieldPolicy(
      supplierColumns,
      adminProfile,
      'suppliers.default'
    ).map((column) => column.dataIndex),
    ['code', 'tax_no']
  )
})

test('adminProfileSync: reference preview manifest 字段投影进入供应商列表消费且不冒充已激活', () => {
  const manifest = buildRuntimePreviewManifest(referenceCustomerPackage)
  const adminProfile = attachEffectiveSessionToAdminProfile(
    { is_super_admin: false },
    {
      customer: manifest.compiled_snapshot.customer,
      pages: manifest.compiled_snapshot.pages,
      fieldPolicies: manifest.compiled_snapshot.fieldPolicies,
      source: 'preview_only_reference_manifest',
    }
  )
  const columns = [
    { dataIndex: 'code', effectiveFieldKey: 'supplier_code' },
    { dataIndex: 'supplier_type', effectiveFieldKey: 'supplier_type' },
  ]

  assert.deepEqual(
    filterColumnsByEffectiveFieldPolicy(
      columns,
      adminProfile,
      'suppliers.default'
    ).map((column) => column.dataIndex),
    ['code']
  )
  assert.equal(columns.length, 2)
  assert.equal(
    adminProfile.effective_session.source,
    'preview_only_reference_manifest'
  )
})

test('adminProfileSync: unsupported formal field contracts cannot become runtime policies through local aliases', () => {
  const adminProfile = {
    effective_session: {
      field_policies: {
        'purchase_orders.default': {
          supplier_snapshot: { visible: false },
        },
        'outsourcing_orders.default': {
          processor_snapshot: { visible: false },
          expected_return_date: { visible: false },
        },
        'shipments.default': {
          sales_order_no: { visible: false },
        },
        'quality_inspections.default': {
          source_no: { visible: false },
        },
      },
    },
  }
  const cases = [
    {
      moduleKey: 'accessories-purchase',
      surface: 'purchase_orders.default',
      column: {
        dataIndex: 'supplier_id',
        effectiveFieldKey: 'supplier_snapshot',
      },
    },
    {
      moduleKey: 'processing-contracts',
      surface: 'outsourcing_orders.default',
      column: {
        dataIndex: 'supplier_id',
        effectiveFieldKey: 'processor_snapshot',
      },
    },
    {
      moduleKey: 'processing-contracts',
      surface: 'outsourcing_orders.default',
      column: {
        dataIndex: 'expected_return_date',
        effectiveFieldKey: 'expected_return_date',
      },
    },
    {
      moduleKey: 'shipments',
      surface: 'shipments.default',
      column: {
        dataIndex: 'sales_order_id',
        effectiveFieldKey: 'sales_order_no',
      },
    },
    {
      moduleKey: 'quality-inspections',
      surface: 'quality_inspections.default',
      column: {
        dataIndex: 'purchase_receipt_id',
        effectiveFieldKey: 'source_no',
      },
    },
  ]

  for (const item of cases) {
    assert.equal(resolveDefaultFieldPolicySurface(item.moduleKey), '')
    const columns = [{ dataIndex: 'always_visible' }, item.column]
    applyEffectiveFieldPolicyFlags({
      adminProfile,
      moduleKey: item.moduleKey,
      columns,
    })
    assert.equal(columns[0].hiddenByEffectiveFieldPolicy, undefined)
    assert.equal(columns[1].hiddenByEffectiveFieldPolicy, undefined)
    assert.equal(
      getEffectiveFieldPolicy(
        adminProfile,
        item.surface,
        item.column.effectiveFieldKey
      ),
      null
    )
  }
})
