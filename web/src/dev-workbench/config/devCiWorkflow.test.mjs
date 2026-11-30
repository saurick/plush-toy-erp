import assert from 'node:assert/strict'
import test from 'node:test'
import { buildCiDiagnosticText, CI_WORKFLOW_SECTIONS, formatCiWorkflowSection } from './devCiWorkflow.mjs'

test('diagnostic copy preserves missing evidence and never serializes unrelated private fields', () => {
  const text = buildCiDiagnosticText({ repository: { commit: 'a'.repeat(40), dirty: true, token: 'private-token' }, evidence: { status: 'unavailable', jobs: [], rawLog: 'private-log' } })
  assert.match(text, /存在未提交改动/u)
  assert.match(text, /无可读记录/u)
  assert.match(text, /CI SHA：未读取/u)
  assert.doesNotMatch(text, /private-token|private-log/u)
})

test('diagnostic copy keeps failure identity and native Job links without inventing a first pass rate', () => {
  const failed = { id: 20, name: 'quality_web_checks', status: 'completed', conclusion: 'failure', attemptCount: 2, durationMs: 100, queueMs: null, url: 'https://example.test/job/20' }
  const text = buildCiDiagnosticText({ evidence: { gitSha: 'b'.repeat(40), pipeline: { id: 10, status: 'completed', conclusion: 'failure' }, jobs: [failed], topology: { status: 'available', jobs: [{ name: failed.name, needs: ['prepare'] }] } }, job: failed })
  assert.match(text, /quality_web_checks \/ 20 \/ completed \/ failure/u)
  assert.match(text, /日志 URL：https:\/\/example.test\/job\/20/u)
  assert.doesNotMatch(text, /执行次数：|前置依赖：|排队 ms：/u)
  assert.match(text, /不能单独推导首次通过率/u)
})

test('diagnostic copy keeps Job commands and artifacts but omits script references', () => {
  const prepare = { name: 'prepare', id: 1, status: 'completed', conclusion: 'success' }
  const runTests = { ...prepare, name: 'quality_node', id: 2 }
  const artifact = 'output/ci/runner-capacity-observation.json'
  const command = 'node scripts/qa/ci-quality-shard.mjs --shard node'
  const details = { environment: '锁定依赖', evidence: [artifact], triage: [] }
  const text = buildCiDiagnosticText({ evidence: { jobs: [prepare, runTests],
jobGuides: [
    { name: prepare.name, diagnostics: { ...details, entry: '.gitlab-ci.yml → prepare.script' } },
    { name: runTests.name, diagnostics: { ...details, entry: command } },
  ] } })
  assert(!text.includes('.gitlab-ci.yml'))
  assert(text.includes(artifact))
  assert(text.includes(command))
})

test('copyable instructions include complete table rows and commands without source paths', () => {
  const section = CI_WORKFLOW_SECTIONS.find(({ key }) => key === 'coverage')
  const text = formatCiWorkflowSection(section)
  assert.match(text, /Web ESLint \/ Stylelint \| ESLint 按路径；不含 Stylelint \| 当前未包含/u)
  assert.doesNotMatch(text, /定义来源|scripts\/qa\/affected\.mjs/u)
  const commit = CI_WORKFLOW_SECTIONS.find(({ key }) => key === 'commit')
  assert.match(formatCiWorkflowSection(commit), /bash scripts\/qa\/affected\.sh --plan --staged/u)
  assert(CI_WORKFLOW_SECTIONS.every(({ table }) => !table || table.rows.every((row) => row.length === table.headers.length)))
})

test('diagnostic copy keeps the pipeline identity when only the last read is available', () => {
  const text = buildCiDiagnosticText({
    evidence: { gitSha: 'b'.repeat(40), status: 'passed', coversWorkingTree: true, pipeline: { id: 10, status: 'completed', conclusion: 'success' } },
    stale: true,
  })
  assert.match(text, /上次读取；本次状态与覆盖范围尚未核实/u)
  assert.match(text, /Pipeline：10 \/ completed \/ success/u)
})
