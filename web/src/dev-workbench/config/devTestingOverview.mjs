import { buildDevTestingCoverageSectionSummaries } from './devTesting.mjs'

export function mostRecentTestingBatch(batches) {
  return batches.reduce((latest, batch) =>
    batch.status === 'ready' && (!latest || Date.parse(batch.generatedAt) > Date.parse(latest.generatedAt)) ? batch : latest,
  null)
}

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
    return { source, label: '仅有历史覆盖报告', color: 'warning', generatedAt: (workspaceAvailable ? workspace : snapshot).report.generatedAt }
  }
  if (snapshot?.status === 'failed') return { source, label: '历史覆盖报告读取失败', color: 'error' }
  return { source }
}
