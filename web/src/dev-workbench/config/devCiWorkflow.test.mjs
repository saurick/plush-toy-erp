import assert from 'node:assert/strict'
import test from 'node:test'
import { CI_WORKFLOW_SECTIONS } from './devCiWorkflow.mjs'

test('CI guidance retains complete rows and registered reference commands', () => {
  const section = CI_WORKFLOW_SECTIONS.find(({ key }) => key === 'coverage')
  const text = section.table.rows.map((row) => row.join(' | ')).join('\n')
  assert.match(text, /Web ESLint \/ Stylelint \| ESLint 按路径；不含 Stylelint \| 当前未包含/u)
  assert.doesNotMatch(text, /定义来源|scripts\/qa\/affected\.mjs/u)
  const commit = CI_WORKFLOW_SECTIONS.find(({ key }) => key === 'commit')
  assert.match(commit.commands.join('\n'), /bash scripts\/qa\/affected\.sh --plan --staged/u)
  assert(CI_WORKFLOW_SECTIONS.every(({ table }) => !table || table.rows.every((row) => row.length === table.headers.length)))
})
