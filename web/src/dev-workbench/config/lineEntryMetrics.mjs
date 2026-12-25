export const lineEntryScales = [20, 100, 200, 500, 1000]

export function lineEntryMetrics(samples) {
  if (!samples.length) return null
  const sorted = [...samples].sort((a, b) => a - b)
  return {
    count: samples.length,
    first: samples[0],
    p95: sorted[Math.ceil(samples.length * 0.95) - 1],
    max: sorted.at(-1),
  }
}
