import { Typography, Alert, Button, Tag } from 'antd'
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ReloadOutlined,
  SaveOutlined,
  BankOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
  FullscreenOutlined,
  FullscreenExitOutlined,
} from '@ant-design/icons'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Directory, { DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import { OverlayDialogOpenContext } from '@/common/components/overlay/OverlayScopeContext.mjs'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import { ToolbarButton } from '../business-list/BusinessListLayout.jsx'
import BusinessFormModal from '../business-list/BusinessFormModal.jsx'
import {
  IS_PRODUCTION_BUILD,
  READ_USER_PERMISSION,
  READ_ROLE_PERMISSION,
  READ_PERMISSION_PERMISSION,
  READ_CUSTOMER_CONFIG_PERMISSION,
  MANAGE_ROLE_PERMISSION,
  MANUAL_PERMISSION_EDIT,
  ROLE_NAVIGATION_VIEW_KEYS,
  buildPermissionSignature,
  getRoleWarehouseScope,
  buildWarehouseScopeSignature,
  getPermissionKey,
  permissionKeysForRole,
  hasPermission,
  buildPermissionGroups,
  permissionDifferences,
  permissionEdit,
  adminsForRole,
  summarizeRolePermissions,
} from './permissionCenterModel.mjs'
import {
  getPermissionCenterRoleKey as getRoleKey,
  getPermissionCenterRoleName as getRoleVisibleName,
  filterAssignableBusinessPermissions,
  getPermissionCenterRoleVersion,
  getMatchingRoleAccess,
  getRolePermissionReadOnlyReason,
  getRoleTypeLabel,
  isSystemRole,
  normalizeStringList,
  getPermissionLabel,
} from '../../utils/permissionCenterAccess.mjs'
import { RoleAssociatedAccounts } from './RoleAssociatedAccounts.jsx'
import {
  PermissionImpactMap,
  EffectiveRoleAccessOverview,
  NavigationPlacementOverview,
  DataScopeOverview,
  SensitiveFieldOverview,
} from './PermissionAccessOverview.jsx'
import { RolePermissionPolicyPanel } from './RolePermissionPolicyPanel.jsx'
import { readRolePermissionPolicy, constrainRolePermissionSelection } from '../../utils/rolePermissionPolicy.mjs'
import PermissionReviewDrawer from './PermissionReviewDrawer.jsx'
import { usePermissionFullscreen } from './usePermissionFullscreen.jsx'
import { RpcErrorCode } from '@/common/consts/errorCodes'
import { message, useModal } from '@/common/utils/antdApp'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isRpcAbortError } from '@/common/utils/jsonRpc'
import {
  buildLocalPermissionDraftAccess,
  getMenuPlacementMap,
  normalizePermissionMenuOptions,
  reconcilePermissionSelection,
} from '../../utils/permissionMenuProjection.mjs'
import { buildPermissionNavigationPlacement } from '../../utils/permissionNavigation.mjs'
import { ROLE_NAVIGATION_MODES } from '../../config/roleGuidedNavigation.mjs'

const { Text, Title } = Typography

function RoleNavigationPanel({ tab, active }) {
  // 首次打开才挂载表格，往返时保留筛选、展开和滚动位置。
  const [visited, setVisited] = useState(active)
  useEffect(() => {
    if (active) setVisited(true)
  }, [active])

  return (
    <div
      id={tab.panelId}
      role="tabpanel"
      aria-labelledby={tab.tabId}
      className={tab.panelClassName}
      hidden={!active}
      tabIndex={0}
    >
      {active || visited ? tab.content : null}
    </div>
  )
}

