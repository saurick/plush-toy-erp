import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Card, Space } from 'antd'
import { DesktopOutlined, UnorderedListOutlined } from '@ant-design/icons'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { RpcDomain } from '../../common/consts/rpcMethods.generated.mjs'
import { AUTH_SCOPE, getStoredAdminProfile, logout } from '@/common/auth/auth'
import { getActiveERPBrand } from '@/common/consts/brand'
import { ADMIN_BASE_PATH } from '@/common/utils/adminRpc'
import { JsonRpc } from '@/common/utils/jsonRpc'
import {
  ENTRY_TARGET,
  ENTRY_TARGET_LABELS,
  getEnabledMobileRoleKeys,
  getEntryConfig,
  hasDesktopEntryAccess,
  rememberEntryChoice,
  resolveMobileTasksPath,
} from '../config/entryConfig.mjs'
import { getAllowedMobileRoleKeys } from '../utils/mobileRolePermissions.mjs'

export default function EntrySelectionPage({ legalNotice }) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { state } = useLocation()
  const confirmedDesktopSwitch = state?.confirmedDesktopSwitch === true
  const [loggingOut, setLoggingOut] = useState(false)
  const adminProfile = getStoredAdminProfile()
  const entryConfig = useMemo(() => getEntryConfig(), [])
  const activeBrand = useMemo(() => getActiveERPBrand(), [])
  const preferredTarget = searchParams.get('target')
  const entryReason = searchParams.get('reason')

  const desktopVisible =
    entryConfig.desktop === true &&
    hasDesktopEntryAccess(adminProfile, entryConfig)

  const allowedMobileRoleKeys = useMemo(
    () =>
      getAllowedMobileRoleKeys(
        adminProfile,
        getEnabledMobileRoleKeys(entryConfig)
      ),
    [adminProfile, entryConfig]
  )
  const mobileVisible =
    entryConfig.mobileTasks === true && allowedMobileRoleKeys.length > 0
  const defaultMobileRoleKey = allowedMobileRoleKeys[0] || ''
  const hasAnyEntry = desktopVisible || mobileVisible
  const authRpc = useMemo(
    () =>
      new JsonRpc({
        url: RpcDomain.AUTH,
        basePath: ADMIN_BASE_PATH,
        authScope: AUTH_SCOPE.ADMIN,
      }),
    []
  )

  const enterDesktop = useCallback(() => {
    rememberEntryChoice(ENTRY_TARGET.DESKTOP)
    navigate('/erp/dashboard', { replace: true })
  }, [navigate])

  const enterMobileRole = (roleKey) => {
    const path = resolveMobileTasksPath(roleKey)
    if (!path) {
      return
    }
    rememberEntryChoice(ENTRY_TARGET.MOBILE_TASKS)
    navigate(path, { replace: true })
  }

  const enterMobileTasks = () => {
    if (defaultMobileRoleKey) {
      enterMobileRole(defaultMobileRoleKey)
    }
  }

  const handleLogout = async () => {
    if (loggingOut) return
    setLoggingOut(true)
    try {
      await authRpc.call('logout')
    } catch (error) {
      console.warn('工作入口 logout 失败', error)
    } finally {
      logout(AUTH_SCOPE.ADMIN)
      navigate('/admin-login', { replace: true })
    }
  }

  useEffect(() => {
    if (confirmedDesktopSwitch && desktopVisible) {
      enterDesktop()
    } else if (preferredTarget === ENTRY_TARGET.MOBILE_TASKS && mobileVisible) {
      rememberEntryChoice(ENTRY_TARGET.MOBILE_TASKS)
      navigate(resolveMobileTasksPath(defaultMobileRoleKey), { replace: true })
    }
  }, [confirmedDesktopSwitch, desktopVisible, enterDesktop, defaultMobileRoleKey, mobileVisible, navigate, preferredTarget])

  if (confirmedDesktopSwitch && desktopVisible) return null

  return (
    <div className="erp-login-page erp-entry-page">
      <div className="erp-login-page__bg" />
      <Card variant="borderless" className="erp-login-card erp-entry-card">
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          {legalNotice}
          <div className="erp-login-logo">
            <span
              className="erp-admin-brand__logo-mark erp-login-logo__mark"
              aria-hidden="true"
            >
              {activeBrand.brandMark}
            </span>
            <h1 className="erp-login-logo__title">{activeBrand.companyName}</h1>
          </div>

          {!hasAnyEntry ? (
            <Alert
              type="warning"
              showIcon
              message="当前账号暂无可用入口"
              description="请联系管理员设置岗位和可用页面。"
            />
          ) : null}

          {entryReason === 'mobile-role-unavailable' ? (
            <Alert
              type="info"
              showIcon
              message="该岗位未向当前账号开放"
              description="登录状态已保留，请从下方选择当前账号可用的工作入口。"
            />
          ) : null}

          {entryReason === 'mobile-role-unassigned' ? (
            <Alert
              type="info"
              showIcon
              message="当前账号未分配业务岗位"
              description={`手机待办只向明确分配的业务岗位开放。您可以进入${ENTRY_TARGET_LABELS[ENTRY_TARGET.DESKTOP]}，或联系管理员分配业务岗位。`}
            />
          ) : null}

          {entryReason === 'mobile-runtime-unavailable' ? (
            <Alert
              type="info"
              showIcon
              message="手机待办暂时无法连接"
              description={`登录状态已保留，您可以选择${ENTRY_TARGET_LABELS[ENTRY_TARGET.DESKTOP]}或退出后联系管理员。`}
            />
          ) : null}

          {desktopVisible ? (
            <Button
              block
              size="large"
              icon={<DesktopOutlined aria-hidden="true" />}
              onClick={enterDesktop}
              className="erp-entry-card__button"
            >
              {ENTRY_TARGET_LABELS[ENTRY_TARGET.DESKTOP]}
            </Button>
          ) : null}

          {mobileVisible ? (
            <Button
              block
              size="large"
              icon={<UnorderedListOutlined aria-hidden="true" />}
              onClick={enterMobileTasks}
              className="erp-entry-card__button"
            >
              {ENTRY_TARGET_LABELS[ENTRY_TARGET.MOBILE_TASKS]}
            </Button>
          ) : null}

          <Button
            block
            size="large"
            onClick={handleLogout}
            loading={loggingOut}
            disabled={loggingOut}
          >
            退出登录
          </Button>
        </Space>
      </Card>
    </div>
  )
}
