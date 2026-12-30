import { expect } from 'playwright/test'
import { purchaseReadbackFixture } from '../test/purchaseReadbackFixture.mjs'
import { selectModelTool } from './modelWorkspaceMenu.mjs'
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
  const generatedAt = '2026-11-29T00:00:00Z'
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
        const handoff = { path: 'handoff.json', label: '岗位交接回执' }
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
          evidence: [attachment, handoff],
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
          definitionComparison: {
            status: 'changed',
            chains: [{
              key: chainKey,
              label: '采购拒收与补换',
              status: 'changed',
              currentExists: true,
              recorded: true,
              stepChanges: [{ key: actionKey, label: action.label, status: 'changed' }],
              unrecordedSteps: [],
            }],
          },
          files: matches ? [attachment, handoff] : [unrelated],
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
        await page.route(attachmentURL.href, (route) => route.fulfill({ json: { quantity: 6 } }))
        const handoffURL = new URL(attachmentURL)
        handoffURL.searchParams.set('file', handoff.path)
        await page.route(handoffURL.href, (route) => route.fulfill({ json: {
          stages: [{ key: 'reject', tasks: [], lines: [], txns: [], dispositions: [] }],
          entries: [{ role: 'purchase', task: 'CG-66', entry: '待办事项' }],
          browserRPC: [
            { role: 'purchase', method: 'create_purchase_rejection_disposition', requestID: 'OP-1', code: 0 },
            { role: 'purchase', method: '查询', requestID: 'READ-1', code: 0 },
          ],
        } }))
        const openReport = async () => {
          const query = new URLSearchParams({ view: 'evidence', chain: chainKey, step: actionKey })
          await page.goto(new URL(`/__dev/business-chain-audit?${query}`, origin).href)
          const tabs = page.getByRole('tablist', { name: '执行与证据视图' })
          await expect(tabs.getByRole('tab', { name: '链路实测', exact: true, selected: true })).toBeVisible()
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
        const run = page.getByRole('region', { name: '本批执行' })
        await expect(run.getByText(/历史报告.*1 条业务链定义已变化，需复验/u)).toBeVisible()
        await expect(run.getByText('运行回执未核验', { exact: true })).toBeVisible()
        await expect(run.getByText(/1\/1 环节通过/u)).toBeVisible()
        await expect(run.locator('.ant-tag-success, .ant-typography-success')).toHaveCount(0)
        const changes = run.getByRole('button', { name: '查看定义变化' })
        await changes.click()
        const comparison = page.getByRole('dialog', { name: '批次资料' })
        await expect(comparison.getByRole('region', { name: '业务链定义核对' })).toContainText('登记拒收处置')
        await comparison.press('Escape')
        await expect(changes).toBeFocused()
        await expect(step).toContainText(observed)
        reports[matchingBatch].execution = { status: 'missing' }
        await page.getByRole('button', { name: '重读链路实测' }).click()
        await expect(run).toContainText('缺少运行回执')
        await run.getByRole('button', { name: '运行信息' }).click()
        await expect(comparison).toContainText('缺少运行回执')
        await comparison.press('Escape')
        await expect(comparison).toBeHidden()
        const preview = step.getByRole('button', { name: attachment.label })
        await preview.click()
        const record = page.getByRole('dialog', { name: attachment.label })
        await expect(record.getByText('6', { exact: true })).toBeVisible()
        const fieldSearch = record.getByRole('searchbox', { name: '查找回执字段或内容' })
        await fieldSearch.fill('quantity')
        await fieldSearch.press('Enter')
        await expect(record.getByText('quantity', { exact: true })).toBeVisible()
        await expect(record.getByText('6', { exact: true })).toBeVisible()
        await record.press('Escape')
        await expect(preview).toBeFocused()
        const handoffButton = step.getByRole('button', { name: handoff.label })
        await handoffButton.click()
        const receipt = page.getByRole('dialog', { name: handoff.label })
        const table = receipt.getByRole('table')
        await expect(table).toHaveCount(1)
        await expect(table).toContainText('判定拒收')
        const choose = (label) => receipt.locator('[aria-label="交接对照内容"]').getByText(label, { exact: true }).click()
        await choose('任务入口')
        await expect(table).toHaveCount(1)
        await expect(table).toContainText('CG-66')
        await choose('页面请求')
        await expect(table).toHaveCount(1)
        await expect(table).toContainText('OP-1')
        await expect(table).not.toContainText('READ-1')
        await receipt.getByText('全部请求', { exact: true }).click()
        await choose('数据库读回')
        await choose('页面请求')
        await expect(table).toContainText('READ-1')
        await receipt.press('Escape')
        await expect(handoffButton).toBeFocused()
        await assertNoHorizontalOverflow(page)
        await page.screenshot({ path: path.join(outputDir, 'dev-purchase-rejection-action-evidence-4k.png'), animations: 'disabled' })

        await page.setViewportSize({ width: 1024, height: 768 })
        await page.reload()
        await expect(preview).toBeVisible()
        await assertNoHorizontalOverflow(page, '采购拒收动作证据 1024 px')

        await page.setViewportSize({ width: 390, height: 844 })
        await expect(step).toContainText(matchingBatch)
        matchingStep.evidence = []
        await page.getByRole('button', { name: '重读链路实测' }).click()
        await expect(step).toContainText('该动作暂无登记附件')
        await expect(step.locator('a, .erp-evidence-entry')).toHaveCount(0)
        matchingStep.evidence = [unrelated]
        await page.getByRole('button', { name: '重读链路实测' }).click()
        await expect(step).toContainText('未登记证据')
        await expect(step.locator('a, .erp-evidence-entry')).toHaveCount(0)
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
        await expect(step.locator('a, .erp-evidence-entry')).toHaveCount(0)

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
      },
      verify: async (page) => {
        const views = page.getByLabel('业务地图视图', { exact: true })
        await expect(views.getByRole('tab', { name: /^L0 /u })).toHaveAttribute('aria-selected', 'true')
        await views.getByRole('tab', { name: /^L2 /u }).click()
        await expect(views.getByRole('tab', { name: /^L2 /u })).toHaveAttribute('aria-selected', 'true')
        await expect(page.getByRole('heading', { name: /^建模清单/u })).toBeVisible()
        await expect(page.locator('[data-selected-node]')).toHaveAttribute('data-selected-node', 'step:purchase_accepted:posts_fact:purchase_lot')
        await page.locator('[data-chart="contract"] [data-graph-node="output"]').click()
        await expect(page.locator('[data-contract-detail="output"]')).toContainText('已入库的合格批次')
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await views.getByRole('tab', { name: /^L1 /u }).click()
        await expect(page).toHaveURL(/scene=production_to_inventory/u)
        await Promise.all([
          page.waitForURL((url) => url.searchParams.get('chain') === 'production_to_inventory', { timeout: 5000 }),
          selectModelTool(page, '节点拓扑'),
        ])
        await expect(page).toHaveURL(/\/__dev\/flow-explorer$/u)
        await expect(page.getByRole('button', { name: '流程范围：生产执行、成品入库与包装', exact: true })).toBeVisible()
        await chooseChainScope(page, '采购下单到入库应付')
        const editor = page.getByRole('region', { name: '流程探索', exact: true })
        await expect(editor.getByRole('button', { name: '流程范围：采购下单到入库应付', exact: true })).toBeVisible()
        const card = editor.locator('.erp-chain-design__card')
        const summary = card.locator('[aria-label="节点办理总览"]')
        const value = (label, root = summary) => root.locator('dt').filter({ hasText: label }).locator('..').locator('dd')
        const closeCard = () => editor.getByRole('button', { name: '关闭画布说明', exact: true }).click()
        await editor.getByRole('button', { name: '查看节点：生成采购应付草稿', exact: true }).click()
        await editor.getByRole('button', { name: '查看节点资料', exact: true }).click()
        const path = card.getByRole('region', { name: '输入、办理与结果', exact: true })
        await expect(path.getByRole('button', { name: '已入库的合格批次', exact: true })).toBeVisible()
        await expect(path.getByRole('button', { name: '采购应付草稿', exact: true })).toBeVisible()
        await expect(path).toContainText('上游业务输入')
        await expect(path).toContainText('业务产出')
        await expect(value('前置状态', card)).toHaveText('采购入库为“已过账”')
        await expect(path.getByRole('button', { name: '过账采购应付', exact: true })).toBeVisible()
        await expect(path.locator('[data-graph-node][aria-pressed="true"]')).toBeInViewport({ ratio: 1 })
        const chainLegend = editor.locator('.erp-chain-design__drawing > .erp-connections__legend')
        await expect(chainLegend).toBeVisible()
        const wide = page.viewportSize()
        await page.setViewportSize({ width: 1024, height: 900 })
        await expect(chainLegend).toBeHidden()
        await expect(path.getByRole('complementary', { name: '画布图例' })).toBeVisible()
        await expect(path.locator('[data-graph-node][aria-pressed="true"]')).toBeInViewport({ ratio: 1 })
        await assertNoHorizontalOverflow(page)
        await page.setViewportSize(wide)
        await expect(chainLegend).toBeVisible()
        await closeCard()

        await editor.getByRole('button', { name: '查看节点：提交采购订单', exact: true }).click()
        await editor.getByRole('button', { name: '查看节点资料', exact: true }).click()
        await expect(value('必需输入')).toHaveText('启动时登记的来源单据')
        await path.getByRole('button', { name: '采购订单审批', exact: true }).click()
        await expect(card.locator(':scope > header h2')).toHaveText('提交采购订单')
        const approval = card.getByRole('region', { name: '审批', exact: true })
        await approval.locator('[data-graph-node="approve_purchase_order"]').click()
        await expect(approval).toContainText('批准采购订单')
        await expect(approval).toContainText('物料供应完成')
        await expect(approval.locator('[data-graph-node="reject_purchase_order"]')).toBeVisible()
        await expect(card.locator(':scope > header h2')).toHaveText('提交采购订单')
        await closeCard()

        assert.deepEqual(writes.get(page), [], '查看流程和审批分支保持只读')
      },
    },
    {
      name: 'dev-purchase-receipt-readback',
      path: '/__dev/flow-explorer?chain=purchase_to_inventory&node=purchase_lot',
      viewport: { width: 1280, height: 900 },
      auth: 'admin',
      beforeNavigate: async (page) => {
        const fixture = purchaseReadbackFixture()
        const mock = (domain, respond) => page.route(`**/rpc/${domain}`, async (route) => {
          const { id, method, params } = route.request().postDataJSON()
          const result = respond(method, params)
          return result ? route.fulfill({ json: { jsonrpc: '2.0', id, result } }) : route.fallback()
        })
        for (const domain of ['purchase', 'workflow', 'inventory', 'operational_fact']) {
          await mock(domain, (method, params) => fixture(domain, method, params))
        }
      },
      verify: async (page) => {
        const card = page.getByRole('dialog', { name: '已入库的合格批次', exact: true })
        await expect(card.getByRole('button', { name: '核对同一张收货单' })).toHaveCount(0)
        await card.press('Escape')
        await expect(card).toBeHidden()
        const source = page.url()
        await expect(page.getByRole('button', { name: '全部功能', exact: true })).toHaveCount(0)
        const open = page.getByRole('button', { name: '单据核对', exact: true })
        const calls = []
        page.on('request', (req) => { if (new URL(req.url()).pathname.startsWith('/rpc/')) calls.push(req.url()) })
        if (!await open.count()) {
          await expect(page.getByRole('tab', { name: /收货单核对|生产齐套核对/u })).toHaveCount(0)
          await expect(page).toHaveURL(source)
          assert.deepEqual(calls, [])
          return
        }
        await open.click()
        const dialog = page.getByRole('dialog', { name: '单据核对', exact: true })
        await expect(dialog.locator('a[href]')).toHaveCount(0)
        await dialog.getByRole('tab', { name: '收货单核对', exact: true }).click()
        const input = dialog.getByLabel('采购收货单号或 ID')
        const read = dialog.getByRole('button', { name: '读取记录', exact: true })
        await input.fill('61')
        await read.click()
        await expect(dialog.getByRole('heading', { name: 'PR-READBACK', exact: true })).toBeVisible()
        await expect(dialog).toContainText('确认材料入库 · #81')
        await expect(dialog).toContainText('已读到创建记录 · 已读到进入可办的记录')
        await expect(dialog.locator('[href]')).toHaveCount(0)
        await expect(dialog).toContainText('已入库 1 行 · 待办结 1 行')
        await expect(dialog).toContainText('收货行 #71 · 入库数量 4')
        await expect(dialog).not.toContainText('别单的应付待办')
        await input.fill('62')
        await expect(dialog).not.toContainText('PR-READBACK')
        await expect(dialog.getByRole('link')).toHaveCount(0)
        await read.click()
        await expect(dialog.getByRole('alert')).toBeVisible()
        await expect(dialog.getByRole('link')).toHaveCount(0)
        await dialog.getByRole('button', { name: '关闭', exact: true }).click()
        await expect(open).toBeFocused()
        await expect(page).toHaveURL(source)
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
        const requests = evidence.getByRole('table', { name: '匹配请求日志' })
        await evidence.getByRole('button', { name: '请求日志 · 2 条' }).press('Enter')
        await expect(evidence.getByRole('heading', { name: '已匹配 2 条请求日志' })).toBeFocused()
        await expect(requests.getByText('接口返回成功', { exact: true })).toHaveCount(2)
        await expect(requests).not.toContainText('first-request')
        await evidence.getByRole('checkbox', { name: '显示请求与追踪编号' }).check()
        await expect(requests.getByText('c'.repeat(32), { exact: true })).toHaveCount(2)
        // 执行时序保留统一的 SVG 导出，原始回执不能作为文件下载。
        await expect(evidence.locator('a[download]')).toHaveCount(0)
        await expect(evidence.locator('.anticon-download')).toHaveCount(1)
        await expect(evidence.getByRole('button', { name: '导出 SVG', exact: true }).locator('.anticon-download')).toHaveCount(1)
        await expect(evidence.getByRole('button', { name: /下载.*回执|下载.*日志/u })).toHaveCount(0)
        await expect(evidence.getByText('first-request', { exact: true }).first()).toBeVisible()
        await expect(evidence.getByText('replay-request', { exact: true }).first()).toBeVisible()
        assert.deepEqual(writes.get(page), [])
        assert.equal(page.url(), origin)
        assert.equal(await page.getByRole('dialog').count(), 1)
        await assertNoHorizontalOverflow(page, '采购入库失败回执')
        await page.setViewportSize({ width: 390, height: 844 })
        await waitForFiniteAnimations(page)
        assert(await assertions.evaluate((table) => {
          const { cells } = table.tHead.rows[0]
          const expected = cells[2].getBoundingClientRect()
          const actual = cells[3].getBoundingClientRect()
          const clip = table.parentElement.getBoundingClientRect()
          return expected.left >= Math.max(clip.left, 0) - 1 && actual.right <= Math.min(clip.right, innerWidth) + 1
        }), '窄屏直接比较预期与实际')
        await assertNoHorizontalOverflow(page, '窄屏采购入库失败回执')
        assert(await requests.evaluate((table) => table.scrollWidth <= table.clientWidth + 1), '完整追踪编号窄屏换行')
        await page.keyboard.press('Escape')
        await replayDialog.waitFor({ state: 'hidden' })
        await expect(replayTrigger).toBeFocused()
        const recoveryTrigger = map.getByRole('button', { name: '查响应丢失恢复回执', exact: true })
        await recoveryTrigger.click()
        const recovery = page.getByRole('dialog', { name: '查响应丢失恢复回执', exact: true })
        const recoveryAssertions = recovery.getByRole('table', { name: '响应丢失恢复断言' })
        await expect(recoveryAssertions.getByText('页面显示已过账', { exact: true })).toBeVisible()
        await expect(recovery.getByRole('region', { name: '采购入库响应丢失恢复回执' }).getByText('purchase-recovery-fixture', { exact: true })).toBeVisible()
        await expect(recovery.locator('a[download], .anticon-download')).toHaveCount(0)
        await expect(recovery.getByRole('table', { name: '匹配请求日志' })).toContainText('接口返回成功，浏览器未收到响应')
        await expect(recovery.getByRole('checkbox', { name: '显示请求与追踪编号' })).not.toBeChecked()
        await recovery.getByRole('checkbox', { name: '显示请求与追踪编号' }).check()
        await expect(recovery.getByText('recovery-request', { exact: true }).first()).toBeVisible()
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