export function usePermissionRoleSettings({
  permissions,
  initialRoleKey = '',
  permissionMenuOptions,
  roles: allRoles,
  currentAdmin,
  warehouseScopeOptions,
  admins,
  beginLatestRequest,
  adminRpc,
  loadData,
  onOpenRoleAccounts,
  navigationMode = false,
  settingsVisible = true,
  setSaving,
  saving,
}) {
  const modal = useModal()
  const [detailView, setDetailView] = useState(null)
  const locatePermission = useRef(null)
  const pendingField = useRef(null)
  const [openPopover, setOpenPopover] = useState(null)
  const {
    fullscreen,
    fullscreenAriaModal,
    setFullscreen,
    enterFullscreen,
    workspaceRef,
    enterRef,
    exitRef,
  } = usePermissionFullscreen({
    enabled: settingsVisible,
    dismissPopup: () => {
      if (detailView) {
        setDetailView(null)
        return true
      }
      if (openPopover) {
        setOpenPopover(null)
        return true
      }
      return false
    },
  })
  const popoverProps = (key) => ({
    open: openPopover === key,
    onOpenChange: (open) =>
      setOpenPopover((current) =>
        open ? key : current === key ? null : current
      ),
  })
  const [effectiveRoleAccess, setEffectiveRoleAccess] = useState(null)

  const [effectiveRoleAccessLoading, setEffectiveRoleAccessLoading] =
    useState(false)

  const [permissionDraftAccess, setPermissionDraftAccess] = useState(null)

  const permissionDraftAccessRequestRef = useRef(0)

  const [permissionDraftAccessLoading, setPermissionDraftAccessLoading] =
    useState(false)

  const [permissionDraftAccessError, setPermissionDraftAccessError] =
    useState('')

  const [requestedRoleKey, setRequestedRoleKey] = useState(initialRoleKey)
  const roleDirectory = useRef(null)
  // 只限定岗位编辑器的目录，员工账号仍按服务端授权分配系统角色。
  const roles = useMemo(
    () => allRoles.filter((role) => !isSystemRole(role)),
    [allRoles]
  )

  const [roleDraft, setRoleDraft] = useState(null)

  const [roleSaveConflict, setRoleSaveConflict] = useState(null)

  const [roleNavigationViewKey, setRoleNavigationViewKey] = useState(
    ROLE_NAVIGATION_VIEW_KEYS.MENU
  )

  const assignablePermissions = useMemo(
    () =>
      filterAssignableBusinessPermissions(permissions, {
        isProduction: IS_PRODUCTION_BUILD,
      }),
    [permissions]
  )

  const assignablePermissionKeySet = useMemo(
    () => new Set(assignablePermissions.map(getPermissionKey)),
    [assignablePermissions]
  )

  const normalizedPermissionMenus = useMemo(
    () => normalizePermissionMenuOptions(permissionMenuOptions),
    [permissionMenuOptions]
  )

  const permissionGroups = useMemo(
    () =>
      buildPermissionGroups(assignablePermissions, normalizedPermissionMenus),
    [assignablePermissions, normalizedPermissionMenus]
  )

  const permissionDetailMap = useMemo(
    () => new Map(permissionGroups.flatMap((group) =>
      group.items.map((item) => [item.key, item])
    )),
    [permissionGroups]
  )

  const selectedRole =
    roles.find((role) => getRoleKey(role) === requestedRoleKey) ?? roles[0] ?? null
  const selectedRoleKey = getRoleKey(selectedRole)

  useLayoutEffect(() => {
    if (fullscreen || (!navigationMode && !settingsVisible)) return
    const item = roleDirectory.current?.querySelector('[aria-pressed="true"]')
    item?.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' })
  }, [selectedRoleKey, navigationMode, settingsVisible, fullscreen])

  const selectedRoleSavedPermissionKeys = useMemo(
    () =>
      permissionKeysForRole(selectedRole || {}).filter((permissionKey) =>
        assignablePermissionKeySet.has(permissionKey)
      ),
    [assignablePermissionKeySet, selectedRole]
  )

  const selectedRoleVersion = getPermissionCenterRoleVersion(selectedRole)

  const selectedRoleSavedWarehouseScope = useMemo(
    () => getRoleWarehouseScope(selectedRole || {}),
    [selectedRole]
  )

  // 未编辑时直接使用已保存设置，避免异步回填期间把空值或上一岗位误判为修改。
  // 版本冲突刷新需要保留用户草稿，其余刷新使用重新读取的岗位设置。
  const currentRoleDraft =
    selectedRole &&
    roleDraft &&
    (roleDraft.role === selectedRole ||
      (getRoleKey(roleDraft.role) === selectedRoleKey &&
        roleSaveConflict?.roleKey === selectedRoleKey))
      ? roleDraft
      : null

  const selectedRolePermissionKeys =
    currentRoleDraft?.permissionKeys ?? selectedRoleSavedPermissionKeys
  const draftPolicy = readRolePermissionPolicy({ ...selectedRole, permissions: selectedRolePermissionKeys })
  const rolePolicyInvalid = draftPolicy.registered && draftPolicy.outside.length > 0
  const selectedWarehouseScopeMode =
    currentRoleDraft?.warehouseScopeMode ??
    selectedRoleSavedWarehouseScope.mode
  const selectedWarehouseScopeIDs =
    currentRoleDraft?.warehouseScopeIDs ??
    selectedRoleSavedWarehouseScope.warehouseIds

  const changes = useMemo(
    () => permissionDifferences(
      selectedRoleSavedPermissionKeys,
      selectedRolePermissionKeys,
      currentRoleDraft?.edits
    ),
    [selectedRoleSavedPermissionKeys, selectedRolePermissionKeys, currentRoleDraft]
  )

  const changeRoleDraft = useCallback(
    (changes) => {
      if (!selectedRole) return
      setRoleDraft({
        ...currentRoleDraft,
        role: selectedRole,
        permissionKeys: selectedRolePermissionKeys,
        warehouseScopeMode: selectedWarehouseScopeMode,
        warehouseScopeIDs: selectedWarehouseScopeIDs,
        ...changes,
      })
    },
    [
      currentRoleDraft,
      selectedRole,
      selectedRolePermissionKeys,
      selectedWarehouseScopeMode,
      selectedWarehouseScopeIDs,
    ]
  )

  const rolePermissionsDirty = changes.size > 0

  const selectedRolePermissionSignature = useMemo(
    () => buildPermissionSignature(selectedRolePermissionKeys),
    [selectedRolePermissionKeys]
  )

  const roleDataScopeDirty =
    buildWarehouseScopeSignature(
      selectedWarehouseScopeMode,
      selectedWarehouseScopeIDs
    ) !==
    buildWarehouseScopeSignature(
      selectedRoleSavedWarehouseScope.mode,
      selectedRoleSavedWarehouseScope.warehouseIds
    )

  const roleConfigurationDirty = rolePermissionsDirty || roleDataScopeDirty

  const roleDataScopeInvalid =
    selectedWarehouseScopeMode === 'ASSIGNED' &&
    selectedWarehouseScopeIDs.length === 0

  const canReadEffectiveRoleAccess =
    hasPermission(currentAdmin, READ_ROLE_PERMISSION) &&
    hasPermission(currentAdmin, READ_PERMISSION_PERMISSION) &&
    hasPermission(currentAdmin, READ_CUSTOMER_CONFIG_PERMISSION)

  const warehouseScopeSelectOptions = useMemo(
    () =>
      warehouseScopeOptions
        .map((warehouse) => ({
          value: Number(warehouse?.id),
          label: [warehouse?.code, warehouse?.name].filter(Boolean).join(' · '),
          identity: { name: warehouse?.name || '', code: warehouse?.code || '' },
        }))
        .filter((option) => option.value > 0),
    [warehouseScopeOptions]
  )

  const localPermissionDraftAccess = useMemo(
    () =>
      buildLocalPermissionDraftAccess({
        menuOptions: normalizedPermissionMenus,
        permissionKeys: selectedRolePermissionKeys,
        roleKey: selectedRoleKey,
      }),
    [normalizedPermissionMenus, selectedRoleKey, selectedRolePermissionKeys]
  )

  const matchingPermissionDraftAccess =
    permissionDraftAccess?.roleKey === selectedRoleKey &&
    permissionDraftAccess?.signature === selectedRolePermissionSignature
      ? getMatchingRoleAccess(selectedRole, permissionDraftAccess.access)
      : null

  const roleAccessForCurrentDraft = rolePermissionsDirty
    ? matchingPermissionDraftAccess || localPermissionDraftAccess
    : getMatchingRoleAccess(selectedRole, effectiveRoleAccess)

  const roleAccessForCurrentDraftLoading = rolePermissionsDirty
    ? permissionDraftAccessLoading && !matchingPermissionDraftAccess
    : effectiveRoleAccessLoading

  const roleNavigationPlacement = useMemo(
    () =>
      buildPermissionNavigationPlacement({ access: roleAccessForCurrentDraft }),
    [roleAccessForCurrentDraft]
  )

  const permissionMenuPlacementByPath = useMemo(
    () => getMenuPlacementMap(roleNavigationPlacement),
    [roleNavigationPlacement]
  )

  const confirmDiscardRoleChanges = useCallback(
    ({ title, content, onDiscard, onKeepEditing, overlay }) => {
      if (!roleConfigurationDirty) {
        onDiscard?.()
        return
      }
      modal.confirm({
        maskClosable: true,
        getContainer: overlay === 'workspace' ? () => globalThis.document.body : undefined,
        centered: true,
        title,
        content,
        okText: '放弃修改',
        cancelText: '继续编辑',
        onOk: () => {
          setRoleDraft(null)
          setRoleSaveConflict(null)
          onDiscard?.()
        },
        onCancel: onKeepEditing,
      })
    },
    [modal, roleConfigurationDirty]
  )

  const roleSummaries = useMemo(
    () =>
      roles.map((role) => {
        const roleKey = getRoleKey(role)
        const rolePermissionKeys = permissionKeysForRole(role)
        const permissionSummary = summarizeRolePermissions(
          rolePermissionKeys,
          permissionDetailMap
        )
        return {
          key: roleKey,
          adminCount: adminsForRole(admins, roleKey).length,
          permissionSummary,
        }
      }),
    [admins, permissionDetailMap, roles]
  )

  const selectedRoleAdmins = useMemo(
    () => adminsForRole(admins, selectedRoleKey),
    [admins, selectedRoleKey]
  )

  const canReadUsers = hasPermission(currentAdmin, READ_USER_PERMISSION)

  const canManageRolePermissions = hasPermission(
    currentAdmin,
    MANAGE_ROLE_PERMISSION
  )

  const roleSettingsIncomplete = !selectedRoleVersion || !draftPolicy.registered
  const selectedRoleReadOnlyReason =
    getRolePermissionReadOnlyReason(selectedRole || {}, { currentAdmin }) ||
    (!draftPolicy.registered ? '岗位权限模板尚未核对，暂不支持调整。请刷新后重试。' : '') ||
    (!canManageRolePermissions ? '当前账号没有调整岗位设置的权限。' : '')

  const selectedRoleReadOnly = Boolean(selectedRoleReadOnlyReason)

  const selectedRoleConflict =
    roleSaveConflict?.roleKey === selectedRoleKey ? roleSaveConflict : null

  const editorDisabled = !selectedRoleKey || selectedRoleReadOnly || saving
  const saveDisabled = editorDisabled || !roleConfigurationDirty || roleDataScopeInvalid ||
    rolePolicyInvalid || Boolean(selectedRoleConflict && !selectedRoleConflict.refreshed)
  const openReview = () => setDetailView('review')

  const loadEffectiveRoleAccess = useCallback(
    async (roleKey) => {
      const request = beginLatestRequest('effective-role-access')
      const normalizedRoleKey = getRoleKey({ role_key: roleKey })
      if (!normalizedRoleKey || !canReadEffectiveRoleAccess) {
        setEffectiveRoleAccess(null)
        setEffectiveRoleAccessLoading(false)
        request.finish()
        return false
      }
      setEffectiveRoleAccessLoading(true)
      setEffectiveRoleAccess(null)
      try {
        const result = await adminRpc.call(
          'effective_role_access',
          {
            role_key: normalizedRoleKey,
          },
          { signal: request.signal }
        )
        if (!request.isCurrent()) {
          return false
        }
        setEffectiveRoleAccess(result?.data?.effective_access || null)
        return true
      } catch (err) {
        if (isRpcAbortError(err) || !request.isCurrent()) {
          return false
        }
        setEffectiveRoleAccess(null)
        message.error(getActionErrorMessage(err, '加载岗位最终权限'))
        return false
      } finally {
        if (request.isCurrent()) {
          setEffectiveRoleAccessLoading(false)
          request.finish()
        }
      }
    },
    [adminRpc, beginLatestRequest, canReadEffectiveRoleAccess]
  )

  const changeSelectedRolePermissions = (requestedPermissionKeys, reason = MANUAL_PERMISSION_EDIT) => {
    if (editorDisabled) return
    const result = reconcilePermissionSelection({
      previousKeys: selectedRolePermissionKeys,
      requestedKeys: requestedPermissionKeys,
      permissions: assignablePermissions,
      menuOptions: normalizedPermissionMenus,
    })
    const permissionKeys = constrainRolePermissionSelection(selectedRole, result.permissionKeys)
    const batch = permissionEdit(selectedRolePermissionKeys, permissionKeys, result, reason)
    if (!batch.length) return
    // 每项只保留最后一次调整的原因。当前批次另用于标出已联动回原值的入口。
    const edits = new Map(changes)
    for (const edit of batch) edits.set(edit.key, edit)
    const restored = buildPermissionSignature(permissionKeys) === buildPermissionSignature(selectedRoleSavedPermissionKeys)
    changeRoleDraft({
      permissionKeys,
      edits: restored ? undefined : edits,
      lastEdit: restored ? undefined : batch,
    })

    const notices = batch.filter((edit) => edit.triggerKey).map((edit) => {
      const label = getPermissionLabel(permissionDetailMap, edit.key)
      return edit.added ? `已同时开启「${label}」` : `已同时取消本页独有操作「${label}」`
    })
    if (notices.length) message.info(notices.join('；'))
  }

  const selectRoleTemplate = (roleKey) => {
    const nextRoleKey = getRoleKey({ role_key: roleKey })
    if (saving || !nextRoleKey || nextRoleKey === selectedRoleKey) {
      return
    }
    confirmDiscardRoleChanges({
      title: '放弃未保存的岗位调整？',
      content:
        '切换岗位会丢弃当前未保存的勾选结果。请先保存，或确认放弃本次调整。',
      onDiscard: () => {
        setRoleDraft(null)
        setRoleSaveConflict(null)
        setRequestedRoleKey(nextRoleKey)
      },
    })
  }

  const refreshConflictedRole = async () => {
    if (!selectedRoleConflict) return
    const loaded = await loadData()
    if (!loaded) return
    setRoleSaveConflict((current) =>
      current?.roleKey === selectedRoleKey
        ? { ...current, refreshed: true }
        : current
    )
  }

  const openSelectedRoleAdminAccounts = () => {
    confirmDiscardRoleChanges({
      title: '切换页面前要放弃未保存的修改吗？',
      content: '切换到员工账号后，当前岗位尚未保存的功能调整会丢失。',
      onDiscard: () => {
        setDetailView(null)
        onOpenRoleAccounts(selectedRole)
      },
    })
  }

  useEffect(() => {
    if (selectedRoleKey && selectedRoleKey !== requestedRoleKey) {
      setRequestedRoleKey(selectedRoleKey)
    }
  }, [requestedRoleKey, selectedRoleKey])

  useEffect(() => {
    loadEffectiveRoleAccess(selectedRoleKey)
  }, [loadEffectiveRoleAccess, selectedRoleKey, selectedRoleVersion])

  useEffect(() => {
    const requestID = permissionDraftAccessRequestRef.current + 1
    permissionDraftAccessRequestRef.current = requestID
    setPermissionDraftAccessError('')
    if (
      !rolePermissionsDirty ||
      !selectedRoleKey ||
      !canReadEffectiveRoleAccess
    ) {
      setPermissionDraftAccessLoading(false)
      if (!rolePermissionsDirty) {
        setPermissionDraftAccess(null)
      }
      return undefined
    }

    setPermissionDraftAccessLoading(true)
    const signature = selectedRolePermissionSignature
    const timer = window.setTimeout(async () => {
      try {
        const result = await adminRpc.call('effective_role_access', {
          role_key: selectedRoleKey,
          permission_keys: normalizeStringList(selectedRolePermissionKeys),
        })
        if (permissionDraftAccessRequestRef.current === requestID) {
          setPermissionDraftAccess({
            roleKey: selectedRoleKey,
            signature,
            access: result?.data?.effective_access || null,
          })
        }
      } catch (err) {
        if (permissionDraftAccessRequestRef.current === requestID) {
          setPermissionDraftAccessError(
            getActionErrorMessage(err, '核对岗位菜单草稿')
          )
        }
      } finally {
        if (permissionDraftAccessRequestRef.current === requestID) {
          setPermissionDraftAccessLoading(false)
        }
      }
    }, 180)

    return () => {
      window.clearTimeout(timer)
      if (permissionDraftAccessRequestRef.current === requestID) {
        permissionDraftAccessRequestRef.current += 1
      }
    }
  }, [
    adminRpc,
    canReadEffectiveRoleAccess,
    rolePermissionsDirty,
    selectedRoleKey,
    selectedRoleVersion,
    selectedRolePermissionKeys,
    selectedRolePermissionSignature,
  ])

  const saveRolePermissions = async () => {
    const expectedVersion = selectedRoleVersion
    if (saveDisabled || !expectedVersion) {
      if (selectedRoleReadOnlyReason) {
        message.info(selectedRoleReadOnlyReason)
      }
      return
    }
    setSaving(true)
    try {
      const result = await adminRpc.call('set_role_settings', {
        role_key: selectedRoleKey,
        permission_keys: normalizeStringList(selectedRolePermissionKeys),
        data_scopes: [
          {
            resource_type: 'warehouse',
            mode: selectedWarehouseScopeMode,
            resource_ids:
              selectedWarehouseScopeMode === 'ASSIGNED'
                ? selectedWarehouseScopeIDs
                : [],
          },
        ],
        navigation_mode: ROLE_NAVIGATION_MODES.RECOMMENDED,
        primary_menu_paths: [],
        secondary_menu_paths: [],
        expected_version: expectedVersion,
      })
      const nextVersion = Number(result?.data?.role?.version || 0)
      if (nextVersion !== expectedVersion + 1) {
        throw new Error('岗位版本回读失败')
      }
      setDetailView(null)
      message.success('岗位设置已更新，相关账号刷新后生效')
      setRoleSaveConflict(null)
      await loadData()
      await loadEffectiveRoleAccess(selectedRoleKey)
    } catch (err) {
      if (Number(err?.code) === RpcErrorCode.RESOURCE_VERSION_CONFLICT) {
        setDetailView(null)
        setRoleSaveConflict({
          roleKey: selectedRoleKey,
          refreshed: false,
        })
        message.warning(
          '该岗位已被其他人修改，当前勾选已保留，请刷新最新岗位后核对再保存'
        )
        return
      }
      message.error(getActionErrorMessage(err, '更新岗位设置'))
    } finally {
      setSaving(false)
    }
  }

  const navigationId = React.useId()
  const navigationTabs = [
    {
      value: ROLE_NAVIGATION_VIEW_KEYS.MENU,
      label: '实际菜单',
      panelClassName: 'erp-role-navigation-menu-tab',
      content: (
        <NavigationPlacementOverview
          access={roleAccessForCurrentDraft}
          roleKey={selectedRoleKey}
          dirty={rolePermissionsDirty}
          loading={roleAccessForCurrentDraftLoading}
        />
      ),
    },
    {
      value: ROLE_NAVIGATION_VIEW_KEYS.ACCESS,
      label: '页面访问',
      panelClassName: 'erp-role-access-tab',
      content: (
        <div className="erp-role-access-workspace">
          <EffectiveRoleAccessOverview
            access={roleAccessForCurrentDraft}
            loading={roleAccessForCurrentDraftLoading}
          />
          <section data-reading-group className="erp-role-permission-impact">
            <h3>功能与页面操作的对应关系</h3>
            <PermissionImpactMap
              permissions={[...permissionDetailMap.values()]}
              permissionKeys={selectedRolePermissionKeys}
            />
          </section>
        </div>
      ),
    },
  ].map((tab) => ({
    ...tab,
    tabId: `${navigationId}-tab-${tab.value}`,
    panelId: `${navigationId}-panel-${tab.value}`,
  }))
  const roleNavigationContent = navigationTabs.map((tab) => (
    <RoleNavigationPanel
      key={tab.value}
      tab={tab}
      active={roleNavigationViewKey === tab.value}
    />
  ))
  const roleTemplateTab = (
    <>
      <div className="erp-role-center-layout">
        <Directory
          ref={roleDirectory}
          className="erp-directory-list erp-role-center-sidebar"
          aria-label="岗位列表"
          title={<strong>岗位</strong>}
          actions={roles.length}
        >
          {roles.length === 0 ? (
            <Empty
              description="暂无业务岗位"
            />
          ) : (
            roles.map((role) => {
              const roleKey = getRoleKey(role)
              const summary =
                roleSummaries.find((item) => item.key === roleKey) || {}
              const selected = roleKey === selectedRoleKey
              return (
                <DirectoryItem
                  key={roleKey}
                  className="erp-directory-item--stacked erp-role-template-card"
                  aria-pressed={selected}
                  onClick={() => selectRoleTemplate(roleKey)}
                >
                  <span>{getRoleVisibleName(role)}</span>
                  <span className="erp-role-template-card__meta">
                    <Text type="secondary">
                      功能 {selected ? selectedRolePermissionKeys.length : summary.permissionSummary.total}
                      {canReadUsers
                        ? ` · 账号 ${summary.adminCount || 0}`
                        : ''}
                    </Text>
                    {role.disabled ? <Tag>已停用</Tag> : null}
                  </span>
                </DirectoryItem>
              )
            })
          )}
        </Directory>

        <section
          ref={workspaceRef}
          className={`erp-role-center-detail${fullscreen ? ' erp-role-center-detail--fullscreen' : ''}`}
          role={fullscreen ? 'dialog' : undefined}
          aria-modal={fullscreenAriaModal}
          aria-label={
            fullscreen
              ? `${getRoleVisibleName(selectedRole)}岗位设置`
              : undefined
          }
        >
          {selectedRole ? (
            <RolePermissionPolicyPanel
              key={selectedRoleKey}
              role={selectedRole}
              policy={draftPolicy}
              groups={permissionGroups}
              access={roleAccessForCurrentDraft}
              accessLoading={roleAccessForCurrentDraftLoading}
              placementByPath={permissionMenuPlacementByPath}
              permissionDetailMap={permissionDetailMap}
              value={selectedRolePermissionKeys}
              changes={changes}
              lastEdit={currentRoleDraft?.lastEdit}
              scopeDirty={roleDataScopeDirty}
              popoverProps={popoverProps}
              onReview={openReview}
              disabled={editorDisabled}
              onChange={changeSelectedRolePermissions}
              navigation={navigationMode ? roleNavigationContent : null}
              locateRef={locatePermission}
            >
              <div className="erp-role-center-detail__head">
                <div className="erp-role-center-detail__identity">
                  <Title level={5}>{getRoleVisibleName(selectedRole)}</Title>
                  <Text type="secondary">{getRoleTypeLabel(selectedRole)}</Text>
                  {selectedRoleReadOnly && <Tag>只读</Tag>}
                  <SupplementalHelp
                    label="菜单与操作"
                    aria-label={selectedRoleReadOnly ? '只读原因与菜单操作说明' : '菜单与操作说明'}
                    className="erp-permission-help-trigger"
                    {...popoverProps('help')}
                    placement="bottomRight"
                    popoverClassName="erp-permission-help-popover"
                    content={
                      <div className="erp-permission-help">
                        {selectedRoleReadOnly && <Text strong>{selectedRoleReadOnlyReason}</Text>}
                        <Text strong>菜单与操作</Text>
                        <Text>
                          查看类功能决定菜单是否出现；办理类功能决定进入页面后能做什么。
                        </Text>
                        <Text strong>操作如何生效</Text>
                        <Text>
                          岗位可用操作 = 系统允许 ∩ 模块已启用 ∩ 当前版本已开放
                          − 岗位撤销
                        </Text>
                        <Text type="secondary">
                          “∩”表示这些条件必须同时满足，“−”表示从结果中明确扣除。
                        </Text>
                        <Text type="secondary">
                          员工有多个岗位时，系统先分别计算每个岗位，再合并结果；某一岗位撤销的操作，不会删掉另一个岗位正式拥有的操作。
                        </Text>
                        <Text type="secondary">
                          具体办理时还会继续检查数据范围、负责岗位、单据状态和前置审批等条件。
                        </Text>
                        <Text type="secondary">
                          当前调整仅预览，保存岗位设置后生效。
                        </Text>
                      </div>
                    }
                  />
                  {navigationMode && (
                    <SlidingTabList
                      aria-label="岗位导航视图"
                      options={navigationTabs}
                      value={roleNavigationViewKey}
                      onChange={setRoleNavigationViewKey}
                    />
                  )}
                </div>
                <div
                  className="erp-role-center-tools"
                  role="group"
                  aria-label="岗位辅助设置"
                >
                  <ToolbarButton
                    icon={<BankOutlined aria-hidden="true" />}
                    onClick={() => setDetailView('scope')}
                  >
                    配置数据范围
                  </ToolbarButton>
                  <ToolbarButton
                    icon={<SafetyCertificateOutlined aria-hidden="true" />}
                    onClick={() => setDetailView('fields')}
                  >
                    查看敏感字段
                  </ToolbarButton>
                  <ToolbarButton
                    icon={<TeamOutlined aria-hidden="true" />}
                    onClick={() => setDetailView('accounts')}
                  >
                    关联账号
                    {canReadUsers ? `（${selectedRoleAdmins.length}）` : ''}
                  </ToolbarButton>
                </div>
                <div className="erp-role-center-actions">
                  <Text
                    className="erp-role-center-save-status"
                    type={roleDataScopeInvalid ? 'danger' : 'secondary'}
                    role="status"
                  >
                    {roleDataScopeInvalid
                      ? '请配置允许的仓库'
                      : roleConfigurationDirty
                        ? '有未保存调整'
                        : '当前设置已保存'}
                  </Text>
                  {fullscreen ? (
                    <ToolbarButton
                      ref={exitRef}
                      icon={<FullscreenExitOutlined aria-hidden="true" />}
                      onClick={() => setFullscreen(false)}
                    >
                      退出全屏
                    </ToolbarButton>
                  ) : !navigationMode ? (
                    <ToolbarButton
                      ref={enterRef}
                      icon={<FullscreenOutlined aria-hidden="true" />}
                      onClick={enterFullscreen}
                    >
                      {selectedRoleReadOnly ? '全屏查看' : '全屏编辑'}
                    </ToolbarButton>
                  ) : null}
                  <ToolbarButton
                    icon={<SaveOutlined aria-hidden="true" />}
                    type="primary"
                    className="erp-role-center-save"
                    loading={saving}
                    disabled={saveDisabled}
                    onClick={openReview}
                  >
                    保存岗位设置
                  </ToolbarButton>
                </div>
              </div>

              {selectedRoleConflict ? (
                <Alert
                  type="warning"
                  showIcon
                  message={
                    selectedRoleConflict.refreshed
                      ? '已载入最新岗位，当前勾选仍为你的草稿'
                      : '该岗位已被其他人修改'
                  }
                  description={
                    selectedRoleConflict.refreshed
                      ? '请核对当前勾选与最新岗位设置的差异，确认后可再次保存；页面没有覆盖你的草稿。'
                      : '当前勾选已经保留。请先刷新最新岗位资料，再核对并重新保存，避免覆盖他人的调整。'
                  }
                  action={
                    <Button
                      icon={<ReloadOutlined aria-hidden="true" />}
                      className="erp-action-button"
                      size="small"
                      onClick={refreshConflictedRole}
                    >
                      刷新并保留当前勾选
                    </Button>
                  }
                />
              ) : null}

              {roleSettingsIncomplete ? (
                <Alert type="warning" showIcon message={selectedRoleReadOnlyReason} />
              ) : null}

              {!navigationMode && permissionDraftAccessError ? (
                <Alert
                  type="warning"
                  showIcon
                  message="公司当前启用范围暂时核对失败"
                  description={`${permissionDraftAccessError}。当前显示的是草稿，实际可用范围待核对。`}
                />
              ) : null}
            </RolePermissionPolicyPanel>
          ) : (
            <Empty
              description="暂无业务岗位"
            />
          )}
        </section>
      </div>
      {/* 全屏时常规右栏已隔离，核对面板与数据范围弹窗都应在当前工作区上方打开。 */}
      <OverlayDialogOpenContext.Provider value={fullscreen || undefined}>
        <PermissionReviewDrawer
          open={detailView === 'review'}
          onClose={() => setDetailView(null)}
          roleName={getRoleVisibleName(selectedRole)}
          accountCount={canReadUsers ? selectedRoleAdmins.length : null}
          changes={changes}
          permissionDetailMap={permissionDetailMap}
          savedScope={selectedRoleSavedWarehouseScope}
          draftScope={{ mode: selectedWarehouseScopeMode, warehouseIds: selectedWarehouseScopeIDs }}
          scopeOptions={warehouseScopeSelectOptions}
          scopeDirty={roleDataScopeDirty}
          scopeInvalid={roleDataScopeInvalid}
          onRevert={({ key, added }) => changeSelectedRolePermissions(
            added ? selectedRolePermissionKeys.filter((item) => item !== key)
              : [...selectedRolePermissionKeys, key],
            '还原本项调整'
          )}
          onRevertScope={() => changeRoleDraft({
            warehouseScopeMode: selectedRoleSavedWarehouseScope.mode,
            warehouseScopeIDs: selectedRoleSavedWarehouseScope.warehouseIds,
          })}
          onReset={() => confirmDiscardRoleChanges({
            title: '还原本次全部调整？',
            content: '功能和仓库范围将恢复为已保存的设置。',
            onDiscard: () => setDetailView(null),
          })}
          onSave={saveRolePermissions}
          disabled={editorDisabled}
          saveDisabled={saveDisabled}
          saving={saving}
        />
      </OverlayDialogOpenContext.Provider>
      <BusinessFormModal
        afterClose={() => {
          if (pendingField.current) locatePermission.current?.(pendingField.current)
          pendingField.current = null
        }}
        title={
          detailView === 'scope'
            ? `数据范围 · ${getRoleVisibleName(selectedRole || {})}`
            : detailView === 'fields'
              ? `敏感字段 · ${getRoleVisibleName(selectedRole || {})}`
              : `关联账号 · ${getRoleVisibleName(selectedRole || {})}`
        }
        open={Boolean(detailView && detailView !== 'review')}
        onCancel={() => setDetailView(null)}
        footer={<Button onClick={() => setDetailView(null)}>关闭</Button>}
        size={detailView === 'scope' ? 'confirm' : 'localAction'}
        destroyOnHidden
      >
        {detailView === 'scope' ? (
          <DataScopeOverview
            mode={selectedWarehouseScopeMode}
            warehouseIds={selectedWarehouseScopeIDs}
            warehouseOptions={warehouseScopeSelectOptions}
            disabled={editorDisabled}
            onModeChange={(nextMode) => {
              changeRoleDraft({
                warehouseScopeMode: nextMode,
                warehouseScopeIDs:
                  nextMode === 'ASSIGNED' ? selectedWarehouseScopeIDs : [],
              })
            }}
            onWarehouseIdsChange={(warehouseScopeIDs) =>
              changeRoleDraft({ warehouseScopeIDs })
            }
          />
        ) : detailView === 'fields' ? (
          <SensitiveFieldOverview
            permissionKeys={selectedRolePermissionKeys}
            permissionDetailMap={permissionDetailMap}
            onLocate={navigationMode ? undefined : (key) => {
              pendingField.current = key
              setDetailView(null)
            }}
          />
        ) : detailView === 'accounts' ? (
          <RoleAssociatedAccounts
            admins={selectedRoleAdmins}
            currentRoleKey={selectedRoleKey}
            canReadUsers={canReadUsers}
            onOpenAdminAccounts={openSelectedRoleAdminAccounts}
          />
        ) : null}
      </BusinessFormModal>
    </>
  )
  return {
    roleConfigurationDirty,
    confirmDiscardRoleChanges,
    canReadUsers,
    canManageRolePermissions,
    roleTemplateTab,
  }
}
