import { verifyColumnDivider } from './splitDividerAssertions.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import { assertBusinessTextContrast } from './businessViewDetailAssertions.mjs'
import { dateFilterButton, manualDateInputs, openDateFilter } from './dateFilterActions.mjs'
import { currentBusinessDate } from '../../src/erp/utils/businessDate.mjs'
import { openBusinessTableTool, readListWorkbook } from './businessTableTools.mjs'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'

const events = Array.from({ length: 201 }, (_, index) => ({
  id: index + 1,
  source: index % 2 ? 'server_bootstrap' : 'admin_manage',
  event_key: index % 2 ? 'admin_bootstrap.blocked' : 'admin_user.roles.set',
  created_at: Date.parse('2026-09-26T12:00:00+08:00') / 1000 - index,
  payload: {
    actor: { display_name: '系统管理员', username: 'audit-admin' },
    target: {
      type: 'admin_user',
      display_name: `历史员工${index + 1}`,
      username: `employee-${index + 1}`,
    },
    before: {
      display_name: '原姓名',
      phone: '13812345678',
      disabled: false,
      is_super_admin: false,
      role_keys: ['sales'],
      version: 1,
    },
    after: {
      display_name: '新姓名',
      phone: '13912345678',
      disabled: true,
      is_super_admin: true,
      role_keys: ['sales', 'warehouse'],
      version: 2,
    },
    reason: '不可暴露的内部诊断',
  },
}))

const trackingProcessID = 1048
const restrictedProcessID = 1049
for (const [index, processID, actor] of [
  [197, trackingProcessID, { id: 14, display_name: '流程发起人', role_key: 'sales' }],
  [199, restrictedProcessID, { id: 15 }],
]) {
  events[index] = {
    id: index + 1,
    source: 'workflow',
    event_type: 'process_instance_created',
    event_key: `process_instance.created/${processID}`,
    action_label: '发起流程',
    created_at: events[index].created_at,
    payload: { actor, target: { type: 'process_instance', id: processID, key: String(processID) } },
  }
}
const tracking = {
  summary: {
    kind: 'process',
    id: trackingProcessID,
    process_key: 'sales_order_acceptance',
    title: '',
    source_type: 'sales_order',
    source_id: 1,
    source_no: 'SO-AUDIT-TRACKING',
    display_context: null,
    status: 'active',
    resolution_kind: null,
    started_at: events[197].created_at,
    updated_at: events[197].created_at,
    completed_at: null,
    initiator_name: '流程发起人',
    initiator_role_key: 'sales',
    current_tasks: [],
  },
  nodes: [],
  tasks: [],
  current_task_access: [],
  events: [],
  events_truncated: false,
  next_event_id: 0,
}

const approvalSettingsAuditAction = 'customer_config.approval_settings.apply'
const previousApprovalRevision = `approval-old.${'a'.repeat(48)}`
const activeApprovalRevision = `approval-new.${'b'.repeat(51)}`
events[195] = {
  ...events[195],
  source: 'customer_config',
  event_type: 'customer_config_control_plane',
  event_key: approvalSettingsAuditAction,
  payload: {
    action: approvalSettingsAuditAction,
    actor: { id: 1 },
    target: { type: 'customer_config_revision', key: `demo/${activeApprovalRevision}` },
    after: {
      status: 'active',
      previous_active_revision: previousApprovalRevision,
      config_hash: 'approval-hash-fixture',
    },
  },
}

const documentTypes = [
  { value: 'purchase_receipt', label: '收货单', actions: [{ value: 'post', label: '过账' }] },
  { value: 'sales_order', label: '销售订单', actions: [{ value: 'cancel', label: '手工取消' }, { value: 'reject', label: '审批退回' }] },
  { value: 'shipment', label: '出货单', actions: [{ value: 'finance_release', label: '财务放行' }] },
]
const businessEvents = [
  ['sales_order', 'cancel', '手工取消', 'SO-018', 18, 'active', 'canceled', '订单撤回'],
  ['sales_order', 'reject', '审批退回', 'SO-021', 21, '', '', '需补充资料'],
  ['shipment', 'finance_release', '财务放行', 'SH-018', 18, 'PENDING', 'APPROVED', ''],
  ['purchase_receipt', 'post', '过账', 'GR-112', 112, 'DRAFT', 'POSTED', ''],
].map(([kind, action, label, no, id, from, to, reason], index) => ({
  id: 1,
  source: 'business',
  event_type: kind,
  event_key: action,
  action_label: label,
  risk_level: index === 0 || action === 'post' ? 'high' : 'warning',
  created_at: 1796999600 - index,
  payload: {
    origin: ['order', 'result', 'transition', 'transition'][index],
    actor: { id: 14, display_name: '经办人甲' },
    target: { type: kind, id, key: no, name: `${documentTypes.find((item) => item.value === kind).label} · ${no}` },
    from_status: from,
    to_status: to,
    reason,
  },
}))

