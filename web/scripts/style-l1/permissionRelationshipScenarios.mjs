import path from 'node:path'
import fs from 'node:fs/promises'
import { expect } from 'playwright/test'
import { chooseWorkbenchFilter } from './workbenchFilter.mjs'
import { PermissionCode, PermissionLabel } from '../../src/common/consts/permissions.generated.mjs'
import { DEV_PERMISSION_RELATIONSHIPS_API } from '../../src/dev-workbench/config/devPermissionRelationshipApi.mjs'
import { TASK_HANDLING_ROWS } from '../../src/dev-workbench/config/devTaskHandling.mjs'
import { getMobileRolePermissionKey } from '../../src/erp/utils/mobileRolePermissions.mjs'

const roles = [
  {
    role_key: 'sales',
    name: '业务',
    version: 1,
    disabled: false,
    permissions: ['sales.order.read'],
  },
  {
    role_key: 'finance',
    name: '财务',
    version: 1,
    disabled: false,
    permissions: ['finance.receivable.read'],
  },
]

const permission = {
  permission_key: 'sales.order.read',
  name: '查看销售订单',
  module: 'sales',
  module_name: '销售管理',
  usage: { pages: [{ key: 'sales-orders', name: '销售订单' }] },
}

export function permissionRelationshipFixture({ preview = false } = {}) {
  return {
    source: 'local_development_read_only',
    customer_key: 'style-customer',
    read_at: new Date().toISOString(),
    accounts: [
      {
        id: 2,
        username: 'audit-disabled',
        account_status: 'suspended',
        roles: [roles[0]],
      },
    ],
    roles,
    permissions: [permission],
    warehouse_options: [],
    approval_settings: { items: [], partial: true },
    access_by_role_key: Object.fromEntries(
      roles.map((role) => [
        role.role_key,
        {
          role_key: role.role_key,
          role_version: 1,
          is_final: !preview,
          source: preview
            ? 'builtin_rbac_fallback'
            : 'active_customer_config_revision',
          permissions: [
            {
              permission_key: 'sales.order.read',
              rbac_granted: true,
              effective: true,
            },
          ],
          pages: [
            {
              key: 'sales-orders',
              label: '销售订单',
              path: '/erp/sales/project-orders/sales-orders',
              rbac_granted: true,
              effective: true,
            },
            {
              key: 'inventory',
              label: '库存台账',
              path: '/erp/warehouse/inventory',
              rbac_granted: false,
              effective: false,
            },
          ],
        },
      ])
    ),
  }
}

// 同一岗位的两个功能共同影响四页，最后一页仍受限。模拟快照和实页使用同一建图入口。
export function financeSalesOrderSnapshot() {
  const snapshot = permissionRelationshipFixture()
  const keys = [PermissionCode.SALES_ORDER_READ, PermissionCode.SALES_ORDER_ITEM_READ]
  const pages = [
    ['sales-orders', '销售订单', '/erp/sales/project-orders/sales-orders'],
    ['global-dashboard', '工作概览', '/erp/dashboard'],
    ['shipments', '出货单', '/erp/warehouse/shipments'],
    ['business-dashboard', '进度看板', '/erp/business-dashboard'],
  ].map(([key, name, path]) => ({ key, name, path }))
  const role = { ...roles[1], permissions: keys, data_scopes: [{ resource_type: 'warehouse', mode: 'ALL' }] }
  snapshot.roles = [role]
  snapshot.accounts = ['财务兼采购', '财务'].map((name, index) => ({
    id: index + 1, display_name: name, username: `finance-${index + 1}`, roles: [role], account_status: 'active',
  }))
  snapshot.permissions = keys.map((permission_key) => ({
    permission_key, name: PermissionLabel[permission_key], module: 'sales_order', module_name: '销售订单', usage: { pages },
  }))
  snapshot.access_by_role_key = {
    finance: {
      ...snapshot.access_by_role_key.finance,
      permissions: keys.map((permission_key) => ({ permission_key, effective: true, rbac_granted: true })),
      pages: pages.map(({ key, name, path }) => ({ key, label: name, path, rbac_granted: true, effective: key !== 'business-dashboard' })),
    },
  }
  snapshot.approval_settings = { items: [{
    label: '出货财务放行', enabled: true, configured: true, effective_role_keys: ['finance'], blocked_reasons: [],
  }] }
  return snapshot
}

export async function installPermissionRelationshipMock(page) {
  await page.route(`**${DEV_PERMISSION_RELATIONSHIPS_API}`, (route) =>
    route.fulfill({ json: permissionRelationshipFixture() })
  )
}

function financeResponsibilityFixture() {
  const snapshot = structuredClone(permissionRelationshipFixture())
  const finance = snapshot.roles.find(({ role_key }) => role_key === 'finance')
  const permissions = [
    ['finance.receivable.read', '查看应收', 'finance', '财务管理', true],
    ['finance.receivable.confirm', '确认应收', 'finance', '财务管理', false],
    ['engineering.material.finance_approve', '工程用料财务复核', 'engineering', '工程管理', true],
    [getMobileRolePermissionKey('finance'), '手机财务岗位入口', 'mobile', '手机入口', true],
  ]
  finance.permissions = permissions.map(([key]) => key)
  snapshot.permissions.push(...permissions.map(([permission_key, name, module, module_name]) => ({
    permission_key, name, module, module_name,
  })))
  snapshot.accounts.push({ id: 21, display_name: '模拟财务', username: 'fixture-finance', account_status: 'active', roles: [finance] })
  snapshot.access_by_role_key.finance = {
    ...snapshot.access_by_role_key.finance,
    config_revision: 'fixture-role-navigation',
    permissions: permissions.map(([permission_key, , , , effective]) => ({
      permission_key,
effective,
rbac_granted: true,
      reasons: effective ? [] : [{ label: '模拟配置未开放确认应收' }],
    })),
    pages: [{
      key: 'receivables',
      label: '应收管理',
      path: '/erp/finance/receivables',
      required_any: ['finance.receivable.read', 'finance.receivable.confirm'],
      rbac_granted: true,
      effective: true,
    }],
  }
  return snapshot
}

function permissionContextFixture({ restrictFinance = false, remove = '' } = {}) {
  const snapshot = financeResponsibilityFixture()
  const finance = snapshot.roles.find(({ role_key }) => role_key === 'finance')
  const sales = snapshot.roles.find(({ role_key }) => role_key === 'sales')
  sales.permission_policy = {
    registered: true,
    template_key: 'sales',
    default_permissions: sales.permissions,
    assignable_permissions: sales.permissions,
  }
  finance.permission_policy = {
    registered: true,
    template_key: 'finance',
    default_permissions: ['finance.receivable.read'],
    assignable_permissions: finance.permissions,
  }
  if (restrictFinance) {
    const access = snapshot.access_by_role_key.finance
    access.permissions.find(({ permission_key }) => permission_key === 'finance.receivable.read').effective = false
    access.pages[0].effective = false
  }
  const warehouse = { role_key: 'warehouse', name: '仓库', version: 1, permissions: ['warehouse.inventory.read'] }
  if (remove !== 'role') {
    snapshot.roles.push(warehouse)
    snapshot.access_by_role_key.warehouse = {
      ...snapshot.access_by_role_key.finance,
      role_key: 'warehouse',
      permissions: [{ permission_key: 'warehouse.inventory.read', effective: true, rbac_granted: true }],
      pages: [{ key: 'inventory', label: '库存台账', path: '/erp/warehouse/inventory', effective: true, rbac_granted: true }],
    }
  }
  snapshot.permissions.push({
    permission_key: 'warehouse.inventory.read', name: '查看库存', module: 'warehouse', module_name: '仓储',
  })
  if (remove !== 'account') {
    snapshot.accounts.push({ id: 22, display_name: '模拟仓库', username: 'fixture-warehouse', account_status: 'active', roles: [warehouse] })
  }
  return snapshot
}

