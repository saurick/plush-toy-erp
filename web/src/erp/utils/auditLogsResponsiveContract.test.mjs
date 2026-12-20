import assert from 'node:assert/strict'

import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { readContractSource as readFileSync } from '../../../scripts/test/publicContractSource.mjs'

function readSource(relativePath) {
  return readFileSync(
    fileURLToPath(new URL(relativePath, import.meta.url)),
    'utf8'
  )
}

test('audit logs use the shared list and adjacent detail on wide lists and a drawer in narrow panes', () => {
  const source = readSource('../pages/AuditLogsPage.jsx')
  for (const component of [
    'RecordDetailLayout',
    'BusinessPageLayout',
    'BusinessOperationPanel',
    'BusinessDataTable',
    'BusinessListToolbarActions',
  ]) {
    assert.ok(source.includes(`<${component}`))
  }
  assert.match(source, /onRow=\{openDetailFromRow\}/u)
  assert.match(source, /rowSelection=\{\{\s*type: 'radio',\s*selectedRowKeys: detailOpen && selectedEvent \? \[selectedEventId\] : \[\]/u)
  assert.match(source, /onSelect: .*=> openDetail\(record, event\.target\.closest\('tr'\)\)/u)
  assert.doesNotMatch(source, /data-audit-detail-trigger|detailColumn|查看详情/u)
  assert.match(source, /columns=\{tableColumns\}/u)
  assert.match(source, /recordDetailRow\(/u)
  assert.match(source, /open=\{!preview\.wide && detailOpen && Boolean\(selectedEvent\)\}/u)
  assert.match(source, /width=\{screens.md \? 640 : '100%'\}/u)
  assert.match(source, /rootClassName="erp-audit-detail-drawer"/u)
  assert.doesNotMatch(source, /erp-audit-workspace|erp-audit-event-list/u)
  assert.match(source, /listAllPaginatedRecords/u)
})

test('audit logs preserve drawer focus return, request recovery and server-side risk and export scope', () => {
  const source = readSource('../pages/AuditLogsPage.jsx')
  assert.match(source, /eventTriggerRef.current = row/u)
  assert.match(source, /onClose=\{viewingDocument \? returnFromDocument : viewingTracking \? returnToRecord : closeDetail\}/u)
  assert.match(source, /keyboard[\s\S]*?maskClosable[\s\S]*?destroyOnHidden/u)
  assert.match(source, /restoreEventTriggerFocus/u)
  assert.match(source, /setEvents\(\[\]\)/u)
  assert.match(source, /setSelectedEventId\(null\)/u)
  assert.match(source, /message="操作记录加载失败"/u)
  assert.match(source, /onClick=\{loadData\}/u)
  assert.match(source, /aria-label="风险等级"/u)
  assert.match(source, /riskLevel: riskFilter/u)
  assert.match(source, /recordIdentityKey: auditRowKey/u)
  assert.doesNotMatch(source, /本页风险|events\.filter\(/u)
  assert.match(source, /documentID: event\.payload\.target\.id/u)
})

test('audit logs visible summary uses registered labels and safe business copy', () => {
  const pageSource = readSource('../pages/AuditLogsPage.jsx')
  const actionCatalog = readSource('./auditActionFilters.mjs')

  assert.match(
    pageSource,
    /const registeredMeta = actionMetaMap\[event\.event_key\]/u
  )
  assert.match(
    pageSource,
    /getVisibleAuditText\(event\.action_label, '其他系统操作'\)/u
  )
  assert.match(
    pageSource,
    /return summarizeChange\(event\.payload, options\)/u
  )
  assert.match(pageSource, /getAuditChangeSummary\(record, \{ limit: 1 \}\)/u)
  assert.match(pageSource, /exportValue: getAuditChangeSummary/u)
  assert.doesNotMatch(pageSource, /event\.summary/u)
  for (const eventKey of [
    'role.settings.set',
    'admin_user.revoked',
    'customer_config.publish',
    'customer_config.activate',
    'customer_config.rollback',
    'workflow_task.break_glass',
  ]) {
    assert.match(
      actionCatalog,
      new RegExp(`'${eventKey.replaceAll('.', '\\.')}':`, 'u')
    )
  }
  assert.match(pageSource, /return '系统准备未完成，请联系管理员检查系统设置'/u)
  assert.match(pageSource, /return '系统设置需要管理员检查'/u)
  const changesSource = readSource('./auditLogChanges.mjs')
  assert.match(changesSource, /visibleAuditChangeKeys\.has\(key\)/u)
  assert.match(changesSource, /accountStatusLabelMap/u)
  assert.match(changesSource, /roleTypeLabelMap/u)
  assert.match(pageSource, /getAuditChangeSummary\(event\)/u)
  assert.doesNotMatch(
    pageSource,
    /admin_bootstrap\.blocked'[\s\S]{0,180}event\.payload\?\.reason/u
  )
  assert.doesNotMatch(pageSource, /payload\.reason/u)
  assert.doesNotMatch(pageSource, /return event\.summary/u)
})
