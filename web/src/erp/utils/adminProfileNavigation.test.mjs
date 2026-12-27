import assert from 'node:assert/strict'
import test from 'node:test'

import {
  filterNavigationSectionsByAdminProfile,
  resolveEffectiveSessionPageAccess,
  shouldRedirectFromCurrentNavigation,
} from './adminProfileSync.mjs'

test('adminProfileSync: 正式普通账号菜单按 RBAC 与 effective session 取交集', () => {
  const navigationSections = [
    {
      title: '主路径',
      items: [
        { key: 'global-dashboard', path: '/erp/dashboard' },
        { key: 'permission-center', path: '/erp/system/permissions' },
      ],
    },
    {
      title: '业务',
      items: [{ key: 'sales-orders', path: '/erp/sales/orders' }],
    },
  ]
  const adminProfile = {
    effective_session: {
      pages: ['global-dashboard', 'sales-orders'],
    },
  }

  assert.deepEqual(
    filterNavigationSectionsByAdminProfile({
      navigationSections,
      adminProfile,
      allowedMenuPaths: ['/erp/dashboard', '/erp/system/permissions'],
      isSuperAdmin: false,
      isLocalDev: false,
    }),
    [
      {
        title: '主路径',
        items: [
          { key: 'global-dashboard', path: '/erp/dashboard' },
          { key: 'permission-center', path: '/erp/system/permissions' },
        ],
      },
    ]
  )

  assert.deepEqual(
    filterNavigationSectionsByAdminProfile({
      navigationSections,
      adminProfile,
      allowedMenuPaths: [],
      isSuperAdmin: true,
      isLocalDev: false,
    }),
    [
      {
        title: '主路径',
        items: [
          { key: 'global-dashboard', path: '/erp/dashboard' },
          { key: 'permission-center', path: '/erp/system/permissions' },
        ],
      },
      {
        title: '业务',
        items: [{ key: 'sales-orders', path: '/erp/sales/orders' }],
      },
    ]
  )
})

test('adminProfileSync: active revision 空页面清单不回退 RBAC-only', () => {
  const navigationSections = [
    {
      title: '业务',
      items: [
        { key: 'global-dashboard', path: '/erp/dashboard' },
        { key: 'sales-orders', path: '/erp/sales/orders' },
      ],
    },
  ]
  const adminProfile = {
    effective_session: {
      source: 'active_customer_config_revision',
      pages: [],
    },
  }

  assert.deepEqual(
    filterNavigationSectionsByAdminProfile({
      navigationSections,
      adminProfile,
      allowedMenuPaths: ['/erp/dashboard', '/erp/sales/orders'],
      isSuperAdmin: false,
      isLocalDev: false,
    }),
    []
  )
  assert.equal(
    shouldRedirectFromCurrentNavigation({
      adminProfile,
      allowedMenuPaths: ['/erp/dashboard'],
      isSuperAdmin: false,
      isLocalDev: false,
      currentMenuPath: '/erp/dashboard',
      currentPageKey: 'global-dashboard',
    }),
    true
  )
})

test('adminProfileSync: 模块 disabled 后端投影隐藏业务页时正式账号需要跳转', () => {
  const navigationSections = [
    {
      title: '看板',
      items: [{ key: 'global-dashboard', path: '/erp/dashboard' }],
    },
    {
      title: '业务',
      items: [{ key: 'shipments', path: '/erp/warehouse/shipments' }],
    },
  ]
  const adminProfile = {
    effective_session: {
      source: 'active_customer_config_revision',
      modules: { shipments: 'disabled' },
      pages: ['global-dashboard'],
      actions: ['erp.workbench.read'],
    },
  }

  assert.deepEqual(
    filterNavigationSectionsByAdminProfile({
      navigationSections,
      adminProfile,
      allowedMenuPaths: ['/erp/dashboard', '/erp/warehouse/shipments'],
      isSuperAdmin: false,
      isLocalDev: false,
    }),
    [
      {
        title: '看板',
        items: [{ key: 'global-dashboard', path: '/erp/dashboard' }],
      },
    ]
  )
  assert.equal(
    shouldRedirectFromCurrentNavigation({
      adminProfile,
      allowedMenuPaths: ['/erp/dashboard', '/erp/warehouse/shipments'],
      isSuperAdmin: false,
      isLocalDev: false,
      currentMenuPath: '/erp/warehouse/shipments',
      currentPageKey: 'shipments',
    }),
    true
  )
  assert.equal(
    shouldRedirectFromCurrentNavigation({
      adminProfile,
      allowedMenuPaths: ['/erp/dashboard', '/erp/warehouse/shipments'],
      isSuperAdmin: false,
      isLocalDev: false,
      currentMenuPath: '/erp/dashboard',
      currentPageKey: 'global-dashboard',
    }),
    false
  )
})