async function choosePermissionTarget(page, type, label) {
  const input = page.getByRole('combobox', { name: `选择要查看的${type}`, exact: true })
  await page.locator('.ant-select').filter({ has: input }).locator('.ant-select-selector').click()
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content')
    .filter({ hasText: label }).click()
}

function holdPermissionReply(state, reply) {
  let release
  state.pending = new Promise((resolve) => { release = resolve })
  return () => {
    state.reply = reply
    state.pending = null
    release(reply)
  }
}

function createPermissionContextScenarios() {
  const states = new WeakMap()
  const beforeNavigate = async (page) => {
    const state = { reply: { json: permissionContextFixture() } }
    states.set(page, state)
    await page.route(`**${DEV_PERMISSION_RELATIONSHIPS_API}`, async (route) =>
      route.fulfill(await (state.pending || state.reply)))
  }
  return [
    {
      name: 'permission-peer-view-context-desktop',
      path: '/__dev/permission-relationships?target=finance&tab=details',
      viewport: { width: 1280, height: 900 },
      beforeNavigate,
      verify: async (page) => {
        const tab = (name) => page.getByRole('tab', { name, exact: true })
        const search = page.getByRole('textbox', { name: '搜索岗位职责', exact: true })
        const hasQuery = (url) => url.searchParams.get('dutyQuery') === '汇总的用料'
        await search.fill('汇总的用料')
        await page.getByRole('group', { name: '岗位职责工具', exact: true }).getByRole('button', { name: '搜索', exact: true }).click()
        await expect(page.getByRole('status').filter({ hasText: '财务 · 1 / 8 项职责' })).toBeVisible()
        await expect(page.getByRole('table', { name: '岗位与办理事项' }).getByRole('rowheader')).toHaveText(['另一位财务复核'])
        await expect(page).toHaveURL(hasQuery)
        const financeCell = page.getByRole('button', { name: '查看 财务 另一位财务复核', exact: true })
        await financeCell.press('Enter')
        await expect(page).toHaveURL((url) => hasQuery(url) && url.searchParams.get('panel') === 'duty')
        await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
        await expect(financeCell).toBeFocused()
        await expect(page).toHaveURL(hasQuery)
        await tab('有效权限').click()
        await expect(page).toHaveURL((url) => hasQuery(url) && url.searchParams.get('tab') === 'menu')
        await tab('权限核对').click()
        await page.getByRole('button', { name: '核对岗位配置', exact: true }).click()
        await page.getByRole('dialog').getByRole('region', { name: '职责配置检查' }).getByRole('button', { name: '业务', exact: true }).click()
        await expect(page).toHaveURL((url) => url.searchParams.get('target') === 'sales' &&
          url.searchParams.get('dutyRole') === 'finance' && url.searchParams.get('dutyQuery') === '汇总的用料')
        await tab('可见菜单').click()
        await choosePermissionTarget(page, '岗位', '仓库')
        const desktop = page.getByRole('region', { name: '实际侧栏 / 可用菜单', exact: true })
        await expect(desktop).toContainText('仓库')
        await tab('岗位职责').click()
        await expect(search).toHaveValue('汇总的用料')
        await expect(financeCell).toHaveAttribute('aria-pressed', 'true')
        await expect(page).toHaveURL((url) => url.searchParams.get('target') === 'warehouse' &&
          url.searchParams.get('dutyRole') === 'finance')
        await tab('有效权限').click()
        await expect(desktop).toContainText('仓库')
        await tab('权限核对').click()
        await page.getByRole('button', { name: '核对岗位配置', exact: true }).click()
        await page.getByRole('dialog').getByRole('button', { name: '查看岗位功能', exact: true }).click()
        await expect(tab('授权明细')).toHaveAttribute('aria-selected', 'true')
        await tab('岗位职责').click()
        await expect(financeCell).toHaveAttribute('aria-pressed', 'true')
        await choosePermissionTarget(page, '岗位', '业务')
        await expect(search).toHaveValue('')
        await expect(page).toHaveURL((url) => url.searchParams.get('dutyRole') === 'sales')
        await tab('有效权限').click()
        await expect(tab('授权明细')).toHaveAttribute('aria-selected', 'true')
        await expect(page).toHaveURL((url) => url.searchParams.get('target') === 'warehouse')
        await expect(page.getByRole('region', { name: '功能与可用结果' })).toContainText('查看库存')
      },
    },
    {
      name: 'permission-role-settings-refresh-desktop',
      path: '/__dev/permission-relationships?target=finance&tab=menu',
      viewport: { width: 1280, height: 900 },
      expectedConsoleErrorPatterns: [/503.*Service Unavailable|Failed to load resource.*503/u],
      beforeNavigate,
      verify: async (page) => {
        const state = states.get(page)
        await page.getByRole('tab', { name: '权限核对' }).click()
        const modes = page.locator('[data-workbench-area="operations"] [aria-label="权限核对视图"]')
        const review = page.getByRole('region', { name: '职责与权限差异' })
        await expect(review.locator('table').first()).toBeVisible()
        await expect(review.locator('.erp-diagram-view-controls')).toHaveCount(0)
        await modes.getByText('规则图解', { exact: true }).click()
        await expect(review.locator('table')).toHaveCount(0)
        await expect(page.getByRole('region', { name: '职责与权限差异' }).getByRole('img', { name: /1\. 角色权限集/u })).toBeVisible()
        const scope = page.getByRole('region', { name: '职责与权限差异' })
        await expect(scope.locator('.erp-diagram-view-controls')).toHaveCount(1)
        await expect(scope.locator('.erp-diagram-canvas path[data-graph-edge][role="button"]')).toHaveCount(3)
        await expect(scope.locator('[aria-haspopup="dialog"][data-formula-topic]')).toHaveCount(0)
        const capability = scope.getByRole('button', { name: '权限公式', exact: true })
        await expect(scope).not.toContainText('EffectiveCap')
        await capability.click()
        const formula = page.locator('.erp-formula-ref__card:visible')
        await expect(formula).toContainText('EffectiveCap')
        await expect(formula).toContainText('适用条件必须同时满足')
        await expect(formula).toContainText('仓库数据范围')
        await expect(formula).not.toContainText(/库存可用量|动作契约/u)
        await expect(formula).toContainText('任务责任池/指派人')
        await page.keyboard.press('Escape')
        await expect(capability).toHaveAttribute('aria-expanded', 'false')
        await modes.getByText('明细表', { exact: true }).click()
        await expect(review.locator('table').first()).toBeVisible()
        await expect(review.locator('.erp-diagram-view-controls')).toHaveCount(0)
        await expect(capability).toBeVisible()
        const open = page.getByRole('button', { name: '核对岗位配置', exact: true })
        const refresh = page.getByRole('button', { name: '刷新结果', exact: true })
        const drawer = page.getByRole('dialog', { name: '财务 · 岗位配置核对', exact: true })
        const permission = drawer.locator('.erp-dev-role-responsibilities__core > div').filter({ hasText: '查看应收' })
        await open.click()
        await expect(drawer.getByText('没有预设功能差异')).toBeVisible()
        await expect(permission).toHaveCount(0)
        await drawer.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(drawer).toBeHidden()

        let release = holdPermissionReply(state, { json: permissionContextFixture({ restrictFinance: true }) })
        try {
          await refresh.click()
          await open.click()
          await expect(drawer.getByText('正在读取权限结果', { exact: true })).toBeVisible()
          await expect(permission).toHaveCount(0)
        } finally {
          release()
        }
        await expect(permission).toContainText('受限')
        await expect(permission).not.toContainText('可用')
        await drawer.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(drawer).toBeHidden()

        release = holdPermissionReply(state, { status: 503, json: { message: 'fixture unavailable' } })
        try {
          await refresh.click()
          await open.click()
          await expect(drawer.getByText('正在读取权限结果', { exact: true })).toBeVisible()
          await expect(permission).toHaveCount(0)
        } finally {
          release()
        }
        await expect(drawer.getByText('权限结果读取失败', { exact: true })).toBeVisible()
        await expect(permission).toHaveCount(0)
        release = holdPermissionReply(state, { json: permissionContextFixture() })
        try {
          await drawer.getByRole('button', { name: '重试', exact: true }).click()
          await expect(drawer.getByText('正在读取权限结果', { exact: true })).toBeVisible()
          await expect(permission).toHaveCount(0)
        } finally {
          release()
        }
        await expect(drawer.getByText('没有预设功能差异')).toBeVisible()
        await expect(permission).toHaveCount(0)
      },
    },
    {
      name: 'permission-snapshot-removed-target-desktop',
      path: '/__dev/permission-relationships?target=warehouse&tab=menu',
      viewport: { width: 1280, height: 900 },
      beforeNavigate,
      verify: async (page) => {
        const state = states.get(page)
        const { origin } = new URL(page.url())
        const desktop = page.getByRole('region', { name: '实际侧栏 / 可用菜单', exact: true })
        const refresh = page.getByRole('button', { name: '刷新结果', exact: true })
        for (const { mode, id, kind, type, display, alternate, alternateID } of [
          { mode: null, id: 'warehouse', kind: 'role', type: '岗位', display: '仓库', alternate: '财务', alternateID: 'finance' },
          { mode: 'account', id: '22', kind: 'account', type: '员工', display: '模拟仓库', alternate: '模拟财务', alternateID: '21' },
        ]) {
          state.reply = { json: permissionContextFixture() }
          const query = new URLSearchParams({ tab: 'menu', target: id })
          if (mode) query.set('mode', mode)
          await page.goto(new URL(`/__dev/permission-relationships?${query}`, origin).href)
          await expect(desktop).toContainText(display)
          const activeTarget = (url, target) => url.searchParams.get('target') === target && url.searchParams.get('mode') === mode
          const release = holdPermissionReply(state, { json: permissionContextFixture({ remove: kind }) })
          try {
            await refresh.click()
            await expect(page.getByText('正在读取权限结果', { exact: true })).toBeVisible()
            await expect(desktop).toHaveCount(0)
            await expect(page).toHaveURL((url) => activeTarget(url, id))
          } finally {
            release()
          }
          await expect(page.getByText(`登记开发库未读到所选${type}`, { exact: true })).toBeVisible()
          await expect(page).toHaveURL((url) => activeTarget(url, id))
          await expect(desktop).toHaveCount(0)
          const access = page.getByRole('tab', { name: '授权明细', exact: true })
          await access.click()
          await expect(page.getByRole('region', { name: '功能与可用结果' })).toHaveCount(0)
          await page.getByRole('tab', { name: '可见菜单', exact: true }).click()
          if (mode) {
            state.reply = { json: permissionContextFixture() }
            await refresh.click()
            await expect(desktop).toContainText(display)
            await expect(page).toHaveURL((url) => activeTarget(url, id))
          }
          await choosePermissionTarget(page, type, alternate)
          await expect(desktop).toContainText(alternate)
          await expect(page).toHaveURL((url) => activeTarget(url, alternateID))
          const select = page.locator('.ant-select').filter({
            has: page.getByRole('combobox', { name: `选择要查看的${type}`, exact: true }),
          })
          await select.hover()
          await select.locator('.ant-select-clear').click()
          await expect(page.getByText('请选择要查看的岗位或员工', { exact: true })).toBeVisible()
          await expect(page).toHaveURL((url) => activeTarget(url, ''))
          await expect(desktop).toHaveCount(0)
        }
      },
    },
  ]
}

