import { useEffect, useState } from 'react'
import { readTestingProject } from '../config/devTestingProjectReader.mjs'

export default function useDevTestingProjectRead(path, query = '', active = true) {
  return useWorkbenchRead(readTestingProject, path, query, active)
}

export function useWorkbenchRead(reader, path, query = '', active = true) {
  const [snapshot, setSnapshot] = useState(null)
  const [revision, setRevision] = useState(0)
  const key = `${path}?${query}:${revision}`

  useEffect(() => {
    if (!active) return undefined
    const controller = new AbortController()
    reader(path, new URLSearchParams(query), controller.signal).then(
      (data) => { if (!controller.signal.aborted) setSnapshot({ key, data }) },
      (error) => { if (!controller.signal.aborted) setSnapshot({ key, error }) },
    )
    return () => controller.abort()
  }, [active, key, path, query, reader])

  const current = active && snapshot?.key === key ? snapshot : null
  return {
    data: current?.data,
    error: current?.error,
    loading: active && !current,
    reload: () => setRevision((value) => value + 1),
  }
}
