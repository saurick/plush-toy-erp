import { useEffect, useState } from 'react'
import {
  createDevCoverageOperationClient,
  isDevCoverageOperationActive,
  normalizeOptionalDevCoverageOperation,
} from '../config/devCoverageOperation.mjs'
import {
  DEV_TESTING_COVERAGE_API_PATH,
  DEV_TESTING_COVERAGE_SNAPSHOT_API_PATH,
  normalizeDevTestingCoverageEnvelope,
  normalizeDevTestingCoverageSnapshot,
} from '../config/devTesting.mjs'
import { describeTestingCoverage } from '../config/devTestingOverview.mjs'

export function useCoverageReports(active, overview) {
  const [reports, setReports] = useState(null)
  const [revision, setRevision] = useState(0)
  const loading = reports?.revision !== revision || reports?.overview !== overview
  useEffect(() => {
    if (!active || !loading) return undefined
    const controller = new AbortController()
    async function read(path, normalize) {
      try {
        const response = await fetch(path, { cache: 'no-store', signal: controller.signal })
        const payload = await response.json()
        const report = normalize(payload, { httpStatus: response.status })
        if (path !== DEV_TESTING_COVERAGE_API_PATH || report.status === 'failed') return report
        return { ...report, operation: normalizeOptionalDevCoverageOperation(payload?.operation) }
      } catch {
        return normalize({ status: 'failed', message: '覆盖报告读取失败' }, { httpStatus: 500 })
      }
    }
    async function readReports() {
      // 覆盖明细并行准备两个来源。概览有工作区报告或正在采集时不读历史快照。
      const readSnapshot = () =>
        read(DEV_TESTING_COVERAGE_SNAPSHOT_API_PATH, normalizeDevTestingCoverageSnapshot)
      const snapshotRequest = overview ? null : readSnapshot()
      const workspace = await read(DEV_TESTING_COVERAGE_API_PATH, normalizeDevTestingCoverageEnvelope)
      if (controller.signal.aborted) return
      const snapshot = await (snapshotRequest ||
        (!isDevCoverageOperationActive(workspace.operation) && !describeTestingCoverage(workspace).source
          ? readSnapshot()
          : null))
      if (controller.signal.aborted) return
      setReports((previous) => {
        const retainPrevious = (next, old) => {
          const previousReport = old?.report ?? old?.previousReport
          return next.status === 'failed' && previousReport ? { ...next, previousReport } : next
        }
        return {
          workspace: retainPrevious(workspace, previous?.workspace),
          snapshot: snapshot && retainPrevious(snapshot, previous?.snapshot),
          overview,
          revision,
        }
      })
    }
    readReports()
    return () => controller.abort()
  }, [active, loading, overview, revision])
  const operation = reports?.workspace?.operation
  const runningId = isDevCoverageOperationActive(operation) ? operation.id : null
  useEffect(() => {
    if (!active || !runningId || loading) return undefined
    const controller = new AbortController()
    const { signal } = controller
    const client = createDevCoverageOperationClient()
    const read = async () => {
      try {
        const next = await client.read(runningId, { signal })
        if (signal.aborted) return
        setReports((previous) => ({
          ...previous,
          workspace: { ...previous.workspace, operation: next },
        }))
        if (isDevCoverageOperationActive(next)) timer = window.setTimeout(read, 3000)
        else setRevision((value) => value + 1)
      } catch {
        if (signal.aborted) return
        setReports((previous) => ({
          ...previous,
          workspace: { ...previous.workspace, operation: null, trackingLost: true },
        }))
      }
    }
    let timer = window.setTimeout(read, 3000)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [active, runningId, loading])
  return { ...reports, loading, reload: () => setRevision((value) => value + 1) }
}
