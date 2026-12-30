import assert from 'node:assert/strict'
import test from 'node:test'

import {
  getBusinessNavigationSections,
  isCustomerBusinessDataPageKey,
} from './businessModules.mjs'
import {
  getNavigationSections,
  getProductCoreNavigationSections,
  getRoleWorkbench,
  roleWorkbenches,
} from './seedData.mjs'
import { mobileRoleDefinitions } from './appRegistry.mjs'

test('seedData: 每个岗位任务端入口都有运行时角色标签', () => {
  assert.equal(roleWorkbenches.length, mobileRoleDefinitions.length)
  assert(roleWorkbenches.some((role) => role.key === 'sales'))

  roleWorkbenches.forEach((role) => {
    assert(role.key)
    assert(role.title)
    assert(role.label)
    assert.equal(role.path, `/m/${role.key}/tasks`)
    assert.equal(getRoleWorkbench(role.key)?.title, role.title)
  })
  assert.equal(getRoleWorkbench('missing-role'), null)
})

test('seedData: 权限菜单不混入前端文档、开发验收或通用帮助入口', () => {
  const navigationSections = getNavigationSections()
  const navPaths = navigationSections.flatMap((section) =>
    section.items.map((item) => item.path)
  )

  assert.deepEqual(
    navigationSections.map((section) => section.title),
    [
      '工作中心',
      '基础资料',
      '销售管理',
      '产品工程',
      '采购管理',
      '委外管理',
      '生产管理',
      '仓储与发运',
      '质检管理',
      '财务管理',
      '运营工具',
      '系统管理',
    ]
  )
  assert.deepEqual(
    navigationSections
      .find((section) => section.title === '工作中心')
      ?.items.map((item) => item.path),
    [
      '/erp/task-board',
      '/erp/business-dashboard',
      '/erp/dashboard',
    ]
  )
  assert.deepEqual(
    navigationSections[0].items.map(({ key, label }) => [key, label]),
    [['task-board', '任务管理'], ['business-dashboard', '交付进度'], ['global-dashboard', '业务汇总']]
  )
  assert.equal(
    navigationSections.find((section) => section.title === '事实闭环'),
    undefined
  )
  assert(!navPaths.includes('/erp/operations/facts'))
  assert.deepEqual(
    navigationSections
      .find((section) => section.title === '运营工具')
      ?.items.map((item) => item.path),
    ['/erp/print-center']
  )
  assert.deepEqual(
    navigationSections
      .find((section) => section.title === '系统管理')
      ?.items.map((item) => item.path),
    ['/erp/system/permissions', '/erp/system/audit-logs']
  )
  assert(!navPaths.includes('/erp/help-center'))
  assert(!navPaths.some((path) => path.startsWith('/erp/docs/')))
  assert(!navPaths.some((path) => path.startsWith('/erp/qa/')))
})

test('businessModules: 业务页菜单按毛绒业务收口且不依赖前端文档链接', () => {
  const businessSections = getBusinessNavigationSections()
  const navLabels = businessSections.flatMap((section) =>
    section.items.map((item) => item.label)
  )
  const navPaths = businessSections.flatMap((section) =>
    section.items.map((item) => item.path)
  )
  const financeItems =
    businessSections.find((section) => section.key === 'finance')?.items || []

  assert.equal(businessSections.length, 9)
  assert(navLabels.includes('客户档案'))
  assert(navLabels.includes('供应商与加工厂'))
  assert(navLabels.includes('产品档案'))
  assert(navLabels.includes('材料档案'))
  assert(navLabels.includes('销售订单'))
  assert(navLabels.includes('物料清单（BOM）'))
  assert(navLabels.includes('加工环节'))
  assert(navLabels.includes('采购订单'))
  assert(navLabels.includes('收货入库'))
  assert(navLabels.includes('质量检验记录'))
  assert(navLabels.includes('库存台账'))
  assert(navLabels.includes('委外加工单'))
  assert(navLabels.includes('生产订单'))
  assert(navLabels.includes('生产执行与异常'))
  assert(navLabels.includes('月度成本'))
  assert(!navLabels.includes('出货放行'))
  assert(navLabels.includes('发料领用'))
  assert(navLabels.includes('成品出货'))
  assert(navLabels.includes('应付与对账'))
  assert(navLabels.includes('应收与对账'))
  assert(navLabels.includes('收付款单'))
  assert(navLabels.includes('发票管理'))
  assert.deepEqual(
    financeItems.map((item) => [item.key, item.label]),
    [
      ['receivables', '应收与对账'],
      ['payables', '应付与对账'],
      ['finance-payments', '收付款单'],
      ['invoices', '发票管理'],
      ['production-monthly-cost', '月度成本'],
    ]
  )
  assert.equal(
    financeItems.find((item) => item.key === 'finance-payments')?.title,
    '收付款单'
  )
  assert(!navLabels.includes('客户/供应商'))
  assert(!navLabels.includes('订单/款式立项'))
  assert(!navLabels.includes('外销'))
  assert(navPaths.includes('/erp/master/partners/customers'))
  assert(navPaths.includes('/erp/master/partners/suppliers'))
  assert(navPaths.includes('/erp/sales/project-orders/sales-orders'))
  assert(navPaths.includes('/erp/production/orders'))
  assert(navPaths.includes('/erp/master/products'))
  assert(navPaths.includes('/erp/master/materials'))
  assert(navPaths.includes('/erp/purchase/material-bom'))
  assert(navPaths.includes('/erp/engineering/processes'))
  assert(navPaths.includes('/erp/purchase/accessories'))
  assert(navPaths.includes('/erp/warehouse/inbound'))
  assert(navPaths.includes('/erp/production/quality-inspections'))
  assert(navPaths.includes('/erp/warehouse/shipments'))
  assert(navPaths.includes('/erp/finance/receivables'))
  assert(!navPaths.includes('/erp/master/partners'))
  assert(!navPaths.includes('/erp/sales/project-orders'))
})

