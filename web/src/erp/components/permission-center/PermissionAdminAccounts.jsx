import {
  PlusOutlined,
} from '@ant-design/icons'
import {
  Typography,
  Alert,
  Button,
  Form,
  Input,
  Space,
  Tag,
} from 'antd'
import React, {
  useEffect,
  useMemo,
  useReducer,
  useState,
} from 'react'
import { useOutletContext } from 'react-router-dom'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Select from '@/common/components/select/AppSelect'
import BusinessFormModal from '../business-list/BusinessFormModal.jsx'
import BusinessFormSection from '../business-list/BusinessFormSection.jsx'
import BusinessTextArea from '../business-list/BusinessTextArea.jsx'
import BusinessFormPage from '../business-list/BusinessFormPage.jsx'
import {
  BusinessActionTooltip,
  BusinessDataTable,
  BusinessOperationPanel,
  BusinessPageLayout,
  BusinessSearchInput,
  SelectionActionBar,
  SelectionClearAction,
  ToolbarButton,
} from '../business-list/BusinessListLayout.jsx'
import BusinessStatusFilter from '../business-list/BusinessStatusFilter.jsx'
import {
  BusinessListToolbarActions,
  useBusinessColumnOrder,
} from '../business-list/BusinessListToolbarActions.jsx'
import {
  IS_PRODUCTION_BUILD,
  READ_USER_PERMISSION,
  UPDATE_USER_PERMISSION,
  ASSIGN_USER_ROLE_PERMISSION,
  CREATE_USER_PERMISSION,
  DISABLE_USER_PERMISSION,
  REVOKE_USER_PERMISSION,
  adminStatusOptions,
  buildPermissionSignature,
  roleKeysForAdmin,
  hasPermission,
} from './permissionCenterModel.mjs'
import {
  getPermissionCenterRoleKey as getRoleKey,
  getPermissionCenterRoleName as getRoleVisibleName,
  buildAssignableRoleOptions,
  getAdminControlTargetBlockReason,
  getAdminProfileTargetBlockReason,
  getRoleAssignmentBlockReason,
  isSameAdminAccount,
  normalizeStringList,
} from '../../utils/permissionCenterAccess.mjs'
import {
  DuplicateAdminNameWarning,
  renderAdminStatus,
} from './RoleAssociatedAccounts.jsx'
import {
  createBusinessTablePagination,
  DEFAULT_BUSINESS_PAGE_SIZE,
  resetBusinessPaginationCurrent,
} from '../../utils/businessPagination.mjs'
import { message } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import {
  ADMIN_ACCOUNT_STATUS,
  ADMIN_STATUS_FILTERS,
  filterAdminRecords,
  getAdminAccountStatus,
  matchesAdminStatus,
} from '../../utils/permissionCenterSearch.mjs'
import { optionalMainlandMobilePhoneRule } from '../../utils/contactValidation.mjs'
import {
  ADMIN_PASSWORD_MIN_CHARACTERS,
  ADMIN_PASSWORD_MAX_CHARACTERS,
  adminPasswordPolicyRule,
} from '../../utils/adminPasswordPolicy.mjs'
import {
  ADMIN_USERNAME_MAX_LENGTH,
  ADMIN_USERNAME_RULE_TEXT,
  getAdminUsernameValidationMessage,
} from '../../utils/adminUsername.mjs'
import {
  findAdminsWithDisplayName,
  formatAdminIdentity,
  getAdminAccountName,
} from '../../utils/adminIdentity.mjs'
import {
  createPermissionCenterAdminDialogState,
  nextPermissionCenterAdminPagination,
  PERMISSION_CENTER_ADMIN_DIALOG,
  permissionCenterAdminDialogReducer,
} from '../../utils/permissionCenterAdminDialog.mjs'
import BusinessForm from '../business-list/BusinessForm.jsx'
import EmployeePasswordReset from './EmployeePasswordReset.jsx'

const { Text } = Typography
// 管理员代设员工密码时，避免 Bitwarden 把当前登录人的填充菜单叠在表单上。
const employeePasswordInputProps = {
  autoComplete: 'new-password',
  'data-bwignore': 'true',
  placeholder: `请输入 ${ADMIN_PASSWORD_MIN_CHARACTERS} 到 ${ADMIN_PASSWORD_MAX_CHARACTERS} 位密码`,
}
const roleHint = '分配岗位后才能进入业务页面；多岗位权限合并，仍受公司设置和业务状态限制。'

