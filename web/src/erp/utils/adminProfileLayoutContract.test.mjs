import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const erpRootDir = dirname(dirname(fileURLToPath(import.meta.url)))

function readERPLayoutSource() {
  return readFileSync(join(erpRootDir, 'components/ERPLayout.jsx'), 'utf8')
}

test('ERPLayout: 管理员 profile 后台同步调度合同', () => {
  const source = readERPLayoutSource()

  assert.match(source, /const PROFILE_SYNC_INTERVAL_MS = 60 \* 1000/u)
  assert.match(source, /const profileSyncInFlightRef = useRef\(null\)/u)
  assert.match(source, /const profileSyncActiveRef = useRef\(false\)/u)
  assert.match(source, /const profileInitialSyncStartedRef = useRef\(false\)/u)
  assert.match(
    source,
    /if \(profileSyncInFlightRef\.current\) \{\s*return profileSyncInFlightRef\.current\s*\}/u,
    'single-flight guard should return the in-flight profile sync promise'
  )
  assert.match(
    source,
    /const PROFILE_BOOTSTRAP_RETRY_DELAYS_MS = \[200, 600\]/u
  )
  assert.match(
    source,
    /loadProfileSyncReadWithRetry\(\s*\(\) => adminRpc\.call\('me', \{\}\),\s*\{ retryDelaysMs: bootstrapRetryDelays, isCurrent: isCurrentSync \}\s*\)/u
  )
  assert.match(
    source,
    /const effectiveSession = await loadProfileSyncReadWithRetry\(\s*\(\) =>\s*getEffectiveSession\(\{\s*customer_key: effectiveSessionCustomerKey,\s*\}\),\s*\{ retryDelaysMs: bootstrapRetryDelays, isCurrent: isCurrentSync \}\s*\)/u
  )
  assert.match(
    source,
    /profileSyncInFlightRef\.current = syncPromise/u,
    'new profile sync should publish its in-flight promise'
  )
  assert.match(
    source,
    /if \(profileSyncInFlightRef\.current === syncPromise\) \{\s*profileSyncInFlightRef\.current = null\s*\}/u,
    'profile sync should clear only the matching in-flight promise'
  )
  assert.match(
    source,
    /const isCurrentGeneration = \(\) =>\s*profileSyncActiveRef\.current &&\s*profileSyncGenerationRef\.current === syncGeneration/u
  )
  assert.match(
    source,
    /if \(!isCurrentSync\(\)\) \{\s*return\s*\}[\s\S]*?persistAuthMeta/u,
    'stale profile reads must stop before persisting auth metadata'
  )
})

test('ERPLayout: 跨窗口登录态变化会先关闭旧投影并使在途同步失效', () => {
  const source = readERPLayoutSource()

  assert.match(
    source,
    /const ADMIN_AUTH_STORAGE_KEYS = new Set\(\[\s*'admin_access_token',\s*'admin_user_id'\s*,?\s*\]\)/u
  )
  assert.match(
    source,
    /setProfileSyncCompleted\(false\)[\s\S]*?profileSyncGenerationRef\.current \+= 1[\s\S]*?profileSyncInFlightRef\.current = null[\s\S]*?loadProfile\(\{ showLoading: true \}\)/u
  )
  assert.match(
    source,
    /window\.addEventListener\('storage', handleAdminAuthStorageChange\)[\s\S]*?window\.removeEventListener\('storage', handleAdminAuthStorageChange\)/u
  )
})

