import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const mobileDir = dirname(fileURLToPath(import.meta.url))
const erpDir = dirname(mobileDir)

function readSource(...parts) {
  return readFileSync(join(erpDir, ...parts), 'utf8')
}

test('mobile entry session: admin.me 和 effective session 共用单飞刷新', () => {
  const source = readSource('mobile', 'MobileAppLayout.jsx')

  assert.match(source, /const profileSyncInFlightRef = useRef\(null\)/u)
  assert.match(
    source,
    /if \(profileSyncInFlightRef\.current\) \{\s*return profileSyncInFlightRef\.current\s*\}/u
  )
  assert.match(source, /adminRpc\.call\('me', \{\}\)/u)
  assert.doesNotMatch(source, /authRpc\.call\('me', \{\}\)/u)
  assert.match(
    source,
    /getEffectiveSession\(\{ customer_key: customerKey \}\)/u
  )
  assert.match(source, /persistMobileAdminProfile\(nextProfile\)/u)
  assert.match(
    source,
    /document\.visibilityState === 'visible'[\s\S]*?loadProfile\(\)/u
  )
  assert.match(
    source,
    /window\.setInterval\([\s\S]*?loadProfile\(\)[\s\S]*?PROFILE_SYNC_INTERVAL_MS/u
  )
  assert.doesNotMatch(source, /requestSeq/u)
})

test('mobile entry session: 后台瞬时失败保留有效客户投影并暴露重试', () => {
  const source = readSource('mobile', 'MobileAppLayout.jsx')

  assert.match(
    source,
    /const cachedSession =\s*adminProfileRef\.current\?\.effective_session \|\| null/u
  )
  assert.match(
    source,
    /isTransientProfileSyncError\(sessionError\)[\s\S]*?canMountCustomerRuntime\(adminProfileRef\.current\)[\s\S]*?\? attachEffectiveSessionToAdminProfile/u
  )
  assert.match(source, /setProfileSyncIssue\(true\)/u)
  assert.match(source, /profileSyncing \? '重新连接中' : '重新连接'/u)
  assert.match(
    source,
    /attachEffectiveSessionToAdminProfile\(\s*nextProfile,\s*cachedSession\s*\)/u
  )
  assert.match(source, /<PageLoadFeedbackBoundary><MobileAppContent/u)
  assert.match(
    source,
    /const connectionFeedback = usePageLoadFeedback\(\{\s*error: profileSyncIssue && canUseCurrentMobileRole,\s*retry: handleRetry,\s*priority: 30,/u
  )
  assert.match(source, /connectionFeedback\.visible \? \([\s\S]*?role="alert"/u)
  assert.match(source, /连接暂未恢复，部分内容可能未更新，请重试。/u)
  assert.match(source, /onClick=\{connectionFeedback\.retry\}/u)
  assert.match(source, /disabled=\{profileSyncing \|\| connectionFeedback\.retrying\}/u)
})

test('mobile entry session: 岗位入口按账号权限直达且可退出', () => {
  const source = readSource('pages', 'EntrySelectionPage.jsx')

  assert.match(
    source,
    /preferredTarget === ENTRY_TARGET\.MOBILE_TASKS && mobileVisible[\s\S]*?resolveMobileTasksPath\(defaultMobileRoleKey\)/u
  )
  assert.match(
    source,
    /onClick=\{enterMobileTasks\}[\s\S]*?>\s*\{ENTRY_TARGET_LABELS\[ENTRY_TARGET\.MOBILE_TASKS\]\}/u
  )
  assert.doesNotMatch(source, /请选择这次要处理的岗位待办/u)
  assert.doesNotMatch(source, /allowedMobileRoleKeys\.map\(\(roleKey\) =>/u)
  assert.match(source, /authRpc\.call\('logout'\)/u)
  assert.match(source, />\s*退出登录\s*</u)
  assert.match(source, /当前账号未分配业务岗位/u)
  assert.match(source, /手机待办只向明确分配的业务岗位开放/u)
})

test('entry session: 手机待办和电脑端都通过入口选择页对称切换', () => {
  const layoutSource = readSource('mobile', 'MobileAppLayout.jsx')
  const pageSource = readSource('mobile', 'pages', 'MobileRoleTasksPage.jsx')
  const screenSource = readSource(
    'mobile',
    'components',
    'MobileMinePanel.jsx'
  )
  const desktopSource = readSource('components', 'ERPLayout.jsx')

  assert.doesNotMatch(layoutSource, /handleEnterDesktop/u)
  assert.doesNotMatch(
    layoutSource,
    /rememberEntryChoice\(ENTRY_TARGET\.DESKTOP\)|navigate\('\/erp\/dashboard'\)/u
  )
  assert.match(layoutSource, /adminProfile,\s*canEnterDesktop,\s*handleLogout/u)
  assert.match(pageSource, /canEnterDesktop=\{canEnterDesktop === true\}/u)
  assert.match(
    pageSource,
    /handleSwitchEntry=\{\(\) => navigate\('\/entry', \{ replace: true, state: \{ confirmedDesktopSwitch: true \} \}\)\}/u
  )
  assert.doesNotMatch(pageSource, /handleEnterDesktop/u)
  assert.match(screenSource, /data-testid="mobile-role-work-entry-switch"/u)
  assert.match(screenSource, /label="切换至电脑版"/u)
  assert.match(screenSource, /canEnterDesktop && view === 'desktop'/u)
  const entrySource = readSource('pages', 'EntrySelectionPage.jsx')
  assert.match(entrySource, /confirmedDesktopSwitch && desktopVisible[\s\S]*?enterDesktop\(\)/u)
  assert.match(entrySource, /hasDesktopEntryAccess\(adminProfile, entryConfig\)/u)
  assert.doesNotMatch(screenSource, /mobile-role-desktop-entry|进入电脑端/u)
  assert.match(desktopSource, /getAllowedMobileRoleKeys/u)
  assert.match(desktopSource, /const canSwitchToMobileTasks = useMemo/u)
  assert.match(desktopSource, /data-testid=\{collapsible \? 'desktop-account-menu-trigger' : 'drawer-account-menu-trigger'\}/u)
  assert.match(desktopSource, /data-testid="desktop-work-entry-switch"/u)
  assert.match(
    desktopSource,
    /key === 'switch-entry'[\s\S]*?handleNavigate\('\/entry'\)[\s\S]*?key === 'logout'[\s\S]*?handleLogout/u
  )
  assert.match(
    desktopSource,
    /key: 'switch-entry'[\s\S]*?切换工作入口[\s\S]*?key: 'logout'[\s\S]*?退出登录/u
  )
})

test('mobile entry session: 多岗位账号可在手机待办内显式切换岗位', () => {
  const source = readSource('mobile', 'MobileAppLayout.jsx')

  assert.match(source, /allowedMobileRoleKeys\.length > 1/u)
  assert.match(source, /aria-label="切换岗位任务端"/u)
  assert.match(
    source,
    /allowedMobileRoleKeys\.map\(\(roleKey\) =>[\s\S]*?options=\{mobileRoleOptions\}[\s\S]*?onChange=\{\(key\) => handleSwitchMobileRole\(key\)\}/u
  )
  assert.match(source, /resolveMobileTasksPath\(roleKey\)/u)
  assert.match(source, /value=\{activeRoleKey\}/u)
})

test('mobile entry session: 直接访问未分配岗位时按账号业务岗位情况返回入口页', () => {
  const source = readSource('mobile', 'MobileAppLayout.jsx')

  assert.match(
    source,
    /allowedMobileRoleKeys\.length > 0[\s\S]*?'mobile-role-unavailable'[\s\S]*?'mobile-role-unassigned'/u
  )
})

test('mobile entry session: 显式桌面和手机深链不再被入口记忆劫持', () => {
  const source = readSource('router.jsx')

  assert.doesNotMatch(source, /shouldUseRememberedDesktopEntry/u)
  assert.doesNotMatch(source, /readLastMobileEntryPath/u)
  assert.doesNotMatch(source, /getLastEntryTarget/u)
  assert.match(
    source,
    /function MobileShellRoute\(\) \{\s*return \(\s*<AuthGuard requireAdmin>/u
  )
  assert.match(source, /resolveAllowedMobileEntryPath\(allowedMobileRoles\)/u)
})
