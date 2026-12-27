import { CHAIN_AUDIT_STATES, CHAIN_DEFINITION_STATES } from './devBusinessChainAudit.mjs'
import { DEV_FLOW_STATE_CATALOG } from './devFlowStateCatalog.mjs'

const catalog = DEV_FLOW_STATE_CATALOG
const chains = new Map(catalog.businessChains.map((chain) => [chain.key, chain]))
const lanes = catalog.businessChainOverview.lanes.map(({ key, label, chainKeys }) => ({
  key,
  label,
  chains: chainKeys.map((chainKey) => chains.get(chainKey)),
}))

export function testingBatchChainCount(batch) {
  return new Set(batch.chainKeys.filter((key) => chains.has(key))).size
}

export function defaultTestingBatch(batches) {
  return [...batches].sort((left, right) => (
    testingBatchChainCount(right) - testingBatchChainCount(left) ||
    Date.parse(right.generatedAt) - Date.parse(left.generatedAt)
  ))[0]
}

export const TESTING_REPORT_FRESHNESS = {
  historical: '历史批次',
  unverified: '尚不能确认受测版本与当前工作区一致',
  unknown: '未能读取当前工作区版本',
}

const statuses = {
  ...CHAIN_AUDIT_STATES,
  passed: { label: '当批通过', color: 'green' },
  failed: { label: '当批阻断', color: 'red' },
  pending: { label: '待复验', color: 'gold' },
  loading: { label: '核对回执中' },
  error: { label: '读取回执失败', color: 'red' },
  other: { label: '另有批次回执' },
  missing: { label: '暂无回执' },
  unreadable: { label: '暂无可读回执' },
  omitted: { label: '本批无记录' },
}

const chainFilters = [
  { value: 'all', label: '全部', matches: () => true },
  { value: 'pending', label: '待复验', matches: (chain) => chain.state === 'pending' },
  { value: 'missing', label: '含缺失环节', matches: (chain) => chain.recordedCount < chain.steps.length },
  { value: 'blocked', label: '当批阻断', matches: (chain) => ['failed', 'blocked'].includes(chain.state) },
  { value: 'gap', label: '查证据缺口', matches: (chain) => chain.state !== 'passed' },
]

export function testingChainMatrix(groups, filter) {
  const entries = groups.flatMap((group) => group.chains)
  const selected = chainFilters.find(({ value }) => value === filter) || chainFilters[0]
  return {
    visible: groups.map((group) => ({
      ...group, chains: group.chains.filter(selected.matches),
    })).filter(({ chains: items }) => items.length),
    options: chainFilters.map(({ value, label, matches }) => ({ value, label, count: entries.filter(matches).length })),
    total: entries.length,
    recorded: entries.filter((chain) => chain.recorded).length,
    steps: entries.reduce((sum, chain) => sum + chain.steps.length, 0),
    recordedSteps: entries.reduce((sum, chain) => sum + chain.recordedCount, 0),
  }
}

export function buildTestingChainOverview({ audit, batches, inactiveBatchStatus, hasInvalidBatches }) {
  const observedChains = new Map(audit?.report.chains.map((chain) => [chain.key, chain]))
  const definitions = audit?.definitionComparison?.chains
  const comparisons = new Map(Array.isArray(definitions) ? definitions.map((chain) => [chain.key, chain]) : [])

  return lanes.map((lane) => ({
    ...lane,
    chains: lane.chains.map((chain) => {
      const observed = observedChains.get(chain.key)
      const comparison = comparisons.get(chain.key)
      const otherBatch = batches.find((batch) => batch.id !== audit?.batch && batch.chainKeys.includes(chain.key))
      const chainGap = inactiveBatchStatus || (otherBatch ? 'other' : hasInvalidBatches ? 'unreadable' : 'missing')
      const observedSteps = new Map(observed?.steps.map((step) => [step.key, step]))
      const changes = observed && Array.isArray(comparison?.stepChanges) ? comparison.stepChanges : []
      const changedSteps = new Set(changes.filter((step) => step.status === 'changed').map((step) => step.key))
      const steps = chain.steps.map((step) => {
        const recorded = observedSteps.get(step.key)
        const status = recorded?.status || inactiveBatchStatus || (hasInvalidBatches && !audit ? 'unreadable' : audit ? 'omitted' : 'missing')
        return {
          key: step.key,
          label: step.label,
          state: status,
          status: statuses[status],
          recorded: Boolean(recorded),
          changed: changedSteps.has(step.key),
        }
      })
      const recordedCount = steps.filter((step) => step.recorded).length
      const definitionStatus = Object.hasOwn(CHAIN_DEFINITION_STATES, comparison?.status)
        ? comparison.status : 'unverified'
      // A passed observation retains its batch result, even when it omits current steps.
      const status = observed?.status === 'passed' && (
        definitionStatus !== 'unchanged' || recordedCount !== steps.length
      ) ? 'pending' : observed?.status || chainGap
      return {
        key: chain.key,
        label: chain.label,
        state: status,
        status: statuses[status],
        recorded: observed ? statuses[observed.status] : null,
        definitionStatus,
        otherBatch,
        steps,
        changedCount: steps.filter((step) => step.changed).length,
        recordedCount,
      }
    }),
  }))
}
