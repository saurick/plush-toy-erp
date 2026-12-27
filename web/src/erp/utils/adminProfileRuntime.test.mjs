import assert from 'node:assert/strict'
import test from 'node:test'

import {
  attachEffectiveSessionToAdminProfile,
  attachUnavailableEffectiveSessionToAdminProfile,
  buildEffectiveSessionDiagnosticSummary,
  canMountCustomerRuntime,
  effectiveSessionAllowsAction,
  effectiveSessionAllowsPage,
  filterNavigationSectionsByAdminProfile,
  hasEffectiveSessionAction,
  resolveEffectiveSessionPageAccess,
  shouldRedirectFromCurrentNavigation,
  shouldGuardCustomerBusinessPageRuntime,
} from './adminProfileSync.mjs'

test('adminProfileSync: 仅系统管理页可见时空客户业务页不是阻塞', () => {
  const summary = buildEffectiveSessionDiagnosticSummary({
    adminProfile: {
      effective_session: {
        source: 'active_customer_config_revision',
        customer: { key: 'yoyoosun' },
        pages: [],
        actions: [],
      },
    },
    allowedMenuPaths: ['/erp/system/permissions'],
    visibleSections: [
      {
        title: '系统管理',
        items: [{ key: 'permission-center', path: '/erp/system/permissions' }],
      },
    ],
    isSuperAdmin: false,
    isLocalDev: false,
  })

  assert.deepEqual(summary.blockers, [])
  assert.equal(summary.counts.pages, 0)
  assert.equal(summary.counts.visibleMenuItems, 1)
})

test('adminProfileSync: 业务页挂载只看数据运行态，不复用 super admin 可见性 reason', () => {
  const superAdminCustomerProfile = attachEffectiveSessionToAdminProfile(
    {
      id: 1,
      username: 'admin',
      is_super_admin: true,
      menus: [],
    },
    {
      customer: { key: 'yoyoosun', name: '永绅' },
      pages: ['global-dashboard'],
      actions: [],
      fieldPolicies: {},
      workPools: [],
      source: 'active_customer_config_revision',
    }
  )
  const superAdminCustomerSummary = buildEffectiveSessionDiagnosticSummary({
    adminProfile: superAdminCustomerProfile,
    allowedMenuPaths: [],
    visibleSections: [],
    isSuperAdmin: true,
    isLocalDev: false,
  })

  assert.equal(
    superAdminCustomerSummary.visibilityMode,
    'super_admin_product_core'
  )
  assert.equal(superAdminCustomerSummary.dataRuntimeScope, 'customer_runtime')
  assert.equal(superAdminCustomerSummary.canMountCustomerBusinessPages, true)
  assert.equal(
    shouldGuardCustomerBusinessPageRuntime({
      effectiveSessionDiagnostic: superAdminCustomerSummary,
      isCustomerBusinessDataPage: true,
    }),
    false
  )

  const superAdminNoCustomerSummary = buildEffectiveSessionDiagnosticSummary({
    adminProfile: attachUnavailableEffectiveSessionToAdminProfile({
      id: 2,
      username: 'admin',
      is_super_admin: true,
    }),
    allowedMenuPaths: [],
    visibleSections: [],
    isSuperAdmin: true,
    isLocalDev: false,
  })
  assert.equal(
    superAdminNoCustomerSummary.visibilityMode,
    'super_admin_product_core'
  )
  assert.equal(
    superAdminNoCustomerSummary.dataRuntimeScope,
    'sync_failed_diagnostic'
  )
  assert.equal(superAdminNoCustomerSummary.canMountCustomerBusinessPages, false)
  assert.equal(
    shouldGuardCustomerBusinessPageRuntime({
      effectiveSessionDiagnostic: superAdminNoCustomerSummary,
      isCustomerBusinessDataPage: true,
    }),
    true
  )
  assert.equal(
    shouldGuardCustomerBusinessPageRuntime({
      effectiveSessionDiagnostic: superAdminNoCustomerSummary,
      isCustomerBusinessDataPage: false,
    }),
    false
  )
})

test('adminProfileSync: 岗位任务端挂载只认客户运行态 customer key', () => {
  const customerRuntimeProfile = attachEffectiveSessionToAdminProfile(
    {
      id: 1,
      username: 'demo_boss',
      permissions: ['mobile.boss.access'],
    },
    {
      customer: { key: 'yoyoosun', name: '永绅' },
      pages: ['global-dashboard'],
      actions: ['workflow.task.read'],
      workPools: ['boss'],
      source: 'active_customer_config_revision',
    }
  )
  assert.equal(canMountCustomerRuntime(customerRuntimeProfile), true)

  const builtinFallbackProfile = attachEffectiveSessionToAdminProfile(
    {
      id: 2,
      username: 'admin',
      permissions: ['mobile.boss.access'],
    },
    {
      customer: { key: 'yoyoosun', name: '永绅' },
      pages: ['global-dashboard'],
      actions: ['workflow.task.read'],
      source: 'builtin_rbac_fallback',
    }
  )
  assert.equal(canMountCustomerRuntime(builtinFallbackProfile), false)

  const productCoreProfile = attachUnavailableEffectiveSessionToAdminProfile({
    id: 3,
    username: 'admin',
    is_super_admin: true,
    permissions: ['mobile.boss.access'],
  })
  assert.equal(canMountCustomerRuntime(productCoreProfile), false)
  assert.equal(
    canMountCustomerRuntime({
      id: 4,
      username: 'demo_boss',
      permissions: ['mobile.boss.access'],
    }),
    false
  )
})

