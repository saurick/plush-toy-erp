import { createRequire } from 'node:module'

const { parse } = createRequire(new URL('../package.json', import.meta.url))('yaml')
const UNAVAILABLE = Object.freeze({ status: 'unavailable', jobs: [] })

// Timing evidence supplies the jobs that exist in this pipeline. Job needs come from its source commit.
function configuredJobNames(config, roots) {
  const names = new Set(roots.filter((name) => Object.hasOwn(config, name)))
  for (const name of names) {
    const jobNeeds = config[name]?.needs
    if (!Array.isArray(jobNeeds)) continue
    for (const needs of jobNeeds) {
      const job = typeof needs === 'string' ? needs : needs.job
      if (Object.hasOwn(config, job) && !needs.optional && !needs.pipeline && !needs.project) names.add(job)
    }
  }
  return [...names]
}

export function projectCiTopology(source, jobNames, scope = 'observed') {
  const config = parse(source, { merge: true, maxAliasCount: 300 })
  if (!config || config.include || !Array.isArray(config.stages)) return { ...UNAVAILABLE, scope }
  const names = scope === 'configuration' ? configuredJobNames(config, jobNames) : jobNames
  const observed = new Set(names)
  if (!names.length || observed.size !== names.length || names.length > 100) return { ...UNAVAILABLE, scope }
  const missingRoots = jobNames.some((name) => !observed.has(name))
  const jobs = names.map((name) => {
    const job = config[name]
    if (!job || job.extends || job.parallel || (job.rules && !Array.isArray(job.rules))) return { name, known: false, needs: [] }
    const ruleNeeds = (job.rules || []).flatMap((rule) => Array.isArray(rule.needs) ? [rule.needs] : [])
    // The executed job set selects a rule variant only when its nonoptional needs identify it uniquely.
    const choices = ruleNeeds.length ? [...ruleNeeds, ...(Array.isArray(job.needs) ? [job.needs] : [])] : [job.needs]
    const matching = choices.filter((needs) => Array.isArray(needs) && needs.every((item) => (
      typeof item === 'string' ? observed.has(item) : !item.pipeline && !item.project && (item.optional || observed.has(item.job))
    )))
    if (matching.length !== 1) {
      const independent = !job.needs && !ruleNeeds.length && job.stage === config.stages[0]
      return { name, known: independent, needs: [] }
    }
    const dependencies = matching[0].map((item) => typeof item === 'string' ? item : item.job).filter((key) => observed.has(key))
    if (dependencies.includes(name) || new Set(dependencies).size !== dependencies.length) {
      return { name, known: false, needs: [] }
    }
    return { name, known: true, needs: dependencies }
  })
  // A cyclic needs graph is not a pipeline. Never draw it as a verified path.
  const pending = new Map(jobs.map((job) => [job.name, job.needs]))
  while (pending.size) {
    const before = pending.size
    for (const [name, needs] of pending) {
      if (needs.every((key) => !pending.has(key))) pending.delete(name)
    }
    if (before === pending.size) return { ...UNAVAILABLE, scope }
  }
  return { status: !missingRoots && jobs.every(({ known }) => known) ? 'available' : 'partial', scope, jobs }
}
