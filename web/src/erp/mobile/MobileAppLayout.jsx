import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ReloadOutlined } from '@ant-design/icons'
import { Outlet, useNavigate } from 'react-router-dom'
import { recordActionIcons } from '../components/business-list/recordActionIcons.jsx'
import { RpcDomain } from '../../common/consts/rpcMethods.generated.mjs'
import {
  AUTH_SCOPE,
  getAuthMeta,
  getLoginPath,
  getStoredAdminProfile,
  getToken,
  logout,
  persistAuthMeta,
  mergeAdminERPPreferencesRead,
  subscribeAdminERPPreferences,
} from '@/common/auth/auth'
import { authBus } from '@/common/auth/authBus'
import { accountRequestSignal } from '@/common/api/accountSessions.mjs'
import AppShell from '@/common/components/layout/AppShell'
import { appAlert } from '@/common/components/modal/alertBridge'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { Loading } from '@/common/components/loading'
import { getActiveERPBrand } from '@/common/consts/brand'
import { ADMIN_BASE_PATH } from '@/common/utils/adminRpc'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { JsonRpc } from '@/common/utils/jsonRpc'
import { getEffectiveSession } from '../api/customerConfigApi.mjs'
import {
  ENTRY_TARGET,
  getEntryConfig,
  getEnabledMobileRoleKeys,
  hasDesktopEntryAccess,
  isMobileRoleEntryEnabled,
  rememberEntryChoice,
  resolveMobileTasksPath,
} from '../config/entryConfig.mjs'
import { useERPWorkspace } from '../context/ERPWorkspaceProvider'
import {
  attachEffectiveSessionToAdminProfile,
  attachUnavailableEffectiveSessionToAdminProfile,
  canMountCustomerRuntime,
  getAdminProfileSyncErrorAction,
  isTransientProfileSyncError,
  loadProfileSyncReadWithRetry,
  resolveEffectiveSessionCustomerKey,
} from '../utils/adminProfileSync.mjs'
import {
  getAllowedMobileRoleKeys,
  hasMobileRoleAccountPermission,
  hasMobileRolePermission,
  MOBILE_ALL_ROLES_KEY,
} from '../utils/mobileRolePermissions.mjs'
import { getRoleDisplayName } from '../utils/roleKeys.mjs'
import { PageLoadFeedbackBoundary, usePageLoadFeedback } from '../components/PageLoadFeedback.jsx'
import './mobileRoleTasks.css'

const PROFILE_BOOTSTRAP_RETRY_DELAYS_MS = [200, 600]
const PROFILE_SYNC_INTERVAL_MS = 60 * 1000

function MobileCustomerRuntimeBoundary({
  canReturnToEntries,
  handleBackToEntries,
  handleLogout,
  handleRetry,
  loggingOut,
  profileSyncing,
}) {
  return (
    <div
      className="mobile-role-runtime-boundary surface-panel bg-white text-slate-950 md:rounded-[28px] md:border md:border-slate-200 md:shadow-xl"
      data-mobile-customer-runtime-guard="true"
    >
      <section className="erp-mobile-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="text-sm font-semibold text-emerald-700">访问提示</div>
        <h1 className="mt-2 text-2xl font-semibold tracking-normal text-slate-950">
          暂时无法进入手机待办
        </h1>
        <p className="mt-3 text-base leading-7 text-slate-600">
          当前账号的工作范围尚未准备完成。您可以重新连接；如仍无法进入，
          请选择其他工作入口或联系管理员。
        </p>
        <div className="mt-5 flex flex-col gap-3">
          <button
            type="button"
            className="erp-icon-action rounded-xl bg-emerald-600 px-4 py-3 text-base font-semibold text-white disabled:cursor-wait disabled:opacity-60"
            onClick={handleRetry}
            disabled={profileSyncing || typeof handleRetry !== 'function'}
          >
            {recordActionIcons.reload}
            {profileSyncing ? '重新连接中' : '重新连接'}
          </button>
          {canReturnToEntries ? (
            <button
              type="button"
              className="erp-icon-action rounded-xl border border-slate-300 px-4 py-3 text-base font-semibold text-slate-700"
              onClick={handleBackToEntries}
            >
              {recordActionIcons.transfer}
              选择其他工作入口
            </button>
          ) : null}
          <button
            type="button"
            className="erp-icon-action rounded-xl border border-slate-300 px-4 py-3 text-base font-semibold text-slate-700"
            onClick={handleLogout}
            disabled={loggingOut || typeof handleLogout !== 'function'}
          >
            {recordActionIcons.logout}
            {loggingOut ? '退出中' : '退出登录'}
          </button>
        </div>
      </section>
    </div>
  )
}

