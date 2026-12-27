import assert from 'node:assert/strict'
import test from 'node:test'

import {
  attachEffectiveSessionToAdminProfile,
  attachUnavailableEffectiveSessionToAdminProfile,
  buildEffectiveSessionDiagnosticSummary,
  canMountCustomerRuntime,
  effectiveSessionAllowsAction,
  effectiveSessionAllowsPage,
  getEffectiveFieldPolicy,
  getEffectivePrintTemplateDefaults,
  hasExpectedDesktopCustomerSession,
  hasExpectedCustomerRuntime,
  hasEffectiveSessionAction,
  isLocalCustomerDesktopPreviewSession,
  resolveEffectiveSessionCustomerKey,
} from './adminProfileSync.mjs'

test('adminProfileSync: effective session 作为当前 profile 投影，不覆盖 RBAC 基础字段', () => {
  const profile = {
    id: 1,
    username: 'admin',
    permissions: ['system.user.read'],
    menus: [{ key: 'global-dashboard', path: '/erp/dashboard' }],
  }
  const next = attachEffectiveSessionToAdminProfile(profile, {
    configRevision: '2026.06.28.1',
    configHash: 'hash',
    customer: { key: 'yoyoosun', name: '永绅' },
    modules: { sales_orders: 'enabled' },
    roles: ['admin'],
    pages: ['global-dashboard'],
    actions: ['customer_config.read'],
    workPools: ['admin'],
    fieldPolicies: {
      'sales_orders.default': { source_no: { visible: false } },
    },
    printTemplateDefaults: {
      templates: [
        {
          template_key: 'material-purchase-contract',
          party_defaults: {
            buyerCompany: '永绅',
          },
          supplier_defaults_allowed: false,
        },
      ],
    },
    source: 'active_customer_config_revision',
  })

  assert.deepEqual(next.permissions, ['system.user.read'])
  assert.deepEqual(next.menus, [
    { key: 'global-dashboard', path: '/erp/dashboard' },
  ])
  assert.equal(next.effective_session.config_revision, '2026.06.28.1')
  assert.equal(next.effective_session.customer.name, '永绅')
  assert.deepEqual(next.effective_session.work_pools, ['admin'])
  assert.equal(effectiveSessionAllowsPage(next, 'global-dashboard'), true)
  assert.equal(effectiveSessionAllowsPage(next, 'permission-center'), true)
  assert.equal(hasEffectiveSessionAction(next, 'customer_config.read'), true)
  assert.equal(
    hasEffectiveSessionAction(next, 'customer_config.publish'),
    false
  )
  assert.equal(effectiveSessionAllowsAction(next, 'customer_config.read'), true)
  assert.equal(
    effectiveSessionAllowsAction(next, 'customer_config.publish'),
    false
  )
  assert.deepEqual(
    getEffectiveFieldPolicy(next, 'sales_orders.default', 'source_no'),
    { visible: false }
  )
  assert.deepEqual(
    getEffectivePrintTemplateDefaults(next, 'material-purchase-contract'),
    {
      templates: [
        {
          template_key: 'material-purchase-contract',
          party_defaults: {
            buyerCompany: '永绅',
          },
          supplier_defaults_allowed: false,
        },
      ],
    }
  )
})

test('adminProfileSync: effective session customer key 不 fallback 到种子客户', () => {
  assert.equal(
    resolveEffectiveSessionCustomerKey({ customerKey: ' demo ' }),
    'demo'
  )
  assert.equal(resolveEffectiveSessionCustomerKey({ customerKey: '' }), '')
  assert.equal(resolveEffectiveSessionCustomerKey({}), '')
  assert.equal(resolveEffectiveSessionCustomerKey(null), '')
})