test('adminProfileSync: 正式 super admin 不绕过 active revision 页面投影', () => {
  const navigationSections = [
    {
      title: '系统',
      items: [
        { key: 'permission-center', path: '/erp/system/permissions' },
        { key: 'system-audit-logs', path: '/erp/system/audit-logs' },
      ],
    },
    {
      title: '业务',
      items: [
        { key: 'sales-orders', path: '/erp/sales/orders' },
        { key: 'shipments', path: '/erp/shipments' },
      ],
    },
  ]
  const adminProfile = {
    effective_session: {
      source: 'active_customer_config_revision',
      pages: ['global-dashboard'],
    },
  }

  assert.deepEqual(
    filterNavigationSectionsByAdminProfile({
      navigationSections,
      adminProfile,
      allowedMenuPaths: [],
      isSuperAdmin: true,
      isLocalDev: false,
    }),
    [
      {
        title: '系统',
        items: [
          { key: 'permission-center', path: '/erp/system/permissions' },
          { key: 'system-audit-logs', path: '/erp/system/audit-logs' },
        ],
      },
    ]
  )
  assert.equal(
    shouldRedirectFromCurrentNavigation({
      adminProfile,
      allowedMenuPaths: [],
      isSuperAdmin: true,
      isLocalDev: false,
      currentMenuPath: '/erp/sales/orders',
      currentPageKey: 'sales-orders',
    }),
    true
  )
})

test('adminProfileSync: 系统独立页仍按 RBAC 访问且不受客户页面投影收窄', () => {
  const navigationSections = [
    {
      title: '主路径',
      items: [
        { key: 'global-dashboard', path: '/erp/dashboard' },
        { key: 'permission-center', path: '/erp/system/permissions' },
      ],
    },
  ]
  const adminProfile = {
    effective_session: {
      source: 'active_customer_config_revision',
      pages: ['global-dashboard'],
    },
  }

  assert.deepEqual(
    resolveEffectiveSessionPageAccess(adminProfile, 'permission-center', {
      isLocalDev: true,
    }),
    { allowed: true, reason: 'system_page_rbac_scope' }
  )
  assert.deepEqual(
    filterNavigationSectionsByAdminProfile({
      navigationSections,
      adminProfile,
      allowedMenuPaths: ['/erp/dashboard', '/erp/system/permissions'],
      isLocalDev: true,
    }),
    [
      {
        title: '主路径',
        items: [
          { key: 'global-dashboard', path: '/erp/dashboard' },
          { key: 'permission-center', path: '/erp/system/permissions' },
        ],
      },
    ]
  )
  assert.equal(
    shouldRedirectFromCurrentNavigation({
      adminProfile,
      allowedMenuPaths: ['/erp/dashboard', '/erp/system/permissions'],
      isLocalDev: true,
      currentMenuPath: '/erp/system/permissions',
      currentPageKey: 'permission-center',
    }),
    false
  )
})

test('adminProfileSync: 当前页面被 effective session 隐藏时需要跳转', () => {
  const adminProfile = {
    effective_session: {
      pages: ['global-dashboard'],
    },
  }

  assert.equal(
    shouldRedirectFromCurrentNavigation({
      profileLoading: true,
      adminProfile,
      allowedMenuPaths: ['/erp/system/permissions'],
      currentMenuPath: '/erp/system/permissions',
      currentPageKey: 'permission-center',
    }),
    false
  )
  assert.equal(
    shouldRedirectFromCurrentNavigation({
      adminProfile,
      allowedMenuPaths: ['/erp/system/permissions'],
      isLocalDev: false,
      currentMenuPath: '/erp/system/permissions',
      currentPageKey: 'permission-center',
    }),
    false
  )
  assert.equal(
    shouldRedirectFromCurrentNavigation({
      adminProfile,
      allowedMenuPaths: [],
      isSuperAdmin: true,
      isLocalDev: false,
      currentMenuPath: '/erp/system/permissions',
      currentPageKey: 'permission-center',
    }),
    false
  )
  assert.equal(
    shouldRedirectFromCurrentNavigation({
      adminProfile,
      allowedMenuPaths: ['/erp/dashboard'],
      currentMenuPath: '/erp/dashboard',
      currentPageKey: 'global-dashboard',
    }),
    false
  )
})

test('adminProfileSync: 未登记路由 fallback 不授予菜单或页面访问', () => {
  const adminProfile = {
    effective_session: {
      source: 'active_customer_config_revision',
      pages: ['global-dashboard'],
    },
  }

  assert.equal(
    shouldRedirectFromCurrentNavigation({
      adminProfile,
      allowedMenuPaths: ['/erp/dashboard'],
      isLocalDev: false,
      currentMenuPath: '',
      currentPageKey: '',
      currentNavigationMatched: false,
    }),
    true
  )
  assert.equal(
    shouldRedirectFromCurrentNavigation({
      adminProfile,
      allowedMenuPaths: [],
      isSuperAdmin: true,
      isLocalDev: false,
      currentMenuPath: '',
      currentPageKey: '',
      currentNavigationMatched: false,
    }),
    true
  )
  assert.equal(
    shouldRedirectFromCurrentNavigation({
      profileLoading: true,
      adminProfile,
      allowedMenuPaths: ['/erp/dashboard'],
      currentMenuPath: '',
      currentPageKey: '',
      currentNavigationMatched: false,
    }),
    false
  )
})