export async function installAuditRoute(page) {
  page.auditRequests = []
  let failureConsumed = false
  let firstTrackingRead = true
  let firstDocumentRead = true
  await page.route('**/rpc/workflow', (route) => {
    const { id, method, params = {} } = route.request().postDataJSON()
    let result
    if (method === 'get_tracking' && params.id === trackingProcessID) {
      result = firstTrackingRead ? { code: 50000, message: '读取失败' } : styleRpcResult({ tracking })
      firstTrackingRead = false
    } else if (method === 'get_tracking' && params.id === restrictedProcessID) {
      result = { code: 40304, message: '无权查看' }
    } else if (method === 'list_exceptions' && params.tracking_id === trackingProcessID) {
      result = styleRpcResult({ items: [], total: 0, view_total: 0 })
    } else {
      return route.fallback()
    }
    return route.fulfill({ json: { jsonrpc: '2.0', id, result } })
  })
  await page.route('**/rpc/admin', async (route) => {
    const { id, method, params = {} } = route.request().postDataJSON()
    if (method !== 'audit_logs') return route.fallback()
    page.auditRequests.push(params)
    if (params.keyword === '慢查询') await delay(500)
    if (params.keyword === '读取失败' && !failureConsumed) {
      failureConsumed = true
      return route.fulfill({
        json: {
          jsonrpc: '2.0',
          id,
          result: { code: 50000, message: '读取失败' },
        },
      })
    }
    if (params.document_id && firstDocumentRead) {
      firstDocumentRead = false
      return route.fulfill({
        json: { jsonrpc: '2.0', id, result: { code: 50000, message: '单据记录读取失败' } },
      })
    }
    const candidates = params.document_id ? [
      ...businessEvents,
      ...[['activate', '订单生效'], ['submit', '提交']].map(([event_key, action_label], index) => ({
        ...businessEvents[0],
        id: index + 2,
        event_key,
        action_label,
        created_at: 1795746172,
        risk_level: 'normal',
        payload: { ...businessEvents[0].payload, origin: 'result', from_status: '', to_status: '', reason: '' },
      })),
    ] : params.source === 'business' ? businessEvents : events
    const filtered = candidates.filter(
      (event) =>
        (!params.source || params.source === event.source) &&
        (!params.risk_level || params.risk_level === event.risk_level) &&
        (!params.target_type || params.target_type === event.event_type) &&
        (!params.document_id || params.document_id === event.payload.target.id) &&
        (!params.target_key || params.target_key === event.payload.target.key) &&
        (!params.actor_key || params.actor_key === event.payload.actor.display_name) &&
        (!params.event_key || params.event_key === event.event_key) &&
        (!params.event_type || params.event_type === event.event_type) &&
        (!params.keyword ||
          params.keyword === '读取失败' ||
          JSON.stringify(event.payload).includes(params.keyword))
    )
    await route.fulfill({
      json: {
        jsonrpc: '2.0',
        id,
        result: styleRpcResult(
          { ...stylePaginatedRpcData(filtered, 'events', params), document_types: documentTypes }
        ),
      },
    })
  })
}

