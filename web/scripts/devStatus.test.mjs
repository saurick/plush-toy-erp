import assert from 'node:assert/strict'
import test from 'node:test'
import { reportServices } from './devStatus.mjs'

test('三端状态只在后端、两个独立页面与专用库均确认时通过', async () => {
  for (const unavailable of ['', 'backend', 'stale', 'erp', 'workbench', 'database']) {
    const lines = []
    const check = async (name, value) => {
      if (name === unavailable) throw new Error('private details')
      return value
    }
    const ready = await reportServices({
      backend: () => check('backend', {
        state: 'running',
        database: 'passed',
        sourceCurrent: unavailable !== 'stale',
        buildCurrent: true,
      }),
      site: (port, workbench) => check(workbench ? 'workbench' : 'erp', String(port)),
      database: () => check('database', true),
      write: (line) => lines.push(line),
    })
    assert.equal(ready, !unavailable)
    const output = lines.join('\n')
    assert.match(output, /\[ERP\]/u)
    assert.match(output, /\[控制台\]/u)
    assert.match(output, /专用库/u)
    assert.doesNotMatch(output, /private details/u)
  }
})