function EmployeeFields({ editing = false, duplicates }) {
  return (
    <BusinessFormSection title="员工资料" fieldLayout="adaptive">
      <Form.Item
        label="姓名"
        name="display_name"
        extra={editing ? '姓名用于任务、审批和业务操作记录。' : undefined}
        validateFirst
        rules={[
          { required: true, whitespace: true, message: '请输入员工姓名' },
          {
            validator: async (_, value) => {
              if (Array.from(String(value || '').trim()).length > 64) {
                throw new Error('员工姓名不能超过 64 个字符')
              }
            },
          },
        ]}
      >
        <Input placeholder="例如 张三" autoComplete="name" />
      </Form.Item>
      <Form.Item
        label={editing ? '登录手机号' : '手机号'}
        name="phone"
        extra={editing ? '留空将解除该手机号与短信登录的绑定。' : undefined}
        rules={[optionalMainlandMobilePhoneRule()]}
      >
        <Input placeholder="可选，用于短信登录" inputMode="tel" autoComplete="tel" />
      </Form.Item>
      <DuplicateAdminNameWarning matches={duplicates} />
    </BusinessFormSection>
  )
}

function RoleField({ options, disabled }) {
  return (
    <Form.Item
      label="岗位"
      name="role_keys"
      className="erp-business-action-form__field--wide"
      extra={disabled ? '当前账号不能分配岗位，请在创建后联系账号负责人。' : roleHint}
    >
      <Select
        mode="multiple"
        allowClear
        disabled={disabled || undefined}
        placeholder={disabled ? '暂无可分配岗位' : '选择岗位'}
        options={options}
      />
    </Form.Item>
  )
}

const accountColumns = [
  {
    title: '姓名',
    dataIndex: 'display_name',
    width: 174,
    widthGrow: 1,
    copyable: true,
    render: (_, record) => <Text strong>{getAdminAccountName(record)}</Text>,
  },
  { title: '账号', dataIndex: 'username', width: 212, widthGrow: 1, copyable: true },
  {
    title: '手机号',
    dataIndex: 'phone',
    width: 164,
    copyable: true,
    render: (phone) => phone || <Text type="secondary">未录入</Text>,
  },
  {
    align: 'left',
    title: '岗位',
    dataIndex: 'roles',
    width: 210,
    widthGrow: 2,
    render: (_, record) => {
      if (record.is_super_admin) {
        return <Tag color="gold">超级管理员</Tag>
      }
      const assignedRoles = Array.isArray(record.roles) ? record.roles : []
      if (assignedRoles.length === 0) {
        return <Tag color="default">未分配岗位</Tag>
      }
      return (
        <Space wrap size={[4, 6]}>
          {assignedRoles.map((role) => (
            <Tag key={getRoleKey(role)}>{getRoleVisibleName(role)}</Tag>
          ))}
        </Space>
      )
    },
  },
  {
    title: '可用功能',
    dataIndex: 'permission_count',
    width: 112,
    align: 'right',
    render: (value, record) => {
      if (record.is_super_admin) return '全部功能'
      const count = Number(value)
      return Number.isSafeInteger(count) && count > 0
        ? `${count} 项`
        : <Text type="secondary">暂无功能</Text>
    },
  },
  {
    title: '状态',
    dataIndex: 'account_status',
    width: 108,
    render: (_, record) => renderAdminStatus(record),
  },
  {
    title: '状态说明',
    dataIndex: 'status_reason',
    width: 210,
    widthGrow: 2,
    render: (reason, record) => {
      if (record.is_super_admin) return '仅允许本人修改姓名和手机号'
      if (!getAdminAccountStatus(record)) return '刷新账号资料后再操作'
      return reason || '—'
    },
  },
]