test('adminProfileSync: 客户运行态必须匹配当前静态客户入口', () => {
  const yoyoosunProfile = attachEffectiveSessionToAdminProfile(
    { id: 1, username: 'admin' },
    {
      customer: { key: 'yoyoosun' },
      source: 'active_customer_config_revision',
    }
  )

  const builtinFallbackProfile = attachEffectiveSessionToAdminProfile(
    { id: 2, username: 'admin' },
    {
      customer: { key: 'yoyoosun' },
      source: 'builtin_rbac_fallback',
    }
  )

  assert.equal(hasExpectedCustomerRuntime(yoyoosunProfile, 'yoyoosun'), true)
  assert.equal(hasExpectedCustomerRuntime(yoyoosunProfile, 'demo'), false)
  assert.equal(
    hasExpectedCustomerRuntime(builtinFallbackProfile, 'yoyoosun'),
    false
  )
  assert.equal(hasExpectedCustomerRuntime({ id: 1 }, 'yoyoosun'), false)
  assert.equal(hasExpectedCustomerRuntime({ id: 1 }, ''), true)
})

test('adminProfileSync: 本地桌面预览可使用同客户内置投影但不冒充客户运行态', () => {
  const builtinFallbackProfile = attachEffectiveSessionToAdminProfile(
    { id: 1, username: 'admin' },
    {
      customer: { key: 'yoyoosun' },
      source: 'builtin_rbac_fallback',
    }
  )

  assert.equal(
    isLocalCustomerDesktopPreviewSession(builtinFallbackProfile, 'yoyoosun'),
    true
  )
  assert.equal(
    isLocalCustomerDesktopPreviewSession(builtinFallbackProfile, 'demo'),
    false
  )
  assert.equal(
    isLocalCustomerDesktopPreviewSession(builtinFallbackProfile, ''),
    false
  )
  assert.equal(
    hasExpectedDesktopCustomerSession(builtinFallbackProfile, 'yoyoosun'),
    false
  )
  assert.equal(
    hasExpectedDesktopCustomerSession(builtinFallbackProfile, 'yoyoosun', {
      isLocalDev: true,
    }),
    true
  )
  assert.equal(
    hasExpectedDesktopCustomerSession(builtinFallbackProfile, 'demo', {
      isLocalDev: true,
    }),
    false
  )
  assert.equal(canMountCustomerRuntime(builtinFallbackProfile), false)

  const activeRevisionProfile = attachEffectiveSessionToAdminProfile(
    { id: 2, username: 'admin' },
    {
      customer: { key: 'yoyoosun' },
      source: 'active_customer_config_revision',
    }
  )
  assert.equal(
    hasExpectedDesktopCustomerSession(activeRevisionProfile, 'yoyoosun'),
    true
  )

  const diagnostic = buildEffectiveSessionDiagnosticSummary({
    adminProfile: builtinFallbackProfile,
    allowedMenuPaths: ['/erp/dashboard'],
    visibleSections: [
      {
        title: '工作概览',
        items: [{ key: 'global-dashboard', path: '/erp/dashboard' }],
      },
    ],
    isLocalDev: true,
  })
  assert.equal(diagnostic.dataRuntimeScope, 'customer_runtime_missing')
  assert.equal(diagnostic.canMountCustomerBusinessPages, false)
})

test('adminProfileSync: 打印默认值只从 effective session 投影读取', () => {
  const adminProfile = {
    effective_session: {
      print_template_defaults: {
        templates: [
          {
            template_key: 'material-purchase-contract',
            party_defaults: {
              buyerCompany: '客户配置买方公司',
              supplierName: '不应透出',
            },
            supplier_defaults_allowed: false,
          },
          {
            template_key: 'processing-contract',
            party_defaults: {
              buyerCompany: '加工合同买方',
            },
            supplier_defaults_allowed: true,
          },
        ],
      },
    },
  }

  assert.deepEqual(
    getEffectivePrintTemplateDefaults(
      adminProfile,
      'material-purchase-contract'
    ),
    {
      templates: [
        {
          template_key: 'material-purchase-contract',
          party_defaults: {
            buyerCompany: '客户配置买方公司',
          },
          supplier_defaults_allowed: false,
        },
      ],
    }
  )
  assert.deepEqual(
    getEffectivePrintTemplateDefaults(adminProfile, 'processing-contract'),
    {}
  )
})