function createFinanceResponsibilityScenario({ assert, assertNoHorizontalOverflow }) {
  const fixtures = new WeakMap()
  return {
    name: 'finance-duty-menu-separation-desktop',
    path: '/__dev/permission-relationships?target=finance&tab=details',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    themeMode: 'light',
    expectedConsoleErrorPatterns: [/503.*Service Unavailable|Failed to load resource.*503/u],
    beforeNavigate: async (page) => {
      const state = { failed: false, methods: [] }
      fixtures.set(page, state)
      await page.route(`**${DEV_PERMISSION_RELATIONSHIPS_API}`, async (route) => {
        state.methods.push(route.request().method())
        if (state.pending) await state.pending
        return route.fulfill(state.failed
          ? { status: 503, json: { message: 'fixture unavailable' } }
          : { json: financeResponsibilityFixture() })
      })
    },
    verify: async (page) => {
      const state = fixtures.get(page)
      const { origin } = new URL(page.url())
      const goto = (route) => page.goto(new URL(route, origin).href)
      const tab = (name) => page.getByRole('tab', { name, exact: true })
      const capture = async (name) => {
        const folder = process.env.STYLE_L1_OUTPUT_DIR
        if (!folder) return
        await page.evaluate(() => document.fonts.ready)
        await page.screenshot({ path: path.join(folder, name), scale: 'device', animations: 'disabled' })
      }
      const scope = page.getByRole('button', { name: /^办理事项范围：/u })
      const search = page.getByRole('textbox', { name: '搜索岗位职责', exact: true })
      const matrix = page.getByRole('table', { name: '岗位与办理事项', exact: true })
      const keys = () => matrix.locator('tbody tr').evaluateAll((rows) => rows.map(({ dataset }) => dataset.dutyRow))
      const rows = TASK_HANDLING_ROWS.filter(({ roleKeys }) => roleKeys.includes('finance'))
      await expect(tab('岗位职责')).toHaveAttribute('aria-selected', 'true')
      await expect(matrix.getByRole('columnheader')).toHaveText(['办理事项', '业务范围', '财务'])
      await expect.poll(keys).toEqual(rows.map(({ key }) => key))
      assert.equal(new Set(await keys()).size, rows.length)
      await expect(page.getByRole('region', { name: '功能与可用结果' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: '岗位职责', exact: true })).toHaveCount(0)
      const scopeBox = await scope.boundingBox()
      const searchBox = await search.boundingBox()
      assert(scopeBox && searchBox && Math.abs(scopeBox.y + scopeBox.height / 2 - searchBox.y - searchBox.height / 2) <= 8,
        '1920 下筛选和搜索在同一行')
      await capture('finance-a-role-responsibility-matrix.png')
      const [exported] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: '导出矩阵', exact: true }).click(),
      ])
      const csv = await fs.readFile(await exported.path(), 'utf8')
      assert(csv.includes('办理事项') && rows.every(({ label }) => csv.includes(label)), '矩阵导出含同一组 8 个财务事项')

      await search.fill('汇总的用料')
      await search.press('Enter')
      const cell = matrix.getByRole('button', { name: '查看 财务 另一位财务复核', exact: true })
      await expect.poll(keys).toEqual(['source/sales_order/finance_review'])
      await cell.press('Enter')
      const drawer = page.getByRole('dialog', { name: '财务 · 另一位财务复核', exact: true })
      await expect(drawer.getByText('办理条件与输入', { exact: true })).toBeVisible()
      await drawer.getByRole('tab', { name: '权限依据', exact: true }).click()
      await expect(drawer.getByText('engineering.material.finance_approve', { exact: true })).toBeVisible()
      await expect(drawer.getByText('已生效', { exact: true })).toBeVisible()
      await expect(page.getByRole('dialog')).toHaveCount(1)
      assert((await drawer.boundingBox()).width <= 650, '单事项办理依据使用窄抽屉')
      await capture('finance-c-responsibility-permission-evidence.png')
      await drawer.press('Escape')
      await expect(drawer).toBeHidden()
      await expect(cell).toBeFocused()
      await expect(cell).toHaveAttribute('aria-pressed', 'true')
      await expect(search).toHaveValue('汇总的用料')
      await cell.press('Enter')
      await expect(drawer.getByRole('link', { name: '查看任务办理', exact: true })).toHaveCount(0)
      await expect(drawer.getByText('办理条件与输入', { exact: true })).toBeVisible()
      await expect(drawer.getByText('结果与交接', { exact: true })).toBeVisible()
      await drawer.getByRole('button', { name: '关闭', exact: true }).click()
      await expect(cell).toBeFocused()

      await page.getByText('职责图', { exact: true }).click()
      const graphDuty = page.getByRole('button', { name: '查看 财务 另一位财务复核 的办理要求', exact: true })
      await expect(graphDuty).toBeVisible()
      const expandDutyGraph = page.getByRole('button', { name: '全屏查看岗位与办理事项关系', exact: true })
      await expandDutyGraph.click()
      const fullscreenDutyGraph = page.getByRole('dialog', { name: '岗位与办理事项关系全屏查看', exact: true })
      await expect(fullscreenDutyGraph).toBeVisible()
      await graphDuty.click()
      await expect(fullscreenDutyGraph).toHaveCount(0)
      await drawer.getByRole('button', { name: '关闭', exact: true }).click()
      await expect(graphDuty).toBeFocused()
      await expandDutyGraph.click()
      await expect(fullscreenDutyGraph).toBeVisible()
      await graphDuty.press('Enter')
      await expect(fullscreenDutyGraph).toHaveCount(0)
      await drawer.getByRole('button', { name: '关闭', exact: true }).click()
      await expect(graphDuty).toBeFocused()
      await graphDuty.press('Enter')
      await expect(drawer.getByRole('link', { name: '查看业务流程', exact: true })).toHaveCount(0)
      await expect(drawer.locator('[data-relation-action]')).toBeVisible()
      await expect(drawer.locator('[data-relation-action] a')).toHaveCount(0)
      await drawer.getByRole('button', { name: '关闭', exact: true }).click()
      await expect(graphDuty).toBeFocused()
      await expect(search).toHaveValue('汇总的用料')

      await tab('有效权限').click()
      const menu = page.getByRole('region', { name: '实际侧栏 / 可用菜单', exact: true })
      const phone = page.getByRole('button', { name: /^可见菜单设备：/u })
      await expect(menu).toBeVisible()
      await expect(phone).toHaveAccessibleName('可见菜单设备：电脑')
      await expect(phone).toBeVisible()
      await expect(tab('授权明细')).toBeVisible()
      await expect(tab('权限关系图')).toBeVisible()
      const headerControls = await Promise.all([
        page.getByRole('combobox', { name: '选择要查看的岗位', exact: true }).boundingBox(),
        page.getByRole('button', { name: '查看依据', exact: true }).boundingBox(),
      ])
      const controlCenters = headerControls.map((box) => box.y + box.height / 2)
      assert(Math.max(...controlCenters) - Math.min(...controlCenters) <= 8, '1920 菜单对象与依据同排')
      const refreshBox = await page.locator('.erp-dev-page-header__tools').getByRole('button', { name: '刷新结果', exact: true }).boundingBox()
      assert(refreshBox.y + refreshBox.height < headerControls[0].y, '权限刷新位于页头，和对象选择分行')
      await capture('finance-b-desktop-menu-results.png')
      await menu.getByRole('button', { name: /应收管理.*1 项可用/u }).click()
      await expect(tab('授权明细')).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('row').filter({ hasText: '确认应收' }).first()).toBeVisible()
      await page.getByRole('button', { name: '清空筛选', exact: true }).click()
      await tab('权限核对').click()
      const review = page.getByRole('region', { name: '职责与权限差异' })
      await review.getByRole('button', { name: /已选受限/u }).click()
      await expect(review).toContainText('模拟配置未开放确认应收')
      await expect(review.getByRole('button', { name: /已选受限/u })).toHaveAttribute('aria-pressed', 'true')
      const inspect = review.getByRole('row').filter({ has: page.getByText('确认应收', { exact: true }) }).filter({ hasText: '财务' })
      await inspect.click()
      await expect(page.getByRole('dialog')).toContainText('确认应收')
      await page.keyboard.press('Escape')
      await expect(inspect).toBeFocused()
      await tab('可见菜单').click()
      await chooseWorkbenchFilter(page, '可见菜单设备', '手机')
      await expect(phone).toHaveAccessibleName('可见菜单设备：手机')
      const mobile = page.getByRole('table', { name: '手机入口授权', exact: true })
      await expect(mobile).toContainText('mobile.finance.access')
      await expect(mobile).toContainText('已生效')
      await expect(mobile).toContainText('应收登记')
      await expect(mobile).toContainText('确认应收 · 受限')
      await tab('授权明细').click()
      const access = page.getByRole('region', { name: '功能与可用结果', exact: true })
      await expect(access.getByRole('columnheader')).toHaveText(['功能', '结果', '授权类别', '关联'])
      await page.getByRole('button', { name: '受限', exact: true }).click()
      await expect(access).toContainText('模拟配置未开放确认应收')
      await chooseWorkbenchFilter(page, '视角', '按员工')
      const accountSelector = page.locator('.ant-select').filter({ has: page.getByRole('combobox', { name: '选择要查看的员工' }) })
      await accountSelector.locator('.ant-select-selector').click()
      await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content')
        .filter({ hasText: '模拟财务' }).click()
      await tab('授权明细').click()
      await tab('岗位职责').click()
      await expect(page.getByRole('combobox', { name: '选择要查看的员工' })).toHaveCount(0)
      await expect(page).toHaveURL((url) => url.searchParams.get('dutyRole') === 'finance' &&
        url.searchParams.get('matrixRole') === 'finance' && url.searchParams.get('dutyView') === 'graph')
      await expect(graphDuty).toHaveAttribute('aria-pressed', 'true')
      await tab('有效权限').click()
      await expect(tab('授权明细')).toHaveAttribute('aria-selected', 'true')
      await expect(page).toHaveURL((url) => url.searchParams.get('mode') === 'account' && url.searchParams.get('target') === '21')
      await expect(accountSelector).toContainText('模拟财务')

      await page.setViewportSize({ width: 1920, height: 873 })
      await goto('/__dev/permission-relationships?target=finance&tab=details&dutyRole=all')
      const viewport = page.getByRole('region', { name: '可滚动的岗位办理责任矩阵' })
      await expect(viewport).toBeVisible()
      const visibleDuty = matrix.getByRole('button', { name: '查看 财务 应收登记', exact: true })
      const financeHeader = matrix.getByRole('columnheader', { name: '财务', exact: true })
      await expect(visibleDuty).toHaveText('办理')
      await expect(matrix.locator('tbody td:nth-child(n+3):not(:has(button)):not(:empty)')).toHaveCount(0)
      await expect(financeHeader).toHaveCSS('text-align', 'center')
      const layout = await viewport.evaluate((node) => {
        const headers = node.querySelectorAll('thead th')
        return {
          gap: window.innerHeight - node.getBoundingClientRect().bottom,
          fits: node.scrollWidth === node.clientWidth && node.scrollHeight > node.clientHeight,
          widths: Array.from(headers, (cell) => cell.clientWidth),
          surface: getComputedStyle(node).backgroundColor,
          first: getComputedStyle(node.querySelector('tbody th')).backgroundColor,
        }
      })
      assert(layout.gap >= 0 && layout.gap <= 24 && layout.fits, '宽屏矩阵占满剩余高度，岗位无需横滚')
      assert(layout.widths[0] > layout.widths[1] && layout.widths[1] > layout.widths[2], '事项、范围、岗位按内容分配列宽')
      assert.equal(layout.surface, layout.first)
      await capture('duty-all.png')
      const background = (locator) => locator.evaluate((node) => getComputedStyle(node).backgroundColor)
      const headerColor = await background(financeHeader)
      const rowTitle = matrix.getByRole('rowheader', { name: '应收登记', exact: true })
      await visibleDuty.hover()
      await expect.poll(() => background(financeHeader)).not.toBe(headerColor)
      await expect.poll(() => background(rowTitle)).not.toBe(layout.first)
      await capture('duty-all-hover.png')
      await page.getByRole('heading', { name: '岗位办理责任矩阵' }).hover()
      await expect.poll(() => background(financeHeader)).toBe(headerColor)
      await visibleDuty.focus()
      await expect.poll(() => background(financeHeader)).not.toBe(headerColor)
      await page.setViewportSize({ width: 1280, height: 800 })
      await expect.poll(() => viewport.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true)
      await expect(matrix.locator('tbody th').first()).toHaveCSS('position', 'sticky')
      await expect(financeHeader).toHaveCSS('position', 'sticky')
      await assertNoHorizontalOverflow(page, '1280 全部岗位职责')
      await viewport.evaluate((node) => { node.scrollLeft = 160; node.scrollTop = 100 })
      await capture('duty-all-narrow.png')
      const scrolled = await viewport.evaluate((node) => ({ left: node.scrollLeft, top: node.scrollTop }))
      await visibleDuty.press('Enter')
      const openDetail = page.getByRole('dialog', { name: '财务 · 应收登记' })
      await expect(openDetail).toBeVisible()
      await expect.poll(() => viewport.evaluate((node) => node.clientWidth)).toBeLessThan(900)
      await openDetail.getByRole('button', { name: '关闭', exact: true }).click()
      await expect(visibleDuty).toBeFocused()
      assert.deepEqual(await viewport.evaluate((node) => ({ left: node.scrollLeft, top: node.scrollTop })), scrolled)
      await viewport.evaluate((node) => { node.scrollLeft = node.scrollWidth; node.scrollTop = 0 })
      await viewport.press('Tab')
      const firstDuty = matrix.getByRole('button').first()
      await expect(firstDuty).toBeFocused()
      const firstColumn = await matrix.getByRole('rowheader').first().boundingBox()
      assert((await firstDuty.boundingBox()).x >= firstColumn.x + firstColumn.width, '键盘进入时办理标记不被固定首列遮挡')
      await goto('/__dev/permission-relationships?target=unregistered&tab=details')
      await expect(page.getByRole('region', { name: '岗位办理责任矩阵' }).getByText('未读到所选岗位', { exact: true })).toBeVisible()
      await expect(page).toHaveURL((url) => url.searchParams.get('target') === 'unregistered')
      state.failed = true
      await goto('/__dev/permission-relationships?target=finance&tab=details')
      await expect.poll(keys).toEqual(rows.map(({ key }) => key))
      await cell.press('Enter')
      await drawer.getByRole('tab', { name: '权限依据', exact: true }).click()
      await expect(drawer.getByText('暂不能读取岗位的实际授权', { exact: true })).toBeVisible()
      state.failed = false
      await drawer.getByRole('button', { name: '刷新结果', exact: true }).click()
      await expect(drawer.getByText('已生效', { exact: true })).toBeVisible()
      await drawer.getByRole('button', { name: '关闭', exact: true }).click()
      await tab('有效权限').click()
      await expect(menu).toBeVisible()
      let release
      state.pending = new Promise((resolve) => { release = resolve })
      try {
        await page.getByRole('button', { name: '刷新结果', exact: true }).click()
        await tab('岗位职责').click()
        await cell.press('Enter')
        await drawer.getByRole('tab', { name: '权限依据', exact: true }).click()
        await expect(drawer.getByText('正在读取实际授权', { exact: true })).toBeVisible()
        await expect(drawer.getByText('已生效', { exact: true })).toHaveCount(0)
      } finally {
        state.pending = null
        release()
      }
      await expect(drawer.getByText('已生效', { exact: true })).toBeVisible()
      assert(state.methods.length && state.methods.every((method) => method === 'GET'))
    },
  }
}

