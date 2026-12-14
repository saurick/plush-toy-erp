import { lstatSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'

// Each entry names the browser coverage for a mobile list and its direct consumers.
const suites = [
  {
    files: /^(MobileWorkbench(Summary)?|mobileWorkbenchScenarios)\./u,
    scenarios: ['mobile-workbench-tabs', 'mobile-workbench-material-return'],
  },
  {
    files: /^(MobileTaskList(?:Content|Options|Screen|Skeleton|Toolbar)|mobileTaskHistoryFiltersScenario|mobileTaskOverduePaginationScenario)\./u,
    scenarios: ['mobile-task-overdue-server-pagination', 'mobile-task-history-filters'],
  },
  {
    files: /^(MobileTaskListScreen|searchSubmissionScenarios)\./u,
    scenarios: ['search-mobile-pagination-recovery'],
  },
  {
    files: /^(MobileProgressPanel|ProgressRelatedTasks|OrderProcessTracking|mobileProgress|mobileProgressScenarios|progressTrackingScenario)\./u,
    scenarios: ['mobile-progress-boss-continuation', 'mobile-progress-pmc-continuation', 'mobile-progress-top-search'],
  },
  {
    files: /^(SalesDeliveryWorkspace|useSalesDeliveryWorkspace|deliveryBoardScenarios|MobileProgressPanel|mobileProgress(?:Scenarios)?)\./u,
    scenarios: ['mobile-delivery-board', 'unified-role-progress-mobile'],
  },
  {
    files: /^(useBusinessStatistics|businessStatisticsFixtures|MobileProgressPanel|mobileProgress(?:Scenarios)?)\./u,
    scenarios: ['mobile-management-statistics-continuation'],
  },
  {
    files: /^(MobileWorkflowTrackingPanel|WorkflowTrackingDrawer|WorkflowExceptionPanel|WorkflowTaskEventTrail|mobileWorkflowTrackingScenarios|taskTrackingScenarios)\./u,
    scenarios: ['mobile-workflow-tracking-light'],
  },
  {
    files: /^(WorkflowTaskCalendar|taskCalendarScenarios)\./u,
    scenarios: ['task-calendar-mobile-light'],
  },
  {
    files: /^(BusinessTaskActions|businessFollowupScenarios)\./u,
    scenarios: ['business-related-tasks-mobile-pagination'],
  },
  {
    files: /^(WorkflowTaskLinkDrawer|taskLinkScenarios)\./u,
    scenarios: ['task-link-mobile-continuation'],
  },
  {
    files: /^(WorkflowBusinessChain|workflowBusinessChain|WorkflowTaskHandlingChain|useWorkflowProgressScope|taskBusinessReturnScenarios)\./u,
    scenarios: ['task-exception-focus-mobile'],
  },
  {
    files: /^(DevControlStandards|DevUIMobileListContinuationExample|devPaginationScenarios)\./u,
    scenarios: ['dev-ui-mobile-list-continuation'],
  },
]
const allScenarios = suites.flatMap(({ scenarios }) => scenarios)
const shared = /^(MobileListContinuation|mobileListContinuation|MobileListSearch|MobileBackToTop|MobileRoleTasksPage|useAppendPages|scenarios|adminRpcMocks)\./u
const continuationImport = /from\s+['"][^'"]*\/MobileListContinuation(?:\.jsx)?['"]/u
const desktopPager = /<(?:AppPagination|BusinessDetailsPagination|Pagination|WorkflowTaskPagination)\b/u

const selected = new Set()
for (const file of process.argv.slice(2)) {
  const name = basename(file)
  const isSource = file.startsWith('web/src/') && !/\.test\./u.test(name)
  const isMobileSource = isSource && file.startsWith('web/src/erp/mobile/')
  const isScenario = file.startsWith('web/scripts/style-l1/')
  if (file === 'web/scripts/styleL1.mjs' || file === 'scripts/qa/mobile-long-list-scenarios.mjs') {
    allScenarios.forEach((scenario) => selected.add(scenario))
    continue
  }
  if (!isSource && !isScenario) continue

  const matches = suites.filter(({ files }) => files.test(name))
  const isShared = shared.test(name)
  if (isSource && /\.[jt]sx?$/u.test(name) && lstatSync(file, { throwIfNoEntry: false })?.isFile()) {
    const source = readFileSync(file, 'utf8')
    if (isMobileSource && desktopPager.test(source)) {
      throw new Error(`${file} 使用了桌面分页组件，手机长列表应使用 MobileListContinuation`)
    }
    if (!matches.length && !isShared && continuationImport.test(source)) {
      throw new Error(`${file} 使用 MobileListContinuation，请登记该列表的浏览器回归场景`)
    }
  }

  const scenarios = matches.length
    ? matches.flatMap(({ scenarios }) => scenarios)
    : isShared || isMobileSource ? allScenarios : []
  scenarios.forEach((scenario) => selected.add(scenario))
}

process.stdout.write([...selected].join(','))