test('adminProfileSync: 生成脱敏 effective session 诊断摘要', () => {
  const profile = attachEffectiveSessionToAdminProfile(
    {
      id: 1,
      username: 'admin',
      is_super_admin: false,
      permissions: ['sales_order.create'],
      menus: [{ key: 'global-dashboard', path: '/erp/dashboard' }],
    },
    {
      configRevision: 'yoyoosun-customer-package-v1',
      configHash: 'hash-must-not-leak',
      customer: { key: 'yoyoosun', name: '永绅' },
      modules: { sales_orders: 'enabled', shipments: 'disabled' },
      roles: ['sales'],
      pages: ['global-dashboard', 'sales-orders'],
      actions: ['sales_order.create', 'workflow.task.read'],
      workPools: ['sales_order_acceptance'],
      fieldPolicies: {
        'sales_orders.default': {
          source_no: { visible: true },
          internal_note: { visible: false },
        },
      },
      source: 'active_customer_config_revision',
    }
  )

  const summary = buildEffectiveSessionDiagnosticSummary({
    adminProfile: profile,
    allowedMenuPaths: ['/erp/dashboard'],
    visibleSections: [
      {
        title: '看板',
        items: [{ key: 'global-dashboard', path: '/erp/dashboard' }],
      },
    ],
    isLocalDev: false,
  })

  assert.deepEqual(summary, {
    source: 'active_customer_config_revision',
    customerKey: 'yoyoosun',
    configRevision: 'yoyoosun-customer-package-v1',
    projectionMode: 'formal_effective_session_projection',
    visibilityMode: 'formal_effective_session_projection',
    dataRuntimeScope: 'customer_runtime',
    canMountCustomerBusinessPages: true,
    isSuperAdmin: false,
    isLocalDev: false,
    counts: {
      rbacMenuPaths: 1,
      visibleMenuItems: 1,
      pages: 2,
      actions: 2,
      roles: 1,
      workPools: 1,
      modules: 2,
      fieldPolicySurfaces: 1,
      fieldPolicyFields: 2,
      hiddenFieldPolicies: 1,
    },
    blockers: [],
  })
  assert.equal(JSON.stringify(summary).includes('hash-must-not-leak'), false)
  assert.equal(JSON.stringify(summary).includes('sales_order.create'), false)
})

test('adminProfileSync: 诊断摘要区分 super admin 看全和 sync failure 空投影', () => {
  const syncFailed = attachUnavailableEffectiveSessionToAdminProfile({
    id: 1,
    username: 'admin',
    menus: [{ key: 'global-dashboard', path: '/erp/dashboard' }],
  })

  assert.deepEqual(
    buildEffectiveSessionDiagnosticSummary({
      adminProfile: syncFailed,
      allowedMenuPaths: ['/erp/dashboard'],
      visibleSections: [],
      isLocalDev: true,
    }),
    {
      source: 'effective_session_sync_failed',
      customerKey: '',
      configRevision: '',
      projectionMode: 'local_dev_sync_failed_diagnostic',
      visibilityMode: 'local_dev_sync_failed_diagnostic',
      dataRuntimeScope: 'sync_failed_diagnostic',
      canMountCustomerBusinessPages: false,
      isSuperAdmin: false,
      isLocalDev: true,
      counts: {
        rbacMenuPaths: 1,
        visibleMenuItems: 0,
        pages: 0,
        actions: 0,
        roles: 0,
        workPools: 0,
        modules: 0,
        fieldPolicySurfaces: 0,
        fieldPolicyFields: 0,
        hiddenFieldPolicies: 0,
      },
      blockers: [
        'effective_session_sync_failed',
        'effective_session_pages_empty',
        'no_visible_menu_items',
      ],
    }
  )

  const superAdminSummary = buildEffectiveSessionDiagnosticSummary({
    adminProfile: syncFailed,
    allowedMenuPaths: [],
    visibleSections: [],
    isSuperAdmin: true,
    isLocalDev: false,
  })
  assert.equal(superAdminSummary.projectionMode, 'super_admin_product_core')
  assert.equal(superAdminSummary.visibilityMode, 'super_admin_product_core')
  assert.equal(superAdminSummary.dataRuntimeScope, 'sync_failed_diagnostic')
  assert.equal(superAdminSummary.canMountCustomerBusinessPages, false)
  assert.equal(
    superAdminSummary.blockers.includes('no_visible_menu_items'),
    false
  )
})
