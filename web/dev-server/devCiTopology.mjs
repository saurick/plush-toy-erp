import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'

const { parse } = createRequire(new URL('../package.json', import.meta.url))('yaml')
const exec = promisify(execFile)
const UNAVAILABLE = Object.freeze({ status: 'unavailable', jobs: [] })

// Timing evidence supplies the jobs that exist in this pipeline. Job needs come from its source commit.
function configuredJobNames(config, roots) {
  const names = new Set(roots)
  for (const name of names) {
    for (const needs of config[name]?.needs || []) {
      const job = typeof needs === 'string' ? needs : needs.job
      if (Object.hasOwn(config, job) && !needs.optional) names.add(job)
    }
  }
  return [...names]
}

export function projectCiTopology(source, jobNames, scope = 'observed') {
  const config = parse(source, { merge: true, maxAliasCount: 300 })
  if (!config || config.include || !Array.isArray(config.stages)) return { ...UNAVAILABLE, scope }
  const names = scope === 'configuration' ? configuredJobNames(config, jobNames) : jobNames
  const observed = new Set(names)
  const jobs = names.map((name) => {
    const job = config[name]
    if (!job || job.extends) return { name, known: false, needs: [] }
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
    return { name, known: true, needs: [...new Set(dependencies)] }
  })
  return { status: jobs.every(({ known }) => known) ? 'available' : 'partial', scope, jobs }
}

export async function readCiTopology(root, sha, jobNames, scope = 'observed') {
  if (!/^[0-9a-f]{40}$/u.test(sha)) return { ...UNAVAILABLE, scope }
  try {
    const { stdout } = await exec('git', ['show', `${sha}:.gitlab-ci.yml`], {
      cwd: root,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
      timeout: 2000,
      maxBuffer: 512 * 1024,
    })
    return projectCiTopology(stdout, jobNames, scope)
  } catch {
    return { ...UNAVAILABLE, scope }
  }
}
