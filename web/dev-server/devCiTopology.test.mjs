import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { parse } from 'yaml'
import { CI_JOB_GUIDES } from '../../scripts/qa/ci-job-guide.mjs'
import { CI_STRICT_JOB_NAMES } from '../../scripts/qa/ci-quality-shard.mjs'
import { projectCiTopology } from './devCiTopology.mjs'

const source = readFileSync(new URL('../../.gitlab-ci.yml', import.meta.url), 'utf8')

test('all visible CI definitions except release have one guide attached to their own script', () => {
  const config = parse(source, { merge: true, maxAliasCount: 300 })
  const names = Object.keys(config).filter((name) => {
    const job = config[name]
    return !name.startsWith('.') && job?.stage !== 'release' && (job?.script || job?.trigger || job?.extends)
  })
  assert.deepEqual(CI_JOB_GUIDES.map(({ name }) => name).sort(), names.sort())
  for (const { name, diagnostics } of CI_JOB_GUIDES) {
    const script = config[name].script.join('\n')
    const command = diagnostics.entry.split(' → ').at(-1)
    if (command.endsWith('.script')) assert.equal(command, `${name}.script`)
    else assert(script.includes(command), `${name} command drift`)
  }
  const main = projectCiTopology(source, CI_STRICT_JOB_NAMES, 'configuration')
  assert.equal(main.status, 'available')
  const covered = new Set(main.jobs.map(({ name }) => name))
  for (const branch of ['quality_affected', 'quality_docs']) {
    const variant = projectCiTopology(source, ['plan', branch, 'CI Gate'])
    assert.deepEqual(variant.jobs.at(-1).needs, ['plan', branch])
    covered.add(branch)
  }
  covered.add('pdf_runtime_monitor')
  assert.deepEqual([...covered].sort(), names)
  assert.deepEqual(main.jobs.find(({ name }) => name === 'CI Gate').needs, ['plan', 'quality_aggregate'])
})

test('configuration follows changes in required dependencies without retaining deleted roots or guessing ambiguous rules', () => {
  const header = 'stages: [build, check]\nbase: {stage: build}\n'
  const before = projectCiTopology(`${header}old: {needs: [base]}\nend: {needs: [old]}`, ['end'], 'configuration')
  assert.deepEqual(before.jobs.map((job) => job.name), ['end', 'old', 'base'])
  const after = projectCiTopology(`${header}new: {needs: [base]}\nend: {needs: [base, new]}`, ['end', 'old'], 'configuration')
  assert.equal(after.status, 'partial')
  assert.deepEqual(after.jobs.map((job) => job.name), ['end', 'base', 'new'])
  assert.deepEqual(after.jobs[0].needs, ['base', 'new'])
  for (const declaration of ['needs: [missing]', 'needs: [end]', 'needs: [base, base]', 'rules: [{needs: [base]}, {needs: []}]']) {
    const result = projectCiTopology(`${header}end: {${declaration}}`, ['base', 'end'])
    assert.equal(result.status, 'partial', declaration)
    assert.deepEqual(result.jobs[1], { name: 'end', known: false, needs: [] })
  }
  assert.equal(projectCiTopology(`${header}a: {needs: [b]}\nb: {needs: [a]}`, ['a', 'b']).status, 'unavailable')
  assert.equal(projectCiTopology(`${header}include: other.yml`, ['base']).status, 'unavailable')
})