async function selectGraphModule(page, label) {
  const control = page
    .locator('.ant-select')
    .filter({
      has: page.getByRole('combobox', {
        name: '选择关系图功能范围',
        exact: true,
      }),
    })
  await control.locator('.ant-select-selector').click()
  await page
    .locator('.ant-select-dropdown:visible')
    .getByText(label, { exact: true })
    .click()
}

async function verifyPermissionModuleShortcuts(page) {
  const module = page.locator('[data-workbench-area="operations"]').getByRole('combobox', { name: '选择关系图功能范围' })
  await expect(page.locator('[data-workbench-area="content"] #permission-effective-panel-graph [role="combobox"]')).toHaveCount(0)
  const popup = page.locator('.ant-select-dropdown:visible')
  const navigation = popup.getByRole('navigation', { name: '跳转到功能分组' })
  const overview = popup.getByRole('option', { name: '权限总览', exact: true })
  const system = popup.getByText('系统与开发 · 5', { exact: true })
  const workspace = popup.getByText('基础资料与通用工具 · 6', { exact: true })
  await module.press('ArrowDown')
  await expect(module).not.toBeEditable()
  await expect(navigation.getByRole('button')).toHaveText(['业务办理', '基础资料与通用工具', '系统与开发'])
  await expect(navigation).toBeInViewport({ ratio: 1 })
  await navigation.getByRole('button', { name: '业务办理', exact: true }).click()
  await expect(popup.getByText('业务办理 · 10', { exact: true })).toBeInViewport({ ratio: 1 })
  await expect(system).not.toBeInViewport()
  const overviewTop = (await overview.boundingBox()).y
  await navigation.getByRole('button', { name: '系统与开发', exact: true }).click()
  await expect(system).toBeInViewport({ ratio: 1 })
  await expect(overview).toHaveAttribute('aria-selected', 'true')
  await expect.poll(async () => Math.abs((await overview.boundingBox()).y - overviewTop)).toBeLessThanOrEqual(1)
  await expect(module).toBeFocused()
  await module.press('Alt+ArrowUp')
  await expect(workspace).toBeInViewport({ ratio: 1 })
  await expect(navigation).toBeVisible()
  await expect(overview).toHaveAttribute('aria-selected', 'true')
  await module.press('Escape')
  await expect(popup).toBeHidden()
}

