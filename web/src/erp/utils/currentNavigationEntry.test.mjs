import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_DESKTOP_ENTRY,
  resolveCurrentNavigationEntry,
  resolveDesktopHomeEntry,
  filterWorkCenterSections,
} from './currentNavigationEntry.mjs'

const navigationSections = [
  {
    title: '看板',
    items: [
      {
        key: 'global-dashboard',
        path: '/erp/dashboard',
        label: '业务汇总',
      },
      {
        key: 'print-center',
        path: '/erp/print-center',
        label: '打印中心',
      },
    ],
  },
]

test('currentNavigationEntry: exact and child routes keep registered page key', () => {
  assert.deepEqual(
    resolveCurrentNavigationEntry({
      navigationSections,
      locationPath: '/erp/print-center',
    }),
    {
      entry: navigationSections[0].items[1],
      matched: true,
      matchType: 'exact',
      pageKey: 'print-center',
      menuPath: '/erp/print-center',
    }
  )

  assert.deepEqual(
    resolveCurrentNavigationEntry({
      navigationSections,
      locationPath: '/erp/print-center/material-purchase-contract',
    }),
    {
      entry: navigationSections[0].items[1],
      matched: true,
      matchType: 'prefix',
      pageKey: 'print-center',
      menuPath: '/erp/print-center',
    }
  )
})

test('currentNavigationEntry: unregistered URLs use display fallback without granting a page key', () => {
  const result = resolveCurrentNavigationEntry({
    navigationSections,
    locationPath: '/erp/not-a-registered-menu',
  })

  assert.equal(result.matched, false)
  assert.equal(result.matchType, 'fallback')
  assert.equal(result.pageKey, '')
  assert.equal(result.menuPath, '')
  assert.equal(result.entry.key, 'global-dashboard')
  assert.equal(result.entry.path, DEFAULT_DESKTOP_ENTRY.path)
})

test('currentNavigationEntry: desktop home prefers workbench and falls back to the first visible page', () => {
  const reorderedSections = [
    {
      title: '系统管理',
      items: [
        navigationSections[0].items[1],
        navigationSections[0].items[0],
      ],
    },
  ]
  assert.equal(
    resolveDesktopHomeEntry({ navigationSections: reorderedSections }).path,
    DEFAULT_DESKTOP_ENTRY.path
  )

  const permissionCenter = {
    key: 'permission-center',
    path: '/erp/system/permissions',
    label: '权限管理',
  }
  assert.equal(
    resolveDesktopHomeEntry({
      navigationSections: [{ title: '系统管理', items: [permissionCenter] }],
    }),
    permissionCenter
  )
  assert.equal(resolveDesktopHomeEntry(), DEFAULT_DESKTOP_ENTRY)
})

test('无汇总时优先待办，再选交付进度', () => {
  const home = (...paths) => resolveDesktopHomeEntry({ navigationSections: [{ items: paths.map((path) => ({ path })) }] }).path
  assert.equal(home('/erp/system/roles', '/erp/business-dashboard', '/erp/task-board'), '/erp/task-board?mode=todo')
  assert.equal(home('/erp/system/roles', '/erp/business-dashboard'), '/erp/business-dashboard')
})

test('空汇总、只读进度和撤销任务读取时首页只选择有效内容', () => {
  const items = ['global-dashboard', 'task-board', 'business-dashboard'].map((key, index) => ({
    key,
    path: ['/erp/dashboard', '/erp/task-board', '/erp/business-dashboard'][index],
  }))
  const project = (permissions) => filterWorkCenterSections([{ items }], {
    permissions,
    effective_session: { actions: permissions, pages: items.map(({ key }) => key) },
  }, items.map(({ path }) => path))
  const read = ['erp.workbench.read', 'erp.business_dashboard.read', 'production.wip.read']
  assert.deepEqual(project(['erp.workbench.read']), [])
  assert.deepEqual(project(read)[0].items, [items[2]])
  assert.deepEqual(project([...read, 'workflow.task.read'])[0].items, items.slice(1))
})