export function createAuditLogScenarios({
  path,
  outputDir,
  expectHeading,
  assertTextAbsent,
  assertNoHorizontalOverflow,
  assert,
}) {
  const verifyPageHelp = async (page) => {
    const header = page.locator('.erp-audit-records-page .erp-business-page-header-card')
    const trigger = header.getByRole('button', { name: '查看系统操作记录页面说明' })
    const compact = page.viewportSize().width < 768
    const requests = page.auditRequests.length
    const hint = page.locator('.erp-supplemental-help-popover:visible')
    const example = hint.getByRole('button', { name: '这页怎么用' })
    assert.equal(await trigger.locator('[data-icon="info-circle"]').count(), 1)
    assert.equal(await header.locator('.erp-business-page-help-trigger').count(), 0)
    const bounds = await trigger.boundingBox()
    assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= page.viewportSize().width)
    if (compact) {
      assert(bounds.width >= 44 && bounds.height >= 44)
      await trigger.click()
      await example.waitFor()
      await trigger.click()
      await hint.waitFor({ state: 'hidden' })
      await trigger.click()
    } else {
      await trigger.hover()
      await hint.getByText(/按账号、姓名或单号查找记录/u).waitFor()
      await page.keyboard.press('Escape')
      await hint.waitFor({ state: 'hidden' })
      await trigger.press('Enter')
    }
    await example.waitFor()
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
    assert.equal(await page.getByRole('dialog', { name: '系统操作记录怎么用' }).count(), 0)
    if (compact) await example.click()
    else {
      await trigger.press('Tab')
      assert(await example.evaluate((el) => el === document.activeElement))
      await page.keyboard.press('Enter')
    }
    const guide = page.getByRole('dialog', { name: '系统操作记录怎么用' })
    const sources = guide.getByRole('table', { name: '这里可以查什么？' })
    const changes = guide.getByRole('table', { name: '变更前后对照示例' })
    await sources.waitFor()
    await hint.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => Boolean(document.activeElement?.closest('.erp-business-page-help-modal')))
    assert.equal(await sources.locator('tbody tr').count(), 6)
    await guide.getByText(/查看该单全部操作/u).waitFor()
    assert.deepEqual(await changes.locator('tbody tr').first().locator('th, td').allTextContents(), ['手工取消销售订单', '已生效', '已取消'])
    assert.equal(await guide.getByText('完成后交给谁').count(), 0)
    await guide.getByText(/「未记录」/u).scrollIntoViewIfNeeded()
    assert(await guide.locator('.ant-modal-body, table').evaluateAll((nodes) => nodes.every((el) => el.scrollWidth <= el.clientWidth + 1)))
    if (compact) await guide.getByRole('button', { name: '我知道了' }).click()
    else await page.keyboard.press('Escape')
    await guide.waitFor({ state: 'hidden', timeout: 5000 })
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '查看系统操作记录页面说明')
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
    assert.equal(await hint.count(), 0)
    assert.equal(page.auditRequests.length, requests, '打开和关闭帮助不重新查询操作记录')
  }

  const verifyDetailSections = async (drawer) => {
    const sections = await drawer.locator('.erp-audit-record-detail > section').evaluateAll((nodes) =>
      nodes.slice(1).map((section, index) => {
        const style = getComputedStyle(section)
        return {
          border: style.borderTopWidth,
          borderStyle: style.borderTopStyle,
          color: style.borderTopColor,
          inset: parseFloat(style.paddingTop),
          gap: section.getBoundingClientRect().top - nodes[index].getBoundingClientRect().bottom,
        }
      })
    )
    assert.equal(sections.length, 2)
    for (const section of sections) {
      assert.equal(section.border, '1px')
      assert.equal(section.borderStyle, 'solid')
      assert.notEqual(section.color, 'rgba(0, 0, 0, 0)')
      assert.ok(section.inset >= 12 && section.gap >= 14, JSON.stringify(section))
    }
  }
  const detailRegion = (page) => page.locator(page.viewportSize().width >= 1440
    ? '.erp-audit-records-page .erp-record-preview'
    : '.erp-audit-detail-drawer')
  const verifyDetail = async (page, width) => {
    const firstRow = page.locator('.ant-table-tbody tr[data-row-key]').first()
    const trigger = firstRow
    const selectedRows = page.locator('tr[data-row-key].ant-table-row-selected')
    const checked = page.locator('tr[data-row-key] input[type="radio"]:checked')
    const verifySelection = async (row) => {
      assert.equal(await checked.count(), row ? 1 : 0)
      assert.equal(await selectedRows.count(), row ? 1 : 0)
      if (row) {
        assert.equal(await row.locator('input[type="radio"]').isChecked(), true)
        assert.equal(await selectedRows.getAttribute('data-row-key'), await row.getAttribute('data-row-key'))
      }
    }
    await verifySelection(null)
    assert.equal(await trigger.getAttribute('tabindex'), '0')
    assert.equal(await page.getByRole('button', { name: '查看详情', exact: true }).count(), 0)
    await trigger.press('Enter')
    const drawer = detailRegion(page)
    await drawer.getByRole('heading', { name: '字段变化' }).waitFor()
    await verifySelection(firstRow)
    await drawer.getByRole('rowheader', { name: '岗位信息版本' }).waitFor()
    assert.equal(await drawer.locator('tbody tr').count(), 6)
    await verifyDetailSections(drawer)
    await assertTextAbsent(page, '13812345678')
    await assertTextAbsent(page, '不可暴露的内部诊断')
    if (page.viewportSize().width >= 1440) {
      const list = page.locator('.erp-audit-records-page .erp-business-data-table-card')
      const [left, right] = await Promise.all([list.boundingBox(), drawer.boundingBox()])
      assert(left.width >= 680 && left.x + left.width <= right.x && right.width >= 350)
      assert.equal(await page.getByRole('dialog').count(), 0)
      assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
      assert.equal(await drawer.getByRole('button', { name: '上一条' }).isDisabled(), true)
      const reads = page.auditRequests.length
      await verifyColumnDivider(page, drawer)
      await drawer.getByRole('button', { name: '下一条' }).click()
      const second = list.locator('tr[data-row-key]').nth(1)
      assert.equal(await second.getAttribute('aria-expanded'), 'true')
      await verifySelection(second)
      await page.keyboard.press('ArrowUp')
      assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
      await verifySelection(firstRow)
      await second.getByRole('radio').click()
      await verifySelection(second)
      await firstRow.getByRole('cell').nth(1).click()
      await verifySelection(firstRow)
      assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
      assert.equal(page.auditRequests.length, reads)
      const theme = await page.locator('html').getAttribute('data-erp-theme')
      await page.screenshot({ path: path.join(outputDir, `audit-preview-${theme}.png`), animations: 'disabled' })
    } else {
      const panel = drawer.locator('.ant-drawer-content-wrapper')
      assert(Math.abs((await panel.boundingBox()).width - width) < 2)
    }
    const body = drawer.locator('.ant-drawer-body, .erp-record-preview__body')
    assert(await body.evaluate((node) => node.scrollWidth <= node.clientWidth + 1))
    await assertNoHorizontalOverflow(page, 'audit-detail')
    await page.keyboard.press('Escape')
    await drawer.waitFor({ state: 'hidden' })
    await page.waitForFunction(() =>
      document.activeElement?.matches('tr[data-row-key]')
    )
    await verifySelection(null)
    await firstRow.getByRole('radio', { name: /查看/ }).click()
    await drawer.getByRole('heading', { name: '字段变化' }).waitFor()
    await verifySelection(firstRow)
    await page.keyboard.press('Escape')
    await drawer.waitFor({ state: 'hidden' })
    await verifySelection(null)
  }
  const selectOption = async (page, name, label) => {
    const combo = page.getByRole('combobox', { name, exact: true })
    await page.locator('.ant-select-selector').filter({ has: combo }).click()
    await page.locator('.ant-select-dropdown:visible').getByText(label, { exact: true }).click()
  }
  const selectSource = async (page, label) => {
    if (page.viewportSize().width >= 768) {
      await page.getByRole('group', { name: '操作来源' }).getByRole('button', { name: label, exact: true }).click()
      return
    }
    await selectOption(page, '操作来源', label)
  }
  const verifyProcessInitiationAudit = async (page) => {
    const drawer = detailRegion(page)
    const sources = page.getByRole('group', { name: '操作来源' })
    const types = page.getByRole('group', { name: '操作类型' })
    const search = page.getByPlaceholder('搜索操作记录', { exact: true })
    const allowedRow = page.locator('tr[data-row-key="198"]')
    await search.fill('流程发起人')
    await search.press('Enter')
    await page.locator('tr[data-row-key="200"]').waitFor({ state: 'hidden' })
    await allowedRow.getByRole('cell').nth(1).click()
    const initiation = drawer.getByRole('region', { name: '操作概况' })
    const result = drawer.getByRole('region', { name: '发起结果' })
    for (const field of ['发起时间', '发起人', '流程发起人（账号 #14）', '发起时岗位', '业务']) {
      await initiation.getByText(field, { exact: true }).waitFor()
    }
    await result.getByText('流程实例 #1048', { exact: true }).waitFor()
    await result.getByText('已发起', { exact: true }).waitFor()
    assert.equal(await drawer.getByRole('region', { name: '字段变化' }).count(), 0)
    await verifyDetailSections(drawer)
    const flowLink = result.getByRole('button', { name: '查看流程', exact: true })
    const retry = result.getByRole('button', { name: '重试', exact: true })
    await retry.waitFor()
    assert.equal(await flowLink.count(), 0)
    await retry.click()
    await flowLink.click()
    const trackingRegion = drawer.getByRole('region', { name: '流程详情', exact: true })
    await trackingRegion.getByRole('group', { name: '当前进度', exact: true }).waitFor()
    await assertNoHorizontalOverflow(page, 'audit-process-tracking')
    const { length: readsBeforeReturn } = page.auditRequests
    await drawer.getByRole('button', { name: '返回记录', exact: true }).click()
    await page.waitForFunction(() => document.activeElement?.textContent === '查看流程')
    await drawer.getByRole('button', { name: page.viewportSize().width >= 1440 ? '关闭详情' : '完成', exact: true }).click()
    await drawer.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.dataset.rowKey === '198')
    assert.equal(await search.inputValue(), '流程发起人')
    if (page.viewportSize().width >= 768) assert.equal(await sources.getByRole('button', { name: '流程与任务', pressed: true }).count(), 1)
    else await page.locator('.erp-business-operation-panel__content-switch').getByText('流程与任务', { exact: true }).waitFor()
    if (page.viewportSize().width >= 768) assert.equal(await types.getByRole('button', { name: '发起流程', pressed: true }).count(), 1)
    else await page.locator('.ant-select-selection-item[title="发起流程"]').waitFor()
    assert.equal(page.auditRequests.length, readsBeforeReturn)

    await search.fill('')
    await search.press('Enter')
    await page.locator('tr[data-row-key="200"]').press('Enter')
    await initiation.getByText('未记录', { exact: true }).waitFor()
    await result.getByText('当前无权查看该流程详情。', { exact: true }).waitFor()
    assert.equal(await flowLink.count(), 0)
    await page.keyboard.press('Escape')
    await drawer.waitFor({ state: 'hidden' })
  }
  const verifyApprovalSettingsAudit = async (page) => {
    await selectSource(page, '客户业务设置')
    const action = page
      .getByRole('group', { name: '操作类型' })
      .getByRole('button', { name: '审批责任保存并生效', exact: true })
    const [read] = await Promise.all([
      page.waitForResponse((response) =>
        response.url().endsWith('/rpc/admin') &&
        response.request().postDataJSON()?.params?.event_key === approvalSettingsAuditAction
      ),
      page.viewportSize().width < 768 ? selectOption(page, '操作类型', '审批责任保存并生效') : action.click(),
    ])
    const { params } = read.request().postDataJSON()
    assert.equal(params.source, 'customer_config')
    assert.equal(params.event_type, undefined)
    assert.equal(params.offset, 0)
    const row = page.locator('.ant-table-tbody tr[data-row-key="196"]')
    await row.getByText('高风险', { exact: true }).waitFor()
    await row.press('Enter')
    const drawer = detailRegion(page)
    const versions = drawer.getByRole('region', { name: '版本证据' })
    for (const text of ['前一版', '生效版', previousApprovalRevision, activeApprovalRevision]) {
      await versions.getByText(text, { exact: true }).waitFor()
    }
    await verifyDetailSections(drawer)
    const versionCards = await versions.locator('.erp-audit-record-detail__versions > dl').evaluateAll((nodes) => nodes.map((node) => {
      const { x, y, right, bottom } = node.getBoundingClientRect()
      return { x, y, right, bottom, overflow: node.scrollWidth - node.clientWidth }
    }))
    assert.equal(versionCards.length, 2)
    const [previous, active] = versionCards
    assert.ok(versionCards.every((card) => card.overflow <= 1), JSON.stringify(versionCards))
    if ((await versions.boundingBox()).width <= 440) {
      assert.ok(Math.abs(previous.x - active.x) < 1 && previous.bottom < active.y)
    } else {
      assert.ok(Math.abs(previous.y - active.y) < 1 && previous.right < active.x)
    }
    await assertTextAbsent(page, 'approval-hash-fixture')
    await page.keyboard.press('Escape')
    await drawer.waitFor({ state: 'hidden' })
    if (page.viewportSize().width < 768) await page.locator('.ant-select-selection-item[title="审批责任保存并生效"]').waitFor()
    else assert.equal(await action.getAttribute('aria-pressed'), 'true')
    await page.waitForFunction(() =>
      document.activeElement?.matches('tr[data-row-key]')
    )
    await assertNoHorizontalOverflow(page, 'approval-settings-audit')
  }
  const verifyDocumentAudit = async (page) => {
    await selectSource(page, '业务单据')
    const table = page.locator('.ant-table-tbody')
    const drawer = detailRegion(page)
    await table.getByText('手工取消', { exact: true }).waitFor()
    const posted = table.locator('tr[data-row-key]').filter({ hasText: 'GR-112' })
    await posted.locator('.erp-status-action[data-business-tone="success"]').getByText('过账', { exact: true }).waitFor()
    assert.equal(await posted.locator('.ant-tag-red').textContent(), '高风险')
    const { width } = page.viewportSize()
    const mode = await page.locator('html').getAttribute('data-erp-theme') || 'light'
    await assertBusinessTextContrast(posted.locator('.ant-tag-red'), `audit-risk-${mode}`, width, outputDir)
    await table.getByText('审批退回', { exact: true }).click()
    await drawer.getByText('未记录', { exact: true }).waitFor()
    await drawer.getByText('需补充资料', { exact: true }).waitFor()
    assert.equal(await drawer.locator('.erp-status-action').getAttribute('data-business-tone'), 'warning')
    assert.equal(await drawer.locator('.erp-business-state-text[data-business-tone="danger"]').textContent(), '单据已取消')
    await page.keyboard.press('Escape')
    await drawer.waitFor({ state: 'hidden' })
    await table.getByText('财务放行', { exact: true }).click()
    await drawer.getByText('已放行', { exact: true }).waitFor()
    assert.equal(await drawer.getByText('已出货', { exact: true }).count(), 0)
    await page.keyboard.press('Escape')
    await drawer.waitFor({ state: 'hidden' })
    await selectOption(page, '单据类型', '销售订单')
    await table.getByText('财务放行', { exact: true }).waitFor({ state: 'hidden' })
    await table.getByText('手工取消', { exact: true }).waitFor()
    const label = page.locator('.erp-audit-records-page__documents .ant-select-selection-item').first()
    assert.equal(await label.innerText(), '销售订单')
    assert.ok(await label.evaluate((node) => node.scrollWidth <= node.clientWidth + 1))
    assert.equal(page.auditRequests.at(-1).target_type, 'sales_order')
    const filters = page.locator('.erp-business-filter-popover__content')
    await page.getByRole('button', { name: '筛选', exact: true }).click()
    const actor = filters.getByPlaceholder('完整账号或姓名')
    const number = filters.getByPlaceholder('完整单号')
    await actor.fill('经办人甲')
    await actor.press('Enter')
    await number.fill('SO-018')
    await number.press('Enter')
    await table.getByText('审批退回', { exact: true }).waitFor({ state: 'hidden' })
    await table.getByText('手工取消', { exact: true }).waitFor()
    assert.equal(page.auditRequests.at(-1).actor_key, '经办人甲')
    assert.equal(page.auditRequests.at(-1).target_key, 'SO-018')
    await filters.getByRole('button', { name: '清空筛选', exact: true }).click()
    await table.getByText('审批退回', { exact: true }).waitFor()
    assert.equal(await number.inputValue(), '')
    assert.equal(await actor.inputValue(), '')
    await filters.getByRole('button', { name: '高风险', exact: true }).click()
    await filters.getByRole('button', { name: '收起', exact: true }).click()
    await table.getByText('手工取消', { exact: true }).waitFor()
    assert.equal(page.auditRequests.at(-1).risk_level, 'high')
    assert.equal(await table.locator('tr[data-row-key]').count(), 1)
    await table.getByText('手工取消', { exact: true }).click()
    await drawer.getByText('已生效', { exact: true }).waitFor()
    await drawer.getByRole('button', { name: '查看该单全部操作' }).click()
    const retry = drawer.getByRole('button', { name: '重试' })
    await retry.waitFor()
    assert.equal(await drawer.getByText('订单撤回', { exact: true }).count(), 0)
    await retry.click()
    await drawer.getByText('手工取消', { exact: true }).waitFor()
    const trail = drawer.getByRole('list', { name: '该单操作记录' })
    assert.deepEqual(await trail.locator('.erp-status-action').allTextContents(), ['手工取消', '订单生效', '提交'])
    assert.equal(await trail.locator('.erp-status-history__note').count(), 1)
    assert.equal(await trail.locator('.erp-business-status-tag').first().textContent(), '高风险')
    assert.match(await trail.innerText(), /以上 2 条历史记录未保存变更前后的状态/u)
    assert.doesNotMatch(await trail.innerText(), /办理结果|前后状态/u)
    assert.ok(await trail.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await assertBusinessTextContrast(trail, `audit-trail-${mode}`, width, outputDir)
    await drawer.screenshot({ path: path.join(outputDir, `audit-trail-${mode}-${width}.png`), animations: 'disabled' })
    assert.equal(page.auditRequests.at(-1).document_id, 18)
    assert.equal(page.auditRequests.at(-1).risk_level, undefined)
    await drawer.getByRole('button', { name: '返回记录' }).click()
    await drawer.getByText('订单撤回', { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await drawer.waitFor({ state: 'hidden' })
    assert.equal(await table.locator('tr[data-row-key]').count(), 1)
    await assertNoHorizontalOverflow(page, `audit-document-${page.viewportSize().width}`)
    if (page.viewportSize().width >= 1024) {
      const download = page.waitForEvent('download')
      await openBusinessTableTool(page, '导出筛选结果')
      const workbookRows = await readListWorkbook(await download)
      const workbookText = workbookRows.flat().join('\n')
      assert(workbookText.includes('SO-018') && workbookText.includes('已生效 → 已取消') && !workbookText.includes('SO-021'))
      assert.equal(page.auditRequests.at(-1).risk_level, 'high')
    }
  }
  const desktop = {
    name: 'system-audit-logs-desktop',
    path: '/erp/system/audit-logs',
    auth: 'admin',
    viewport: { width: 1440, height: 900 },
    beforeNavigate: installAuditRoute,
    verify: async (page) => {
      await expectHeading(page, '系统操作记录')
      await page.locator('.ant-table-tbody tr[data-row-key]').first().waitFor()
      assert.equal(
        await page.locator('.ant-table-tbody tr[data-row-key]').count(),
        50
      )
      const filters = page.locator('.erp-business-filter-popover__content')
      const sources = page.getByRole('group', { name: '操作来源', exact: true })
      const types = page.getByRole('group', { name: '操作类型', exact: true })
      const sourceButton = (label) => sources.getByRole('button', { name: label, exact: true })
      const typeButton = (label) => types.getByRole('button', { name: label, exact: true })
      const rows = page.locator('.ant-table-tbody tr[data-row-key]')
      assert.equal(await types.count(), 0)
      await sourceButton('系统管理').click()
      const originalViewport = page.viewportSize()
      for (const width of [1024, 1920, 3840]) {
        await page.setViewportSize({ ...originalViewport, width })
        await typeButton('员工岗位变更').waitFor()
        const sourceBounds = await sources.boundingBox()
        const typeBounds = await types.boundingBox()
        assert(typeBounds.y >= sourceBounds.y + sourceBounds.height, '操作类型在来源按钮下方')
        await assertNoHorizontalOverflow(page, `操作类型按钮 ${width}px`)
      }
      await page.setViewportSize(originalViewport)
      await page.locator('.ant-pagination-next button').click()
      await rows.getByText('历史员工101', { exact: false }).first().waitFor()
      await verifyPageHelp(page)
      assert.equal(await page.locator('.ant-pagination-item-active').innerText(), '2')
      assert.equal(await sourceButton('系统管理').getAttribute('aria-pressed'), 'true')
      await typeButton('员工岗位变更').press('Enter')
      await page.locator('tr[data-row-key="1"]').waitFor()
      assert.equal(page.auditRequests.at(-1).offset, 0)
      assert.equal(page.auditRequests.at(-1).event_key, 'admin_user.roles.set')
      await typeButton('创建员工账号').click()
      await page.getByText('当前条件下没有操作记录', { exact: true }).waitFor()
      await sourceButton('流程与任务').click()
      await types.getByRole('button', { name: '全部操作', pressed: true }).waitFor()
      assert.equal(await typeButton('创建员工账号').count(), 0)
      await rows.nth(1).getByText('发起流程', { exact: true }).waitFor()
      assert.equal(page.auditRequests.at(-1).event_key, undefined)
      const initiatedRead = page.waitForResponse((response) => {
        if (!response.url().endsWith('/rpc/admin')) return false
        return response.request().postDataJSON()?.params?.event_type === 'process_instance_created'
      })
      await typeButton('发起流程').click()
      await initiatedRead
      await rows.nth(1).getByText('发起流程', { exact: true }).waitFor()
      assert.equal(await rows.count(), 2)
      assert.equal(page.auditRequests.at(-1).source, 'workflow')
      assert.equal(page.auditRequests.at(-1).event_key, undefined)
      const filteredDownload = page.waitForEvent('download')
      await openBusinessTableTool(page, '导出筛选结果')
      const initiatedRows = await readListWorkbook(await filteredDownload)
      const initiatedText = initiatedRows.flat().join('\n')
      assert.equal(initiatedRows.length, 3)
      assert(initiatedText.includes('流程实例 #1048') && initiatedText.includes('流程实例 #1049'))
      await verifyProcessInitiationAudit(page)
      await page.getByRole('button', { name: '筛选', exact: true }).click()
      assert.equal(await filters.getByRole('combobox', { name: '操作类型' }).count(), 0)
      await filters.getByRole('button', { name: '高风险', exact: true }).click()
      await filters.getByRole('button', { name: '清空筛选', exact: true }).click()
      await filters.getByRole('button', { name: '收起', exact: true }).click()
      assert.equal(await typeButton('发起流程').getAttribute('aria-pressed'), 'true')
      await typeButton('全部操作').click()
      await types.getByRole('button', { name: '全部操作', pressed: true }).waitFor()
      await verifyApprovalSettingsAudit(page)
      await sourceButton('全部来源').click()
      await types.waitFor({ state: 'hidden' })
      await page.waitForFunction(() => document.querySelector('.ant-pagination-total-text')?.textContent?.includes('201'))
      const pager = page.locator('.ant-pagination')
      const readAuditPage = (limit, offset) => page.waitForResponse((response) => {
        if (!response.url().endsWith('/rpc/admin')) return false
        const body = response.request().postDataJSON()
        return body?.method === 'audit_logs' && body.params?.limit === limit && body.params?.offset === offset
      })
      let read = readAuditPage(50, 50)
      await pager.locator('.ant-pagination-next button').click()
      await read
      for (const size of [100, 50]) {
        if (size === 50) {
          read = readAuditPage(100, 100)
          await pager.locator('.ant-pagination-next button').click()
          await read
        }
        await pager.locator('.ant-select-selector').click()
        read = readAuditPage(size, 0)
        await page.locator('.ant-select-dropdown:visible').getByText(`${size} 条/页`, { exact: true }).click()
        await read
        await page.waitForFunction((expected) => document.querySelectorAll('.ant-table-tbody tr[data-row-key]').length === expected, size)
        assert.equal(await pager.locator('.ant-pagination-prev button').isDisabled(), true)
      }
      await verifyDetail(page, 640)
      // Full filtered export must read beyond the first server page.
      const downloadPromise = page.waitForEvent('download')
      await openBusinessTableTool(page, '导出筛选结果')
      const workbookRows = await readListWorkbook(await downloadPromise)
      const workbookText = workbookRows.flat().join('\n')
      assert.equal(workbookRows.length, 202)
      assert.equal(workbookRows[0][0], '发生时间')
      assert(workbookText.includes('历史员工201'))
      assert(workbookText.includes('岗位信息'))
      assert(!workbookText.includes('13812345678'))
      assert(
        page.auditRequests.some(
          (params) => params.offset === 200 && params.limit === 200
        )
      )
      await openBusinessTableTool(page, '列设置')
      const columnDialog = page.getByRole('dialog')
      await columnDialog.getByText('发生时间', { exact: true }).waitFor()
      await page.waitForFunction(() =>
        document.querySelector('.ant-modal')?.contains(document.activeElement)
      )
      await page.keyboard.press('Escape')
      await columnDialog.waitFor({ state: 'hidden' })
      const group = await sources.elementHandle()
      const before = await sources.boundingBox()
      const system = sources.getByRole('button', { name: '系统管理', exact: true })
      await rows.first().getByRole('radio').click()
      await detailRegion(page).waitFor()
      await system.click()
      await sources.getByRole('button', { name: '系统管理', pressed: true }).waitFor()
      await page.waitForFunction(() =>
        document.querySelector('.ant-pagination-total-text')?.textContent?.includes('101')
      )
      assert.equal(await sources.evaluate((node, original) => node === original, group), true)
      assert.equal(await detailRegion(page).count(), 0)
      assert.equal(await rows.locator('input[type="radio"]:checked').count(), 0)
      const after = await sources.boundingBox()
      for (const key of ['x', 'y', 'width', 'height']) {
        assert.ok(Math.abs(before[key] - after[key]) <= 1, `操作来源切换时保持筛选位置：${key}`)
      }
      assert.equal(await system.evaluate((node) => getComputedStyle(node).borderRadius), '8px')
      await sources.getByRole('button', { name: '全部来源', exact: true }).click()
      await sources.getByRole('button', { name: '全部来源', pressed: true }).waitFor()
      const search = page.getByPlaceholder('搜索操作记录', { exact: true })
      await search.fill('读取失败')
      await search.press('Enter')
      await page.getByText('操作记录加载失败', { exact: true }).waitFor()
      assert.equal(
        await page.locator('.ant-table-tbody tr[data-row-key]').count(),
        0
      )
      await page.getByRole('button', { name: '重新加载', exact: true }).click()
      await page.waitForFunction(
        () =>
          document.querySelectorAll('.ant-table-tbody tr[data-row-key]')
            .length === 50
      )
      await search.fill('慢查询')
      await search.press('Enter')
      await search.fill('历史员工201')
      await search.press('Enter')
      await page
        .locator('.ant-table-tbody')
        .getByText(/历史员工201/u)
        .waitFor()
      await delay(550)
      assert.equal(
        await page.locator('.ant-table-tbody tr[data-row-key]').count(),
        1
      )
      await search.fill('')
      await search.press('Enter')
      await page.waitForFunction(
        () =>
          document.querySelectorAll('.ant-table-tbody tr[data-row-key]')
            .length === 50
      )
      const headers = await page
        .locator('.ant-table-thead:not([aria-hidden="true"]) th')
        .allTextContents()
      assert.deepEqual(
        headers.map((text) => text.trim()),
        ['', '发生时间', '操作人', '动作', '业务对象', '风险', '操作来源']
      )
      await page.getByRole('button', { name: '筛选', exact: true }).click()
      const dates = await openDateFilter(page, filters)
      const periods = dates.getByRole('group', { name: '快捷期间', exact: true })
      const today = currentBusinessDate()
      assert.equal(await periods.getByRole('button', { name: '不限', pressed: true }).count(), 1)
      assert.equal(await dates.getByRole('textbox').count(), 0)
      const [dateRead] = await Promise.all([
        page.waitForResponse((response) => response.url().endsWith('/rpc/admin') &&
          response.request().postDataJSON()?.params?.created_from),
        periods.getByRole('button', { name: '今天', exact: true }).press('Enter'),
      ])
      const dateParams = dateRead.request().postDataJSON().params
      assert.equal(dateParams.created_from, `${today}T00:00:00+08:00`)
      assert.equal(dateParams.created_to, `${today}T23:59:59.999999999+08:00`)
      await openDateFilter(page, filters)
      const { from, to } = await manualDateInputs(dates)
      assert.deepEqual(await Promise.all([from.inputValue(), to.inputValue()]), [today, today])
      await dateFilterButton(dates, '取消').click()
      await filters.getByRole('button', { name: '清空筛选', exact: true }).click()
      await filters.getByRole('button', { name: '操作时间：不限', exact: true }).waitFor()
      await filters.getByRole('button', { name: '收起', exact: true }).click()
      await assertNoHorizontalOverflow(page, 'system-audit-logs-desktop')
      await verifyDocumentAudit(page)
    },
  }
  return [
    desktop,
    ...[
      ['phone-390', 390, 844, 'light'],
      ['tablet-820', 820, 1180, 'light'],
      ['desktop-dark', 1440, 900, 'dark'],
    ].map(([name, width, height, themeMode]) => ({
      ...desktop,
      name: `system-audit-logs-${name}`,
      viewport: { width, height },
      themeMode,
      verify: async (page) => {
        await expectHeading(page, '系统操作记录')
        await page
          .locator('.ant-table-tbody tr[data-row-key]')
          .first()
          .waitFor()
        await verifyDetail(page, width >= 768 ? 640 : width)
        await verifyPageHelp(page)
        await selectSource(page, '系统管理')
        const types = page.getByRole('group', { name: '操作类型' })
        if (width < 768) {
          const input = page.getByRole('combobox', { name: '操作类型', exact: true })
          const box = await page.locator('.ant-select-selector').filter({ has: input }).boundingBox()
          assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1 && box.height >= 44)
          await selectOption(page, '操作类型', '员工岗位变更')
          await page.locator('.ant-select-selection-item[title="员工岗位变更"]').waitFor()
        } else {
          const buttons = types.getByRole('button')
          const bounds = await buttons.evaluateAll((nodes) => nodes.map((node) => {
            const { left, right, height } = node.getBoundingClientRect()
            return { left, right, height }
          }))
          assert(bounds.length > 1)
          assert(bounds.every(({ left, right, height }) => left >= 0 && right <= width + 1 && height >= (width < 768 ? 44 : 32)), '操作类型按钮应在视口内换行并可点选')
          await types.getByRole('button', { name: '员工岗位变更' }).click()
          await types.getByRole('button', { name: '员工岗位变更', pressed: true }).waitFor()
        }
        await verifyApprovalSettingsAudit(page)
        if (name === 'phone-390') {
          await selectSource(page, '流程与任务')
          await selectOption(page, '操作类型', '发起流程')
          await verifyProcessInitiationAudit(page)
        }
        await assertNoHorizontalOverflow(page, `audit-${name}`)
        await verifyDocumentAudit(page)
      },
    })),
  ]
}
