import { expect } from 'playwright/test'
import { chooseChainScope } from './devFlowExplorerControls.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'
import {
  PURCHASE_INBOUND_CHAIN,
  PURCHASE_INBOUND_RECOVERY_FILE,
  PURCHASE_INBOUND_REPLAY_FILE,
  PURCHASE_INBOUND_STEP,
} from '../../../scripts/qa/lib/purchase-inbound-replay-evidence.mjs'

export function createDevPurchaseChainVerificationScenarios({
  assert,
  assertNoHorizontalOverflow,
  outputDir,
  path,
}) {
  const writes = new WeakMap()
  const approvalStep = 'purchase_order:starts_process:purchase_approval'
  const payableStep = 'purchase_payable_draft:posts_fact:purchase_payable'
  const batch = 'payable-step-fixture'
  const reportTitle = '财务过账测试回执'
  const generatedAt = '2026-11-29T00:00:00Z'
  const evidence = [{ path: 'payable.json', label: '财务应付读回' }]
  return [
    {
      name: 'dev-purchase-rejection-evidence-landing',
      path: '/__dev/flow-explorer',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      expectedConsoleErrorPatterns: [
        /console error.*status of 503.*\/__dev\/api\/qa\/business-chain-audit\/report\?batch=rejection-other-action:0:0$/u,
        /console error.*status of 503.*\/__dev\/api\/qa\/business-chain-audit:0:0$/u,
      ],
      verify: async (page) => {
        const { origin } = new URL(page.url())
        const chainKey = 'purchase_quality_disposition'
        const actionKey = 'rejected_purchase_quality:creates_fact_draft:purchase_disposition'
        const matchingBatch = 'rejection-action-history'
        const missingBatch = 'rejection-other-action'
        const observed = '该批读回：拒收行生成退厂处置草稿。'
        const attachment = { path: 'disposition.json', label: '处置草稿读回' }
        const unrelated = { path: 'other-disposition.json', label: '其他链路的处置读回' }
        const action = {
          key: actionKey,
          number: 1,
          label: '登记拒收处置',
          fromLabel: '拒收行',
          toLabel: '处置草稿',
          responsibleRole: '采购',
          status: 'passed',
          statusLabel: '通过',
          level: '隔离模拟',
          observed,
          preconditions: ['质检判定拒收'],
          actions: ['登记退厂处置'],
          results: ['处置草稿待确认'],
          facts: ['本步登记草稿'],
          evidence: [attachment],
        }
        const chain = (key, label, step) => ({
          key,
          label,
          summary: label,
          status: 'passed',
          statusLabel: '通过',
          stepCount: 1,
          steps: [step],
          scenarios: [],
          evidence: [],
        })
        const reportData = (id, matches) => ({
          batch: id,
          freshness: 'historical',
          definitionComparison: { status: 'changed', differences: [] },
          files: matches ? [attachment] : [unrelated],
          report: {
            title: '隔离采购拒收报告',
            verdict: '本批结果',
            generatedAt,
            scope: {
              sourceCommit: 'a'.repeat(40),
              customer: 'Demo',
              data: '隔离模拟',
              mode: '采购岗位',
              terminal: '处置草稿',
              chainCount: matches ? 1 : 2,
              stepCount: matches ? 1 : 2,
              registeredScenarioCount: 0,
              notIncluded: [],
            },
            metrics: { stepStates: { passed: matches ? 1 : 2 } },
            chains: matches ? [chain(chainKey, '采购拒收与补换', action)] : [
              chain(chainKey, '采购拒收与补换', { ...action, key: 'old_combined', label: '历史合并步骤', observed: '仅有合并记录', evidence: [] }),
              chain('other_chain', '其他链路', { ...action, observed: '错链的同名结果', evidence: [unrelated] }),
            ],
            findings: [],
            evidence: [],
            coverageLimits: [],
            lineage: [],
            createEdit: [],
            mobileActions: [],
            pages: [],
            printing: { templates: [] },
            pdfValidation: { templates: [] },
          },
        })
        const reports = {
          [matchingBatch]: reportData(matchingBatch, true),
          [missingBatch]: reportData(missingBatch, false),
        }
        const matchingStep = reports[matchingBatch].report.chains[0].steps[0]
        let empty = true
        let failRead = false
        let failCatalog = false
        const writes = []
        page.on('request', (request) => {
          if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.url())
        })
        await page.route('**/__dev/api/qa/business-chain-audit', (route) => {
          if (failCatalog) return route.fulfill({ status: 503, json: {} })
          const batches = empty ? [] : [matchingBatch, missingBatch].map((id) => ({
            id,
            title: reports[id].report.title,
            status: 'ready',
            generatedAt,
            chainKeys: reports[id].report.chains.map(({ key }) => key),
            stepKeysWithEvidence: { [chainKey]: id === matchingBatch ? [actionKey] : [] },
          }))
          return route.fulfill({ json: { batches } })
        })
        await page.route('**/__dev/api/qa/business-chain-audit/report?*', (route) => {
          const id = new URL(route.request().url()).searchParams.get('batch')
          return failRead ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: reports[id] })
        })
        const attachmentURL = new URL(`/__dev/api/qa/business-chain-audit/artifact?${new URLSearchParams({
          batch: matchingBatch, file: attachment.path,
        })}`, origin)
        const openReport = async () => {
          const query = new URLSearchParams({ view: 'evidence', chain: chainKey, step: actionKey })
          await page.goto(new URL(`/__dev/business-chain-audit?${query}`, origin).href)
          const tabs = page.getByRole('tablist', { name: '链路实测报告视图' })
          await expect(tabs.getByRole('tab', { name: '批次证据', exact: true, selected: true })).toBeVisible()
        }
        const step = page.getByRole('region', { name: '所选动作的执行证据', exact: true })
        await openReport()
        await expect(page.getByText('尚未采集所选链路的实测报告。', { exact: true })).toBeVisible()
        await expect(step).toHaveCount(0)

        empty = false
        await openReport()
        await expect(step.getByRole('heading', { name: '1. 登记拒收处置', exact: true })).toBeVisible()
        await expect(step).toContainText(observed)
        await expect(step).toContainText('历史报告')
        await expect(step).toContainText('本批结果')
        await expect(step.getByText('通过', { exact: true })).toBeVisible()
        await expect(page.getByText('历史报告 · 定义已变化，需复验', { exact: true })).toBeVisible()
        await expect(step.getByRole('link', { name: attachment.label })).toHaveAttribute('href', attachmentURL.pathname + attachmentURL.search)
        await assertNoHorizontalOverflow(page)
        await page.screenshot({ path: path.join(outputDir, 'dev-purchase-rejection-action-evidence-4k.png'), animations: 'disabled' })

        await page.setViewportSize({ width: 1024, height: 768 })
        await page.reload()
        await expect(step.getByRole('link', { name: attachment.label })).toBeVisible()
        await assertNoHorizontalOverflow(page, '采购拒收动作证据 1024 px')

        await page.setViewportSize({ width: 390, height: 844 })
        await expect(step).toContainText(matchingBatch)
        matchingStep.evidence = []
        await page.getByRole('button', { name: '重读链路实测' }).click()
        await expect(step).toContainText('该动作暂无登记附件')
        await expect(step.getByRole('link')).toHaveCount(0)
        matchingStep.evidence = [unrelated]
        await page.getByRole('button', { name: '重读链路实测' }).click()
        await expect(step).toContainText('未登记证据')
        await expect(step.getByRole('link')).toHaveCount(0)
        await assertNoHorizontalOverflow(page, '采购拒收证据缺失 390 px')
        matchingStep.evidence = [attachment]
        await page.setViewportSize({ width: 1024, height: 768 })

        const missingURL = new URL(page.url())
        const unselectedURL = new URL(page.url())
        unselectedURL.searchParams.set('batch', '')
        await page.goto(unselectedURL.href)
        await expect(page.getByText('请选择实跑批次', { exact: true }).filter({ visible: true })).toBeVisible()
        await expect(step).toHaveCount(0)

        missingURL.searchParams.set('batch', missingBatch)
        await page.goto(missingURL.href)
        await expect(step.getByRole('alert')).toContainText('所选批次没有这一步的执行记录')
        await expect(step).not.toContainText(observed)
        await expect(step).not.toContainText('错链的同名结果')
        await expect(step.getByRole('link')).toHaveCount(0)

        failRead = true
        await page.getByRole('button', { name: '重读链路实测' }).click()
        await expect(page.getByRole('alert').filter({ hasText: '链路报告读取失败' })).toBeVisible()
        await expect(step).toHaveCount(0)
        failRead = false
        await page.getByRole('button', { name: '重读链路实测' }).click()
        await expect(step.getByRole('alert')).toContainText('所选批次没有这一步的执行记录')
        failCatalog = true
        await page.getByRole('button', { name: '重读链路实测' }).click()
        await expect(page.getByRole('alert').filter({ hasText: '链路批次目录读取失败' })).toBeVisible()
        await expect(step).toHaveCount(0)
        assert.deepEqual(writes, [])
      },
    },
    {
      name: 'dev-purchase-chain-verification',
      path: '/__dev/flow-explorer',
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 2,
      beforeNavigate: async (page) => {
        writes.set(page, [])
        page.on('request', (request) => {
          if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method()))
            { writes.get(page).push(request.url()) }
        })
        await page.route('**/__dev/api/qa/coverage', (route) =>
          route.fulfill({ json: { status: 'missing' } })
        )
        await page.route('**/__dev/api/permission-relationships', (route) => route.fulfill({ json: {
          source: 'local_development_read_only', customer_key: 'demo', read_at: generatedAt,
          accounts: [], roles: [], permissions: [], warehouse_options: [], access_by_role_key: {},
          approval_settings: {
            source: 'active_customer_config', customer_key: 'demo', config_revision: 'fixture-active',
            config_hash: 'b'.repeat(64),
            items: [{ approval_key: 'purchase_order', configured: true, enabled: true,
              condition: { mode: 'amount', amount: '10000', currency: 'CNY' } }],
          },
        } }))
        await page.route('**/__dev/api/qa/business-chain-audit', (route) => route.fulfill({ json: { batches: [
          { id: 'only-inbound', title: '仅入库回执', generatedAt, status: 'ready', chainKeys: [PURCHASE_INBOUND_CHAIN],
            stepKeysWithEvidence: { [PURCHASE_INBOUND_CHAIN]: [PURCHASE_INBOUND_STEP] } },
          { id: batch, title: reportTitle, generatedAt, status: 'ready', chainKeys: [PURCHASE_INBOUND_CHAIN],
            stepKeysWithEvidence: { [PURCHASE_INBOUND_CHAIN]: [payableStep] } },
        ] } }))
        await page.route('**/__dev/api/qa/business-chain-audit/report?*', (route) => {
          assert.equal(new URL(route.request().url()).searchParams.get('batch'), batch)
          return route.fulfill({ json: {
            batch, freshness: 'historical', files: evidence,
            report: {
              title: reportTitle, generatedAt, verdict: '仅财务应付过账',
              scope: { sourceCommit: 'a'.repeat(40), customer: 'Demo', data: '隔离模拟', mode: '财务岗位',
                terminal: '应付已过账', chainCount: 1, stepCount: 1, registeredScenarioCount: 0, notIncluded: [] },
              metrics: { stepStates: { passed: 1 } },
              chains: [{
                key: PURCHASE_INBOUND_CHAIN, label: '采购下单到入库应付', summary: '财务过账单项',
                status: 'passed', statusLabel: '通过', stepCount: 1, scenarios: [], evidence,
                steps: [{
                  key: payableStep, number: 1, label: '财务确认并过账应付', status: 'passed', statusLabel: '通过',
                  fromLabel: '应付草稿', toLabel: '应付已过账', responsibleRole: '财务', level: '页面夹具',
                  observed: '仅本动作的应付读回。', evidence, preconditions: [], actions: [], results: [], facts: [],
                }],
              }],
              evidence, findings: [], coverageLimits: [], lineage: [], createEdit: [], mobileActions: [],
              pages: [], printing: { templates: [] }, pdfValidation: { templates: [] },
            },
          } })
        })
      },
      verify: async (page) => {
        const views = page.getByLabel('业务地图视图', { exact: true })
        await views.getByText('标准节点库', { exact: true }).click()
        await expect(page).toHaveURL(/\/flow-explorer\?library=all$/u)
        await expect(page.getByRole('heading', { name: '标准节点库', exact: true })).toBeVisible()
        await views.getByText('链路图', { exact: true }).click()
        await chooseChainScope(page, '采购下单到入库应付')
        const editor = page.getByRole('region', { name: '流程探索', exact: true })
        await expect(editor.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })).toBeVisible()
        const card = editor.locator('.erp-chain-design__card')
        const summary = card.locator('[aria-label="节点办理总览"]')
        const value = (label, root = summary) => root.locator('dt').filter({ hasText: label }).locator('..').locator('dd')
        const ports = card.locator('details').filter({ has: page.getByText('流程端口标识', { exact: true }) })
        const showPorts = async () => {
          await card.getByRole('tab', { name: '接入规则', exact: true }).click()
          await ports.locator('summary').click()
        }
        const neighbors = () => card.getByRole('tab', { name: '上下游', exact: true }).click()
        const closeCard = () => editor.getByRole('button', { name: '关闭画布说明', exact: true }).click()
        await editor.getByRole('button', { name: '查看节点：生成采购应付草稿', exact: true }).click()
        await expect(card.getByRole('tab', { name: '上下游', exact: true, selected: true })).toBeVisible()
        await expect(value('上游业务输入')).toHaveText('已入库的合格批次；采购入库为“已过账”')
        await expect(card.getByLabel('下游与产出').getByRole('button', { name: /^过账采购应付/u })).toContainText('采购应付草稿')
        await expect(summary).toBeInViewport({ ratio: 1 })
        const wide = page.viewportSize()
        await page.setViewportSize({ width: 1024, height: 900 })
        await expect(summary).toBeInViewport({ ratio: 1 })
        await assertNoHorizontalOverflow(page)
        await page.setViewportSize(wide)
        await closeCard()

        await editor.getByRole('button', { name: '查看节点：提交采购订单', exact: true }).click()
        await expect(value('必需输入')).toHaveText('启动时登记的来源单据')
        await card.getByLabel('下游与产出').getByRole('button', { name: /^采购订单审批/u }).click()
        await showPorts()
        await expect(value('必需输入', ports)).toHaveText('purchase_order_submitted')
        await expect(value('交接输出', ports)).toHaveText([
          '批准采购订单 · purchase_order_approval_authorized',
          '驳回采购订单 · purchase_order_approval_rejected',
        ])
        await neighbors()
        await card.getByRole('region', { name: '审批分支' }).getByRole('button', { name: '通过', exact: true }).click()
        const approval = editor.getByRole('dialog', { name: '接入条件', exact: true })
        await expect(approval).toContainText('批准采购订单')
        await approval.getByRole('region', { name: '后续登记结果' }).getByRole('button', { name: '物料供应完成' }).click()
        await showPorts()
        await expect(value('必需输入', ports)).toHaveText('purchase_order_approved')
        await expect(value('流程结果', ports)).toHaveText('本次流程在此结束')
        await expect(value('交接输出', ports)).toHaveCount(0)
        await closeCard()

        const drawer = page.getByRole('dialog', { name: '规则与验证', exact: true })
        const detail = drawer.getByRole('region', { name: '交接规则与验证' })
        const showAction = async (nodeLabel, stepKey, renderedLabel) => {
          const node = renderedLabel ? editor.getByRole('button', { name: `查看节点：${renderedLabel}`, exact: true }) :
            editor.locator(`[data-design-node="step:${stepKey}"]`)
          await node.click()
          const opener = editor.getByRole('button', { name: `查看${nodeLabel}的规则与验证`, exact: true })
          await opener.click()
          await expect(detail).toHaveAttribute('data-chain-step-verification', stepKey)
          assert.equal(new URL(page.url()).searchParams.get('step'), stepKey)
          return opener
        }
        await showAction('独立人工单提交审批', approvalStep, '提交采购订单')
        await expect(detail.getByRole('tab', { name: '办理规则', exact: true, selected: true })).toBeVisible()
        await expect(detail.getByText(/CNY 10,000 起需审批/u)).toBeVisible()
        await detail.getByText('当前版本与读取时间', { exact: true }).click()
        await expect(detail.getByText('demo · fixture-active', { exact: true })).toBeVisible()
        const policy = detail.getByText(/达到门槛、金额缺失或币种不同时仍需人工审批/u)
        await expect(policy).toBeHidden()
        await detail.getByText('独立采购单的审批策略', { exact: true }).click()
        await expect(policy).toBeVisible()
        await expect(detail.getByRole('link', { name: '按单核对', exact: true })).toHaveAttribute('href', '/__dev/status-flows?view=tracking&chain=purchase_to_inventory')
        await detail.getByRole('tab', { name: '验证证据', exact: true }).click()
        const results = detail.getByRole('group', { name: '按验证层结果筛选' })
        await results.getByRole('button', { name: /未登记/u }).click()
        await expect(detail.getByRole('columnheader')).toHaveText(['真实数据库'])
        await expect(detail.getByRole('cell').filter({ hasText: '未登记' }).first()).toContainText('0 项')
        await results.getByRole('button', { name: /全部/u }).click()
        await expect(detail.getByRole('columnheader')).toHaveCount(3)
        const check = detail.getByText('TestOrderApprovalConditionSourceTransactionAndRouting', { exact: true })
        await expect(check).toBeHidden()
        await detail.getByText('独立采购单的审批策略', { exact: true }).click()
        const described = detail.locator('li').filter({ hasText: '订单保留草稿，流程节点无成功回执' })
        await expect(described).toBeVisible()
        await expect(described.getByText(/内存 SQLite/u)).toBeVisible()
        await expect(check).toBeHidden()
        await described.getByText('用例标识', { exact: true }).click()
        await expect(check).toBeVisible()
        await expect(detail).toContainText('本动作暂无可查的执行批次')
        await expect(detail.getByText('TestPurchaseReceiptMixedQualityPostsOnlyPassedLinesAndSettlesIndependently')).toHaveCount(0)
        await drawer.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(drawer).toBeHidden()
        await editor.getByRole('button', { name: '关闭画布说明', exact: true }).click()

        const quality = 'purchase_quality:posts_fact:purchase_accepted'
        await showAction('IQC 确认本行检验通过', quality)
        await expect(drawer.getByRole('combobox', { name: '本链动作' })).toBeVisible()
        await expect(detail).toHaveAttribute('aria-busy', 'false')
        await detail.getByRole('tab', { name: '验证证据', exact: true }).click()
        await expect(detail.getByRole('table', { name: '当前动作的分层验证证据' })).toBeVisible()
        await detail.getByRole('tab', { name: '办理规则', exact: true }).click()
        await expect(detail).toContainText('品质')
        await expect(detail).toContainText('检验')
        const workflowLink = detail.getByRole('link', { name: '查看本链业务流程与岗位规则', exact: true })
        const workflowURL = new URL(await workflowLink.getAttribute('href'), page.url())
        assert.equal(workflowURL.searchParams.get('path'), 'docs/business/workflow/业务与协同流程地图.md')
        assert.equal(decodeURIComponent(workflowURL.hash), '#采购到货质检与入库')
        await expect(detail.getByText(/server\/internal\//u)).toHaveCount(0)
        await page.reload()
        await expect(detail.getByRole('tab', { name: '办理规则', exact: true, selected: true })).toBeVisible()
        assert.equal(new URL(page.url()).searchParams.get('step'), quality)
        await detail.getByRole('tab', { name: '验证证据', exact: true }).click()
        await detail.getByText('具名检查项与执行结果', { exact: true }).click()
        await expect(detail.locator('[data-step-rule="purchase-quality-handoff"]')).toBeVisible()
        await assertNoHorizontalOverflow(page)
        await page.screenshot({
          path: path.join(outputDir, 'dev-purchase-chain-quality-detail-4k.png'),
          fullPage: false,
        })
        await drawer.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(drawer).toBeHidden()

        const inbound = 'purchase_accepted:posts_fact:purchase_lot'
        const inboundOpener = await showAction('仓库确认本次合格行入库', inbound)
        await detail.getByRole('tab', { name: '办理规则', exact: true }).click()
        await expect(detail).toContainText('待检与不合格行保留后续处理')
        await drawer.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(drawer).toBeHidden()
        await expect(inboundOpener).toBeFocused()
        await editor.getByRole('button', { name: '关闭画布说明', exact: true }).click()
        await showAction('财务确认并过账应付', payableStep)
        await detail.getByRole('tab', { name: '办理规则', exact: true }).click()
        await expect(detail).toContainText('采购应付来源、计价与过账')
        await detail.getByRole('tab', { name: '验证证据', exact: true }).click()
        const reportLink = detail.getByRole('link', { name: '查看本动作的批次报告', exact: true })
        await expect(reportLink).toHaveCount(0)
        await detail.getByRole('combobox', { name: '选择本动作证据批次' }).click()
        const options = page.locator('.ant-select-dropdown:visible .ant-select-item-option')
        await expect(options).toHaveCount(1)
        await options.getByText(reportTitle, { exact: true }).click()
        await expect(detail).toContainText('仅本动作的应付读回。')
        const reportURL = new URL(await reportLink.getAttribute('href'), page.url())
        assert.equal(reportURL.searchParams.get('chain'), 'purchase_to_inventory')
        assert.equal(reportURL.searchParams.get('step'), payableStep)
        assert.equal(reportURL.searchParams.get('batch'), batch)
        await reportLink.click()
        await expect(page).toHaveURL((url) => url.pathname === '/__dev/business-chain-audit' && url.searchParams.get('step') === reportURL.searchParams.get('step'))
        await page.goBack()
        await expect(detail).toHaveAttribute('data-chain-step-verification', reportURL.searchParams.get('step'))
        const originalViewport = page.viewportSize()
        for (const width of [1280, 1024]) {
          await page.setViewportSize({ width, height: 900 })
          await assertNoHorizontalOverflow(page)
          await expect.poll(async () => {
            const bounds = await drawer.boundingBox()
            return Boolean(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1)
          }).toBe(true)
        }
        await page.setViewportSize(originalViewport)
        assert.deepEqual(writes.get(page), [], '查看流程和核验报告保持只读')
      },
    },
    {
      name: 'dev-purchase-receipt-readback',
      path: '/__dev/flow-explorer?chain=purchase_to_inventory&node=purchase_lot',
      viewport: { width: 1280, height: 900 },
      auth: 'admin',
      beforeNavigate: async (page) => {
        const receipt = { id: 61, receipt_no: 'PR-READBACK', posted_lines: 1, pending_inbound_lines: 1, items: [{ id: 71, receipt_id: 61 }, { id: 72, receipt_id: 61 }] }
        const mock = (domain, respond) => page.route(`**/rpc/${domain}`, async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          const result = respond(method, params)
          return result ? route.fulfill({ json: { jsonrpc: '2.0', id, result } }) : route.fallback()
        })
        const pageOf = (key, records, limit) => ({ code: 0, data: { [key]: records, total: records.length, limit, offset: 0 } })
        await mock('purchase', (method, params) => method === 'get_purchase_receipt'
          ? { code: 0, data: { purchase_receipt: params.id === 61 ? receipt : { ...receipt, id: 62 } } }
          : null)
        await mock('workflow', (method, params) => {
          if (method === 'list_tasks') {
            assert.equal(params.source_id, 61)
            assert.equal(params.source_type, 'purchase_receipt')
            const row = params.task_group === 'handoff_receipt_inbound'
              ? [{ id: 81, task_name: '确认材料入库', task_status_key: 'blocked', source_type: 'purchase_receipt', source_id: 61, task_group: params.task_group }]
              : [{ id: 82, task_name: '别单的应付待办', source_type: 'purchase_receipt', source_id: 62, task_group: params.task_group }]
            return pageOf('tasks', row, params.limit)
          }
          if (method !== 'list_task_events') return null
          return {
            code: 0,
            data: {
              items: [
                { id: 91, task_id: 81, event_type: 'status_changed', to_status_key: 'ready' },
                { id: 90, task_id: 81, event_type: 'created', to_status_key: 'blocked' },
              ],
              truncated: false,
            },
          }
        })
        await mock('inventory', (method, params) => method === 'list_inventory_txns' ? pageOf('inventory_txns', [{ id: 101, source_type: 'PURCHASE_RECEIPT', source_id: 61, source_line_id: 71, txn_type: 'IN', quantity: '4' }], params.limit) : null)
        await mock('operational_fact', (method, params) => method === 'list_finance_facts' ? pageOf('finance_facts', [], params.limit) : null)
      },
      verify: async (page) => {
        const card = page.getByRole('dialog', { name: '已入库的合格批次', exact: true })
        await card.getByRole('tab', { name: '接入规则', exact: true }).click()
        await card.getByRole('button', { name: /条规则 · .*项用例/u }).click()
        await expect(card.getByRole('region', { name: '节点办理契约', exact: true })).toContainText('inventory.post_inbound')
        const open = card.getByRole('button', { name: '核对同一张收货单', exact: true })
        await open.click()
        const dialog = page.getByRole('dialog', { name: '核对同一张收货单', exact: true })
        const input = dialog.getByLabel('采购收货单号或 ID')
        const read = dialog.getByRole('button', { name: '读取记录', exact: true })
        await input.fill('61')
        await read.click()
        await expect(dialog.getByRole('heading', { name: 'PR-READBACK', exact: true })).toBeVisible()
        await expect(dialog.getByRole('link', { name: '确认材料入库', exact: true })).toHaveAttribute('href', '/task-link/81')
        await expect(dialog).toContainText('已读到创建记录 · 已读到进入可办的记录')
        await expect(dialog.getByRole('link', { name: '打开库存变动记录', exact: true })).toHaveAttribute('href', '/erp/warehouse/inventory?view=txns&source_type=PURCHASE_RECEIPT&source_id=61')
        await expect(dialog).toContainText('收货行 #71 · 入库数量 4')
        await expect(dialog.getByRole('link', { name: '别单的应付待办' })).toHaveCount(0)
        await input.fill('62')
        await expect(dialog.getByRole('link')).toHaveCount(0)
        await read.click()
        await expect(dialog.getByRole('alert')).toBeVisible()
        await expect(dialog.getByRole('link')).toHaveCount(0)
        await dialog.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(open).toBeFocused()
        await assertNoHorizontalOverflow(page)
      },
    },
    {
      name: 'dev-purchase-replay-evidence',
      path: '/__dev/testing?view=guide',
      viewport: { width: 1280, height: 800 },
      beforeNavigate: async (page) => {
        const file = PURCHASE_INBOUND_REPLAY_FILE
        const sourceCommit = 'a'.repeat(40)
        const batch = 'purchase-replay-fixture'
        const recoveryBatch = 'purchase-recovery-fixture'
        const generatedAt = '2026-11-28T00:00:00Z'
        const step = {
          key: PURCHASE_INBOUND_STEP,
          number: 7,
          label: '仓库确认本次合格行入库',
          status: 'failed',
          statusLabel: '阻断',
          fromLabel: '质检',
          toLabel: '仓库',
          responsibleRole: '仓库',
          level: '页面夹具',
          observed: '隔离演练读回库存存在差异。',
          evidence: [{ path: file, label: '重复确认回执' }],
          preconditions: [],
actions: [],
results: [],
facts: [],
        }
        writes.set(page, [])
        await page.route('**/__dev/api/**', (route) => {
          if (route.request().method() === 'GET') return route.fallback()
          writes.get(page).push(route.request().url())
          return route.fulfill({ status: 405, json: {} })
        })
        await page.route('**/__dev/api/qa/business-chain-audit', (route) => route.fulfill({ json: { batches: [
          { id: 'latest-other-chain', status: 'ready', generatedAt, chainKeys: ['order_to_shipment'] },
          { id: batch, status: 'ready', generatedAt, chainKeys: [PURCHASE_INBOUND_CHAIN], purchaseInboundEvidence: [file] },
          { id: recoveryBatch, status: 'ready', generatedAt, chainKeys: [PURCHASE_INBOUND_CHAIN], purchaseInboundEvidence: [PURCHASE_INBOUND_RECOVERY_FILE] },
        ] } }))
        await page.route('**/__dev/api/qa/business-chain-audit/report?*', (route) => {
          const requested = new URL(route.request().url()).searchParams.get('batch')
          assert([batch, recoveryBatch].includes(requested))
          const evidenceFile = requested === batch ? file : PURCHASE_INBOUND_RECOVERY_FILE
          const evidence = [{ path: evidenceFile, label: '采购入库回执' }]
          return route.fulfill({
            json: {
              batch: requested,
              freshness: 'historical',
              report: {
                title: '采购入库回执夹具',
                generatedAt,
                scope: { sourceCommit, customer: 'Demo', data: '一次性本机 PostgreSQL', mode: '页面夹具', terminal: '库存读回', chainCount: 1, stepCount: 1, registeredScenarioCount: 0, notIncluded: [] },
                verdict: '隔离演练在重放后主动冲回入库。',
                findings: [],
                chains: [{ key: PURCHASE_INBOUND_CHAIN, label: '采购入库', summary: '一次性隔离验证', status: 'failed', statusLabel: '阻断', stepCount: 1, steps: [{ ...step, evidence }], scenarios: [], evidence }],
                metrics: { stepStates: { failed: 1 } },
                evidence,
                coverageLimits: [],
                lineage: [],
                createEdit: [],
                mobileActions: [],
                pages: [],
                printing: { templates: [] },
                pdfValidation: { templates: [] },
              },
              files: [{ path: evidenceFile }],
            },
          })
        })
        await page.route('**/__dev/api/qa/business-chain-audit/artifact?*', (route) => {
          const request = new URL(route.request().url()).searchParams
          const repository = { commit: sourceCommit, fingerprint: 'b'.repeat(64) }
          if (request.get('file') === PURCHASE_INBOUND_RECOVERY_FILE) {
            assert.equal(request.get('batch'), recoveryBatch)
            return route.fulfill({ json: {
              schema: 'plush.purchase-inbound-recovery/v1',
              repository,
              receiptID: 3,
              receiptNo: 'IN-3',
              unitName: '件',
              before: { quantity: 0, transactions: 0 },
              original: { status: 'DRAFT', canPost: true },
              fault: { method: 'post_purchase_receipt', injected: true, browserFailureObserved: true, requestID: 'recovery-request', backendCode: 0, receiptID: 3 },
              reopened: { id: 3, number: 'IN-3', status: 'POSTED', itemPosted: true, visiblePosted: true },
              after: { quantity: 10, transactions: 1 },
              ledger: [{ id: 3, quantity: 10, direction: 1, sourceID: 3, sourceType: 'PURCHASE_RECEIPT' }],
              logs: [{ requestID: 'recovery-request', code: 0, traceID: 'd'.repeat(32) }],
            } })
          }
          assert.equal(request.get('batch'), batch)
          return route.fulfill({ json: {
            schema: 'plush.purchase-inbound-replay/v1',
            repository,
            receiptID: 1,
            initial: { quantity: 10, transactions: 1 },
            firstRequestID: 'first-request',
            replayStarted: true,
            replayRequestID: 'replay-request',
            replayCode: 0,
            after: { quantity: 0, transactions: 2 },
            snapshotUnchanged: false,
            ledger: [
              { id: 1, quantity: 10, direction: 1, sourceID: 1 },
              { id: 2, quantity: 10, direction: -1, sourceID: 1 },
            ],
            logs: ['first-request', 'replay-request'].map((requestID) => ({ requestID, code: 0, traceID: 'c'.repeat(32) })),
          } })
        })
      },
      verify: async (page) => {
        const origin = page.url()
        const map = page.getByRole('region', { name: '全项目测试流程', exact: true })
        const search = map.getByRole('textbox', { name: '搜索项目测试流程', exact: true })
        await search.fill('仓库确认本次合格行入库')
        await search.press('Enter')
        await map.getByRole('button', { name: /^业务链与场景 .*仓库确认本次合格行入库$/u }).first().click()
        const replayTrigger = map.getByRole('button', { name: '查同请求重放回执', exact: true })
        await replayTrigger.press('Enter')
        const replayDialog = page.getByRole('dialog', { name: '查同请求重放回执', exact: true })
        await replayDialog.waitFor()
        assert.equal(page.url(), origin)
        const evidence = replayDialog.getByRole('region', { name: '采购入库重复确认回执' })
        await evidence.getByText('隔离演练在重放后主动冲回入库。', { exact: true }).waitFor()
        const assertions = evidence.getByRole('table', { name: '重复确认断言' })
        await expect(assertions.getByText('0 件', { exact: true })).toBeVisible()
        await expect(assertions.getByText('2 笔', { exact: true })).toBeVisible()
        await expect(evidence.getByRole('table', { name: '库存流水' }).locator('tbody tr')).toHaveCount(2)
        await expect(evidence.getByRole('table', { name: '匹配请求日志' }).locator('tbody tr')).toHaveCount(2)
        const artifact = evidence.getByRole('link', { name: '下载重复确认原始回执' })
        const url = new URL(await artifact.getAttribute('href'), page.url())
        assert.equal(url.searchParams.get('file'), PURCHASE_INBOUND_REPLAY_FILE)
        assert.equal(url.searchParams.get('batch'), 'purchase-replay-fixture')
        assert.deepEqual(writes.get(page), [])
        assert.equal(page.url(), origin)
        assert.equal(await page.getByRole('dialog').count(), 1)
        await assertNoHorizontalOverflow(page, '采购入库失败回执')
        await page.setViewportSize({ width: 390, height: 844 })
        await waitForFiniteAnimations(page)
        assert(await assertions.evaluate((table) => {
          const cells = table.tHead.rows[0].cells
          const expected = cells[2].getBoundingClientRect()
          const actual = cells[3].getBoundingClientRect()
          const clip = table.parentElement.getBoundingClientRect()
          return expected.left >= Math.max(clip.left, 0) - 1 && actual.right <= Math.min(clip.right, innerWidth) + 1
        }), '窄屏直接比较预期与实际')
        await assertNoHorizontalOverflow(page, '窄屏采购入库失败回执')
        await page.keyboard.press('Escape')
        await replayDialog.waitFor({ state: 'hidden' })
        await expect(replayTrigger).toBeFocused()
        const recoveryTrigger = map.getByRole('button', { name: '查响应丢失恢复回执', exact: true })
        await recoveryTrigger.click()
        const recovery = page.getByRole('dialog', { name: '查响应丢失恢复回执', exact: true })
        const recoveryAssertions = recovery.getByRole('table', { name: '响应丢失恢复断言' })
        await expect(recoveryAssertions.getByText('页面显示已过账', { exact: true })).toBeVisible()
        await expect(recovery.getByRole('region', { name: '采购入库响应丢失恢复回执' }).getByText('purchase-recovery-fixture', { exact: true })).toBeVisible()
        await expect(recovery.getByRole('link', { name: '下载响应丢失恢复原始回执' })).toBeVisible()
        assert.equal(await recovery.getByRole('table', { name: '重复确认断言' }).count(), 0)
        assert.equal(page.url(), origin)
        await page.setViewportSize({ width: 1280, height: 800 })
        await recovery.getByRole('button', { name: '查看同批链路步骤', exact: true }).click()
        await expect(recovery.getByRole('region', { name: '步骤明细' })).toBeVisible()
        await expect(recoveryAssertions).toBeHidden()
        await expect(recovery.getByRole('region', { name: '步骤明细' }).getByRole('heading', { name: /步骤$/u })).toBeFocused()
        await page.keyboard.press('Escape')
        await recovery.waitFor({ state: 'hidden' })

        const reportIndex = '**/__dev/api/qa/business-chain-audit'
        await page.route(reportIndex, (route) => route.fulfill({ json: { batches: [
          { id: 'old-contract', status: 'ready', generatedAt: '2026-11-28T00:00:00Z', chainKeys: [PURCHASE_INBOUND_CHAIN] },
        ] } }), { times: 1 })
        await recoveryTrigger.click()
        await expect(recovery.getByText('当前报告服务缺少采购回执索引。重载开发服务后可查阅该项回执。', { exact: true })).toBeVisible()
        await page.keyboard.press('Escape')
        await recovery.waitFor({ state: 'hidden' })
        await page.route(reportIndex, (route) => route.fulfill({ json: { batches: [
          { id: 'no-recovery-evidence', status: 'ready', generatedAt: '2026-11-28T00:00:00Z', chainKeys: [PURCHASE_INBOUND_CHAIN], purchaseInboundEvidence: [] },
        ] } }), { times: 1 })
        await recoveryTrigger.click()
        await expect(recovery.getByText('尚未采集所选采购入库用例的回执。', { exact: true })).toBeVisible()
        assert.deepEqual(writes.get(page), [])
      },
    },
  ]
}
