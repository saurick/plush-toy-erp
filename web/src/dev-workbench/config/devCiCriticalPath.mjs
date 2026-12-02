export function ciCriticalPath(topology, observedJobs) {
  if (topology?.scope !== 'observed' || topology.status !== 'available' || !topology.jobs.length) return null
  const observed = new Map(observedJobs.map((job) => [job.name, job]))
  if (topology.jobs.some(({ name }) => observed.get(name)?.status !== 'completed' ||
    !Number.isFinite(observed.get(name)?.durationMs))) return null
  const remaining = new Map(topology.jobs.map((job) => [job.name, job.needs]))
  const proven = new Map()
  while (remaining.size) {
    const ready = [...remaining].filter(([, needs]) => needs.every((name) => proven.has(name)))
    if (!ready.length) return null
    for (const [name, needs] of ready) {
      const earlier = needs.map((key) => proven.get(key)).sort((left, right) => right.durationMs - left.durationMs)[0]
      proven.set(name, {
        chain: [...(earlier?.chain || []), name],
        durationMs: (earlier?.durationMs || 0) + observed.get(name).durationMs,
      })
      remaining.delete(name)
    }
  }
  return [...proven.values()].sort((left, right) => right.durationMs - left.durationMs)[0]
}
