import { buildDevTestingCoverageSectionSummaries } from './devTesting.mjs'
import { DEV_DATA_PREPARATION_ROUTE, DEV_QUALITY_GATES_ROUTE, DEV_TESTING_ROUTE } from './devRoutes.mjs'

const reference = (label, route, params) => ({ label, to: `${route}?${new URLSearchParams(params)}` })
const report = (label, view, params) => reference(label, DEV_TESTING_ROUTE, { view, ...params })

export const TESTING_CI_RESULT_LINK = report('CI 测试结果', 'ci')

export const TESTING_OVERVIEW_PRIMARY = [
  reference('质量门禁', DEV_QUALITY_GATES_ROUTE, { view: 'governance', guide: 'flows' }),
  report('测试用例', 'coverage', { coverage: 'rules' }),
  reference('测试数据', DEV_DATA_PREPARATION_ROUTE, { view: 'receipts' }),
  report('工具与框架', 'guide', { guide: 'tools' }),
]

export function describeTestingCoverage(workspace, snapshot, loading) {
  const workspaceAvailable = buildDevTestingCoverageSectionSummaries(workspace?.report).some(({ items }) => items.length > 0)
  const snapshotAvailable = buildDevTestingCoverageSectionSummaries(snapshot?.report).some(({ items }) => items.length > 0)
  const source = workspaceAvailable ? 'workspace' : snapshotAvailable ? 'snapshot' : null
  if (loading) return { source }
  if (workspaceAvailable && workspace.status === 'current') {
    return { source, label: '覆盖报告匹配当前源码', color: 'processing', generatedAt: workspace.report.generatedAt }
  }
  if (workspace?.status === 'failed') {
    return { source, label: '工作区报告读取失败', color: 'error' }
  }
  if (source) {
    return { source, label: '仅有历史覆盖报告', generatedAt: (workspaceAvailable ? workspace : snapshot).report.generatedAt }
  }
  if (snapshot?.status === 'failed') return { source, label: '历史覆盖报告读取失败', color: 'error' }
  return { source }
}