test('ERPLayout: profile 同步只由首次挂载、前台恢复和 visible 定时触发', () => {
  const source = readERPLayoutSource()

  assert.match(
    source,
    /useEffect\(\(\) => \{\s*profileSyncActiveRef\.current = true\s*if \(!profileInitialSyncStartedRef\.current\) \{\s*profileInitialSyncStartedRef\.current = true\s*loadProfile\(\{ showLoading: true \}\)\s*\}/u,
    'layout mount should request admin.me through loadProfile'
  )
  assert.match(
    source,
    /document\.addEventListener\('visibilitychange', handleVisibilityChange\)/u
  )
  assert.match(
    source,
    /const handleVisibilityChange = \(\) => \{\s*if \(document\.visibilityState === 'visible'\) \{\s*loadProfile\(\)\s*\}\s*\}/u,
    'returning from hidden to visible should trigger exactly the shared sync path'
  )
  assert.match(
    source,
    /const profileSyncTimer = window\.setInterval\(\(\) => \{\s*if \(document\.visibilityState === 'visible'\) \{\s*loadProfile\(\)\s*\}\s*\}, PROFILE_SYNC_INTERVAL_MS\)/u,
    'timer callback must not request profile while document is hidden'
  )
  assert.match(
    source,
    /return \(\) => \{\s*profileSyncActiveRef\.current = false\s*document\.removeEventListener\('visibilitychange', handleVisibilityChange\)\s*window\.clearInterval\(profileSyncTimer\)\s*\}/u,
    'unmount should clean the visibility listener and timer'
  )
  assert.match(
    source,
    /useEffect\(\(\) => \{[\s\S]*?window\.clearInterval\(profileSyncTimer\)[\s\S]*?\}, \[loadProfile\]\)/u,
    'ordinary route or menu changes should not re-run profile sync effect'
  )
  assert.match(
    source,
    /\},\s*\[\s*activeBrand,\s*adminRpc,\s*configuredCustomerKey,\s*pauseBusinessRequests\s*\]\s*\)/u,
    'loadProfile should not depend on location or selected menu state'
  )
  assert.match(
    source,
    /const loadProfile = useCallback\(\s*\(\{ showLoading = false \} = \{\}\) =>/u,
    'background profile sync should default to silent mode'
  )
  assert.match(
    source,
    /if \(showLoading\) \{\s*if \(!verifiedAccessKeyRef\.current\) setProfileSyncCompleted\(false\)\s*setProfileLoading\(true\)\s*\}/u,
    'only the first explicit loading sync should reset visible loading/completed state'
  )
})

test('ERPLayout: 客户构建在有效会话完成前不渲染产品核心页面', () => {
  const source = readERPLayoutSource()

  assert.match(
    source,
    /const configuredCustomerKey = resolveEffectiveSessionCustomerKey\(activeBrand\)/u
  )
  assert.match(
    source,
    /const customerRuntimeBootstrapPending =\s*requiresConfiguredCustomerRuntime && !profileSyncCompleted/u
  )
  assert.match(
    source,
    /isSuperAdmin &&\s*!requiresConfiguredCustomerRuntime &&\s*!effectiveSessionCustomerKey/u
  )
  assert.match(source, /if \(!shouldUseProductCoreNavigation\) \{\s*return routeNavigationSections\s*\}\s*return getProductCoreNavigationSections\(\)/u)
  assert.match(
    source,
    /shouldUseProductCoreNavigation\s*\? menuNavigationSections\s*:\s*filterNavigationSectionsByAdminProfile/u,
    'neutral Product Core navigation must not be filtered by an absent customer projection'
  )
  assert.match(
    source,
    /if \(shouldUseProductCoreNavigation\) \{\s*return currentNavigationEntry\.matched !== true/u,
    'neutral Product Core may open registered capability-review routes but not unknown routes'
  )
  assert.match(
    source,
    /const customerRuntimeGate = resolveCustomerRuntimeGate\([\s\S]*?bootstrapPending: customerRuntimeBootstrapPending[\s\S]*?pageRequiresCustomerRuntime:[\s\S]*?currentPageRequiresConfiguredCustomerRuntime/u
  )
  assert.match(
    source,
    /if \(\s*customerRuntimeGate !== CUSTOMER_RUNTIME_GATE\.READY \|\|\s*!currentPageShouldRedirect\s*\) \{\s*return\s*\}/u,
    'configured customer business pages must not redirect during bootstrap or replace the fail-closed runtime boundary'
  )
  assert.match(
    source,
    /if \(customerRuntimeGate === CUSTOMER_RUNTIME_GATE\.BOOTSTRAP\) \{[\s\S]*?data-customer-runtime-bootstrap="true"/u
  )
  assert.match(
    source,
    /customerRuntimeGate === CUSTOMER_RUNTIME_GATE\.UNAVAILABLE \|\|[\s\S]*?<CustomerRuntimeUnavailable/u
  )
  assert.match(
    source,
    /hasExpectedDesktopCustomerSession\([\s\S]*?isLocalDev: import\.meta\.env\.DEV === true/u
  )
  assert.match(
    source,
    /data-local-customer-desktop-preview="true"[\s\S]*?本地功能预览/u
  )
  assert.match(
    source,
    /LOCAL_CUSTOMER_PREVIEW_GUARDED_PAGE_KEYS = new Set\(\[[\s\S]*?'global-dashboard'[\s\S]*?'task-board'/u
  )
  assert.match(
    source,
    /isLocalCustomerDesktopPreview &&[\s\S]*?LOCAL_CUSTOMER_PREVIEW_GUARDED_PAGE_KEYS\.has/u
  )
})

test('ERPLayout: profile 或 effective session 同步失败时不复用缓存授权投影', () => {
  const source = readERPLayoutSource()

  assert.doesNotMatch(source, /const cachedEffectiveSession/u)
  assert.doesNotMatch(source, /继续使用缓存投影/u)
  assert.doesNotMatch(source, /继续使用本地缓存 profile/u)
  assert.match(
    source,
    /pauseBusinessRequests\(\)[\s\S]*?const retainPage =[\s\S]*?failure\.kind === 'service' &&\s*Boolean\(verifiedAccessKeyRef\.current\)/u
  )
  assert.match(
    source,
    /const unavailableProfile = buildUnavailableCachedAdminProfile\(\s*adminProfileRef\.current\s*\)[\s\S]*?is_super_admin: false[\s\S]*?roles: \[\][\s\S]*?permissions: \[\][\s\S]*?menus: \[\][\s\S]*?setAdminProfile\(unavailableProfile\)/u
  )
})

test('ERPLayout: 系统页只按本次 admin.me 的 RBAC 判断，不借客户业务投影放行', () => {
  const source = readERPLayoutSource()

  assert.match(
    source,
    /const currentPageRequiresConfiguredCustomerRuntime =\s*resolveEffectiveSessionPageAccess\(\s*adminProfile,\s*currentNavigationEntry\.pageKey\s*\)\.reason !== 'system_page_rbac_scope'/u
  )
  assert.match(
    source,
    /pageRequiresCustomerRuntime:\s*currentPageRequiresConfiguredCustomerRuntime/u
  )
})

test('ERPLayout: 无权直达页在跳转前不挂载业务 Outlet', () => {
  const source = readERPLayoutSource()
  const guardIndex = source.indexOf('{shouldBlockOutlet ?')
  const outletIndex = source.indexOf('<Outlet context={outletContext}')

  assert.match(source, /const shouldBlockOutlet = currentPageShouldRedirect/u)
  assert.doesNotMatch(
    source,
    /const shouldBlockOutlet = noVisibleMenus && currentPageShouldRedirect/u
  )
  assert(guardIndex >= 0, 'layout must render an unauthorized-route guard')
  assert(
    outletIndex > guardIndex,
    'unauthorized-route guard must wrap Outlet before a page can issue RPC reads'
  )
  assert.match(source, /当前页面不可用/u)
  assert.match(source, /正在返回当前账号可用的页面/u)
})