export function createPermissionRelationshipScenarios({
  assert,
  assertNoHorizontalOverflow,
}) {
  let readCount = 0
  let emptyModuleReadCount = 0
  return [
    createFinanceResponsibilityScenario({ assert, assertNoHorizontalOverflow }),
    ...createPermissionContextScenarios(),
    {
      name: 'permission-relationship-empty-module-desktop',
      path: '/__dev/permission-relationships?target=sales&module=debug&tab=graph',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        emptyModuleReadCount = 0
        await page.route(`**${DEV_PERMISSION_RELATIONSHIPS_API}`, (route) => {
          emptyModuleReadCount += 1
          const fixture = structuredClone(
            permissionRelationshipFixture({
              preview: emptyModuleReadCount === 3,
            })
          )
          fixture.accounts[0].account_status = 'active'
          fixture.approval_settings = { items: [] }
          fixture.permissions[0].module = 'sales_order'
          fixture.permissions.push(
            {
              permission_key: 'debug.business_chain.read',
              name: '查看业务链路调试能力',
              module: 'debug',
              module_name: '调试工具',
            },
            {
              permission_key: 'warehouse.inventory.read',
              name: '查看库存',
              module: 'warehouse',
              module_name: '仓储',
            },
            ...[
              ['engineering', '工程用料审批'], ['purchase', '采购'], ['outsourcing', '委外'],
              ['pmc', '生产计划'], ['production', '生产执行'], ['quality', '品质'],
              ['shipment', '出货'], ['finance', '财务'], ['masterdata', '基础资料'],
              ['bom', '物料清单（BOM）'], ['workflow', '任务协同'], ['erp', '工作概览与通用工具'],
              ['mobile', '手机待办'], ['help', '帮助与企业补充'], ['system', '系统管理'],
              ['customer_config', '客户配置'], ['process_runtime', '异常流程恢复'], ['field', '敏感字段'],
            ].map(([module, name]) => ({ permission_key: `${module}.catalog.read`, name: `查看${name}`, module, module_name: name }))
          )
          fixture.roles[0].permissions.push('warehouse.inventory.read')
          fixture.access_by_role_key.sales.permissions.push({
            permission_key: 'warehouse.inventory.read',
            rbac_granted: true,
            effective: false,
            reasons: [{ label: '当前客户未启用' }],
          })
          return route.fulfill({ json: fixture })
        })
      },
      verify: async (page) => {
        const graph = page.getByRole('region', {
          name: '权限生效关系图',
          exact: true,
        })
        await graph
          .getByText('业务未授予“调试工具”模块权限', { exact: true })
          .waitFor()
        await expect(page.getByLabel('权限关系图例')).toHaveCount(0)
        assert.equal(await graph.locator('.erp-markdown-mermaid__canvas > svg').count(), 0)
        await graph.getByRole('button', { name: '查看权限总览', exact: true }).click()
        await verifyPermissionModuleShortcuts(page)
        const tabs = page.getByRole('tablist', { name: '有效权限内容', exact: true })
        await expect(tabs).toHaveClass(/erp-navigation-tabs--boxed/u)
        const originalTabs = await tabs.elementHandle()
        const tabBox = await tabs.boundingBox()
        await selectGraphModule(page, '销售管理')
        const legend = graph.getByRole('complementary', { name: '画布图例' })
        await expect(legend.getByLabel('权限关系图例')).toBeVisible()
        await expect(legend.locator('[data-node-type-icon="task"]')).toHaveCount(0)
        await expect(legend.locator('[data-node-type-icon="permission"]')).toBeVisible()
        await expect(graph).toContainText('查看销售订单')
        await selectGraphModule(page, '仓储')
        await graph.getByText(/功能：查看库存/u).waitFor()
        assert.match(await graph.innerText(), /当前受限/u)
        assert.equal(emptyModuleReadCount, 1, '范围切换复用同一权限快照')
        await page.getByRole('tab', { name: '授权明细', exact: true }).click()
        const results = page.getByRole('region', {
          name: '功能与可用结果',
          exact: true,
        })
        await results.getByText('当前客户未启用', { exact: true }).waitFor()
        assert.equal(
          await tabs.evaluate(
            (node, original) => node === original,
            originalTabs
          ),
          true,
          '视图切换保留同一页签条'
        )
        assert.ok(
          Math.abs((await tabs.boundingBox()).y - tabBox.y) <= 1,
          '页签条不随内容改变位置'
        )
        const search = page.getByRole('textbox', {
          name: '搜索功能',
          exact: true,
        })
        await search.fill('调试能力')
        await search.press('Enter')
        await results.getByText('未授予', { exact: true }).waitFor()
        await chooseWorkbenchFilter(page, '授权状态', '受限')
        await expect(results).toContainText('没有匹配的功能')
        await expect(results.getByText('未授予', { exact: true })).toHaveCount(0)
        await chooseWorkbenchFilter(page, '授权状态', '全部状态')
        await expect(results.getByText('未授予', { exact: true })).toBeVisible()
        await page.getByRole('tab', { name: '可见菜单', exact: true }).click()
        await page
          .getByRole('region', { name: '实际侧栏 / 可用菜单' })
          .waitFor()
        await page.getByRole('tab', { name: '授权明细', exact: true }).click()
        assert.equal(await search.inputValue(), '调试能力')
        await page.getByRole('tab', { name: '权限关系图', exact: true }).click()
        await selectGraphModule(page, '仓储')
        const control = page
          .locator('.ant-select')
          .filter({
            has: page.getByRole('combobox', {
              name: '选择关系图功能范围',
              exact: true,
            }),
          })
        await control.hover()
        await control.locator('.ant-select-clear').click()
        await graph.getByText('请选择功能范围', { exact: true }).waitFor()
        assert.equal(new URL(page.url()).searchParams.get('module'), '')
        await page.reload()
        await graph.getByText('请选择功能范围', { exact: true }).waitFor()
        await selectGraphModule(page, '仓储')
        await graph.getByText(/功能：查看库存/u).waitFor()
        await page
          .getByRole('button', { name: '刷新结果', exact: true })
          .click()
        await page.getByText(/最终页面结果尚未完整读取/u).waitFor()
        assert.equal(
          await page.locator('.erp-permission-relationship__graph svg').count(),
          0,
          '未核实结果不展示最终授权图'
        )
        await page
          .getByRole('button', { name: '刷新结果', exact: true })
          .click()
        await graph.getByText(/功能：查看库存/u).waitFor()
        for (const width of [1024, 1280, 1920]) {
          await page.setViewportSize({ width, height: 1080 })
          await assertNoHorizontalOverflow(page, `关系图 ${width}px`)
        }
        await originalTabs.dispose()
      },
    },
    {
      name: 'permission-relationship-target-clear',
      path: '/__dev/permission-relationships?target=sales&tab=graph',
      viewport: { width: 1440, height: 900 },
      beforeNavigate: installPermissionRelationshipMock,
      verify: async (page) => {
        const control = page
          .locator('.ant-select')
          .filter({
            has: page.getByRole('combobox', {
              name: '选择要查看的岗位',
              exact: true,
            }),
          })
        await control.hover()
        await control.locator('.ant-select-clear').click()
        await page
          .getByText('请选择要查看的岗位或员工', { exact: true })
          .waitFor()
        assert.equal(new URL(page.url()).searchParams.get('target'), '')
        await page.reload()
        await page
          .getByText('请选择要查看的岗位或员工', { exact: true })
          .waitFor()
        await control.locator('.ant-select-selector').click()
        await page
          .locator('.ant-select-dropdown:visible .ant-select-item-option')
          .first()
          .click()
        await page
          .getByRole('region', { name: '权限生效关系图', exact: true })
          .waitFor()
        assert.notEqual(new URL(page.url()).searchParams.get('target'), '')
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'permission-relationship-current-navigation-desktop',
      path: '/__dev/permission-relationships?target=sales&tab=menu',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        const fixture = permissionRelationshipFixture()
        fixture.approval_settings = { items: [] }
        const paths = [
          '/erp/dashboard',
          '/erp/task-board',
          '/erp/master/partners/customers',
          '/erp/master/partners/suppliers',
          '/erp/master/products',
          '/erp/sales/project-orders/sales-orders',
          '/erp/production/quality-inspections',
          '/erp/warehouse/inventory',
          '/erp/production/orders',
          '/erp/production/exceptions',
          '/erp/warehouse/shipments',
          '/erp/print-center',
          '/erp/system/permissions',
        ]
        fixture.roles[0].navigation_mode = 'custom'
        fixture.roles[0].primary_menu_paths = ['/erp/warehouse/shipments']
        fixture.access_by_role_key.sales.pages = paths.map((path) => ({
          key: path,
          path,
          effective: true,
          rbac_granted: true,
        }))
        await page.route(`**${DEV_PERMISSION_RELATIONSHIPS_API}`, (route) =>
          route.fulfill({ json: fixture })
        )
      },
      verify: async (page) => {
        const navigation = page.getByRole('region', {
          name: '实际侧栏 / 可用菜单',
        })
        await navigation.getByText('业务模块', { exact: true }).waitFor()
        await expect(navigation.getByText('按业务模块', { exact: true })).toHaveCount(0)
        assert.deepEqual(
          await navigation
            .locator('.erp-permission-navigation__group-head strong')
            .allTextContents(),
          ['工作中心', '业务模块', '工具与查询', '系统管理', '无独立侧栏入口']
        )
        assert.equal(
          await navigation.getByText('常用工作', { exact: true }).count(),
          0
        )
        assert.equal(
          await navigation.getByText('自定义布局', { exact: true }).count(),
          0
        )
        assert.equal(
          await page.getByRole('dialog').count(),
          0,
          '实际菜单是持久页签中的完整视图'
        )
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'permission-relationship-consistency-desktop',
      path: '/__dev/permission-relationships?target=sales&tab=access',
      viewport: { width: 1440, height: 900 },
      beforeNavigate: async (page) => {
        readCount = 0
        await page.route(`**${DEV_PERMISSION_RELATIONSHIPS_API}`, (route) => {
          readCount += 1
          return route.fulfill({
            json: permissionRelationshipFixture({ preview: readCount === 2 }),
          })
        })
      },
      verify: async (page) => {
        const results = page.getByRole('region', {
          name: '功能与可用结果',
          exact: true,
        })
        await results.getByText('查看销售订单', { exact: true }).waitFor()
        const evidenceButton = page.getByRole('button', {
          name: '查看依据',
          exact: true,
        })
        await evidenceButton.click()
        const drawer = page.getByRole('dialog')
        await drawer.getByText('当前权限证据版本', { exact: true }).count()
        await drawer
          .getByRole('button', { name: '包含未授予', exact: true })
          .click()
        await drawer.getByText('未授予', { exact: true }).first().waitFor()
        await page.keyboard.press('Escape')
        await drawer.waitFor({ state: 'hidden' })
        assert.equal(
          await evidenceButton.evaluate(
            (node) => document.activeElement === node
          ),
          true
        )
        await page
          .getByRole('button', { name: '刷新结果', exact: true })
          .click()
        await page.getByText(/最终页面结果尚未完整读取/u).waitFor()
        assert.equal(await results.count(), 0)
        await page.getByRole('tab', { name: '可见菜单', exact: true }).click()
        assert.equal(
          await page.locator('.erp-permission-navigation__items').count(),
          0
        )
        await page
          .getByRole('button', { name: '刷新结果', exact: true })
          .click()
        await page
          .getByRole('region', { name: '实际侧栏 / 可用菜单' })
          .waitFor()
        await chooseWorkbenchFilter(page, '视角', '按员工')
        await page
          .getByRole('alert')
          .getByText(/账号当前临时停用/u)
          .waitFor()
        assert.equal(
          await page.locator('.erp-permission-navigation__items').count(),
          0
        )
        assert.equal(
          await page.locator('.erp-permission-relationship__graph svg').count(),
          0
        )
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'permission-relationship-independent-access-desktop',
      path: '/__dev/permission-relationships?target=sales&tab=menu',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      expectedConsoleErrorPatterns: [
        /503.*Service Unavailable|Failed to load resource.*503/u,
      ],
      beforeNavigate: installPermissionRelationshipMock,
      verify: async (page) => {
        let failed = false
        let businessReads = 0
        await page.route('**/rpc/admin', async (route) => {
          businessReads += 1
          const { id } = route.request().postDataJSON()
          await route.fulfill({
            json: {
              jsonrpc: '2.0',
              id,
              result: { code: 40301, message: '权限不足' },
            },
          })
        })
        await page.route(
          `**${DEV_PERMISSION_RELATIONSHIPS_API}`,
          async (route) => {
            assert.equal(route.request().headers().authorization, undefined)
            await route.fulfill(
              failed
                ? { status: 503, json: { message: 'unavailable' } }
                : { json: permissionRelationshipFixture() }
            )
          }
        )
        for (const token of [
          '',
          'ordinary-sales-role',
          'ordinary-warehouse-role',
        ]) {
          await page.evaluate((value) => {
            if (value) localStorage.setItem('admin_access_token', value)
            else localStorage.removeItem('admin_access_token')
          }, token)
          await page.reload()
          await page
            .getByRole('region', { name: '实际侧栏 / 可用菜单' })
            .waitFor()
          assert.equal(
            await page.getByRole('link', { name: '打开后台登录' }).count(),
            0
          )
        }
        failed = true
        await page.getByRole('button', { name: /刷新结果/u }).click()
        await page
          .getByRole('alert')
          .getByText('登记开发库的权限数据暂不可用，请检查只读查询配置后重试', {
            exact: true,
          })
          .waitFor()
        assert.equal(
          await page.locator('.erp-permission-navigation__items').count(),
          0
        )
        const target = page.locator('.ant-select').filter({ has: page.getByRole('combobox', { name: '选择要查看的岗位', exact: true }) })
        assert.match(await target.locator('.ant-select-selection-item').innerText(), /业务/u, '读取失败保留查看对象，但不能展示旧授权结果')
        failed = false
        await page.getByRole('button', { name: '重试', exact: true }).click()
        await page
          .getByRole('region', { name: '实际侧栏 / 可用菜单' })
          .waitFor()
        assert.equal(businessReads, 0, '开发权限查看不得调用 ERP 管理接口')
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'permission-relationship-mermaid-tools-desktop',
      path: '/__dev/permission-relationships?target=sales&tab=graph',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: installPermissionRelationshipMock,
      verify: async (page) => {
        const graph = page.getByRole('region', {
          name: '权限生效关系图',
          exact: true,
        })
        await graph.locator('.erp-markdown-mermaid__canvas > svg').waitFor()
        const viewer = graph.locator('.erp-markdown-mermaid')
        const canvas = graph.getByRole('region', { name: '权限生效关系图画布', exact: true })
        await expect(viewer).toHaveAttribute('data-mermaid-detailed', 'true')
        await expect(canvas).toHaveCSS('background-image', /radial-gradient/u)
        await expect(canvas.locator('.edgeLabel p').first()).toHaveCSS('border-top-left-radius', '5px')
        await expect(canvas.locator('g.node.diagramSuccess.diagramResult')).toBeVisible()
        await expect(canvas.locator('g.node .erp-mermaid-node-caption').first()).toBeVisible()
        assert.equal(await viewer.evaluate((element) => {
          const tools = element.querySelector('.erp-markdown-mermaid__toolbar').getBoundingClientRect()
          const view = element.querySelector('.erp-markdown-mermaid__viewport').getBoundingClientRect()
          return view.top - tools.bottom
        }), 10)
        const layout = graph.getByRole('button', {
          name: /切换权限生效关系图为.*布局/u,
        })
        const initialLayoutLabel = await layout.getAttribute('aria-label')
        await layout.click()
        assert.notEqual(
          await layout.getAttribute('aria-label'),
          initialLayoutLabel
        )
        await expect(viewer).toHaveAttribute('data-mermaid-status', 'rendered')
        await expect(viewer).toHaveAttribute('data-mermaid-direction', 'TB')
        const [exported] = await Promise.all([
          page.waitForEvent('download'),
          graph.getByRole('button', { name: '导出 SVG', exact: true }).click(),
        ])
        const image = await fs.readFile(await exported.path(), 'utf8')
        assert.match(image, /diagramSuccess diagramResult/u)
        assert.match(image, /erp-mermaid-node-caption/u)
        await graph
          .getByRole('button', { name: '放大权限生效关系图', exact: true })
          .click()
        await graph
          .getByRole('button', {
            name: '重置权限生效关系图为 100%',
            exact: true,
          })
          .click()
        await graph
          .getByRole('button', { name: '适应权限生效关系图全图', exact: true })
          .click()
        await graph
          .getByRole('button', { name: '全屏查看权限生效关系图', exact: true })
          .click()
        await page.getByRole('dialog').waitFor()
        await page.keyboard.press('Escape')
        await page.getByRole('dialog').waitFor({ state: 'hidden' })
        assert.equal(
          await page
            .getByRole('tab', { name: '权限关系图', exact: true })
            .getAttribute('aria-selected'),
          'true'
        )
        assert.equal(
          await page.locator('[aria-label="权限关系汇总"]').count(),
          0,
          '默认页不堆叠全局统计'
        )
        await page
          .getByRole('button', { name: '查看依据', exact: true })
          .click()
        await page
          .getByRole('dialog')
          .getByText('全部模块汇总', { exact: true })
          .waitFor()
        await page.keyboard.press('Escape')
        await page.getByRole('dialog').waitFor({ state: 'hidden' })
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'permission-relationship-responsibilities-desktop',
      path: '/__dev/permission-relationships?target=sales&module=sales&tab=graph',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        const fixture = structuredClone(permissionRelationshipFixture())
        fixture.roles[0].permission_policy = {
          registered: true,
          template_key: 'sales',
          default_permissions: ['sales.order.read'],
          assignable_permissions: [...fixture.permissions.map((item) => item.permission_key), 'erp.print_template.read'],
        }
        fixture.permissions.push({
          permission_key: 'erp.print_template.read',
          name: '查看打印模板',
          module: 'erp',
          module_name: '工作概览与通用工具',
        })
        await page.route(`**${DEV_PERMISSION_RELATIONSHIPS_API}`, (route) =>
          route.fulfill({ json: fixture })
        )
      },
      verify: async (page) => {
        await page
          .getByRole('region', { name: '权限生效关系图', exact: true })
          .locator('.erp-markdown-mermaid__canvas > svg')
          .waitFor()
        await page.getByRole('tab', { name: '权限核对' }).click()
        await page
          .getByRole('button', { name: '核对岗位配置', exact: true })
          .click()
        const drawer = page.getByRole('dialog')
        await drawer.getByText('预设功能 · 1 项', { exact: true }).waitFor()
        assert.equal(await drawer.getByText('查看打印模板', { exact: true }).count(), 0, '未授权的额外功能不应冒充当前岗位职责')
        const duties = drawer
          .getByRole('region', { name: '岗位与业务职责', exact: true })
          .locator('button[aria-pressed]')
        assert.ok((await duties.count()) > 0)
        const dutyLabel = await duties.last().locator('span').innerText()
        await duties.last().click()
        await drawer.getByRole('region', { name: '职责关联详情', exact: true }).getByText(dutyLabel, { exact: true }).waitFor()
        assert.equal(await duties.last().getAttribute('aria-pressed'), 'true')
        await drawer
          .getByRole('region', { name: '职责关联详情', exact: true })
          .waitFor()
        await drawer
          .getByRole('region', { name: '职责配置检查', exact: true })
          .getByText('未分配启用账号', { exact: false })
          .waitFor()
        await drawer
          .getByRole('button', { name: '查看岗位功能', exact: true })
          .click()
        await drawer.waitFor({ state: 'hidden' })
        await page
          .getByRole('region', { name: '功能与可用结果', exact: true })
          .getByText('预设功能', { exact: true })
          .waitFor()
        assert.equal(
          new URL(page.url()).pathname,
          '/__dev/permission-relationships'
        )
        assert.equal(
          await page
            .getByRole('button', { name: '岗位配置', exact: true })
            .count(),
          0
        )
        assert.equal(
          await page
            .getByRole('link', { name: '业务链路', exact: true })
            .count(),
          0
        )
        await page.getByRole('tab', { name: '权限关系图', exact: true }).click()
        await page
          .getByRole('region', { name: '权限生效关系图', exact: true })
          .locator('.erp-markdown-mermaid__canvas > svg')
          .waitFor()
      },
    },
    {
      name: 'permission-center-switch-pending-desktop',
      path: '/erp/system/permissions',
      auth: 'admin',
      viewport: { width: 1440, height: 1000 },
      verify: async (page) => {
        await page
          .locator('.erp-role-template-card')
          .filter({ hasText: '业务' })
          .click()
        await page.getByRole('tab', { name: /岗位导航/u }).click()
        await page.getByRole('tab', { name: '页面访问', exact: true }).click()
        const accessPanel = page.locator('.erp-role-effective-access')
        await accessPanel
          .locator('.erp-role-effective-access__page')
          .first()
          .waitFor()
        let release
        const pending = new Promise((resolve) => {
          release = resolve
        })
        await page.route('**/rpc/admin', async (route) => {
          const body = route.request().postDataJSON()
          if (
            body.method === 'effective_role_access' &&
            body.params?.role_key === 'finance'
          ) {
            await pending
          }
          await route.fallback()
        })
        try {
          await page
            .locator('.erp-role-template-card')
            .filter({ hasText: '财务' })
            .click()
          await accessPanel
            .getByText('正在核对页面访问结果', { exact: true })
            .waitFor()
          assert.equal(
            await accessPanel
              .locator('.erp-role-effective-access__page')
              .count(),
            0
          )
        } finally {
          release()
        }
        await accessPanel
          .locator('.erp-role-effective-access__page')
          .first()
          .waitFor()
        await assertNoHorizontalOverflow(page, '切换岗位等待与恢复')
      },
    },
  ]
}
