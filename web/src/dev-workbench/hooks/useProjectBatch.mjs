import { useEffect, useState } from 'react'
import { chainAuditArtifactURL } from '../config/devBusinessChainAudit.mjs'
import { readChainAuditReport } from '../config/devBusinessChainVerification.mjs'
import { requestWorkbenchJson } from '../config/devWorkbenchRequest.mjs'

async function readProjectBatch(batch, signal, validateReceipt, file) {
  const data = await readChainAuditReport({ batch, signal })
  const read = (path) => requestWorkbenchJson(globalThis.fetch, chainAuditArtifactURL(data.batch, path), {
    signal, method: 'GET', headers: { Accept: 'application/json' },
  })
  const [lifecycle, receipt] = await Promise.all([read('lifecycle.json'), file && read(file)])
  return validateReceipt(data, lifecycle, receipt)
}

export function useProjectBatch(batch, validateReceipt, file) {
  const [request, setRequest] = useState({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    readProjectBatch(batch, controller.signal, validateReceipt, file)
      .then((data) => { if (!controller.signal.aborted) setRequest({ state: 'ready', data }) })
      .catch(() => { if (!controller.signal.aborted) setRequest({ state: 'unavailable' }) })
    return () => controller.abort()
  }, [attempt, batch, validateReceipt, file])
  const retry = () => {
    setRequest({ state: 'loading' })
    setAttempt((value) => value + 1)
  }
  return { ...request, retry }
}