test('businessModules: 功能预览态阻断客户业务数据页', () => {
  assert.equal(isCustomerBusinessDataPageKey('processing-contracts'), true)
  assert.equal(isCustomerBusinessDataPageKey('shipments'), true)
  assert.equal(isCustomerBusinessDataPageKey('customers'), true)
  assert.equal(isCustomerBusinessDataPageKey('exception-flow'), false)

  assert.equal(isCustomerBusinessDataPageKey('business-dashboard'), true)
  assert.equal(isCustomerBusinessDataPageKey('global-dashboard'), false)
  assert.equal(isCustomerBusinessDataPageKey('print-center'), false)
  assert.equal(isCustomerBusinessDataPageKey('permission-center'), false)
  assert.equal(isCustomerBusinessDataPageKey('system-audit-logs'), false)
})

test('seedData: 未连接客户环境时只显示功能预览和系统设置', () => {
  const productCoreSections = getProductCoreNavigationSections()
  const productCorePaths = productCoreSections.flatMap((section) =>
    section.items.map((item) => item.path)
  )
  const productCoreLabels = productCoreSections.flatMap((section) =>
    section.items.map((item) => item.label)
  )

  assert.deepEqual(
    productCoreSections.map((section) => section.title),
    ['功能预览', '系统设置']
  )
  assert.deepEqual(productCorePaths, [
    '/erp/dashboard',
    '/erp/print-center',
    '/erp/system/permissions',
    '/erp/system/audit-logs',
  ])
  assert(productCoreLabels.includes('系统功能总览'))
  assert(!productCoreLabels.includes('业务汇总'))
  assert(productCoreLabels.includes('模板打印中心'))
  assert(productCoreLabels.includes('权限管理'))
  assert(productCoreLabels.includes('操作审计日志'))
  assert(!productCorePaths.includes('/erp/business-dashboard'))
  assert(!productCorePaths.includes('/erp/task-board'))
  assert(!productCorePaths.includes('/erp/purchase/material-bom'))
  assert(!productCorePaths.includes('/erp/warehouse/shipments'))
})

test('customerMenuConfig: 客户菜单配置可控制桌面菜单显隐、排序和文案', () => {
  const navigationSections = getNavigationSections({
    customerKey: 'demo',
    desktopMenu: {
      sections: [
        {
          title: '销售试用',
          items: ['sales-orders', 'customers', 'suppliers'],
        },
        {
          title: '系统',
          items: ['permission-center', 'system-audit-logs'],
        },
      ],
      hiddenItemKeys: ['suppliers'],
      itemOverrides: {
        'sales-orders': {
          label: '客户订单',
          shortLabel: '订单',
          description: '客户试用菜单里的销售订单入口。',
        },
      },
    },
  })

  assert.deepEqual(
    navigationSections.map((section) => section.title),
    ['销售试用', '系统']
  )
  assert.deepEqual(
    navigationSections[0].items.map((item) => item.key),
    ['sales-orders', 'customers']
  )
  assert.equal(navigationSections[0].items[0].label, '客户订单')
  assert.equal(navigationSections[0].items[0].shortLabel, '订单')
  assert(!navigationSections[0].items.some((item) => item.key === 'suppliers'))
})

test('customerMenuConfig: runtime config keeps task board and hides advanced entries', () => {
  const customerMenuConfig = {
    customerKey: 'demo-customer',
    desktopMenu: {
      hiddenItemKeys: ['invoices', 'production-monthly-cost'],
      sections: [
        { title: '工作中心', items: ['task-board', 'global-dashboard'] },
        { title: '生产管理', items: ['production-orders', 'production-progress'] },
        { title: '仓储与发运', items: ['outbound', 'shipments'] },
        { title: '财务管理', items: ['receivables', 'invoices', 'production-monthly-cost'] },
      ],
    },
  }
  const navigationSections = getNavigationSections(customerMenuConfig)
  const navPaths = navigationSections.flatMap((section) =>
    section.items.map((item) => item.path)
  )
  const productCoreReviewSections = getNavigationSections(null)
  const productCoreReviewPaths = productCoreReviewSections.flatMap((section) =>
    section.items.map((item) => item.path)
  )

  assert(navPaths.includes('/erp/task-board'))
  assert(navPaths.includes('/erp/dashboard'))
  assert(!navPaths.includes('/erp/business-dashboard'))
  assert(productCoreReviewPaths.includes('/erp/business-dashboard'))
  assert(navPaths.includes('/erp/production/progress'))
  assert(navPaths.includes('/erp/warehouse/outbound'))
  assert(navPaths.includes('/erp/warehouse/shipments'))
  for (const path of ['/erp/finance/invoices', '/erp/production/monthly-cost']) {
    assert(!navPaths.includes(path))
    assert(productCoreReviewPaths.includes(path))
  }
  assert(productCoreReviewPaths.includes('/erp/system/audit-logs'))
})
