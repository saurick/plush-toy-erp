import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('mobile task page uses backend action projection and does not restore local reject gates', () => {
  const pageSource = readFileSync(
    new URL('../pages/MobileRoleTasksPage.jsx', import.meta.url),
    'utf8'
  )
  const detailSource = readFileSync(
    new URL('../components/MobileTaskDetailScreen.jsx', import.meta.url),
    'utf8'
  )
  const hookSource = readFileSync(
    new URL('./useMobileRoleTaskActions.js', import.meta.url),
    'utf8'
  )
  const draftHistorySource = readFileSync(
    new URL('./useMobileTaskDraftHistory.js', import.meta.url),
    'utf8'
  )

  assert.match(pageSource, /useWorkflowTaskActionAccess/u)
  assert.match(pageSource, /taskActionAccess:\s*selectedTaskActionAccess/u)
  assert.match(pageSource, /adminAccessRequestIdentity\(adminProfile\)/u)
  assert.match(
    pageSource,
    /taskAccessScopeKey = `\$\{activeRoleKey\}\|access:\$\{taskAccessIdentity\}/u
  )
  assert.match(
    pageSource,
    /taskScopeKey = mobileTaskQueryScope\(\s*taskAccessScopeKey,\s*taskQueryOptions\s*\)/u
  )
  assert.match(pageSource, /useMobileTaskDraftHistory/u)
  assert.match(draftHistorySource, /persistMobileTaskDraftBackup/u)
  assert.match(pageSource, /readMobileTaskDraftBackup/u)
  assert.match(pageSource, /restoreActionDraft/u)
  assert.match(pageSource, /selectedCanReject \? 'rejected' : ''/u)
  assert.match(detailSource, /selectedCanOperate/u)
  assert.match(detailSource, /onOpenAction/u)
  assert.doesNotMatch(detailSource, /supportsRejectedAction/u)
  assert.doesNotMatch(hookSource, /canOpenMobileTaskDetailAction/u)
  assert.doesNotMatch(hookSource, /canRunWorkflowTaskAction/u)
})

test('mobile task page keeps load failures explicit and invalidates inactive views after mutation', () => {
  const pageSource = readFileSync(
    new URL('../pages/MobileRoleTasksPage.jsx', import.meta.url),
    'utf8'
  )
  const listSource = readFileSync(
    new URL('../components/MobileTaskListScreen.jsx', import.meta.url),
    'utf8'
  )
  const querySource = readFileSync(
    new URL('../../utils/mobileTaskQueries.mjs', import.meta.url),
    'utf8'
  )

  assert.match(pageSource, /settleMobileRoleTaskRequest/u)
  assert.match(querySource, /error: errorMessage/u)
  assert.match(pageSource, /!activeTaskSlot\.error/u)
  assert.match(pageSource, /const refreshTasksAfterMutation = useCallback/u)
  assert.match(pageSource, /viewKey === activeTaskViewKey/u)
  assert.match(pageSource, /loaded: false,[\s\S]*?error: ''/u)
  assert.match(pageSource, /rejectOnError = false/u)
  assert.match(pageSource, /if \(rejectOnError\) throw error/u)
  assert.match(
    pageSource,
    /loadTaskView\(activeTaskViewKey,\s*\{\s*rejectOnError:\s*true,?\s*\}\)/u
  )
  assert.match(pageSource, /loadTasks: refreshTasksAfterMutation/u)
  assert.match(listSource, /role="alert"/u)
  assert.match(listSource, /当前没有可确认的任务数据，请重试/u)
  assert.match(
    listSource,
    /const listFeedback = usePageLoadFeedback\(\{\s*error: loadError,\s*retry: loadTasks,/u
  )
  assert.match(listSource, /listFeedback\.visible \? \([\s\S]*?role="alert"/u)
  assert.match(listSource, /onClick=\{listFeedback\.retry\}/u)
  assert.match(listSource, /disabled=\{loading \|\| listFeedback\.retrying\}/u)
  assert.doesNotMatch(listSource, /taskSummary/u)
  assert.match(listSource, /authoritativeTaskCounts\?\.history \?\? '—'/u)
  assert.match(listSource, /authoritativeTaskCounts\?\.risk \?\? '—'/u)
  assert.match(listSource, /authoritativeTaskCounts\?\.overdue \?\? '—'/u)
  assert.match(listSource, /label: '超时'/u)
  assert.doesNotMatch(listSource, /mobile-task-workbench__counts|filteredTasks\.slice\(0, 3\)/u)
  assert.match(listSource, /<MobileWorkbenchSummary[\s\S]*?tasks=\{filteredTasks\}[\s\S]*?onOpen=\{setSelectedTaskID\}/u)
  assert.match(listSource, /key === 'tasks' \? navigationCounts\.counts\?\.todo/u)
  assert.match(pageSource, /if \(!canMountCustomerTasks \|\| taskScopeKeyRef/u)
})
