import { useEffect, useState } from 'react'
import { DEV_DELIVERY_TARGETS } from '../config/devDelivery.mjs'
import { readDevVerificationEvidence } from '../config/devVerificationEvidence.mjs'

export function useDevVerificationEvidence({ targetsOnly = false } = {}) {
  const [state, setState] = useState(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setFailed(false)
    setState((current) => current ? {
      ...current,
      deliveryRead: false,
      pending: { ci: !targetsOnly, targets: DEV_DELIVERY_TARGETS.map(({ key }) => key) },
    } : current)
    readDevVerificationEvidence({
      signal: controller.signal,
      includeCi: !targetsOnly,
      onUpdate: (next) => {
        if (controller.signal.aborted) return
        setState((current) => ({
          ...next,
          repository: next.repository || current?.repository,
          versions: next.deliveryRead ? next.versions : current?.versions || [],
          ci: (next.pending.ci || next.failed.ci) && current?.ci.evidence ? current.ci : next.ci,
          ciRepository: (next.pending.ci || next.failed.ci) && current?.ci.evidence ? current.ciRepository : next.ciRepository,
          targets: next.targets.map((target) => next.pending.targets.includes(target.key) || next.failed.targets.includes(target.key)
            ? current?.targets.find((previous) => previous.key === target.key) || target : target),
        }))
      },
    })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [revision, targetsOnly])
  return { state, loading, failed, refresh: () => setRevision((value) => value + 1) }
}
