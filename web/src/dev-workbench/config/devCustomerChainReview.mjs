import { describeDevBusinessChainResponsibility, describeDevBusinessChainStep } from './devBusinessChainProjection.mjs'

const entries = {
  purchase_quality_disposition: { from: ['purchase_disposition', 'replacement_receipt'] },
  production_exception: {
    from: ['production_exception_task', 'production_exception_execution'],
    processKey: 'production_exception_approval',
  },
  purchase_posting_corrections: { from: ['posted_purchase_receipt', 'purchase_return_correction', 'purchase_adjustment_correction'] },
}

export const CUSTOMER_CHAIN_REVIEW_KEYS = Object.freeze(Object.keys(entries))

export function customerChainReviewSteps(catalog, key) {
  const chain = catalog.businessChains.find((item) => item.key === key)
  const entry = entries[key]
  if (!chain || !entry) return []
  return chain.steps.filter(({ fromNodeKey }) => entry.from.includes(fromNodeKey))
}

export function customerChainReview(catalog, key) {
  const chain = catalog.businessChains.find((item) => item.key === key)
  const entry = entries[key]
  if (!chain || !entry) return null
  const nodes = new Map(chain.nodes.map((node) => [node.key, node.label]))
  const cases = customerChainReviewSteps(catalog, key).map((step) => {
    const explanation = describeDevBusinessChainStep(catalog, step)
    const input = nodes.get(step.ports.input.objectKey)
    const label = step.readingLabel || step.label
    const conditions = [explanation.condition, ...explanation.inputStates, ...step.stateTransitionRefs.map(({ guard }) => guard)]
    const output = nodes.get(step.ports.output.objectKey)
    const reversal = step.ports.outcomeKind === 'reverses'
    return {
      key: step.key,
      label: reversal ? `${input} · ${label}` : label,
      input,
      conditions: [...new Set(conditions.filter(Boolean))],
      responsibility: describeDevBusinessChainResponsibility(step.responsibility),
      output: reversal ? `原事实引用 · ${output}` : output,
      results: explanation.outputStates,
      continuation: reversal ? [] : chain.steps.filter((next) => next.fromNodeKey === step.toNodeKey).map(({ label }) => label),
    }
  })
  return { key, label: chain.label, summary: chain.summary, processKey: entry.processKey, cases }
}

export function compareCustomerChainReadback({ customerKey, configuration, session, active, expected }) {
  if (session?.customer?.key !== customerKey || session.source !== 'active_customer_config_revision' ||
      !session.configRevision || !session.configHash) return { status: 'unproven' }
  const identity = { revision: session.configRevision, target: session.configTarget }
  if (!configuration.processKey) return { ...identity, status: 'configuration' }
  if (active?.customer_key !== customerKey || active?.process_key !== configuration.processKey ||
      active.config_revision !== session.configRevision || active.config_hash !== session.configHash ||
      !active.variant_key || !active.process_version || !active.business_ref_type) {
    return { ...identity, status: 'unproven' }
  }
  const matches = expected ? (
    active.variant_key === expected.variantKey && active.process_version === expected.processVersion &&
    active.business_ref_type === expected.businessRefType
  ) : null
  return {
    ...identity,
    status: 'active-process',
    matches,
    variant: active.variant_key,
    version: active.process_version,
    canStart: active.can_start_runtime === true,
    canExecute: active.can_execute_runtime_commands === true,
  }
}
