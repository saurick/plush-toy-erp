import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { createReactTestHarness, registerJSXTestLoader } from '../../../scripts/test/reactRuntime.mjs'
import { businessFormHarness } from '../../../scripts/test/businessFormHarness.mjs'
import { buildAuditLogParams } from '../utils/auditLogParams.mjs'

registerJSXTestLoader()

test('ERP 与单据历史不挂载研发追踪标识或技术排障入口', () => {
  const root = new URL('../', import.meta.url)
  const files = globSync('**/*.{js,jsx,mjs,ts,tsx}', { cwd: fileURLToPath(root), exclude: ['**/*.test.*', '**/*.spec.*'] })
  assert.ok(files.includes('pages/AuditLogsPage.jsx'))
  assert.ok(files.includes('components/business-list/DocumentStatusHistory.jsx'))
  for (const file of files) {
    const source = readFileSync(new URL(file, root), 'utf8')
    assert.doesNotMatch(source, /TraceIdentifiers|Jaeger|调用链 ID|请求号|trace_id/iu, file)
    if (file.endsWith('AuditLogsPage.jsx') || file.endsWith('DocumentStatusHistory.jsx')) {
      assert.doesNotMatch(source, /request_id|\b(?:request|trace)ID\b/iu, file)
    }
  }
})

test('操作审计列表和已打开的详情均不显示旧响应中的技术标识', async (t) => {
  const ids = { request_id: 'ac'.repeat(16), trace_id: 'be'.repeat(16) }
  const event = {
    ...ids,
    id: 17,
    source: 'admin_manage',
    event_type: 'admin_control_plane',
    event_key: 'admin_user.password.reset',
    created_at: 1792394182,
    risk_level: 'high',
    payload: { ...ids, actor: { display_name: '账号管理员' }, after: { password_reset: true } },
  }
  const ui = await businessFormHarness(t, { rpc: async (method) => {
    assert.equal(method, 'audit_logs')
    return { data: { events: [event], total: 1, document_types: [] } }
  } })
  const { MemoryRouter } = await import('react-router-dom')
  const { default: AuditLogsPage } = await import('./AuditLogsPage.jsx')
  await ui.render(createElement(MemoryRouter, { initialEntries: ['/erp/system/audit-logs'] }, createElement(AuditLogsPage)))
  await ui.click(document.querySelector('tr[data-row-key="17"]'))
  assert.ok(document.querySelector('[aria-label="操作概况"]'))
  for (const value of [...Object.values(ids), 'Jaeger', '请求号', '调用链 ID']) {
    assert.equal(document.body.textContent.includes(value), false)
  }
  assert.equal(document.querySelector('a[href*="/trace/"]'), null)
})

test('审计关键词与现有单据筛选叠加，普通单据时间线不显示排障标识', async (t) => {
  const ui = await createReactTestHarness(t)
  const { DocumentStatusTimeline } = await import('../components/business-list/DocumentStatusHistory.jsx')
  const ids = { request_id: 'request-example', trace_id: 'ab'.repeat(16) }
  for (const keyword of ['SO-01', '业务员', '确认销售订单']) {
    const params = buildAuditLogParams({ keyword, source: 'business', documentType: 'sales_order', targetKey: 'SO-01' })
    assert.equal(params.keyword, keyword)
    assert.equal(params.target_key, 'SO-01')
    assert.equal(params.target_type, 'sales_order')
  }
  const event = {
    ...ids,
    event_key: 'activate',
    action_label: '确认销售订单',
    actor_name: '业务员',
    created_at: 1792394182,
    payload: { ...ids, from_status: 'submitted', to_status: 'active' },
  }
  await ui.render(createElement(DocumentStatusTimeline, { events: [event] }))
  assert.match(ui.container.textContent, /确认销售订单/u)
  for (const value of [...Object.values(ids), 'Jaeger', '请求号', '调用链']) {
    assert.equal(ui.container.textContent.includes(value), false)
  }
})
