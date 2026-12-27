import { useEffect, useMemo, useState } from 'react'
import apiSource from '../../../../../server/docs/api.md?raw'
import { useCoverageReports } from '../../hooks/useCoverageReports.mjs'
import { useMostRecentChainAudit } from '../../components/DevTestingOverview.jsx'
import { readIntegrationEvidence, readIntegrationScenarios } from '../../config/devIntegration.mjs'
import { buildBusinessRuleRows, normalizeBusinessRuleEvidence } from '../../config/devBusinessRules.mjs'
import { businessConnectionRules } from '../../config/devBusinessConnectionRuleSource.mjs'
import { reviewCases, simulateReview } from '../../config/devModelReview.mjs'

const interfaces = readIntegrationScenarios(apiSource)
function useReports(revision) {
  const coverage = useCoverageReports(true, true)
  const batch = useMostRecentChainAudit(true, undefined, revision)
  const [database, setDatabase] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    readIntegrationEvidence({ signal })
      .then((value) => {
        if (signal.aborted) return
        const data = normalizeBusinessRuleEvidence(value)
        setDatabase({ revision, status: 'ready', data })
      })
      .catch(() => {
        if (!signal.aborted) setDatabase({ revision, status: 'failed' })
      })
    return () => controller.abort()
  }, [revision])
  const db = database?.revision === revision ? database : null
  const report = coverage.workspace
  const readStatus = coverage.loading ? 'pending' : report?.status === 'failed' ? 'failed' : 'ready'
  const rules = useMemo(
    () =>
      buildBusinessRuleRows({
        report: report?.report || report?.previousReport || coverage.snapshot?.report,
        reportCurrent: readStatus === 'ready' && report?.status === 'current' && Boolean(report.report),
        reportReadStatus: readStatus,
        evidence: db?.data,
        databaseReadStatus: db?.status || 'pending',
      }),
    [report, readStatus, coverage.snapshot, db]
  )
  const errors = [
    readStatus === 'failed' && '覆盖报告',
    db?.status === 'failed' && '隔离测试',
    batch?.failed && '链路实测',
  ].filter(Boolean)
  return { rules, batch, db, errors, loading: readStatus === 'pending' || !db || !batch }
}

export function useReviewEvidence({ settings, reviewMode, revision }) {
  const { rules, batch, db, errors, loading } = useReports(revision)
  const audit = batch?.audit
  const pending = !batch
  const failed = batch?.failed
  const analysis = useMemo(
    () =>
      reviewCases({
        rules,
        settings,
        chain: pending ? null : { audit, failed },
        interfaces,
        integration: db?.data,
        readStatus: db?.status || 'pending',
        connectionRules: businessConnectionRules,
      }),
    [rules, settings, pending, audit, failed, db]
  )
  const rows = useMemo(
    () => simulateReview(analysis.rows, reviewMode, settings),
    [analysis, reviewMode, settings]
  )
  return { rows, mappings: analysis.mappings, errors, loading }
}
