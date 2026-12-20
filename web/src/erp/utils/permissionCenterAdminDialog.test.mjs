import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createPermissionCenterAdminDialogState,
  nextPermissionCenterAdminPagination,
  PERMISSION_CENTER_ADMIN_DIALOG,
  permissionCenterAdminDialogReducer,
} from './permissionCenterAdminDialog.mjs'

test('permission-center admin dialogs keep exactly one active account action', () => {
  const firstAdmin = { id: 1, username: 'first' }
  const secondAdmin = {
    id: 2,
    username: 'second',
    display_name: '张三',
    phone: '13800138000',
  }

  const editRoles = permissionCenterAdminDialogReducer(
    createPermissionCenterAdminDialogState(),
    {
      type: 'open',
      kind: PERMISSION_CENTER_ADMIN_DIALOG.EDIT_ROLES,
      admin: firstAdmin,
    }
  )
  const editProfile = permissionCenterAdminDialogReducer(editRoles, {
    type: 'open',
    kind: PERMISSION_CENTER_ADMIN_DIALOG.EDIT_PROFILE,
    admin: secondAdmin,
  })

  assert.equal(editProfile.kind, PERMISSION_CENTER_ADMIN_DIALOG.EDIT_PROFILE)
  assert.equal(editProfile.admin, secondAdmin)
  assert.equal(editProfile.admin.display_name, '张三')
  assert.equal(editProfile.admin.phone, '13800138000')
  assert.equal(editProfile.statusDisabled, false)
})

test('permission-center admin dialog close clears the previous account context', () => {
  const statusDialog = permissionCenterAdminDialogReducer(
    createPermissionCenterAdminDialogState(),
    {
      type: 'open',
      kind: PERMISSION_CENTER_ADMIN_DIALOG.CHANGE_STATUS,
      admin: { id: 3, username: 'status-admin' },
      statusDisabled: true,
    }
  )
  assert.equal(statusDialog.statusDisabled, true)

  const closed = permissionCenterAdminDialogReducer(statusDialog, {
    type: 'close',
  })
  assert.deepEqual(closed, createPermissionCenterAdminDialogState())
})

test('permission-center switching profile targets retains only the active account, not field drafts', () => {
  const openProfile = (state, admin) => permissionCenterAdminDialogReducer(state, {
    type: 'open',
    kind: PERMISSION_CENTER_ADMIN_DIALOG.EDIT_PROFILE,
    admin,
  })
  const first = openProfile(undefined, { id: 4, display_name: '李四', phone: '13900139000' })
  const second = openProfile(first, { id: 5 })
  assert.deepEqual(second, {
    admin: { id: 5 },
    kind: PERMISSION_CENTER_ADMIN_DIALOG.EDIT_PROFILE,
    statusDisabled: false,
  })
})

test('permission-center create returns to page one while row edits keep the page', () => {
  const current = { current: 4, pageSize: 100 }
  assert.deepEqual(nextPermissionCenterAdminPagination(current, 'create'), {
    current: 1,
    pageSize: 100,
  })
  assert.equal(nextPermissionCenterAdminPagination(current, 'edit'), current)
})
