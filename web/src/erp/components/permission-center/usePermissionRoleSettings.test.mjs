import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
  installTestDOM,
  registerJSXTestLoader,
} from '../../../../scripts/test/reactRuntime.mjs'

const permissions = [
  {
    permission_key: 'customer.read',
    permission_class: 'business',
    assignable: true,
  },
  {
    permission_key: 'sales_order.read',
    permission_class: 'business',
    assignable: true,
  },
  { permission_key: 'erp.print_template.read', permission_class: 'business', assignable: true },
]
const roles = [
  { role_key: 'sales', name: '业务', permissions: ['customer.read', 'erp.print_template.read'] },
  { role_key: 'finance', name: '财务', permissions: ['sales_order.read'] },
].map((role) => ({
  ...role,
  permission_policy: { template_key: role.role_key, registered: true, default_permissions: role.permissions, assignable_permissions: permissions.map((item) => item.permission_key) },
  version: 1,
  role_type: 'business_default',
  permissions_editable_by_current_admin: true,
  data_scopes: [{ resource_type: 'warehouse', mode: 'ALL', resource_ids: [] }],
}))

let runtime
async function mountSettings(t, overrides = {}) {
  const dom = installTestDOM()
  runtime ||=
    (registerJSXTestLoader(),
    Promise.all([
      import('./usePermissionRoleSettings.jsx'),
      import('../../hooks/useLatestRequestCoordinator.js'),
      import('../../../common/utils/antdApp.js'),
    ]))
  const [
    { usePermissionRoleSettings },
    { default: useLatestRequestCoordinator },
    { modal },
  ] = await runtime
  const confirmations = []
  t.mock.method(modal, 'confirm', (options) => {
    confirmations.push(options)
    return { destroy() {} }
  })
  let props = {
    permissions: [],
    roles: [],
    permissionMenuOptions: [],
    currentAdmin: { is_super_admin: true },
    admins: [],
    warehouseScopeOptions: [],
    adminRpc: { call: async () => ({ data: {} }) },
    loadData: async () => true,
    setSaving() {},
    onOpenRoleAccounts() {},
    saving: false,
    ...overrides,
  }
  const committedDirtyStates = []
  let state
  function View() {
    const beginLatestRequest = useLatestRequestCoordinator()
    state = usePermissionRoleSettings({ ...props, beginLatestRequest })
    useLayoutEffect(() => {
      committedDirtyStates.push(state.roleConfigurationDirty)
    })
    return null
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  t.after(async () => {
    await act(async () => root.unmount())
    dom.restore()
  })
  const render = async (nextProps = {}) => {
    props = { ...props, ...nextProps }
    await act(async () => root.render(createElement(View)))
  }
  await render()
  return {
    render,
    confirmations,
    committedDirtyStates,
    get state() {
      return state
    },
  }
}

function findElement(node, predicate) {
  if (Array.isArray(node)) {
    return node.map((child) => findElement(child, predicate)).find(Boolean)
  }
  if (!node?.props) return undefined
  if (predicate(node)) return node
  return findElement(node.props.children, predicate)
}

function checklist(view) {
  return findElement(
    view.state.roleTemplateTab,
    (node) => node.type?.name === 'RolePermissionPolicyPanel'
  ).props
}

function review(view) {
  return findElement(view.state.roleTemplateTab,
    (node) => node.type?.name === 'PermissionReviewDrawer').props
}

async function selectRole(view, name) {
  const button = findElement(
    view.state.roleTemplateTab,
    (node) => node.type?.name === 'DirectoryItem' && node.key === name
  )
  assert.ok(button, `岗位 ${name} 应可选择`)
  await act(async () => button.props.onClick())
}

test('loading saved roles never commits an unsaved-change state', async (t) => {
  const view = await mountSettings(t)
  await view.render({ permissions, roles })
  assert.equal(view.state.roleConfigurationDirty, false)
  assert.equal(
    view.committedDirtyStates.includes(true),
    false,
    '仅加载岗位时，包括初始化的中间帧，都不能注册未保存离开保护'
  )
  let left = false
  view.state.confirmDiscardRoleChanges({
    onDiscard: () => {
      left = true
    },
  })
  assert.equal(left, true)
  assert.equal(view.confirmations.length, 0)
})

test('clean role changes and refreshed or cleared data never commit phantom edits', async (t) => {
  const view = await mountSettings(t)
  await view.render({ permissions, roles })
  for (const roleKey of ['finance', 'sales', 'finance']) {
    await selectRole(view, roleKey)
  }
  await view.render({
    roles: roles.map((role) => ({
      ...role,
      version: 2,
      permissions: [],
      data_scopes: [
        { resource_type: 'warehouse', mode: 'NONE', resource_ids: [] },
      ],
    })),
  })
  await view.render({ roles: [], permissions: [] })
  assert.equal(view.committedDirtyStates.includes(true), false)
  assert.equal(view.confirmations.length, 0)
})

test('permission edits still require confirmation and reverting or discarding clears them', async (t) => {
  const view = await mountSettings(t)
  await view.render({ permissions, roles })
  await act(async () => checklist(view).onChange(['customer.read']))
  assert.equal(view.state.roleConfigurationDirty, true)
  let kept = false
  let left = false
  view.state.confirmDiscardRoleChanges({
    onDiscard: () => {
      left = true
    },
    onKeepEditing: () => {
      kept = true
    },
  })
  assert.equal(left, false)
  view.confirmations.at(-1).onCancel()
  assert.equal(kept, true)
  assert.equal(view.state.roleConfigurationDirty, true)

  await act(async () => checklist(view).onChange(['customer.read', 'erp.print_template.read']))
  assert.equal(view.state.roleConfigurationDirty, false)
  await act(async () => checklist(view).onChange(['customer.read']))
  await selectRole(view, 'finance')
  await act(async () => view.confirmations.at(-1).onOk())
  assert.equal(view.state.roleConfigurationDirty, false)
  assert.deepEqual(checklist(view).value, ['sales_order.read'])
  await selectRole(view, 'sales')
  assert.deepEqual(checklist(view).value, ['customer.read', 'erp.print_template.read'])
})

test('warehouse edits participate in dirty protection and revert with the whole draft', async (t) => {
  const view = await mountSettings(t)
  await view.render({ permissions, roles })
  const scopeButton = findElement(
    view.state.roleTemplateTab,
    (node) => node.props.children === '配置数据范围'
  )
  await act(async () => scopeButton.props.onClick())
  const scope = () =>
    findElement(
      view.state.roleTemplateTab,
      (node) => node.type?.name === 'DataScopeOverview'
    ).props
  await act(async () => scope().onModeChange('ASSIGNED'))
  await act(async () => scope().onWarehouseIdsChange([7]))
  assert.equal(view.state.roleConfigurationDirty, true)
  await act(async () => scope().onModeChange('ALL'))
  assert.deepEqual(scope().warehouseIds, [])
  assert.equal(view.state.roleConfigurationDirty, false)
  await act(async () => scope().onModeChange('NONE'))
  view.state.confirmDiscardRoleChanges({})
  await act(async () => view.confirmations.at(-1).onOk())
  assert.equal(scope().mode, 'ALL')
  assert.equal(view.state.roleConfigurationDirty, false)
})

test('conflict refresh preserves an actual draft until the user discards it', async (t) => {
  const view = await mountSettings(t, {
    adminRpc: {
      call: async (method) => {
        if (method === 'set_role_settings') {
          const { RpcErrorCode } =
            await import('../../../common/consts/errorCodes.js')
          throw Object.assign(new Error('version conflict'), {
            code: RpcErrorCode.RESOURCE_VERSION_CONFLICT,
          })
        }
        return { data: {} }
      },
    },
  })
  const { message } = await import('../../../common/utils/antdApp.js')
  t.mock.method(message, 'warning', () => {})
  await view.render({ permissions, roles })
  await act(async () => checklist(view).onChange(['customer.read']))
  const save = findElement(
    view.state.roleTemplateTab,
    (node) => node.props.children === '保存岗位设置'
  )
  await act(async () => save.props.onClick())
  assert.equal(review(view).open, true)
  await act(async () => review(view).onSave())
  assert.equal(review(view).saveDisabled, true)
  await view.render({
    roles: roles.map((role) => ({
      ...role,
      version: 2,
      permissions: ['customer.read', 'sales_order.read'],
    })),
  })
  assert.deepEqual(checklist(view).value, ['customer.read'])
  assert.equal(view.state.roleConfigurationDirty, true)
  view.state.confirmDiscardRoleChanges({})
  await act(async () => view.confirmations.at(-1).onOk())
  assert.deepEqual(checklist(view).value, ['customer.read', 'sales_order.read'])
  assert.equal(view.state.roleConfigurationDirty, false)
})

test('role deep link survives asynchronous option loading', async (t) => {
  const view = await mountSettings(t, { initialRoleKey: 'finance' })
  await view.render({ permissions, roles })
  assert.deepEqual(checklist(view).value, ['sales_order.read'])
})

test('岗位设置和导航仅选择业务岗位，系统角色直达链接不会触发系统权限查询', async (t) => {
  const requested = []
  const systemRoles = ['admin', 'debug_operator'].map((role_key) => ({
    role_key, role_type: 'system', version: 1, assignable_by_current_admin: true,
  }))
  const view = await mountSettings(t, {
    initialRoleKey: 'admin',
    adminRpc: { call: async (method, params) => {
      requested.push([method, params.role_key])
      return { data: {} }
    } },
  })
  const directory = () => findElement(view.state.roleTemplateTab,
    (node) => node.props['aria-label'] === '岗位列表').props
  await view.render({ permissions, roles: systemRoles })
  assert.equal(directory().actions, 0)
  assert.equal(directory().children.props.description, '暂无业务岗位')
  assert.equal(requested.length, 0)
  const custom = { ...roles[1], role_type: 'custom', disabled: true, assignable_by_current_admin: false }
  await view.render({ roles: [...systemRoles, roles[0], custom] })
  assert.equal(directory().actions, 2)
  assert.deepEqual(directory().children.map((item) => item.key), ['sales', 'finance'])
  assert.equal(checklist(view).role.role_key, 'sales')
  await selectRole(view, 'finance')
  await view.render({ navigationMode: true })
  assert.equal(checklist(view).role.role_key, 'finance')
  assert.equal(checklist(view).disabled, true)
  assert.deepEqual(directory().children.map((item) => item.props['aria-pressed']), [false, true])
  await view.render({ roles: systemRoles })
  assert.equal(directory().actions, 0)
  assert.deepEqual(requested, [['effective_role_access', 'sales'], ['effective_role_access', 'finance']])
})

test('missing server responsibility policy keeps permissions and data scopes read-only', async (t) => {
  const view = await mountSettings(t)
  await view.render({ permissions, roles: [{ ...roles[0], permission_policy: undefined }] })
  assert.equal(checklist(view).disabled, true)
  assert.ok(findElement(view.state.roleTemplateTab, (node) => node.props.message?.includes('岗位权限模板尚未核对')))
  const scopeButton = findElement(view.state.roleTemplateTab, (node) => node.props.children === '配置数据范围')
  await act(async () => scopeButton.props.onClick())
  const scope = findElement(view.state.roleTemplateTab, (node) => node.type?.name === 'DataScopeOverview')
  assert.equal(scope.props.disabled, true)
  const save = findElement(view.state.roleTemplateTab, (node) => node.props.children === '保存岗位设置')
  assert.equal(save.props.disabled, true)
  assert.equal(view.state.roleConfigurationDirty, false)
})

test('removing a default or adding another business function creates the exact draft and save payload', async (t) => {
  const writes = []
  const view = await mountSettings(t, {
    adminRpc: { call: async (method, params) => {
      if (method === 'set_role_settings') {
        writes.push(params)
        return { data: { role: { version: params.expected_version + 1 } } }
      }
      return { data: {} }
    } },
  })
  await view.render({ permissions, roles })
  await act(async () => checklist(view).onChange(['sales_order.read']))
  assert.deepEqual(checklist(view).value, ['sales_order.read'])
  const save = findElement(view.state.roleTemplateTab, (node) => node.props.children === '保存岗位设置')
  assert.equal(save.props.disabled, false)
  await act(async () => save.props.onClick())
  assert.equal(writes.length, 0)
  await act(async () => review(view).onSave())
  assert.deepEqual(writes[0].permission_keys, ['sales_order.read'])
  assert.equal(writes[0].expected_version, 1)
  await view.render({ roles: [{ ...roles[0], permissions: ['sales_order.read'], version: 2 }, roles[1]] })
  assert.equal(view.state.roleConfigurationDirty, false)
  await act(async () => checklist(view).onChange([]))
  assert.deepEqual(checklist(view).value, [])
  const clearSave = findElement(view.state.roleTemplateTab, (node) => node.props.children === '保存岗位设置')
  assert.equal(clearSave.props.disabled, false)
  await act(async () => clearSave.props.onClick())
  assert.equal(writes.length, 1)
  await act(async () => review(view).onSave())
  assert.deepEqual(writes[1].permission_keys, [])
  assert.equal(writes[1].expected_version, 2)
})

test('review separates automatic entry changes from net grants and never exposes unreadable account counts', async (t) => {
  const menu = { key: 'orders', path: '/orders', label: '销售订单', required_any: ['sales_order.read'] }
  const codes = ['sales_order.read', 'sales_order.update']
  const options = codes.map((key) => ({
    ...permissions[1],
permission_key: key,
name: key.endsWith('read') ? '查看订单' : '更新订单',
    action: key.split('.')[1],
usage: { pages: [{ key: menu.key, control_type: 'page' }] },
  }))
  const role = {
    ...roles[0],
permissions: [codes[0]],
    permission_policy: { ...roles[0].permission_policy, assignable_permissions: codes },
  }
  const view = await mountSettings(t, {
    permissions: options,
roles: [role],
permissionMenuOptions: [menu],
    admins: [{ roles: [role] }],
    currentAdmin: { permissions: ['system.role.permission.manage'] },
  })
  const { message } = await import('../../../common/utils/antdApp.js')
  t.mock.method(message, 'info', () => {})
  await act(async () => checklist(view).onChange([]))
  await act(async () => checklist(view).onChange([codes[1]]))
  const state = review(view)
  assert.equal(state.accountCount, null)
  assert.deepEqual([...state.changes.keys()], [codes[1]])
  assert.equal(checklist(view).lastEdit.find((item) => item.key === codes[0]).triggerKey, codes[1])
  assert.equal(state.changes.get(codes[1]).reason, '手动调整')
  await act(async () => state.onRevert(state.changes.get(codes[1])))
  assert.deepEqual(checklist(view).value, [codes[0]])
  assert.equal(checklist(view).lastEdit, undefined)
  assert.equal(review(view).changes.size, 0)
  assert.equal(view.state.roleConfigurationDirty, false)
  await view.render({ currentAdmin: { permissions: [] } })
  assert.equal(review(view).disabled, true)
  assert.equal(review(view).saveDisabled, true)
})

test('scope and permission changes can be reverted independently without submitting', async (t) => {
  const view = await mountSettings(t, { roles, permissions })
  await act(async () => checklist(view).onChange(['customer.read']))
  const trigger = findElement(view.state.roleTemplateTab, (node) => node.props.children === '配置数据范围')
  await act(async () => trigger.props.onClick())
  const scope = () => findElement(view.state.roleTemplateTab, (node) => node.type?.name === 'DataScopeOverview').props
  await act(async () => scope().onModeChange('ASSIGNED'))
  assert.equal(review(view).saveDisabled, true)
  await act(async () => scope().onWarehouseIdsChange([7]))
  await act(async () => scope().onModeChange('NONE'))
  assert.equal(review(view).draftScope.mode, 'NONE')
  assert.deepEqual(review(view).draftScope.warehouseIds, [])
  assert.equal(review(view).scopeDirty, true)
  assert.equal(review(view).saveDisabled, false)
  await act(async () => review(view).onRevertScope())
  assert.equal(review(view).scopeDirty, false)
  assert.equal(review(view).changes.size, 1)
  await act(async () => review(view).onReset())
  await act(async () => view.confirmations.at(-1).onOk())
  assert.equal(view.state.roleConfigurationDirty, false)
})
