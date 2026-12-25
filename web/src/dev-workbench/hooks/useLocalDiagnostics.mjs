import { useState, useEffect } from 'react'
import { DEV_QUALITY_GATE_ACTIVE_STATUSES, createDevQualityGateClient, DEV_QUALITY_GATE_GAPS_API_PATH } from '../config/devQualityGates.mjs'
import { useWorkbenchRead } from './useDevTestingProjectRead.mjs'

const readGaps = (_, params, signal) => createDevQualityGateClient().gaps({ range: params.get('range') || 'current', signal })

export function useCurrentQualityGaps(revision) {
  return useWorkbenchRead(readGaps, DEV_QUALITY_GATE_GAPS_API_PATH, 'range=current', true, revision)
}

// 仅在当前服务的诊断运行时跟踪进度，不为静止的工作区轮询。
export function useLocalDiagnostics(revision) {
  const [state, setState] = useState({ summary: null, error: false })
  useEffect(() => {
    const controller = new AbortController()
    let timer
    async function read() {
      try {
        const next = await createDevQualityGateClient().summary({ signal: controller.signal })
        if (controller.signal.aborted) return
        setState({ revision, summary: next, error: false })
        if (DEV_QUALITY_GATE_ACTIVE_STATUSES.includes(next.currentOperation?.status)) {
          timer = window.setTimeout(read, 5000)
        }
      } catch {
        if (!controller.signal.aborted) setState({ revision, summary: null, error: true })
      }
    }
    read()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [revision])
  return state.revision === revision ? state : { summary: null, error: false }
}