test('adminProfileSync: effective session 同步失败时正式普通账号不按 RBAC 放开页面', () => {
  const profile = {
    id: 1,
    username: 'admin',
    menus: [
      { key: 'global-dashboard', path: '/erp/dashboard' },
      { key: 'permission-center', path: '/erp/system/permissions' },
    ],
  }
  const unavailable = attachUnavailableEffectiveSessionToAdminProfile(profile)

  assert.equal(
    unavailable.effective_session.source,
    'effective_session_sync_failed'
  )
  assert.deepEqual(unavailable.effective_session.pages, [])
  assert.equal(
    effectiveSessionAllowsPage(unavailable, 'global-dashboard'),
    false
  )
  assert.equal(
    effectiveSessionAllowsAction(unavailable, 'sales_order.create'),
    false
  )
  assert.deepEqual(
    filterNavigationSectionsByAdminProfile({
      navigationSections: [
        {
          title: '主路径',
          items: [
            { key: 'global-dashboard', path: '/erp/dashboard' },
            { key: 'permission-center', path: '/erp/system/permissions' },
          ],
        },
      ],
      adminProfile: unavailable,
      allowedMenuPaths: ['/erp/dashboard', '/erp/system/permissions'],
      isLocalDev: false,
    }),
    [
      {
        title: '主路径',
        items: [{ key: 'permission-center', path: '/erp/system/permissions' }],
      },
    ]
  )
  assert.equal(
    shouldRedirectFromCurrentNavigation({
      adminProfile: unavailable,
      allowedMenuPaths: ['/erp/dashboard'],
      isLocalDev: false,
      currentMenuPath: '/erp/dashboard',
      currentPageKey: 'global-dashboard',
    }),
    true
  )
})

test('adminProfileSync: sync failure 下本地和正式环境的业务页都 fail closed', () => {
  const profile = {
    id: 1,
    username: 'admin',
    menus: [
      { key: 'global-dashboard', path: '/erp/dashboard' },
      { key: 'permission-center', path: '/erp/system/permissions' },
    ],
  }
  const unavailable = attachUnavailableEffectiveSessionToAdminProfile(profile)
  const navigationSections = [
    {
      title: '主路径',
      items: [
        { key: 'global-dashboard', path: '/erp/dashboard' },
        { key: 'permission-center', path: '/erp/system/permissions' },
      ],
    },
  ]

  assert.deepEqual(
    resolveEffectiveSessionPageAccess(unavailable, 'global-dashboard', {
      isLocalDev: true,
    }),
    { allowed: false, reason: 'effective_session_page_blocked' }
  )
  assert.deepEqual(
    resolveEffectiveSessionPageAccess(unavailable, 'global-dashboard', {
      isSuperAdmin: true,
      isLocalDev: false,
    }),
    { allowed: false, reason: 'effective_session_page_blocked' }
  )
  assert.deepEqual(
    filterNavigationSectionsByAdminProfile({
      navigationSections,
      adminProfile: unavailable,
      allowedMenuPaths: ['/erp/dashboard', '/erp/system/permissions'],
      isLocalDev: true,
    }),
    [
      {
        title: '主路径',
        items: [{ key: 'permission-center', path: '/erp/system/permissions' }],
      },
    ]
  )
  assert.deepEqual(
    filterNavigationSectionsByAdminProfile({
      navigationSections,
      adminProfile: unavailable,
      allowedMenuPaths: [],
      isSuperAdmin: true,
      isLocalDev: false,
    }),
    [
      {
        title: '主路径',
        items: [{ key: 'permission-center', path: '/erp/system/permissions' }],
      },
    ]
  )
  assert.equal(
    shouldRedirectFromCurrentNavigation({
      adminProfile: unavailable,
      allowedMenuPaths: ['/erp/system/permissions'],
      isLocalDev: true,
      currentMenuPath: '/erp/system/permissions',
      currentPageKey: 'permission-center',
    }),
    false
  )
  assert.equal(
    effectiveSessionAllowsAction(unavailable, 'sales_order.create'),
    false
  )
  assert.equal(
    hasEffectiveSessionAction(unavailable, 'workflow.task.complete'),
    false
  )
})