function persistMobileAdminProfile(profile) {
  if (!profile) return
  persistAuthMeta(
    {
      user_id: profile.id,
      username: profile.username,
      display_name: profile.display_name,
      is_super_admin: profile.is_super_admin === true,
      roles: profile.roles || [],
      permissions: profile.permissions || [],
      menus: profile.menus || [],
      erp_preferences: profile.erp_preferences || { column_orders: {} },
    },
    AUTH_SCOPE.ADMIN
  )
}

function isCurrentStoredAdmin(profile) {
  const storedProfile = getStoredAdminProfile()
  return Boolean(
    storedProfile &&
      profile &&
      String(storedProfile.id || '') === String(profile.id || '')
  )
}

export default function MobileAppLayout({ legalNotice }) {
  return <PageLoadFeedbackBoundary><MobileAppContent legalNotice={legalNotice} /></PageLoadFeedbackBoundary>
}

function MobileAppContent({ legalNotice }) {
  const navigate = useNavigate()
  const { activeRole, activeRoleKey } = useERPWorkspace()
  const [loggingOut, setLoggingOut] = useState(false)
  const activeBrand = useMemo(() => getActiveERPBrand(), [])
  const [adminProfile, setAdminProfile] = useState(() =>
    getStoredAdminProfile()
  )
  useEffect(
    () =>
      subscribeAdminERPPreferences((profile) => {
        setAdminProfile((current) =>
          current &&
          current.id === profile.id &&
          JSON.stringify(current.erp_preferences) !==
            JSON.stringify(profile.erp_preferences)
            ? { ...current, erp_preferences: profile.erp_preferences }
            : current
        )
      }),
    []
  )
  const [profileSyncCompleted, setProfileSyncCompleted] = useState(false)
  const [profileSyncing, setProfileSyncing] = useState(false)
  const [profileSyncIssue, setProfileSyncIssue] = useState(false)
  const adminProfileRef = useRef(adminProfile)
  const profileSyncInFlightRef = useRef(null)
  const profileSyncGeneration = useRef(0)
  const profileSyncActiveRef = useRef(false)
  const profileInitialSyncStartedRef = useRef(false)
  const profileSessionUnavailableHandledRef = useRef(false)
  const entryConfig = useMemo(() => getEntryConfig(), [])
  const mobileRoleEntryAvailable =
    (Boolean(activeRole) || activeRoleKey === MOBILE_ALL_ROLES_KEY) &&
    isMobileRoleEntryEnabled(activeRoleKey, entryConfig)
  const mobileRoleAccountPermissionAllowed =
    mobileRoleEntryAvailable &&
    hasMobileRoleAccountPermission(adminProfile, activeRoleKey)
  const mobileRolePermissionAllowed =
    mobileRoleEntryAvailable &&
    hasMobileRolePermission(adminProfile, activeRoleKey)
  const allowedMobileRoleKeys = useMemo(
    () =>
      getAllowedMobileRoleKeys(
        adminProfile,
        getEnabledMobileRoleKeys(entryConfig)
      ),
    [adminProfile, entryConfig]
  )
  const mobileRoleOptions = useMemo(() => allowedMobileRoleKeys.map((roleKey) => ({
    value: roleKey,
    label: roleKey === MOBILE_ALL_ROLES_KEY ? '全部岗位' : getRoleDisplayName(roleKey, '岗位'),
  })), [allowedMobileRoleKeys])
  const customerRuntimeAvailable = canMountCustomerRuntime(adminProfile)
  const shouldBlockMissingCustomerRuntime =
    profileSyncCompleted &&
    mobileRoleAccountPermissionAllowed &&
    !customerRuntimeAvailable
  const canUseCurrentMobileRole =
    mobileRolePermissionAllowed && customerRuntimeAvailable
  const canEnterDesktop = hasDesktopEntryAccess(adminProfile, entryConfig)
  const canReturnToEntries = canEnterDesktop || allowedMobileRoleKeys.length > 1
  const authRpc = useMemo(
    () =>
      new JsonRpc({
        url: RpcDomain.AUTH,
        basePath: ADMIN_BASE_PATH,
        authScope: AUTH_SCOPE.ADMIN,
      }),
    []
  )
  const adminRpc = useMemo(
    () =>
      new JsonRpc({
        url: RpcDomain.ADMIN,
        basePath: ADMIN_BASE_PATH,
        authScope: AUTH_SCOPE.ADMIN,
      }),
    []
  )

  const loadProfile = useCallback(
    ({ showLoading = false } = {}) => {
      if (profileSyncInFlightRef.current) {
        return profileSyncInFlightRef.current
      }

      const syncToken = getToken(AUTH_SCOPE.ADMIN)
      const generation = ++profileSyncGeneration.current
      const preferencesBeforeRead = getAuthMeta(
        AUTH_SCOPE.ADMIN,
        'erp_preferences'
      )
      const isCurrentSync = () =>
        profileSyncActiveRef.current && profileSyncGeneration.current === generation &&
        getToken(AUTH_SCOPE.ADMIN) === syncToken
      const syncPromise = (async () => {
        if (showLoading) {
          setProfileSyncCompleted(false)
        }
        setProfileSyncing(true)

        try {
          const bootstrapRetryDelays = showLoading
            ? PROFILE_BOOTSTRAP_RETRY_DELAYS_MS
            : []
          const result = await loadProfileSyncReadWithRetry(
            () => adminRpc.call('me', {}),
            { retryDelaysMs: bootstrapRetryDelays, isCurrent: isCurrentSync }
          )
          if (!isCurrentSync()) return

          let nextProfile = result?.data || null
          if (!nextProfile) {
            throw new Error('Admin profile missing')
          }

          let nextSyncIssue = false
          const customerKey = resolveEffectiveSessionCustomerKey(activeBrand)
          if (!customerKey) {
            nextProfile =
              attachUnavailableEffectiveSessionToAdminProfile(nextProfile)
          } else {
            try {
              const effectiveSession = await loadProfileSyncReadWithRetry(
                () => getEffectiveSession({ customer_key: customerKey }),
                { retryDelaysMs: bootstrapRetryDelays, isCurrent: isCurrentSync }
              )
              if (!isCurrentSync()) return
              nextProfile = attachEffectiveSessionToAdminProfile(
                nextProfile,
                effectiveSession
              )
            } catch (sessionError) {
              if (!isCurrentSync()) return
              if (
                getAdminProfileSyncErrorAction(sessionError, {
                  hasCachedProfile: Boolean(adminProfileRef.current),
                }) === 'reauth'
              ) {
                throw sessionError
              }
              console.warn(
                '手机待办工作范围刷新失败，保留上次有效范围',
                sessionError
              )
              nextSyncIssue = true
              const cachedSession =
                adminProfileRef.current?.effective_session || null
              nextProfile =
                isTransientProfileSyncError(sessionError) &&
                canMountCustomerRuntime(adminProfileRef.current)
                  ? attachEffectiveSessionToAdminProfile(
                      nextProfile,
                      cachedSession
                    )
                  : attachUnavailableEffectiveSessionToAdminProfile(nextProfile)
            }
          }

          if (!isCurrentSync()) return
          if (!isCurrentStoredAdmin(nextProfile)) {
            const currentStoredProfile = getStoredAdminProfile()
            const unavailableProfile = currentStoredProfile
              ? attachUnavailableEffectiveSessionToAdminProfile(
                  currentStoredProfile
                )
              : null
            adminProfileRef.current = unavailableProfile
            setAdminProfile(unavailableProfile)
            setProfileSyncIssue(true)
            return
          }
          nextProfile = {
            ...nextProfile,
            erp_preferences: mergeAdminERPPreferencesRead(
              nextProfile.erp_preferences,
              preferencesBeforeRead
            ),
          }
          persistMobileAdminProfile(nextProfile)
          adminProfileRef.current = nextProfile
          setAdminProfile(nextProfile)
          setProfileSyncIssue(nextSyncIssue)
          profileSessionUnavailableHandledRef.current = false
        } catch (error) {
          if (!isCurrentSync()) return
          const syncErrorAction = getAdminProfileSyncErrorAction(error, {
            hasCachedProfile: Boolean(adminProfileRef.current),
          })
          if (syncErrorAction === 'reauth') {
            if (profileSessionUnavailableHandledRef.current) return
            profileSessionUnavailableHandledRef.current = true
            logout(AUTH_SCOPE.ADMIN)
            adminProfileRef.current = null
            setAdminProfile(null)
            authBus.emitUnauthorized?.({
              from: {
                pathname: window.location.pathname,
                search: window.location.search,
                hash: window.location.hash,
              },
              message: getActionErrorMessage(error, '确认账号权限'),
              loginPath: getLoginPath(AUTH_SCOPE.ADMIN),
            })
            return
          }

          console.warn('手机待办账号权限刷新失败，保留上次有效信息', error)
          setProfileSyncIssue(true)
          const cachedProfile = adminProfileRef.current
          if (
            !cachedProfile ||
            !isTransientProfileSyncError(error) ||
            !canMountCustomerRuntime(cachedProfile)
          ) {
            const fallbackProfile = cachedProfile || getStoredAdminProfile()
            const unavailableProfile = fallbackProfile
              ? attachUnavailableEffectiveSessionToAdminProfile(fallbackProfile)
              : null
            adminProfileRef.current = unavailableProfile
            setAdminProfile(unavailableProfile)
          }
        } finally {
          if (isCurrentSync()) {
            setProfileSyncCompleted(true)
            setProfileSyncing(false)
          }
          if (profileSyncInFlightRef.current === syncPromise) {
            profileSyncInFlightRef.current = null
          }
        }
      })()

      profileSyncInFlightRef.current = syncPromise
      return syncPromise
    },
    [activeBrand, adminRpc]
  )

  useEffect(() => {
    profileSyncActiveRef.current = true
    if (!profileInitialSyncStartedRef.current) {
      profileInitialSyncStartedRef.current = true
      loadProfile({ showLoading: true })
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        loadProfile()
      }
    }

    const handleAccountChange = (event) => {
      if (event.storageArea && event.storageArea !== window.localStorage) return
      if (event.key !== null && event.key !== 'admin_access_token' && event.key !== 'admin_user_id') return
      // 另一页签重新登录时，先卸载旧账号的设备列表和改密表单，再读取本人资料。
      profileSyncGeneration.current += 1
      adminProfileRef.current = null
      profileSyncInFlightRef.current = null
      setAdminProfile(null)
      setProfileSyncCompleted(false)
      setLoggingOut(false)
      if (getToken(AUTH_SCOPE.ADMIN)) loadProfile({ showLoading: true })
      else navigate(getLoginPath(AUTH_SCOPE.ADMIN), { replace: true })
    }
    window.addEventListener('storage', handleAccountChange)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    const profileSyncTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadProfile()
      }
    }, PROFILE_SYNC_INTERVAL_MS)

    return () => {
      profileSyncActiveRef.current = false
      window.removeEventListener('storage', handleAccountChange)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.clearInterval(profileSyncTimer)
    }
  }, [loadProfile, navigate])

  useEffect(() => {
    adminProfileRef.current = adminProfile
  }, [adminProfile])

  useEffect(() => {
    if (!profileSyncCompleted || shouldBlockMissingCustomerRuntime) {
      return
    }
    if (canUseCurrentMobileRole) return
    if (!mobileRoleEntryAvailable) {
      navigate('/entry', { replace: true })
      return
    }
    const reason =
      allowedMobileRoleKeys.length > 0
        ? 'mobile-role-unavailable'
        : 'mobile-role-unassigned'
    navigate(`/entry?reason=${reason}`, {
      replace: true,
    })
  }, [
    activeRoleKey,
    canUseCurrentMobileRole,
    mobileRoleEntryAvailable,
    allowedMobileRoleKeys.length,
    navigate,
    profileSyncCompleted,
    shouldBlockMissingCustomerRuntime,
  ])

  const handleBackToEntries = () => {
    navigate('/entry?reason=mobile-runtime-unavailable', { replace: true })
  }

  const handleSwitchMobileRole = (roleKey, { replace = false } = {}) => {
    if (!allowedMobileRoleKeys.includes(roleKey)) return
    const path = resolveMobileTasksPath(roleKey)
    if (!path) return
    rememberEntryChoice(ENTRY_TARGET.MOBILE_TASKS)
    navigate(path, { replace })
  }

  const handleRetry = () =>
    loadProfile({ showLoading: !canMountCustomerRuntime(adminProfile) })

  const connectionFeedback = usePageLoadFeedback({
    error: profileSyncIssue && canUseCurrentMobileRole,
    retry: handleRetry,
    priority: 30,
  })

  const handleLogout = async () => {
    if (loggingOut) {
      return
    }

    const token = getToken(AUTH_SCOPE.ADMIN)
    let logoutUnconfirmed = false
    setLoggingOut(true)
    try {
      await authRpc.call('logout', {}, { signal: accountRequestSignal() })
    } catch {
      logoutUnconfirmed = true
    }
    if (token === getToken(AUTH_SCOPE.ADMIN)) {
      logout(AUTH_SCOPE.ADMIN)
      navigate('/admin-login', {
        replace: true,
        state: {
          from: {
            pathname: resolveMobileTasksPath(activeRoleKey) || '/entry',
          },
        },
      })
      // 登录守卫也可能重定向到登录页，退出结果须跨路由保留到本人确认。
      if (logoutUnconfirmed) {
        appAlert({
          title: '本机已退出',
          message: '暂未确认服务端登录是否结束。重新登录后可在“我的 → 登录设备”核对。',
          confirmText: '知道了',
        })
      }
    }
  }

  return (
    <AppShell className="px-0 py-0 md:px-8 md:py-4">
      <div
        className={`mobile-app-layout mx-auto w-full max-w-[430px] md:max-w-[920px] ${
          connectionFeedback.visible
            ? 'mobile-app-layout--sync-issue'
            : ''
        } ${adminProfile?.is_super_admin === true && canUseCurrentMobileRole ? 'mobile-app-layout--review' : ''}`}
      >
        {!profileSyncCompleted ? (
          <Loading
            title="正在准备手机待办"
            description="正在确认您的岗位权限和工作范围，请稍候..."
            className="loading-page--erp"
          />
        ) : shouldBlockMissingCustomerRuntime ? (
          <MobileCustomerRuntimeBoundary
            canReturnToEntries={canReturnToEntries}
            handleBackToEntries={handleBackToEntries}
            handleLogout={handleLogout}
            handleRetry={handleRetry}
            loggingOut={loggingOut}
            profileSyncing={profileSyncing}
          />
        ) : canUseCurrentMobileRole ? (
          <>
            {!profileSyncIssue ? legalNotice : null}
            {connectionFeedback.visible ? (
              <div
                className="mobile-role-sync-banner mx-3 mt-3 flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
                role="alert"
              >
                <span>连接暂未恢复，部分内容可能未更新，请重试。</span>
                <button
                  type="button"
                  className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2 font-semibold disabled:cursor-wait disabled:opacity-60"
                  onClick={connectionFeedback.retry}
                  disabled={profileSyncing || connectionFeedback.retrying}
                >
                  <ReloadOutlined aria-hidden="true" className="text-base" />
                  <span>{profileSyncing || connectionFeedback.retrying ? '连接中' : '重试'}</span>
                </button>
              </div>
            ) : null}
            {adminProfile?.is_super_admin !== true && allowedMobileRoleKeys.length > 1 ? (
              <div className="mobile-role-scope erp-mobile-controls">
                <AppSelect
                  aria-label="切换岗位任务端"
                  allowClear={false /* 不可清空：任务入口必须对应一个已授权岗位。 */}
                  value={activeRoleKey}
                  options={mobileRoleOptions}
                  onChange={(key) => handleSwitchMobileRole(key)}
                  showSearch
                  optionFilterProp="label"
                />
              </div>
            ) : null}
            <Outlet
              context={{
                adminProfile,
                canEnterDesktop,
                handleLogout,
                loggingOut,
                mobileRoleOptions,
                handleSwitchMobileRole,
              }}
            />
          </>
        ) : null}
      </div>
    </AppShell>
  )
}