export default function PermissionAdminAccounts({
  editorContainer,
  currentAdmin,
  roles,
  setSaving,
  adminRpc,
  loadData,
  admins,
  loading,
  saving,
  filterRequest,
}) {
  const outletContext = useOutletContext()

  const [selectedID, setSelectedID] = useState(null)
  const [creating, setCreating] = useState(false)

  const [statusUpdatingAdminID, setStatusUpdatingAdminID] = useState(null)

  const [adminSearchKeyword, setAdminSearchKeyword] = useState('')

  const [adminStatusFilter, setAdminStatusFilter] = useState(
    ADMIN_STATUS_FILTERS.ALL
  )

  const [tablePagination, setTablePagination] = useState({
    current: 1,
    pageSize: DEFAULT_BUSINESS_PAGE_SIZE,
  })

  const [adminDialog, dispatchAdminDialog] = useReducer(
    permissionCenterAdminDialogReducer,
    undefined,
    createPermissionCenterAdminDialogState
  )

  const createModalOpen =
    adminDialog.kind === PERMISSION_CENTER_ADMIN_DIALOG.CREATE

  const editModalOpen =
    adminDialog.kind === PERMISSION_CENTER_ADMIN_DIALOG.EDIT_ROLES

  const profileModalOpen =
    adminDialog.kind === PERMISSION_CENTER_ADMIN_DIALOG.EDIT_PROFILE

  const resetModalOpen =
    adminDialog.kind === PERMISSION_CENTER_ADMIN_DIALOG.RESET_PASSWORD

  const statusModalOpen =
    adminDialog.kind === PERMISSION_CENTER_ADMIN_DIALOG.CHANGE_STATUS

  const revokeModalOpen =
    adminDialog.kind === PERMISSION_CENTER_ADMIN_DIALOG.REVOKE

  const editingAdmin = editModalOpen ? adminDialog.admin : null

  const profileAdmin = profileModalOpen ? adminDialog.admin : null

  const resettingAdmin = resetModalOpen ? adminDialog.admin : null

  const statusActionAdmin = statusModalOpen ? adminDialog.admin : null

  const statusActionDisabled = statusModalOpen
    ? adminDialog.statusDisabled
    : false

  const revokingAdmin = revokeModalOpen ? adminDialog.admin : null

  const [profileForm] = Form.useForm()
  const [roleForm] = Form.useForm()
  const editingDisplayName = Form.useWatch('display_name', profileForm)
  const selectedRoleKeys = Form.useWatch('role_keys', roleForm) || []
  const rolesChanged = editModalOpen && (
    buildPermissionSignature(selectedRoleKeys) !== buildPermissionSignature(roleKeysForAdmin(editingAdmin))
  )

  const [createForm] = Form.useForm()

  const [statusForm] = Form.useForm()

  const [revokeForm] = Form.useForm()

  const createDisplayName = Form.useWatch('display_name', createForm)

  const createDuplicateNameAdmins = useMemo(
    () => findAdminsWithDisplayName(admins, createDisplayName),
    [admins, createDisplayName]
  )

  const profileDuplicateNameAdmins = useMemo(
    () =>
      findAdminsWithDisplayName(admins, editingDisplayName, {
        excludeAdminID: profileAdmin?.id,
      }),
    [admins, editingDisplayName, profileAdmin?.id]
  )

  const roleOptions = useMemo(
    () =>
      buildAssignableRoleOptions(roles, {
        isProduction: IS_PRODUCTION_BUILD,
      }),
    [roles]
  )

  const canReadUsers = hasPermission(currentAdmin, READ_USER_PERMISSION)

  const canCreateUsers = hasPermission(currentAdmin, CREATE_USER_PERMISSION)

  const canManageUsers = hasPermission(currentAdmin, UPDATE_USER_PERMISSION)

  const canAssignUserRoles = hasPermission(
    currentAdmin,
    ASSIGN_USER_ROLE_PERMISSION
  )

  const canDisableUsers = hasPermission(currentAdmin, DISABLE_USER_PERMISSION)

  const canRevokeUsers = hasPermission(currentAdmin, REVOKE_USER_PERMISSION)

  const accountsByStatus = useMemo(() => {
    const matches = canReadUsers
      ? filterAdminRecords(admins, { keyword: adminSearchKeyword })
      : []
    // 超级管理员也属于启用账号，总数必须按匹配账号计算。
    const groups = { [ADMIN_STATUS_FILTERS.ALL]: matches }
    for (const { value } of adminStatusOptions) {
      groups[value] = matches.filter((admin) => matchesAdminStatus(admin, value))
    }
    return groups
  }, [adminSearchKeyword, admins, canReadUsers])
  const filteredAdmins = accountsByStatus[adminStatusFilter]

  // 选中项始终从本页最新数据读取，刷新或筛选后不能继续操作已离开列表的账号。
  const pageStart = (tablePagination.current - 1) * tablePagination.pageSize
  const selected = filteredAdmins
    .slice(pageStart, pageStart + tablePagination.pageSize)
    .find((record) => record.id === selectedID)
  useEffect(() => {
    if (!selected) setSelectedID(null)
  }, [selected])

  const hasAdminFilter = Boolean(
    String(adminSearchKeyword || '').trim() ||
    adminStatusFilter !== ADMIN_STATUS_FILTERS.ALL
  )

  useEffect(() => {
    const totalPages = Math.max(
      1,
      Math.ceil(filteredAdmins.length / tablePagination.pageSize)
    )
    if (tablePagination.current <= totalPages) {
      return
    }
    setTablePagination((prev) => ({
      ...prev,
      current: totalPages,
    }))
  }, [filteredAdmins.length, tablePagination])

  const closeCreateModal = () => {
    dispatchAdminDialog({ type: 'close' })
    createForm.resetFields()
  }

  const openCreateModal = () => {
    if (!canCreateUsers) return
    createForm.setFieldsValue({ role_keys: [] })
    dispatchAdminDialog({
      type: 'open',
      kind: PERMISSION_CENTER_ADMIN_DIALOG.CREATE,
    })
  }

  const openEditModal = (admin) => {
    if (!admin || admin.is_super_admin) {
      return
    }
    const blockReason = canAssignUserRoles
      ? getRoleAssignmentBlockReason({
          currentAdmin,
          targetAdmin: admin,
          roles,
          isProduction: IS_PRODUCTION_BUILD,
        })
      : '当前账号不能分配岗位'
    if (blockReason) {
      message.info(blockReason)
      return
    }
    roleForm.setFieldsValue({ role_keys: roleKeysForAdmin(admin) })
    dispatchAdminDialog({
      type: 'open',
      kind: PERMISSION_CENTER_ADMIN_DIALOG.EDIT_ROLES,
      admin,
    })
  }

  const closeEditModal = () => {
    dispatchAdminDialog({ type: 'close' })
    roleForm.resetFields()
  }

  const busy = loading || saving || creating || statusUpdatingAdminID != null
  const actionBlockReason = (admin) => {
    if (!admin) return '请先选择一个员工账号'
    if (busy) return '当前操作完成后可继续'
    const status = getAdminAccountStatus(admin)
    if (!status) return '账号状态尚未完整加载，请刷新后再操作'
    if (status === ADMIN_ACCOUNT_STATUS.REVOKED) {
      return '已注销账号不可恢复，如需重新使用，请创建新账号'
    }
    return ''
  }
  const profileBlockReason = (admin) =>
    actionBlockReason(admin) ||
    getAdminProfileTargetBlockReason({ currentAdmin, targetAdmin: admin, roles })

  const openProfileModal = (admin) => {
    if (!canManageUsers) return
    const reason = profileBlockReason(admin)
    if (reason) {
      message.info(reason)
      return
    }
    profileForm.setFieldsValue({
      display_name: admin.display_name || '',
      phone: admin.phone || '',
    })
    dispatchAdminDialog({
      type: 'open',
      kind: PERMISSION_CENTER_ADMIN_DIALOG.EDIT_PROFILE,
      admin,
    })
  }

  const closeProfileModal = () => {
    dispatchAdminDialog({ type: 'close' })
    profileForm.resetFields()
  }

  const openResetModal = (admin) => {
    const accountStatus = getAdminAccountStatus(admin)
    if (
      !admin ||
      admin.is_super_admin ||
      !accountStatus ||
      accountStatus === ADMIN_ACCOUNT_STATUS.REVOKED
    ) {
      return
    }
    const blockReason = getAdminControlTargetBlockReason({
      currentAdmin,
      targetAdmin: admin,
      roles,
    })
    if (blockReason) {
      message.info(blockReason)
      return
    }
    dispatchAdminDialog({
      type: 'open',
      kind: PERMISSION_CENTER_ADMIN_DIALOG.RESET_PASSWORD,
      admin,
    })
  }

  const createAdmin = async (values) => {
    if (!canCreateUsers) return
    setCreating(true)
    try {
      const payload = {
        display_name: String(values.display_name || '').trim(),
        username: String(values.username || '').trim(),
        password: values.password,
        phone: String(values.phone || '').trim(),
        role_keys: canAssignUserRoles
          ? normalizeStringList(values.role_keys || [])
          : [],
      }
      const result = await adminRpc.call('create', payload)
      const createdAdmin = result?.data?.admin
      message.success(
        createdAdmin?.username
          ? `${formatAdminIdentity(createdAdmin)} 已创建`
          : '员工账号已创建'
      )
      closeCreateModal()
      setSelectedID(null)
      setTablePagination((prev) =>
        nextPermissionCenterAdminPagination(prev, 'create')
      )
      await loadData()
    } catch (err) {
      message.error(getActionErrorMessage(err, '创建员工账号'))
    } finally {
      setCreating(false)
    }
  }

  const saveAdminRoles = async (values) => {
    if (!editingAdmin?.id) {
      return
    }
    const blockReason = canAssignUserRoles
      ? getRoleAssignmentBlockReason({
          currentAdmin,
          targetAdmin: editingAdmin,
          roles,
          isProduction: IS_PRODUCTION_BUILD,
        })
      : '当前账号不能分配岗位'
    if (blockReason) {
      message.info(blockReason)
      return
    }
    setSaving(true)
    try {
      await adminRpc.call('set_roles', {
        id: editingAdmin.id,
        role_keys: normalizeStringList(values.role_keys),
      })
      message.success('员工岗位已更新')
      closeEditModal()
      await loadData()
    } catch (err) {
      message.error(getActionErrorMessage(err, '更新员工岗位'))
    } finally {
      setSaving(false)
    }
  }

  const saveAdminProfile = async (values) => {
    const accountStatus = getAdminAccountStatus(profileAdmin)
    if (
      !profileAdmin?.id ||
      !accountStatus ||
      accountStatus === ADMIN_ACCOUNT_STATUS.REVOKED
    ) {
      return
    }
    const nextDisplayName = String(values.display_name || '').trim()
    const nextPhone = String(values.phone || '').trim()
    if (
      nextDisplayName === String(profileAdmin.display_name || '').trim() &&
      nextPhone === String(profileAdmin.phone || '').trim()
    ) {
      closeProfileModal()
      return
    }
    setSaving(true)
    try {
      await adminRpc.call('set_profile', {
        id: profileAdmin.id,
        display_name: nextDisplayName,
        phone: nextPhone,
      })
      if (Number(outletContext.adminProfile?.id) === Number(profileAdmin.id)) {
        await outletContext.refreshAdminProfile?.()
      }
      message.success('员工资料已更新')
      closeProfileModal()
      await loadData()
    } catch (err) {
      message.error(getActionErrorMessage(err, '更新员工资料'))
    } finally {
      setSaving(false)
    }
  }

  const applyAdminStatus = async (values) => {
    const admin = statusActionAdmin
    const disabled = statusActionDisabled
    const accountStatus = getAdminAccountStatus(admin)
    if (
      !admin?.id ||
      admin.is_super_admin ||
      !accountStatus ||
      accountStatus === ADMIN_ACCOUNT_STATUS.REVOKED ||
      isSameAdminAccount(currentAdmin, admin)
    ) {
      if (isSameAdminAccount(currentAdmin, admin)) {
        message.info('当前登录账号不能临时停用自己')
      }
      return
    }
    const controlTargetBlockReason = getAdminControlTargetBlockReason({
      currentAdmin,
      targetAdmin: admin,
      roles,
    })
    if (controlTargetBlockReason) {
      message.info(controlTargetBlockReason)
      return
    }

    setStatusUpdatingAdminID(admin.id)
    try {
      await adminRpc.call('set_disabled', {
        id: admin.id,
        disabled,
        reason: String(values?.reason || '').trim(),
      })
      message.success(
        disabled
          ? `已临时停用 ${formatAdminIdentity(admin)}`
          : `已启用 ${formatAdminIdentity(admin)}`
      )
      await loadData()
      dispatchAdminDialog({ type: 'close' })
      statusForm.resetFields()
    } catch (err) {
      message.error(getActionErrorMessage(err, '更新员工账号状态'))
    } finally {
      setStatusUpdatingAdminID(null)
    }
  }

  const onToggleAdminStatus = (admin) => {
    const accountStatus = getAdminAccountStatus(admin)
    if (!accountStatus || accountStatus === ADMIN_ACCOUNT_STATUS.REVOKED) {
      message.info('账号状态尚未完整加载，请刷新后再操作')
      return
    }
    const controlTargetBlockReason = getAdminControlTargetBlockReason({
      currentAdmin,
      targetAdmin: admin,
      roles,
    })
    if (controlTargetBlockReason) {
      message.info(controlTargetBlockReason)
      return
    }
    if (isSameAdminAccount(currentAdmin, admin)) {
      message.info('当前登录账号不能临时停用自己')
      return
    }
    const nextDisabled = accountStatus === ADMIN_ACCOUNT_STATUS.ACTIVE
    statusForm.setFieldsValue({ reason: '' })
    dispatchAdminDialog({
      type: 'open',
      kind: PERMISSION_CENTER_ADMIN_DIALOG.CHANGE_STATUS,
      admin,
      statusDisabled: nextDisabled,
    })
  }

  const revokeAdminAccount = async (values) => {
    if (!revokingAdmin?.id) return
    const accountStatus = getAdminAccountStatus(revokingAdmin)
    if (!accountStatus || accountStatus === ADMIN_ACCOUNT_STATUS.REVOKED) {
      message.info('该账号已经注销或状态尚未刷新，不能重复办理注销')
      return
    }
    const controlTargetBlockReason = getAdminControlTargetBlockReason({
      currentAdmin,
      targetAdmin: revokingAdmin,
      roles,
    })
    if (controlTargetBlockReason) {
      message.info(controlTargetBlockReason)
      return
    }
    if (isSameAdminAccount(currentAdmin, revokingAdmin)) {
      message.info('当前登录账号不能办理自己的离职注销')
      return
    }
    setSaving(true)
    try {
      const result = await adminRpc.call('revoke', {
        id: revokingAdmin.id,
        reason: String(values?.reason || '').trim(),
      })
      const released = Number(result?.data?.released_task_count || 0)
      message.success(
        released > 0
          ? `账号已注销，${released} 项未完成待办已退回原岗位`
          : '账号已注销并保留历史记录'
      )
      dispatchAdminDialog({ type: 'close' })
      revokeForm.resetFields()
      await loadData()
    } catch (err) {
      message.error(getActionErrorMessage(err, '注销员工账号'))
    } finally {
      setSaving(false)
    }
  }

  const { tableColumns, openColumnOrder, columnOrderModal } = useBusinessColumnOrder({
    adminProfile: outletContext?.adminProfile || currentAdmin,
    moduleKey: 'system-employee-accounts',
    moduleTitle: '员工账号',
    columns: accountColumns,
  })
  const selectedCount = selected ? 1 : 0
  const status = getAdminAccountStatus(selected)
  const suspended = status === ADMIN_ACCOUNT_STATUS.SUSPENDED
  const revoked = status === ADMIN_ACCOUNT_STATUS.REVOKED
  const ownAccount = isSameAdminAccount(currentAdmin, selected)
  const target = { currentAdmin, targetAdmin: selected, roles }
  const blockReason = actionBlockReason(selected)
  const controlReason = blockReason || getAdminControlTargetBlockReason(target)
  const actions = [
    {
      label: '修改资料',
      icon: recordActionIcons.edit,
      role: 'edit',
      visible: canManageUsers,
      reason: profileBlockReason(selected),
      run: () => openProfileModal(selected),
    },
    {
      label: '分配岗位',
      icon: recordActionIcons.assignRoles,
      visible: canAssignUserRoles,
      reason: blockReason || getRoleAssignmentBlockReason({
        ...target, isProduction: IS_PRODUCTION_BUILD,
      }),
      run: () => openEditModal(selected),
    },
    {
      label: '重置密码',
      icon: recordActionIcons.resetPassword,
      visible: canManageUsers,
      reason: controlReason,
      run: () => openResetModal(selected),
    },
    {
      label: suspended ? '启用' : '临时停用',
      icon: suspended ? recordActionIcons.enable : recordActionIcons.disable,
      role: 'secondary',
      visible: canDisableUsers,
      reason: controlReason || (ownAccount ? '当前登录账号不能停用自己' : ''),
      run: () => onToggleAdminStatus(selected),
    },
    {
      label: '离职注销',
      icon: recordActionIcons.revokeAccount,
      role: 'danger',
      visible: canRevokeUsers,
      reason: controlReason || (ownAccount ? '当前登录账号不能办理自己的离职注销' : ''),
      run: () => {
        revokeForm.resetFields()
        dispatchAdminDialog({
          type: 'open',
          kind: PERMISSION_CENTER_ADMIN_DIALOG.REVOKE,
          admin: selected,
        })
      },
    },
  ].filter((action) => action.visible)
  const selectable = canReadUsers && actions.length > 0
  const canOpenProfile = canManageUsers && !busy

  const accountToolbar = (
    <BusinessOperationPanel
      compact
      filters={
        <>
          <BusinessStatusFilter
            inline
            aria-label="账号状态"
            options={adminStatusOptions}
            value={adminStatusFilter === ADMIN_STATUS_FILTERS.ALL ? '' : adminStatusFilter}
            counts={Object.fromEntries(
              adminStatusOptions.map(({ value }) => [value, accountsByStatus[value].length])
            )}
            allCount={accountsByStatus[ADMIN_STATUS_FILTERS.ALL].length}
            countUnit="个"
            loading={loading}
            disabled={!canReadUsers}
            showCounts={canReadUsers}
            onChange={(value) => {
              setSelectedID(null)
              setAdminStatusFilter(value || ADMIN_STATUS_FILTERS.ALL)
              resetBusinessPaginationCurrent(setTablePagination)
            }}
          />
          <BusinessSearchInput
            aria-label="搜索员工账号"
            value={adminSearchKeyword}
            placeholder="搜员工"
            searchHint="可搜索：姓名、员工账号、手机号、岗位"
            disabled={!canReadUsers}
            onSearch={(value) => {
              setSelectedID(null)
              setAdminSearchKeyword(value)
              resetBusinessPaginationCurrent(setTablePagination)
            }}
          />
        </>
      }
      actions={
        canReadUsers ? (
          <>
            {hasAdminFilter ? (
              <Text type="secondary" role="status">
                命中 {filteredAdmins.length}/{admins.length} 个员工账号
              </Text>
            ) : null}
            <BusinessListToolbarActions showExport={false} onOpenColumnOrder={openColumnOrder} />
          </>
        ) : null
      }
      primaryAction={canCreateUsers && (
        <ToolbarButton
          icon={<PlusOutlined aria-hidden="true" />}
          className="erp-business-list-toolbar__primary-action"
          type="primary"
          onClick={openCreateModal}
        >
          创建员工账号
        </ToolbarButton>
      )}
    >
      {selectable ? (
        <SelectionActionBar
          embedded
          selectedCount={selectedCount}
          selectedLabel={selected && formatAdminIdentity(selected)}
          summaryItems={revoked ? [{ label: '已注销', value: '不可恢复，如需使用请创建新账号' }] : []}
        >
          <SelectionClearAction
            selectedCount={selectedCount}
            selectionLabel="员工账号"
            onClear={() => setSelectedID(null)}
          />
          {actions.map(({ label, icon, role = 'action', reason, run }) => (
            <BusinessActionTooltip key={label} disabled={Boolean(reason)} disabledReason={reason}>
              <Button
                size="small"
                icon={icon}
                danger={role === 'danger'}
                data-business-action-group="business"
                data-business-action-role={role}
                disabled={Boolean(reason)}
                onClick={run}
              >
                {label}
              </Button>
            </BusinessActionTooltip>
          ))}
        </SelectionActionBar>
      ) : null}
    </BusinessOperationPanel>
  )

  const adminAccountTab = canReadUsers ? (
    <BusinessDataTable
      rowKey="id"
      columns={tableColumns}
      dataSource={filteredAdmins}
      loading={loading}
      rowSelection={selectable ? {
        type: 'radio',
        selectedRowKeys: selected ? [selected.id] : [],
        onChange: ([id]) => setSelectedID(id ?? null),
        getCheckboxProps: (record) => ({ 'aria-label': `选择${formatAdminIdentity(record)}` }),
      } : undefined}
      onRow={selectable ? (record) => ({
        onClick: () => setSelectedID(record.id),
        title: canOpenProfile && !profileBlockReason(record)
          ? '单击选中，双击修改资料'
          : '单击选中',
      }) : undefined}
      onOpenRecord={canOpenProfile ? openProfileModal : undefined}
      pagination={createBusinessTablePagination({
        pagination: tablePagination,
        total: filteredAdmins.length,
        onChange: (current, pageSize) => {
          setSelectedID(null)
          setTablePagination({ current, pageSize })
        },
      })}
      emptyDescription={hasAdminFilter ? '没有匹配的员工账号' : '暂无员工账号'}
    />
  ) : (
    <Empty state="denied" description="无权查看员工账号" detail="请联系管理员核对权限。" />
  )
  useEffect(() => {
    if (!filterRequest) return
    setSelectedID(null)
    setAdminSearchKeyword(filterRequest.keyword)
    setAdminStatusFilter(ADMIN_STATUS_FILTERS.ALL)
    resetBusinessPaginationCurrent(setTablePagination)
  }, [filterRequest])
  return (
    <>
      <BusinessPageLayout>
        {accountToolbar}
        {adminAccountTab}
        {canReadUsers ? columnOrderModal : null}
      </BusinessPageLayout>
      <BusinessFormPage
        container={editorContainer}
        form={createForm}
        title="创建员工账号"
        open={canCreateUsers && createModalOpen}
        onCancel={closeCreateModal}
        onOk={() => createAdmin(createForm.getFieldsValue())}
        confirmLoading={creating}
        okText="创建"
      >
        <BusinessForm
          form={createForm}
          name="employee-create"
          className="erp-business-action-form"
          layout="vertical"
          onFinish={createAdmin}
          disabled={creating}
        >
          <EmployeeFields duplicates={createDuplicateNameAdmins} />
          <BusinessFormSection title="登录与岗位" fieldLayout="adaptive">
            <Form.Item
              label="账号"
              name="username"
              extra={`${ADMIN_USERNAME_RULE_TEXT}；操作记录归属此登录账号。`}
              validateFirst
              rules={[
                { required: true, message: '请输入员工账号' },
                {
                  validator: (_, value) => {
                    const validationMessage =
                      getAdminUsernameValidationMessage(value)
                    return validationMessage
                      ? Promise.reject(new Error(validationMessage))
                      : Promise.resolve()
                  },
                },
              ]}
            >
              <Input
                placeholder="如 sales01"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={ADMIN_USERNAME_MAX_LENGTH}
              />
            </Form.Item>
            <Form.Item
              label="初始密码"
              name="password"
              rules={[
                { required: true, message: '请输入初始密码' },
                adminPasswordPolicyRule(),
              ]}
            >
              <Input.Password {...employeePasswordInputProps} />
            </Form.Item>
            <RoleField options={roleOptions} disabled={!canAssignUserRoles} />
          </BusinessFormSection>
        </BusinessForm>
      </BusinessFormPage>
      <BusinessFormModal
        title={editingAdmin ? `分配岗位：${formatAdminIdentity(editingAdmin)}` : '分配岗位'}
        open={editModalOpen}
        form={roleForm}
        dirty={rolesChanged}
        onCancel={closeEditModal}
        onOk={() => saveAdminRoles(roleForm.getFieldsValue())}
        confirmLoading={saving}
        okText="保存"
        cancelText="取消"
        forceRender
      >
        <BusinessForm
          name="employee-roles"
          form={roleForm}
          className="erp-business-action-form"
          layout="vertical"
          onFinish={saveAdminRoles}
          disabled={saving}
        >
          <RoleField options={roleOptions} disabled={!canAssignUserRoles} />
        </BusinessForm>
      </BusinessFormModal>
      <BusinessFormPage
        container={editorContainer}
        form={profileForm}
        title={profileAdmin ? `修改资料：${formatAdminIdentity(profileAdmin)}` : '修改员工资料'}
        open={profileModalOpen}
        onCancel={closeProfileModal}
        onOk={() => saveAdminProfile(profileForm.getFieldsValue())}
        confirmLoading={saving}
        okText="保存资料"
      >
        <BusinessForm
          name="employee-profile"
          form={profileForm}
          className="erp-business-action-form"
          layout="vertical"
          onFinish={saveAdminProfile}
          disabled={saving}
        >
          <EmployeeFields editing duplicates={profileDuplicateNameAdmins} />
        </BusinessForm>
      </BusinessFormPage>
      <EmployeePasswordReset
        admin={resettingAdmin}
        superAdmin={currentAdmin?.is_super_admin === true}
        inputProps={employeePasswordInputProps}
        adminRpc={adminRpc}
        saving={saving}
        setSaving={setSaving}
        onClose={() => dispatchAdminDialog({ type: 'close' })}
        onReset={loadData}
      />
      <BusinessFormModal
        size="confirm"
        form={statusForm}
        title={statusActionDisabled ? '临时停用账号' : '恢复账号使用'}
        open={statusModalOpen}
        onCancel={() => {
          dispatchAdminDialog({ type: 'close' })
          statusForm.resetFields()
        }}
        onOk={() => statusForm.submit()}
        confirmLoading={statusUpdatingAdminID === statusActionAdmin?.id}
        maskClosable={statusUpdatingAdminID !== statusActionAdmin?.id}
        okText={statusActionDisabled ? '确认临时停用' : '确认启用'}
        cancelText="取消"
        forceRender
      >
        <Alert
          type={statusActionDisabled ? 'warning' : 'info'}
          showIcon
          message={
            statusActionDisabled
              ? `${formatAdminIdentity(statusActionAdmin)} 将立即无法继续访问后台`
              : `${formatAdminIdentity(statusActionAdmin)} 将恢复登录和原有岗位功能`
          }
        />
        <BusinessForm
          form={statusForm}
          name="employee-status"
          className="erp-business-action-form"
          layout="vertical"
          onFinish={applyAdminStatus}
          scrollToFirstError={{ focus: true }}
        >
          <Form.Item
            label="变更原因"
            name="reason"
            rules={
              statusActionDisabled
                ? [{ required: true, message: '请填写临时停用原因' }]
                : []
            }
          >
            <BusinessTextArea
              maxLength={255}
              showCount
              minRows={3}
              placeholder="填写调整原因"
            />
          </Form.Item>
        </BusinessForm>
      </BusinessFormModal>
      <BusinessFormModal
        size="confirm"
        form={revokeForm}
        title="离职注销账号"
        open={revokeModalOpen}
        onCancel={() => {
          dispatchAdminDialog({ type: 'close' })
          revokeForm.resetFields()
        }}
        onOk={() => revokeForm.submit()}
        confirmLoading={saving}
        maskClosable={!saving}
        okText="确认注销"
        okButtonProps={{ danger: true }}
        cancelText="取消"
        forceRender
      >
        <Alert
          type="warning"
          showIcon
          message={`将正式注销 ${formatAdminIdentity(revokingAdmin)}`}
          description="账号和历史操作记录会保留，未完成的个人待办将退回原负责岗位，供该岗位其他人员继续处理。注销不可恢复；如需该人员重新使用系统，必须创建新账号。"
        />
        <BusinessForm
          form={revokeForm}
          name="employee-revoke"
          className="erp-business-action-form"
          layout="vertical"
          onFinish={revokeAdminAccount}
          scrollToFirstError={{ focus: true }}
        >
          <Form.Item
            label="注销原因"
            name="reason"
            rules={[{ required: true, message: '请填写离职或注销原因' }]}
          >
            <BusinessTextArea
              maxLength={255}
              showCount
              minRows={3}
              placeholder="填写离职或注销原因"
            />
          </Form.Item>
        </BusinessForm>
      </BusinessFormModal>
    </>
  )
}
