import { waitForFiniteAnimations } from './browserReadiness.mjs'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'
import { assertCompactSettingsModal } from './compactSettingsAssertions.mjs'
import { assertTaskCopy } from './taskCopyAssertions.mjs'
import { getBusinessDocumentTitle } from '../../src/erp/config/businessModules.mjs'

export function createQualitySourceActionScenarios(deps) {
  const {
    assert,
    assertNoHorizontalOverflow,
    customerRuntimeEffectiveSession,
    expectHeading,
    expectText,
    outputDir,
    path,
  } = deps

  const selectRow = async (page, businessNo) => {
    const row = page
      .getByRole('row')
      .filter({ has: page.getByText(businessNo, { exact: true }) })
      .first()
    await row.waitFor({ state: 'visible', timeout: 10_000 })
    await row.getByRole('radio').check()
  }

  const findSelectionActionButton = async (page, actionName) => {
    const compact = (value) => String(value || '').replace(/\s+/gu, '')
    const direct = page.locator('button').filter({ hasText: actionName })
    const directCount = await direct.count()
    for (let index = 0; index < directCount; index += 1) {
      const candidate = direct.nth(index)
      if (
        (await candidate.isVisible()) &&
        compact(await candidate.innerText()) === compact(actionName)
      ) {
        return candidate
      }
    }
    const moreButtons = page.getByRole('button', { name: /更多操作/u })
    let more = null
    for (let index = 0; index < (await moreButtons.count()); index += 1) {
      const candidate = moreButtons.nth(index)
      if (await candidate.isVisible()) more = candidate
    }
    assert(more, `未找到可见的更多操作按钮: ${actionName}`)
    await more.waitFor({ state: 'visible', timeout: 10_000 })
    await more.click()
    const actionMenu = page.locator('.erp-business-selection-action-menu:visible')
    await actionMenu.waitFor({ state: 'visible', timeout: 10_000 })
    const overflowButton = actionMenu
      .locator('button')
      .filter({ hasText: actionName })
      .first()
    await overflowButton.waitFor({ state: 'visible' })
    assert.equal(
      compact(await overflowButton.innerText()),
      compact(actionName),
      `更多操作中的动作名称不精确: ${actionName}`
    )
    return overflowButton
  }

  const clickSelectionAction = async (page, actionName) => {
    const button = await findSelectionActionButton(page, actionName)
    await button.click()
  }

  return [
    ...[
      { name: 'quality-result-help-desktop', viewport: { width: 3840, height: 2160 } },
      { name: 'quality-result-help-dark', viewport: { width: 1280, height: 800 }, themeMode: 'dark' },
      { name: 'quality-result-help-mobile', viewport: { width: 390, height: 844 } },
    ].map((appearance) => {
      let reads = []
      const records = [
        { id: 9891, inspection_no: 'QI-RESULT-PASS', status: 'PASSED', result: 'PASS' },
        { id: 9892, inspection_no: 'QI-RESULT-CONCESSION', status: 'PASSED', result: 'CONCESSION', decision_note: '已确认色差，本批仅用于内衬' },
        { id: 9893, inspection_no: 'QI-RESULT-REJECT', status: 'REJECTED', result: 'REJECT' },
        { id: 9894, inspection_no: 'QI-RESULT-PENDING', status: 'SUBMITTED', result: null },
      ].map((record) => ({ ...record, source_type: 'PURCHASE_RECEIPT', source_id: 601, source_no: 'PR-RESULT-STYLE', purchase_receipt_id: 601, purchase_receipt_item_id: 602, inventory_lot_id: 401, inspection_type: 'INCOMING', subject_type: 'MATERIAL', subject_id: 1, material_id: 1, warehouse_id: 1, unit_id: 1, unit_name: '米' }))
      return {
        ...appearance,
        path: '/erp/production/quality-inspections',
auth: 'admin',
effectiveSession: customerRuntimeEffectiveSession,
        beforeNavigate: async (page) => {
          reads = []
          await page.route('**/rpc/quality', async (route) => {
            const { id, method, params = {} } = route.request().postDataJSON()
            if (method !== 'list_quality_worklist') return route.fallback()
            reads.push(params)
            const rows = records.filter((row) => !params.result || row.result === params.result)
            await route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(stylePaginatedRpcData(rows, 'quality_inspections', params)) } })
          })
        },
        verify: async (page) => {
          await page.getByText('QI-RESULT-PASS', { exact: true }).waitFor()
          await page.getByRole('button', { name: /^筛选/u }).click()
          const filter = page.getByRole('dialog', { name: '筛选条件', exact: true })
          const results = filter.getByRole('group', { name: '检验结果', exact: true })
          const help = results.getByRole('button', { name: '查看让步接收说明', exact: true })
          const concession = results.getByRole('button', { name: '让步接收', exact: true })
          assert.equal(await help.locator('[data-icon="info-circle"]').count(), 1, '筛选说明使用统一信息图标')
          assert.equal(await help.locator('[data-icon="question-circle"]').count(), 0)
          const readCount = reads.length
          await waitForFiniteAnimations(page)
          const boxBefore = await results.boundingBox()
          assert.equal(await help.evaluate((node) => Boolean(node.closest('.erp-filter-chip--with-help'))), true)
          assert.equal(await results.locator('button button').count(), 0)
          if (appearance.name.endsWith('mobile')) await help.tap()
          else await help.hover()
          const popup = page.locator('.erp-business-inline-help-popover:visible')
          await popup.waitFor()
          await popup.getByText(/存在已知偏差/u).waitFor()
          assert.match(await popup.innerText(), /不会自动完成入库、生产或出货/u)
          assert.equal(reads.length, readCount, '查看说明不重新查询或改变筛选')
          const geometry = await help.evaluate((button) => {
            const outer = button.closest('.erp-filter-chip').getBoundingClientRect()
            const rect = button.getBoundingClientRect()
            return { inside: rect.left >= outer.left && rect.right <= outer.right && rect.top >= outer.top && rect.bottom <= outer.bottom, width: rect.width, height: rect.height }
          })
          assert.equal(geometry.inside, true, '说明图标位于选项外框内')
          if (appearance.name.endsWith('mobile')) {
            assert.ok(geometry.width >= 44 && geometry.height >= 44, '手机说明入口保留独立触区')
          }
          await page.keyboard.press('Escape')
          await popup.waitFor({ state: 'hidden' })
          assert.equal(await filter.isVisible(), true, '关闭说明保留筛选面板')
          await concession.click()
          await page.getByText('QI-RESULT-PASS', { exact: true }).waitFor({ state: 'hidden' })
          await page.getByText('QI-RESULT-CONCESSION', { exact: true }).waitFor()
          assert.equal(reads.at(-1).result, 'CONCESSION')
          assert.equal(await concession.getAttribute('aria-pressed'), 'true')
          await waitForFiniteAnimations(page)
          const boxAfter = await results.boundingBox()
          assert.ok(Math.abs(boxBefore.width - boxAfter.width) <= 1 && Math.abs(boxBefore.height - boxAfter.height) <= 1, `选中状态不改变选项组几何: ${JSON.stringify({ boxBefore, boxAfter })}`)
          await results.getByRole('button', { name: '不合格', exact: true }).click()
          await page.getByText('QI-RESULT-REJECT', { exact: true }).waitFor()
          assert.equal(reads.at(-1).result, 'REJECT')
          await results.getByRole('button', { name: '不限', exact: true }).click()
          await page.getByText('QI-RESULT-PASS', { exact: true }).waitFor()
          await filter.getByRole('button', { name: '收起', exact: true }).click()
          await assertNoHorizontalOverflow(page, appearance.name)
          await selectRow(page, 'QI-RESULT-PENDING')
          await clickSelectionAction(page, '判定合格')
          const modal = page.getByRole('dialog', { name: /^来料质检/u })
          const check = modal.locator('article[aria-label="物料与规格"]')
          await check.getByLabel('物料与规格的详细记录').waitFor()
          await check.locator('.ant-select-selector').click()
          await page.locator('.ant-select-dropdown:visible').getByText('异常', { exact: true }).click()
          const judgement = modal.getByRole('radiogroup', { name: '判定结果', exact: true })
          await judgement.getByText('让步接收', { exact: true }).click()
          assert.equal(await judgement.getByRole('radio', { name: '让步接收' }).isChecked(), true)
          assert.equal(await modal.getByLabel('让步接收理由', { exact: true }).getAttribute('aria-required'), 'true')
          assert.equal(await modal.getByRole('button', { name: '确认让步接收', exact: true }).isVisible(), true)
          await modal.getByText(/存在已知偏差/u).waitFor()
          await page.screenshot({ path: path.join(outputDir, `${appearance.name}.png`) })
        },
      }
    }),
    {
      name: 'quality-correction-compact-desktop',
      path: '/erp/production/quality-inspections',
auth: 'admin',
effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 1280, height: 720 },
      beforeNavigate: async (page) => {
        const inspection = { id: 9790, inspection_no: 'QI-COMPACT-STYLE', source_type: 'SHIPMENT', source_id: 1, inspection_type: 'FINISHED_GOODS', subject_type: 'PRODUCT', subject_id: 1, inventory_lot_id: 401, warehouse_id: 1, unit_id: 1, unit_name: '个', status: 'PASSED', result: 'PASS' }
        await page.route('**/rpc/quality', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method === 'correct_quality_inspection_result') {
            assert.equal(params.id, inspection.id)
            return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({
              quality_inspection: { ...inspection, id: 9791, inspection_no: params.correction_inspection_no, correction_of_inspection_id: inspection.id, status: 'SUBMITTED' },
            }) } })
          }
          if (method !== 'list_quality_worklist') return route.fallback()
          await route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(stylePaginatedRpcData([inspection], 'quality_inspections', params)) } })
        })
      },
      verify: async (page) => {
        await selectRow(page, 'QI-COMPACT-STYLE')
        await clickSelectionAction(page, '发起纠正复检')
        const modal = page.getByRole('dialog', { name: '发起纠正复检', exact: true })
        await assertCompactSettingsModal(page, modal, assert, { label: 'quality-correction', maxWidth: 480 })
        await modal.getByRole('button', { name: '发起复检', exact: true }).click()
        await modal.getByText('请填写纠正原因', { exact: true }).waitFor()
        await assertCompactSettingsModal(page, modal, assert, { label: 'quality-correction-validation', maxWidth: 480 })
        await modal.screenshot({ path: path.join(outputDir, 'quality-correction-compact.png') })
        await modal.getByRole('button', { name: '返回办理', exact: true }).click()
        await modal.waitFor({ state: 'hidden' })
        const sourceURL = page.url()
        await clickSelectionAction(page, '发起纠正复检')
        await modal.getByLabel('复检单号', { exact: true }).fill('QI-CORRECTION-9791')
        await modal.getByLabel('纠正原因', { exact: true }).fill('校准后复核')
        await modal.getByRole('button', { name: '发起复检', exact: true }).click()
        await page.getByRole('status').filter({ hasText: 'QI-CORRECTION-9791' }).waitFor()
        assert.equal(page.url(), sourceURL)
        await page.getByRole('button', { name: '打开复检单', exact: true }).click()
        await page.waitForURL((url) => url.searchParams.get('quality_inspection_id') === '9791')
      },
    },
    ...[{ name: 'quality-evidence-history-desktop', width: 3840, height: 2160 }, { name: 'quality-evidence-history-narrow', width: 1280, height: 900 }].map((viewport) => {
      let calls
      let writes
      const types = [
        ['INCOMING', '来料检验（IQC）', 'list_quality_inspections'],
        ['OUTSOURCING_RETURN', '委外回货检验（OSP）', 'list_outsourcing_return_quality_inspections'],
        ['FINISHED_GOODS', '客户出货验货', 'list_finished_goods_quality_inspections'],
        ['PRODUCTION_STAGE', '成品检验（FQC）', 'list_production_stage_quality_inspections'],
      ]
      const records = types.map(([inspection_type], index) => ({
        id: 9800 + index,
inspection_no: `QI-EVIDENCE-${index}`,
inspection_type,
        status: 'SUBMITTED',
source_type: ['PURCHASE_RECEIPT', 'OUTSOURCING_FACT', 'SHIPMENT', 'PRODUCTION_WIP'][index],
        source_id: 9800 + index,
source_no: `SOURCE-${index}`,
        subject_type: index === 3 ? 'WIP' : 'PRODUCT',
subject_id: 1,
        production_wip_batch_id: index === 3 ? 9803 : null,
        gate_code: index === 3 ? 'FINISHED_GOODS' : null,
        purchase_receipt_item_id: index === 0 ? 9800 : null,
        wip_batch_no: index === 3 ? 'WIP-EVIDENCE' : null,
        batch_quantity: '12',
product_name: '质检示例产品',
unit_name: '件',
unit_precision: 0,
      }))
      const old = { ...records[0], id: 9890, inspection_no: 'QI-HISTORY-OLD', status: 'REJECTED', result: 'REJECT', inspector_id: 7, inspector_name: '质检员陈', superseded_at: 1790000000, superseded_reason: '仪器校准后重新检查', corrected_inspection_id: 9891, corrected_inspection_no: 'QI-HISTORY-NEW' }
      const current = { ...records[0], id: 9891, inspection_no: 'QI-HISTORY-NEW', status: 'PASSED', result: 'PASS', inspector_id: 8, inspector_name: '复检员林', correction_of_inspection_id: 9890, correction_of_inspection_no: 'QI-HISTORY-OLD' }
      const selectFilter = async (page, group, value) => {
        await page.locator('.erp-business-operation-panel button[aria-haspopup="dialog"]').click()
        const filters = page.getByRole('dialog', { name: '筛选条件' })
        await filters.getByRole('group', { name: group, exact: true }).getByRole('button', { name: value, exact: true }).click()
        await filters.getByRole('button', { name: '收起', exact: true }).click()
      }
      return {
        name: viewport.name,
path: '/erp/production/quality-inspections',
auth: 'admin',
        effectiveSession: customerRuntimeEffectiveSession,
viewport: { width: viewport.width, height: viewport.height },
        beforeNavigate: async (page) => {
          calls = []; writes = []
          await page.route('**/rpc/quality', async (route) => {
            const { id, method, params = {} } = route.request().postDataJSON()
            calls.push({ method, params })
            const index = types.findIndex((type) => type[2] === method)
            let data
            if (method === 'list_quality_worklist') {
              const rows = [...records, current, ...(params.include_superseded ? [old] : [])]
              const matching = rows.filter((row) => params.inspection_group === 'ALL' ||
                (row.inspection_type === 'PRODUCTION_STAGE' ? 'FINAL' : row.inspection_type) === params.inspection_group)
              data = { ...stylePaginatedRpcData(matching, 'quality_inspections', params),
                status_counts: matching.reduce((counts, { status }) => {
                  counts[status] = (counts[status] ?? 0) + 1
                  return counts
                }, {}),
                pending_counts: { ALL: 4, INCOMING: 1, OUTSOURCING_RETURN: 1, PROCESS: 0, FINAL: 1, FINISHED_GOODS: 1 } }
            } else if (index >= 0) {
              const rows = index === 0 ? [records[0], current, ...(params.include_superseded ? [old] : [])] : [records[index]]
              data = stylePaginatedRpcData(rows, 'quality_inspections', params)
            } else if (method === 'get_quality_inspection') {
              data = { quality_inspection: [...records, old, current].find((row) => row.id === params.id) }
            } else if (['pass_quality_inspection', 'reject_quality_inspection'].includes(method)) {
              writes.push(params)
              data = { quality_inspection: { ...records.find((row) => row.id === params.id), ...params, status: 'PASSED', inspector_id: 7, inspector_name: '质检员陈' } }
            } else return route.fallback()
            await route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(data) } })
          })
        },
        verify: async (page) => {
          await page.getByRole('tab', { name: '全部检验', exact: true, selected: true }).waitFor()
          const statuses = page.getByRole('group', { name: '质检状态', exact: true })
          await statuses.getByRole('button', { name: '已提交，共 4 条', exact: true }).waitFor()
          await assertNoHorizontalOverflow(page, viewport.name)
          await page.screenshot({ path: path.join(outputDir, `${viewport.name}-tabs.png`), fullPage: false })
          await page.getByRole('tab', { name: '制程检验（IPQC）', exact: true }).click()
          await selectFilter(page, '检验关口', '皮套检验')
          await page.getByRole('tab', { name: /^成品检验/u }).click()
          await expectText(page, 'QI-EVIDENCE-3')
          assert(calls.some(({ params }) => params.inspection_group === 'PROCESS' && params.gate_code === 'SHELL'))
          assert.equal(calls.filter(({ params }) => params.inspection_group === 'FINAL').at(-1).params.gate_code, undefined)
          await page.getByRole('tab', { name: /^全部检验/u }).click()
          await expectText(page, 'QI-HISTORY-NEW')
          assert.equal(await page.getByText('QI-HISTORY-OLD', { exact: true }).count(), 0)
          assert.equal(calls.find((call) => call.method === 'list_quality_worklist' && call.params.inspection_group === 'ALL').params.include_superseded, false)
          await selectFilter(page, '记录范围', '含已替代记录')
          await selectRow(page, 'QI-HISTORY-OLD')
          await expectText(page, '已替代 · 不合格')
          await expectText(page, '质检员陈')
          await page.getByRole('row').filter({ has: page.getByText('QI-HISTORY-OLD', { exact: true }) }).dblclick()
          const detail = page.getByRole('dialog', { name: `${getBusinessDocumentTitle('quality_inspection')}详情` })
          await detail.getByText('本单已被更正替代，原判定仅供追溯', { exact: true }).waitFor()
          await detail.getByRole('button', { name: '查看替代单 QI-HISTORY-NEW' }).click()
          await detail.getByText('本单为更正后的复检记录', { exact: true }).waitFor()
          await detail.getByRole('button', { name: '查看原单 QI-HISTORY-OLD' }).click()
          await detail.getByText('本单已被更正替代，原判定仅供追溯', { exact: true }).waitFor()
          await page.screenshot({ path: path.join(outputDir, `${viewport.name}-history.png`), fullPage: false })
          await detail.getByRole('button', { name: /关\s*闭/u }).last().click()
          await detail.waitFor({ state: 'hidden' })
          for (let index = 0; index < types.length; index++) {
            const [kind, label] = types[index]
            await page.getByRole('tab', { name: label, exact: true }).click()
            await selectRow(page, records[index].inspection_no)
            await statuses.getByRole('button', { name: '已提交，共 1 条', exact: true }).waitFor()
            assert(calls.some((call) => call.method === 'list_quality_worklist' && call.params.inspection_group === (index === 3 ? 'FINAL' : kind)), `type ${label} must use its own group`)
            if (index >= 1) {
              const row = page.getByRole('row').filter({ hasText: records[index].inspection_no })
              await expectText(row, label)
            }
            await clickSelectionAction(page, '判定合格')
            const dialog = page.locator('.ant-modal:visible').filter({ hasText: '判定合格' }).last()
            await dialog.getByText('检查项目', { exact: true }).waitFor()
            await dialog.locator('input[type="radio"][value="APPROX:0"]').check()
            await dialog.getByRole('button', { name: '确认合格', exact: true }).click()
            assert.equal(writes.length, 0, 'unchecked evidence must not write')
            await expectText(page, '尚有未检项目，请完成检查或注明不适用原因')
            if (index === 3) {
              await dialog.getByLabel('检查结果', { exact: true }).locator("xpath=ancestor::div[contains(@class,'ant-select-selector')][1]").click()
              await page.locator('.ant-select-dropdown:visible').getByText('符合', { exact: true }).click()
              await dialog.getByLabel('实际情况', { exact: true }).fill('本批外观与尺寸正常')
              await dialog.getByLabel('检查范围', { exact: true }).locator("xpath=ancestor::div[contains(@class,'ant-select-selector')][1]").click()
              await page.locator('.ant-select-dropdown:visible').getByText('全检', { exact: true }).click()
              await assertNoHorizontalOverflow(page, viewport.name)
              await page.screenshot({ path: path.join(outputDir, `${viewport.name}-evidence.png`), fullPage: false })
              await dialog.getByRole('button', { name: '确认合格', exact: true }).click()
              await dialog.waitFor({ state: 'hidden' })
              assert.equal(writes.length, 1)
              assert.equal(writes[0].check_items[0].observation, '本批外观与尺寸正常')
              assert.equal(Object.hasOwn(writes[0], 'inspector_id'), false)
            } else {
              await dialog.getByRole('button', { name: /关\s*闭/u }).click()
              await dialog.waitFor({ state: 'hidden' })
            }
          }
          assert.equal(await page.getByText('全部检验类型', { exact: true }).count(), 0)
          for (const index of [1, 2]) {
            calls.length = 0
            const record = records[index]
            await page.goto(new URL(`/erp/production/quality-inspections?source_type=${record.source_type}&source_id=${record.source_id}`, page.url()).href)
            await expectText(page, record.inspection_no)
            const request = calls.find((call) => call.method === types[index][2])
            assert(request, '来源入口必须选择匹配的检验类型')
            assert.equal(request.params[index === 1 ? 'fact_id' : 'source_id'], record.source_id)
            const selectedType = page.getByRole('tab', { name: types[index][1], exact: true })
            assert.equal(await selectedType.getAttribute('aria-selected'), 'true')
          }
        },
      }
    }),
    {
      name: 'quality-correction-cannot-cancel-desktop',
      path: '/erp/production/quality-inspections',
      auth: 'admin',
      effectiveSession: customerRuntimeEffectiveSession,
      viewport: { width: 3840, height: 2160 },
      beforeNavigate: async (page) => {
        const inspection = {
          source_type: 'SHIPMENT',
          source_id: 9700,
          inspection_type: 'FINISHED_GOODS',
          subject_type: 'PRODUCT',
          subject_id: 1,
          inventory_lot_id: 401,
          warehouse_id: 1,
          unit_id: 1,
          unit_name: '个',
          status: 'SUBMITTED',
          result: null,
        }
        const inspections = [
          { ...inspection, id: 9701, inspection_no: 'QI-CORRECTION-OPEN', correction_of_inspection_id: 9700 },
          { ...inspection, id: 9702, inspection_no: 'QI-REGULAR-OPEN', correction_of_inspection_id: null },
        ]
        await page.route('**/rpc/quality', async (route) => {
          const { id, method, params = {} } = route.request().postDataJSON()
          if (method !== 'list_quality_worklist') return route.fallback()
          await route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(stylePaginatedRpcData(inspections, 'quality_inspections', params)) } })
        })
      },
      verify: async (page) => {
        await selectRow(page, 'QI-REGULAR-OPEN')
        const cancel = await findSelectionActionButton(page, '取消质检')
        assert(await cancel.isVisible() && await cancel.isEnabled(), 'ordinary submitted inspections retain cancellation')
        await page.getByRole('heading', { name: '质量检验记录', exact: true }).click()
        await selectRow(page, 'QI-CORRECTION-OPEN')
        const disabledCancel = page.locator('[data-business-action-key="cancel"]:visible')
        await disabledCancel.waitFor()
        assert.equal(await disabledCancel.isDisabled(), true)
        const reason = '纠正后的复检须完成判定，不能取消'
        await disabledCancel.locator('..').hover()
        await page.getByRole('tooltip').filter({ hasText: reason }).waitFor()
        const more = page.getByRole('button', { name: /更多操作/u }).first()
        if (await more.isVisible().catch(() => false)) await more.click()
        assert.equal(await page.locator('[data-business-action-key="cancel"]:enabled').count(), 0)
        assert.equal(await page.getByRole('menuitem', { name: '取消质检', exact: true }).count(), 0)
        await page.screenshot({ path: path.join(outputDir, 'quality-correction-cannot-cancel-4k.png'), fullPage: false })
      },
    },
    (() => {
      const inspection = { id: 9710, inspection_no: 'QI-REPLACEMENT-COUNT', purchase_receipt_id: 9711, purchase_receipt_item_id: 9712, inventory_lot_id: 401, material_id: 1, warehouse_id: 1, unit_id: 1, unit_name: '个', unit_precision: 0, source_type: 'PURCHASE_RECEIPT', source_id: 9711, inspection_type: 'INCOMING', subject_type: 'MATERIAL', subject_id: 1, status: 'REJECTED', result: 'REJECT' }
      let record
      let writes
      return {
        name: 'quality-purchase-replacement-warehouse-count',
        path: '/erp/production/quality-inspections',
        auth: 'admin',
        effectiveSession: customerRuntimeEffectiveSession,
        viewport: { width: 3840, height: 2160 },
        beforeNavigate: async (page) => {
          writes = []
          record = { id: 9713, disposition_no: 'RPL-COUNT-3', quality_inspection_id: 9710, purchase_receipt_id: 9711, disposition_type: 'REPLACE', quantity: '3', status: 'DRAFT', version: 1, reason: '供应商补换' }
          await page.route('**/rpc/quality', async (route) => {
            const { id, method, params = {} } = route.request().postDataJSON()
            if (method !== 'list_quality_worklist') return route.fallback()
            await route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(stylePaginatedRpcData([inspection], 'quality_inspections', params)) } })
          })
          await page.route('**/rpc/purchase', async (route) => {
            const { id, method, params = {} } = route.request().postDataJSON()
            let data
            if (method === 'get_purchase_receipt') {
              data = { purchase_receipt: { id: 9711, receipt_no: 'PR-COUNT-SOURCE', status: 'DRAFT', items: [{ id: 9712, material_id: 1, warehouse_id: 1, lot_id: 401, unit_id: 1, quantity: '3', posted: false }] } }
            } else if (method === 'list_purchase_rejection_dispositions') {
              data = { purchase_rejection_dispositions: [record], total: 1 }
            } else if (method === 'post_purchase_rejection_disposition') {
              writes.push(params)
              record = { ...record, status: 'POSTED', version: 2, replacement_receipt_id: 9714 }
              data = { purchase_rejection_disposition: record }
            } else { return route.fallback() }
            await route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult(data) } })
          })
        },
        verify: async (page) => {
          await selectRow(page, inspection.inspection_no)
          await clickSelectionAction(page, '不合格处置')
          const modal = page.getByRole('dialog', { name: '首次来料不合格退厂处置' })
          const count = modal.getByLabel('补换实际到货数量', { exact: true })
          await count.waitFor()
          assert.equal(await count.inputValue(), '', '补换计划数量不能冒充仓库实点')
          await count.fill('2')
          await modal.getByRole('button', { name: '确认处置', exact: true }).click()
          await modal.getByText('实点数量须与本笔补换一致；不一致请先调整处置方案', { exact: true }).waitFor()
          assert.equal(writes.length, 0)
          assert.equal(await page.locator('.ant-popconfirm:visible').count(), 0, '数量校验不通过时不弹出执行确认')
          await count.fill('3')
          await modal.getByText('实点数量须与本笔补换一致；不一致请先调整处置方案', { exact: true }).waitFor({ state: 'hidden' })
          await waitForFiniteAnimations(page)
          assert.equal(await count.inputValue(), '3')
          await modal.getByRole('button', { name: '确认处置', exact: true }).click()
          await page.locator('.ant-popconfirm:visible').waitFor()
          await page.locator('.ant-popconfirm:visible').getByRole('button', { name: '确认处置', exact: true }).click()
          await modal.getByRole('button', { name: '继续登记', exact: true }).waitFor()
          assert.equal(writes.length, 1)
          assert.deepEqual(writes[0], { id: 9713, expected_version: 1, counted_quantity: '3' })
          await assertNoHorizontalOverflow(page, 'quality-purchase-replacement-warehouse-count')
          await page.screenshot({ path: `${outputDir}/purchase-replacement-confirmed-4k.png` })
        },
      }
    })(),
    ...['production', 'outsourcing'].map((kind) => {
      let writes
      const production = kind === 'production'
      const inspection = {
        id: 710,
        inspection_no: `QI-REQUIRED-${kind}`,
        inspection_type: production ? 'PRODUCTION_STAGE' : 'OUTSOURCING_RETURN',
        source_type: production ? 'PRODUCTION_WIP' : 'OUTSOURCING_FACT',
        source_id: 711,
        production_wip_batch_id: production ? 711 : null,
        unit_precision: 0,
        status: 'REJECTED',
        result: 'REJECT',
      }
      return {
        name: production ? 'quality-production-whole-batch-context' : 'quality-outsourcing-positive-quantity',
        inspection,
        path: '/erp/production/quality-inspections',
        auth: 'admin',
        effectiveSession: customerRuntimeEffectiveSession,
        viewport: { width: 3840, height: 2160 },
        beforeNavigate: async (page) => {
          writes = []
          page.on('request', (request) => {
            if (!request.url().endsWith('/rpc/operational_fact')) return
            const body = request.postDataJSON()
            if (
              [
                'submit_production_exception',
                'create_outsourcing_return_disposition',
              ].includes(body?.method)
            ) {
              writes.push(body.params)
            }
          })
          await page.route('**/rpc/quality', async (route) => {
            const { id, method, params = {} } = route.request().postDataJSON()
            if (method === 'get_quality_inspection' && params.id === inspection.id) {
              return route.fulfill({ json: { jsonrpc: '2.0', id, result: styleRpcResult({ quality_inspection: inspection }) } })
            }
            if (method !== 'list_quality_worklist') return route.fallback()
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                jsonrpc: '2.0',
                id,
                result: {
                  code: 0,
                  message: 'OK',
                  data: stylePaginatedRpcData(
                    [inspection],
                    'quality_inspections',
                    params
                  ),
                },
              }),
            })
          })
          await page.route('**/rpc/operational_fact', async (route) => {
            const { id, method, params = {} } = route.request().postDataJSON()
            if (method === 'get_production_exception_context') {
              assert.equal(params.quality_inspection_id, inspection.id)
              await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  id,
                  result: styleRpcResult({
                    exception_context: {
                      production_order_id: 71,
                      production_order_item_id: 7100,
                      production_wip_batch_id: inspection.production_wip_batch_id,
                      batch_no: 'WIP-QUALITY-STYLE-L1',
                      operation_id: 712,
                      operation_name: '裁片',
                      fabric_operation_id: 712,
                      quantity: '2',
                      unit_precision: 0,
                      unit_name: '个',
                      original_supplier_id: 713,
                      original_supplier_name: '模拟加工厂',
                      stock_disposition_required: false,
                    },
                  }),
                }),
              })
              return
            }
            if (method !== 'list_outsourcing_return_dispositions') {
              return route.fallback()
            }
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                jsonrpc: '2.0',
                id,
                result: {
                  code: 0,
                  message: 'OK',
                  data: stylePaginatedRpcData(
                    [],
                    'outsourcing_return_dispositions',
                    params
                  ),
                },
              }),
            })
          })
        },
        verify: async (page) => {
          await selectRow(page, inspection.inspection_no)
          await clickSelectionAction(page, '不合格处置')
          const modal = page.getByRole('dialog', {
            name: production ? '决定质量异常处理方案' : '委外不合格返厂',
          })
          if (!production) {
            assert.equal(await modal.getByLabel('处置方式', { exact: true }).count(), 0)
            await modal.getByText(/生产返工由业务提出方案，经正式审批/u).waitFor()
          }
          const input = modal.getByLabel(production ? '异常批次数量' : '处置数量', {
            exact: true,
          })
          const action = modal.getByRole('button', {
            name: production ? /提交方案审批$/u : /生成处置草稿$/u,
          })
          if (production) {
            await page.waitForFunction(() => document.querySelector('#production-exception-request_requested_quantity')?.value === '2')
            assert.equal(await input.inputValue(), '2', '异常数量以来源批次为准')
            assert.equal(await input.getAttribute('readonly'), '', '整批异常不得在申请中自行拆数量')
            assert.equal(await action.isEnabled(), true)
            assert.match(await modal.innerText(), /模拟加工厂/u)
            assert.equal(writes.length, 0, '读取来源不能产生处置事实')
            const decisionField = modal.locator('.ant-form-item').filter({ has: page.getByLabel('处理方案', { exact: true }) })
            assert.equal(await decisionField.count(), 1)
            assert.equal(await decisionField.locator('.ant-select-selection-item').count(), 0, '不合格裁片必须由业务明确选择处理方案')
            await action.click()
            await decisionField.locator('.ant-form-item-explain-error').filter({ hasText: '请选择处理方案' }).waitFor()
            assert.equal(writes.length, 0, '未选择方案不得提交生产异常')
            await decisionField.locator('.ant-select-selector').click()
            await page.locator('.ant-select-dropdown:visible').getByText('补料重做（重新发布料）', { exact: true }).click()
            await modal.getByLabel('重新加工的厂商', { exact: true }).waitFor()
            await modal.getByText('原问题货终止流转，按冻结用料要求生成新一批裁片需求。新合同需重新发料，后续重新点数、质检。', { exact: true }).waitFor()
            await decisionField.locator('.ant-select-selector').click()
            await page.locator('.ant-select-dropdown:visible').getByText('放弃本批（报废，不补做）', { exact: true }).click()
            assert.equal(await modal.getByLabel('重新加工的厂商', { exact: true }).count(), 0)
            await modal.getByText('本方案终止此批货，保留订单交付缺口；不会自动取消订单或生成补做数量。', { exact: true }).waitFor()
            await modal.getByRole('button', { name: '返回', exact: true }).click()
            await modal.waitFor({ state: 'hidden' })
            await clickSelectionAction(page, '不合格处置')
            await modal.waitFor()
            await page.waitForFunction(() => document.querySelector('#production-exception-request_requested_quantity')?.value === '2')
            assert.equal(await decisionField.locator('.ant-select-selection-item').count(), 0, '重新打开不得沿用上次处理方案')
            await action.click()
            await decisionField.locator('.ant-form-item-explain-error').filter({ hasText: '请选择处理方案' }).waitFor()
            assert.equal(writes.length, 0, '取消和重新打开不能产生处置事实')
            await assertNoHorizontalOverflow(page, 'quality-production-whole-batch-context')
            await page.screenshot({ path: `${outputDir}/quality-production-batch-4k.png` })
            return
          }
          for (const quantity of ['0', '-1', '0.1']) {
            await input.fill(quantity)
            await action.click()
            await modal
              .getByText(
                quantity === '0.1'
                  ? '当前单位只允许整数数量'
                  : '数量必须大于 0，且最多保留 6 位小数',
                { exact: true }
              )
              .waitFor()
            assert.equal(writes.length, 0, '无效数量必须在页面阻断')
          }
          await input.fill('1')
          await modal
            .getByText('数量必须大于 0，且最多保留 6 位小数', { exact: true })
            .waitFor({ state: 'hidden' })
          await modal
            .getByText('当前单位只允许整数数量', { exact: true })
            .waitFor({ state: 'hidden' })
          await page.screenshot({
            path: `${outputDir}/quality-${kind}-quantity-4k.png`,
          })
        },
      }
    }),
    (() => {
      const productionInspection = {
        id: 908700101,
        inspection_no: 'QI-WIP-GATE-STYLE-L1',
        inspection_type: 'PRODUCTION_STAGE',
        source_type: 'PRODUCTION_WIP',
        production_wip_batch_id: 908700102,
        gate_code: 'SHELL',
        production_order_no: 'MO-WIP-STYLE-L1-001',
        production_order_item_id: 908700103,
        product_code: 'PLUSH-BEAR-WIP-L1',
        product_name: '车缝中的小熊公仔',
        operation_code: 'SEWING',
        operation_name: '车缝',
        wip_batch_no: 'WIP-SEWING-STYLE-L1-001',
        batch_quantity: '128.5',
        status: 'SUBMITTED',
        result: null,
        defect_rate_operator: null,
        defect_rate_percent: null,
        inspected_at: null,
        inspector_id: null,
        decision_note: '车缝完成后的皮套质量关口',
        inventory_lot_id: null,
        warehouse_id: null,
      }
      let productionListParams = []

      return {
        name: 'production-stage-quality-read-model-desktop',
        path: '/erp/production/quality-inspections',
        auth: 'admin',
        viewport: { width: 1440, height: 900 },
        adminProfile: {
          username: 'style-l1-production-stage-quality',
          is_super_admin: true,
          permissions: ['quality.inspection.read', 'quality.inspection.update'],
        },
        effectiveSession: {
          ...customerRuntimeEffectiveSession,
          actions: [
            ...(customerRuntimeEffectiveSession?.actions || []),
            'quality.inspection.read',
            'quality.inspection.update',
          ],
        },
        beforeNavigate: async (page) => {
          productionListParams = []
          await page.route('**/rpc/quality', async (route) => {
            const body = route.request().postDataJSON() || {}
            const { id = 'mock-id', method, params = {} } = body
            if (method === 'list_quality_worklist' && params.inspection_group === 'ALL') {
              await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  id,
                  result: {
                    code: 0,
                    message: 'OK',
                    data: {
                      quality_inspections: [],
                      total: 0,
                      limit: Number(params.limit || 20),
                      offset: Number(params.offset || 0),
                    },
                  },
                }),
              })
              return
            }
            if (method !== 'list_quality_worklist' || params.inspection_group !== 'PROCESS') {
              await route.fallback()
              return
            }
            productionListParams.push(params)
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                jsonrpc: '2.0',
                id,
                result: {
                  code: 0,
                  message: 'OK',
                  data: {
                    quality_inspections: [productionInspection],
                    total: 1,
                    limit: Number(params.limit || 20),
                    offset: Number(params.offset || 0),
                  },
                },
              }),
            })
          })
        },
        verify: async (page) => {
          await expectHeading(page, '质量检验')
          await expectText(page, '暂无质量检验单')

          const filterTrigger = page.getByRole('button', { name: /^筛选(?:，|$)/u })
          const filters = page.getByRole('dialog', { name: '筛选条件' })
          await page.getByRole('tab', { name: /^制程检验/u }).click()

          const row = page
            .getByRole('row')
            .filter({
              has: page.getByText(productionInspection.inspection_no, {
                exact: true,
              }),
            })
            .first()
          await row.waitFor({ state: 'visible', timeout: 10_000 })
          const rowText = String((await row.innerText()) || '').replace(
            /\s+/gu,
            ' '
          )
          for (const expected of [
            '生产分段质检',
            '生产订单：MO-WIP-STYLE-L1-001',
            '生产工序：车缝',
            '质量关口：皮套检验',
            'PLUSH-BEAR-WIP-L1 / 车缝中的小熊公仔',
            'WIP-SEWING-STYLE-L1-001',
            '批次数量：128.5',
            '车缝完成后的皮套质量关口',
          ]) {
            assert(
              rowText.includes(expected),
              `生产分段质检列表缺少岗位文案 ${expected}: ${rowText}`
            )
          }

          assert(
            productionListParams.length > 0,
            '制程检验必须带上对应分类'
          )
          for (const params of productionListParams) {
            for (const inventoryFilter of [
              'warehouse_id',
              'inventory_lot_id',
            ]) {
              assert.equal(
                Object.hasOwn(params, inventoryFilter),
                false,
                `生产分段质检请求不应携带库存筛选 ${inventoryFilter}`
              )
            }
          }

          await filterTrigger.click()
          for (const filterLabel of ['仓库', '批次']) {
            const filter = filters.getByRole('combobox', { name: filterLabel, exact: true })
            assert.equal(await filter.count(), 0, `制程检验应隐藏 ${filterLabel}`)
          }
          await filters.getByRole('button', { name: '收起', exact: true }).click()

          await assertTaskCopy(page, row.getByRole('button', { name: '复制检验来源', exact: true }), '生产订单：MO-WIP-STYLE-L1-001\n生产工序：车缝\n质量关口：皮套检验', { keyboard: true })
          await page.getByRole('button', { name: '关闭「检验来源已复制」提示', exact: true }).click()
          await assertTaskCopy(page, row.getByRole('button', { name: '复制批次号', exact: true }), 'WIP-SEWING-STYLE-L1-001', { keyboard: true })
          await page.getByRole('button', { name: '关闭「批次号已复制」提示', exact: true }).click()
          await row.click()
          for (const technicalCopy of [
            'PRODUCTION_STAGE',
            'PRODUCTION_WIP',
            'SHELL',
            'production_wip_batch_id',
            'production_order_item_id',
            'inventory_lot_id',
            'warehouse_id',
            String(productionInspection.id),
            String(productionInspection.production_wip_batch_id),
            String(productionInspection.production_order_item_id),
          ]) {
            const candidates = page.getByText(technicalCopy, {
              exact: false,
            })
            const visibleMatches = []
            for (
              let index = 0;
              index < (await candidates.count());
              index += 1
            ) {
              const candidate = candidates.nth(index)
              if (await candidate.isVisible()) {
                visibleMatches.push(
                  String((await candidate.innerText()) || '')
                    .replace(/\s+/gu, ' ')
                    .slice(0, 240)
                )
              }
            }
            assert.deepEqual(
              visibleMatches,
              [],
              `生产分段质检页面不应显示原始 ID 或技术字段 ${technicalCopy}: ${visibleMatches.join(
                ' | '
              )}`
            )
          }

          await page.screenshot({
            path: path.resolve(
              outputDir,
              'quality-production-stage-filter-desktop.png'
            ),
            fullPage: true,
          })
          await clickSelectionAction(page, '判定合格')
          const modal = page
            .locator('.ant-modal:visible')
            .filter({ hasText: '判定合格' })
            .last()
          await modal.waitFor({ state: 'visible', timeout: 10_000 })
          const modalText = String((await modal.innerText()) || '').replace(
            /\s+/gu,
            ' '
          )
          for (const expected of [
            '来源单据：MO-WIP-STYLE-L1-001',
            '检验类型：生产分段质检',
            '质量关口：皮套检验',
            '产品：PLUSH-BEAR-WIP-L1 / 车缝中的小熊公仔',
            '生产工序：车缝',
            '在制批次：WIP-SEWING-STYLE-L1-001',
            '批次数量：128.5',
          ]) {
            assert(
              modalText.includes(expected),
              `生产分段质检判定来源缺少 ${expected}: ${modalText}`
            )
          }
          for (const rawValue of ['PRODUCTION_WIP', 'SHELL', '908700102']) {
            assert.equal(
              modalText.includes(rawValue),
              false,
              `生产分段质检判定来源不应显示原始值 ${rawValue}`
            )
          }
          await modal.screenshot({
            path: path.resolve(
              outputDir,
              'quality-production-stage-decision-source-desktop.png'
            ),
          })
          await modal.getByRole('button', { name: /关\s*闭/u }).click()
          await modal.waitFor({ state: 'hidden', timeout: 10_000 })
          await page
            .getByRole('button', { name: '清空已选', exact: true })
            .click()
          await expectText(page, '请选择一条记录')
          await row.waitFor({ state: 'visible', timeout: 10_000 })
          await assertNoHorizontalOverflow(
            page,
            'production-stage-quality-read-model-desktop'
          )
        },
      }
    })(),
    (() => {
      const receipt = {
        id: 601, receipt_no: 'PR-IQC-20260717-001', supplier_name: '模拟辅料供应商',
        status: 'DRAFT',
        items: [
          { id: 602, receipt_id: 601, source_line_no: '第 1 行', quantity: '20', declared_quantity: '20', lot_id: 401, lot_no: 'IQC-A', material_id: 1, warehouse_id: 1, unit_id: 1 },
          { id: 603, receipt_id: 601, source_line_no: '第 2 行', quantity: '19', declared_quantity: '20', lot_id: 402, lot_no: 'IQC-B', material_id: 1, warehouse_id: 1, unit_id: 1 },
        ],
      }
      let inspections
      let writes
      let attachments
      const reply = (route, id, data) => route.fulfill({
        json: { jsonrpc: '2.0', id, result: styleRpcResult(data) },
      })
      const selectTrigger = (page, name) => page.locator('.ant-select').filter({
        has: page.getByRole('combobox', { name, exact: true }),
      }).locator('.ant-select-selector')
      const selectOption = async (page, name, label) => {
        await selectTrigger(page, name).click()
        await page.locator('.ant-select-dropdown:visible').getByText(label, { exact: true }).click()
      }
      const optionLabels = (page) => page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').allTextContents()
      const queuedFile = (name) => ({ name, mimeType: 'text/plain', buffer: Buffer.from('测试质检附件', 'utf8') })

      return {
        name: 'quality-defect-rate-decision-dark-narrow',
        path: '/erp/production/quality-inspections',
        auth: 'admin',
        themeMode: 'dark',
        viewport: { width: 1920, height: 1080 },
        deviceScaleFactor: 2,
        adminProfile: {
          username: 'style-l1-quality-defect-rate',
          is_super_admin: true,
          permissions: ['quality.inspection.read', 'quality.inspection.update'],
        },
        effectiveSession: {
          ...customerRuntimeEffectiveSession,
          actions: [
            ...(customerRuntimeEffectiveSession?.actions || []),
            'quality.inspection.read',
            'quality.inspection.update',
          ],
        },
        beforeNavigate: async (page) => {
          writes = []
          attachments = []
          inspections = receipt.items.map((item, index) => ({
            id: 713 + index, inspection_no: 'QI-STYLE-L1-' + (index + 1),
            purchase_receipt_id: receipt.id, purchase_receipt_item_id: item.id,
            inventory_lot_id: item.lot_id, material_id: item.material_id, warehouse_id: item.warehouse_id,
            source_type: 'PURCHASE_RECEIPT', source_id: receipt.id, source_no: receipt.receipt_no,
            inspection_type: 'INCOMING', subject_type: 'MATERIAL', subject_id: item.material_id,
            unit_name: '条', status: 'SUBMITTED', result: null, created_at: 1_784_000_000, updated_at: 1_784_000_000,
          }))
          await page.route('**/rpc/purchase', async (route) => {
            const { id, method, params } = route.request().postDataJSON()
            if (method !== 'list_purchase_receipts') return route.fallback()
            return reply(route, id, stylePaginatedRpcData([receipt], 'purchase_receipts', params))
          })
          await page.route('**/rpc/quality', async (route) => {
            const { id, method, params } = route.request().postDataJSON()
            if (method === 'list_quality_worklist') {
              return reply(route, id, stylePaginatedRpcData(inspections, 'quality_inspections', params))
            }
            const inspection = inspections.find((row) => row.id === params?.id)
            if (!inspection) return route.fallback()
            if (method === 'get_quality_inspection') return reply(route, id, { quality_inspection: inspection })
            if (!['pass_quality_inspection', 'reject_quality_inspection'].includes(method)) return route.fallback()
            writes.push({ method, params })
            Object.assign(inspection, params, {
              status: params.result === 'REJECT' ? 'REJECTED' : 'PASSED',
              inspected_at: 1_784_086_400,
            })
            return reply(route, id, { quality_inspection: inspection })
          })
          await page.route('**/rpc/attachment', async (route) => {
            const { id, method, params } = route.request().postDataJSON()
            if (params?.owner_type !== 'quality_inspection') return route.fallback()
            if (method === 'list_attachments') {
              return reply(route, id, { attachments: attachments.filter((row) => row.owner_id === params.owner_id) })
            }
            if (method !== 'upload_attachment') return route.fallback()
            writes.push({ method, ownerType: params.owner_type, ownerID: params.owner_id, name: params.file_name })
            const attachment = {
              id: 8800 + attachments.length, owner_type: params.owner_type, owner_id: params.owner_id,
              attachment_type: 'evidence', file_name: params.file_name, mime_type: params.mime_type, file_size: 18,
            }
            attachments.push(attachment)
            return reply(route, id, { attachment })
          })
        },
        verify: async (page) => {
          await expectHeading(page, '质量检验')
          const open = async (number) => {
            await selectRow(page, 'QI-STYLE-L1-' + number)
            await clickSelectionAction(page, '判定合格')
            return page.getByRole('dialog', { name: /^来料质检/u })
          }
          const modal = await open(1)
          const row = (name) => modal.locator('article').filter({ has: page.getByText(name, { exact: true }) })
          const choice = (name) => selectTrigger(page, name)
          const action = (name) => modal.getByRole('button', { name, exact: true })
          const screenshot = (filename) => page.screenshot({ path: path.join(outputDir, filename), animations: 'disabled' })
          const zero = action('0% 未发现不良，确认合格')
          const panel = modal.locator('.business-attachment-panel--inline.business-attachment-panel--compact')
          const chooseAttachment = panel.getByRole('button', { name: '选择附件' })
          const assertAttachmentPlacement = async (noteLabel) => {
            await chooseAttachment.waitFor()
            await chooseAttachment.scrollIntoViewIfNeeded()
            await waitForFiniteAnimations(page)
            const placement = await modal.evaluate((node, label) => {
              const lastCheck = [...node.querySelectorAll('.erp-incoming-receipt-decision__check')].at(-1)
              const attachment = node.querySelector('.business-attachment-panel')
              const note = [...node.querySelectorAll('label')].find((field) => field.textContent.trim() === label)?.closest('.ant-form-item')
              const footer = node.querySelector('.ant-modal-footer')
              const precedes = (first, second) => Boolean(
                first && second && (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)
              )
              return {
                afterChecks: precedes(lastCheck, attachment),
                afterNote: !label || precedes(note, attachment),
                beforeFooter: precedes(attachment, footer),
              }
            }, noteLabel)
            assert.deepEqual(placement, { afterChecks: true, afterNote: true, beforeFooter: true })
            const upload = await chooseAttachment.boundingBox()
            const footer = await modal.locator('.ant-modal-footer').boundingBox()
            assert.ok(upload && footer && upload.y + upload.height <= footer.y + 1, '选择附件须在固定确认栏上方可用')
          }
          await chooseAttachment.waitFor()
          await modal.getByText('仓库实点 20 条 · 送货标示 20 条', { exact: true }).waitFor()
          await modal.getByText('3 项未检', { exact: true }).waitFor()
          const rate = modal.getByRole('combobox', { name: '估算不良比例', exact: true })
          assert.equal(await rate.count(), 0)
          await assertAttachmentPlacement()
          await screenshot('quality-incoming-01-entry.png')
          await action('其他比例').click()
          await rate.waitFor()
          await action('用 0% 确认').click()
          await zero.waitFor()

          assert.equal(await modal.getByLabel('判定备注', { exact: true }).isVisible(), true)
          await modal.getByLabel('判定备注', { exact: true }).fill('按样品确认后办理')
          await chooseAttachment.scrollIntoViewIfNeeded()
          await assertAttachmentPlacement('判定备注')
          await screenshot('quality-incoming-attachment-desktop-note.png')

          const [picker] = await Promise.all([
            page.waitForEvent('filechooser'),
            chooseAttachment.click(),
          ])
          await picker.setFiles([queuedFile('质检说明.txt'), queuedFile('误选文件.txt')])
          await panel.getByText('质检说明.txt', { exact: true }).waitFor()
          await panel.locator('.business-attachment-panel__row').filter({ hasText: '误选文件.txt' })
            .getByRole('button', { name: '移除待上传附件' }).click()
          await panel.getByText('误选文件.txt', { exact: true }).waitFor({ state: 'hidden' })
          assert.deepEqual(writes, [])
          await action('返回列表').click()
          await modal.waitFor({ state: 'hidden' })
          await open(1)
          await panel.getByText('质检说明.txt', { exact: true }).waitFor()
          assert.equal(await modal.getByLabel('判定备注', { exact: true }).inputValue(), '按样品确认后办理')

          const standardResult = choice('物料与规格 检查结果')
          await standardResult.click()
          const options = ['未检', '符合', '异常', '不适用']
          assert.deepEqual(await optionLabels(page), options)
          await screenshot('quality-incoming-02-preset-result.png')
          await page.keyboard.press('Escape')
          await action('物料与规格 全检符合').click()
          await row('物料与规格').getByLabel('检查依据', { exact: true }).fill('按确认样核对规格，实测幅宽 146–150 cm')
          await row('物料与规格').getByText('未检', { exact: true }).waitFor()
          assert.equal(await modal.getByLabel('实际情况', { exact: true }).count(), 0)
          await action('物料与规格 全检符合').click()
          await row('物料与规格').getByLabel('实际情况', { exact: true }).fill('实测幅宽 148 cm，与确认样一致')
          await action('数量核对 确认数量一致').click()
          await action('外观与包装 全检符合').click()

          await action('添加检查项').click()
          await row('新检查项').getByLabel('检查项目', { exact: true }).fill('幅宽复测')
          await row('幅宽复测').getByLabel('检查依据', { exact: true }).fill('幅宽在 146–150 cm 之间')
          await action('幅宽复测 全检符合').click()
          assert.equal(await row('幅宽复测').getByLabel('实际情况', { exact: true }).inputValue(), '')
          await zero.click()
          await modal.getByText('已检查项目需要填写要求和实际情况', { exact: true }).waitFor()
          assert.deepEqual(writes, [])
          await row('幅宽复测').getByLabel('实际情况', { exact: true }).fill('实测 149 cm')
          await choice('幅宽复测 检查结果').click()
          assert.deepEqual(await optionLabels(page), options)
          await screenshot('quality-incoming-03-added-result.png')
          await page.keyboard.press('Escape')
          await action('添加检查项').click()
          await row('新检查项').getByLabel('检查项目', { exact: true }).fill('误加检查项')
          await action('移除此检查项 误加检查项').click()
          await modal.getByText('误加检查项', { exact: true }).waitFor({ state: 'hidden' })
          assert.equal(await row('幅宽复测').getByLabel('实际情况', { exact: true }).inputValue(), '实测 149 cm')
          await panel.getByText('质检说明.txt', { exact: true }).waitFor()
          await zero.click()
          await modal.waitFor({ state: 'hidden' })
          assert.deepEqual(writes.map(({ method }) => method), ['pass_quality_inspection', 'upload_attachment'])
          assert.deepEqual(writes[1], { method: 'upload_attachment', ownerType: 'quality_inspection', ownerID: 713, name: '质检说明.txt' })
          const pass = writes[0].params
          assert.equal(pass.result, 'PASS')
          assert.equal(pass.decision_note, '按样品确认后办理')
          assert.equal(pass.defect_rate_operator, 'APPROX')
          assert.equal(pass.defect_rate_percent, '0')
          assert.equal(pass.check_items.length, 4)
          assert.equal(pass.check_items[0].observation, '实测幅宽 148 cm，与确认样一致')
          assert.match(pass.check_items[1].observation, /实点 20 条与送货标示 20 条一致/u)
          assert.equal(pass.check_items[3].observation, '实测 149 cm')
          assert.ok(pass.check_items.every((item) => !Object.hasOwn(item, 'presetIndex')))
          assert.match(pass.inspected_at, /^\d{4}-\d{2}-\d{2}$/u)

          await open(2)
          await modal.getByText('仓库实点 19 条 · 送货标示 20 条 · 少 1 条', { exact: true }).waitFor()
          assert.equal(await zero.count(), 0)
          assert.equal(await action('数量核对 确认数量一致').count(), 0)
          assert.equal(await modal.getByRole('radio', { name: '合格', exact: true }).count(), 0)
          assert.equal(await row('数量核对').getByRole('button', { name: /移除|调整项目/u }).count(), 0)
          await choice('数量核对 检查结果').click()
          const list = page.locator('.ant-select-dropdown:visible')
          for (const label of ['符合', '不适用']) {
            assert.equal(await list.locator('.ant-select-item-option-disabled').getByText(label, { exact: true }).count(), 1)
          }
          await list.getByText('异常', { exact: true }).click()
          await selectOption(page, '检查范围', '全检')
          await modal.getByLabel('实际情况', { exact: true }).fill('实点 19 条，送货标示 20 条')
          await modal.getByRole('button', { name: '定位异常判定' }).click()
          assert(await modal.getByRole('region', { name: '异常判定' }).evaluate(node => document.activeElement === node))
          await modal.getByRole('radiogroup', { name: '判定结果' }).getByText('不合格', { exact: true }).click()
          await page.setViewportSize({ width: 360, height: 844 })
          await selectOption(page, '估算不良比例', '自定义')
          const custom = modal.getByRole('spinbutton', { name: '自定义不良比例', exact: true })
          await custom.fill('37.5')
          assert.equal(await custom.inputValue(), '37.5')
          await custom.scrollIntoViewIfNeeded()
          await screenshot('quality-incoming-04-custom-narrow.png')
          await selectOption(page, '估算不良比例', '大于 50%')
          await custom.waitFor({ state: 'hidden' })
          await action('确认不合格').click()
          await modal.getByText('请填写不合格原因', { exact: true }).waitFor()
          assert.equal(writes.length, 2)
          await modal.getByLabel('不合格原因', { exact: true }).fill('确认短缺，暂不接收')
          await chooseAttachment.scrollIntoViewIfNeeded()
          await assertAttachmentPlacement('不合格原因')
          await screenshot('quality-incoming-attachment-narrow-reject.png')
          assert.equal(await modal.locator('.ant-modal-body').evaluate((node) => node.scrollWidth <= node.clientWidth + 1), true)
          await assertNoHorizontalOverflow(page, 'quality-defect-rate-decision-dark-narrow')
          await action('确认不合格').click()
          await modal.waitFor({ state: 'hidden' })
          assert.equal(writes.length, 3)
          const rejected = writes[2]
          assert.equal(rejected.method, 'reject_quality_inspection')
          assert.equal(rejected.params.id, 714)
          assert.equal(rejected.params.result, 'REJECT')
          assert.equal(rejected.params.defect_rate_operator, 'GT')
          assert.equal(rejected.params.defect_rate_percent, '50')
          assert.equal(rejected.params.check_items[1].observation, '实点 19 条，送货标示 20 条')
          const rejectedRow = page.getByRole('row').filter({ has: page.getByText('QI-STYLE-L1-2', { exact: true }) }).first()
          await rejectedRow.getByText('大于 50%', { exact: true }).waitFor()
        },
      }
    })(),
    (() => {
      let createParams = []
      let exactReceiptIDs = []
      return {
        name: 'quality-rejection-purchase-return-dark-narrow',
        path: '/erp/production/quality-inspections',
        auth: 'admin',
        themeMode: 'dark',
        viewport: { width: 390, height: 844 },
        adminProfile: {
          username: 'style-l1-quality-return',
          is_super_admin: true,
          permissions: [
            'quality.inspection.read',
            'quality.inspection.create',
            'quality.inspection.update',
            'purchase.return.read',
            'purchase.return.create',
          ],
        },
        effectiveSession: {
          ...customerRuntimeEffectiveSession,
          actions: [
            ...(customerRuntimeEffectiveSession?.actions || []),
            'quality.inspection.read',
            'quality.inspection.create',
            'quality.inspection.update',
            'purchase.return.read',
            'purchase.return.create',
          ],
        },
        beforeNavigate: async (page) => {
          createParams = []
          exactReceiptIDs = []
          page.on('request', (request) => {
            if (!request.url().includes('/rpc/purchase')) return
            try {
              const body = request.postDataJSON() || {}
              if (
                body.method === 'create_purchase_return_from_quality_inspection'
              ) {
                createParams.push(body.params || {})
              }
            } catch {
              // 非 JSON-RPC 请求不参与断言。
            }
          })

          await page.route('**/rpc/quality', async (route) => {
            const body = route.request().postDataJSON() || {}
            if (body.method !== 'list_quality_worklist') {
              await route.fallback()
              return
            }
            const inspection = {
              id: 711,
              inspection_no: 'QI-REJECT-STYLE-L1',
              purchase_receipt_id: 601,
              purchase_receipt_item_id: 602,
              inventory_lot_id: 401,
              material_id: 1,
              warehouse_id: 1,
              unit_id: 1,
              unit_name: '个',
              unit_precision: 0,
              source_type: 'PURCHASE_RECEIPT',
              source_id: 601,
              inspection_type: 'INCOMING',
              subject_type: 'MATERIAL',
              subject_id: 1,
              status: 'REJECTED',
              result: 'REJECT',
              decision_note: '色差超出允收范围，需退供应商',
              inspected_at: 1_784_000_000,
              created_at: 1_784_000_000,
              updated_at: 1_784_000_000,
            }
            const initialRejectedInspection = {
              ...inspection,
              id: 712,
              inspection_no: 'QI-INITIAL-REJECT-STYLE-L1',
              purchase_receipt_id: 603,
              purchase_receipt_item_id: 604,
              source_id: 603,
              decision_note: '首次到货检验不合格，阻止本单入库',
            }
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                jsonrpc: '2.0',
                id: body.id || 'quality-rejected-list',
                result: {
                  code: 0,
                  message: 'OK',
                  data: {
                    quality_inspections: [
                      inspection,
                      initialRejectedInspection,
                    ],
                    total: 2,
                    limit: 20,
                    offset: 0,
                  },
                },
              }),
            })
          })

          await page.route('**/rpc/purchase', async (route) => {
            const body = route.request().postDataJSON() || {}
            const { id = 'mock-id', method, params = {} } = body
            if (method === 'list_purchase_receipts') {
              await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  id,
                  result: {
                    code: 0,
                    message: 'OK',
                    data: {
                      purchase_receipts: [],
                      total: 0,
                      limit: Number(params.limit || 50),
                      offset: Number(params.offset || 0),
                    },
                  },
                }),
              })
              return
            }
            if (method === 'get_purchase_receipt') {
              const receiptID = Number(params.id || 0)
              exactReceiptIDs.push(receiptID)
              const isPosted = receiptID === 601
              await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  id,
                  result: {
                    code: 0,
                    message: 'OK',
                    data: {
                      purchase_receipt: {
                        id: receiptID,
                        receipt_no: isPosted
                          ? 'PR-STYLE-L1'
                          : 'PR-DRAFT-STYLE-L1',
                        supplier_name: '样式供应商',
                        status: isPosted ? 'POSTED' : 'DRAFT',
                        items: [
                          {
                            id: isPosted ? 602 : 604,
                            posted: isPosted,
                            material_id: 1,
                            warehouse_id: 1,
                            lot_id: 401,
                            unit_id: 1,
                          },
                        ],
                      },
                    },
                  },
                }),
              })
              return
            }
            if (
              method === 'list_purchase_returns' &&
              Number(params.quality_inspection_id || 0) === 711
            ) {
              await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  id,
                  result: {
                    code: 0,
                    message: 'OK',
                    data: {
                      purchase_returns: [],
                      total: 0,
                      limit: Number(params.limit || 20),
                      offset: Number(params.offset || 0),
                    },
                  },
                }),
              })
              return
            }
            if (method !== 'create_purchase_return_from_quality_inspection') {
              await route.fallback()
              return
            }
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                jsonrpc: '2.0',
                id,
                result: {
                  code: 0,
                  message: 'OK',
                  data: {
                    purchase_return: {
                      id: 912,
                      return_no: params.return_no,
                      purchase_receipt_id: 601,
                      quality_inspection_id: 711,
                      supplier_name: '样式供应商',
                      return_reason: params.reason,
                      status: 'DRAFT',
                      returned_at: 1_784_000_000,
                      note: params.note || '',
                    },
                  },
                },
              }),
            })
          })
        },
        verify: async (page) => {
          await expectHeading(page, '质量检验')
          await selectRow(page, 'QI-REJECT-STYLE-L1')
          const returnButton = await findSelectionActionButton(
            page,
            '不合格处置'
          )
          try {
            await page.waitForFunction(() => {
              const button = document.querySelector(
                'button[data-business-action-key="quality-disposition"]'
              )
              return button instanceof HTMLButtonElement && !button.disabled
            })
          } catch (cause) {
            const state = await page
              .locator('[data-business-action-key="quality-disposition"]')
              .evaluateAll((buttons) =>
                buttons.map((button) => ({
                  disabled: button.disabled,
                  text: button.textContent,
                  reason: button.parentElement?.getAttribute('aria-label'),
                }))
              )
            throw new Error(
              `质检处置未就绪: ${JSON.stringify({ state, exactReceiptIDs })}`,
              { cause }
            )
          }
          assert(
            exactReceiptIDs.includes(601),
            '已入库来源不在首批列表时应按 ID 精确读取'
          )
          assert.equal(await returnButton.isEnabled(), true)
          await returnButton.click()

          const modal = page
            .locator('.ant-modal:visible')
            .filter({ hasText: '退供应商' })
            .last()
          await modal.waitFor({ state: 'visible', timeout: 10_000 })
          const modalText = String((await modal.innerText()) || '').replace(
            /\s+/gu,
            ' '
          )
          for (const expected of [
            'QI-REJECT-STYLE-L1',
            'PR-STYLE-L1',
            '样式供应商',
            '样式材料',
            '样式仓库',
            'INV-LOT-001',
            '本次退货数量',
            '退货原因',
          ]) {
            assert(
              modalText.includes(expected),
              `不合格退供应商弹窗缺少 ${expected}: ${modalText}`
            )
          }
          for (const technicalCopy of [
            'quality_inspection_id',
            'purchase_receipt_id',
            'material_id',
            'warehouse_id',
            'lot_id',
            'idempotency_key',
          ]) {
            assert.equal(
              (await modal.getByText(technicalCopy, { exact: true }).count()) >
                0,
              false,
              `不合格退供应商弹窗不应显示技术字段 ${technicalCopy}`
            )
          }
          await page.waitForTimeout(700)
          const quantityInput = modal.getByLabel('本次退货数量')
          const reasonInput = modal.getByLabel('退货原因')
          const noteInput = modal.getByLabel('备注')
          await quantityInput.fill('2')
          await reasonInput.fill('色差不合格，退回供应商')
          await noteInput.fill('请采购跟进退货交接')
          assert.equal(await quantityInput.inputValue(), '2')
          assert.equal(await reasonInput.inputValue(), '色差不合格，退回供应商')
          assert.equal(await noteInput.inputValue(), '请采购跟进退货交接')
          await modal.screenshot({
            path: path.resolve(
              outputDir,
              'quality-rejection-purchase-return-modal-dark-narrow.png'
            ),
          })
          await modal.getByRole('button', { name: '生成退货草稿' }).click()
          await page.waitForTimeout(400)
          const postSubmitText = String(
            (await page.locator('body').innerText()) || ''
          ).replace(/\s+/gu, ' ')
          assert.equal(
            createParams.length,
            1,
            `提交后未按预期调用采购退货来源命令: ${JSON.stringify({
              createParams,
              postSubmitText: postSubmitText.slice(0, 2500),
            })}`
          )
          assert(
            postSubmitText.includes('采购退货草稿已生成'),
            `采购退货来源命令已调用但页面未进入成功态: ${JSON.stringify({
              createParams,
              postSubmitText: postSubmitText.slice(0, 3000),
            })}`
          )
          await expectText(page, '采购退货草稿已生成')
          await page
            .getByText('采购退货草稿已生成，请到采购退货记录核对并确认', {
              exact: true,
            })
            .waitFor({ state: 'hidden', timeout: 10_000 })

          const params = createParams[0]
          const allowedKeys = new Set([
            'customer_key',
            'return_no',
            'quality_inspection_id',
            'quantity',
            'returned_at',
            'reason',
            'note',
            'idempotency_key',
          ])
          assert(
            Object.keys(params).every((key) => allowedKeys.has(key)),
            `采购退货请求包含服务端派生字段: ${JSON.stringify(params)}`
          )
          assert.equal(params.customer_key, 'yoyoosun')
          assert.equal(params.quality_inspection_id, 711)
          assert.equal(params.quantity, '2')
          assert.equal(params.reason, '色差不合格，退回供应商')
          assert.equal(typeof params.idempotency_key, 'string')
          for (const derivedField of [
            'purchase_receipt_id',
            'purchase_receipt_item_id',
            'supplier_id',
            'material_id',
            'warehouse_id',
            'unit_id',
            'lot_id',
          ]) {
            assert.equal(derivedField in params, false)
          }
          const postSubmitMoreButtons = page.getByRole('button', {
            name: /更多操作/u,
          })
          let postSubmitMore = null
          for (
            let index = 0;
            index < (await postSubmitMoreButtons.count());
            index += 1
          ) {
            const candidate = postSubmitMoreButtons.nth(index)
            if (await candidate.isVisible()) postSubmitMore = candidate
          }
          assert(postSubmitMore, '退货生成后应仍可查看其他选中行操作')
          await postSubmitMore.click()
          const postSubmitActionMenu = page.locator(
            '.erp-business-selection-action-menu:visible'
          )
          await postSubmitActionMenu.waitFor({
            state: 'visible',
            timeout: 10_000,
          })
          const completedDispositionAction = postSubmitActionMenu.locator('[data-business-action-key="quality-disposition"]')
          await completedDispositionAction.and(postSubmitActionMenu.locator('button:disabled')).waitFor({ timeout: 10_000 })
          assert.match(
            await completedDispositionAction.locator('..').getAttribute('aria-label'),
            /处置已完成/u,
            '退货生成后在原位解释无法重复处置的原因'
          )
          await postSubmitMore.click()
          await selectRow(page, 'QI-INITIAL-REJECT-STYLE-L1')
          const initialRejectDispositionButton =
            await findSelectionActionButton(page, '不合格处置')
          await page.waitForFunction(() => {
            const button = document.querySelector(
              'button[data-business-action-key="quality-disposition"]'
            )
            return button instanceof HTMLButtonElement && !button.disabled
          })
          assert(
            exactReceiptIDs.includes(603),
            '首次 IQC 来源不在首批列表时也应按 ID 精确读取'
          )
          assert.equal(
            await initialRejectDispositionButton.isEnabled(),
            true,
            '首次来料不合格应通过统一入口办理来源行处置'
          )
          await initialRejectDispositionButton.click()
          const initialRejectModal = page
            .locator('.ant-modal:visible')
            .filter({ hasText: '首次来料不合格退厂处置' })
            .last()
          await initialRejectModal.waitFor({
            state: 'visible',
            timeout: 10_000,
          })
          await expectText(
            initialRejectModal,
            '采购按不合格来源行登记退厂或补换方案。补换由仓库实点到货后确认，再交品质人员重新检验；部分处置不会取消整张收货。'
          )
          await initialRejectModal.screenshot({
            path: path.resolve(
              outputDir,
              'quality-initial-iqc-disposition-modal-dark-narrow.png'
            ),
          })
          await initialRejectModal.locator('button.ant-modal-close').click()
          await initialRejectModal.waitFor({
            state: 'hidden',
            timeout: 10_000,
          })
          await assertNoHorizontalOverflow(
            page,
            'quality-rejection-purchase-return-dark-narrow'
          )
        },
      }
    })(),
    (() => {
      let createParams = []
      let createdInspection = null
      return {
        name: 'outsourcing-return-quality-create-desktop',
        path: '/erp/purchase/processing-contracts',
        auth: 'admin',
        viewport: { width: 1440, height: 900 },
        adminProfile: {
          username: 'style-l1-outsourcing-return-quality',
          is_super_admin: true,
          permissions: [
            'outsourcing.order.read',
            'outsourcing.fact.read',
            'quality.inspection.read',
            'quality.inspection.create',
            'finance.payable.confirm',
          ],
        },
        effectiveSession: {
          ...customerRuntimeEffectiveSession,
          actions: [
            ...(customerRuntimeEffectiveSession?.actions || []),
            'outsourcing.order.read',
            'outsourcing.fact.read',
            'quality.inspection.read',
            'quality.inspection.create',
            'finance.payable.confirm',
          ],
        },
        beforeNavigate: async (page) => {
          createParams = []
          createdInspection = null
          page.on('request', (request) => {
            if (!request.url().includes('/rpc/quality')) return
            try {
              const body = request.postDataJSON() || {}
              if (
                body.method ===
                'create_quality_inspection_from_outsourcing_return'
              ) {
                createParams.push(body.params || {})
              }
            } catch {
              // 非 JSON-RPC 请求不参与断言。
            }
          })

          await page.route('**/rpc/quality', async (route) => {
            const body = route.request().postDataJSON() || {}
            const { id = 'mock-id', method, params = {} } = body
            if (method === 'list_quality_inspections' && createdInspection) {
              await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  id,
                  result: {
                    code: 0,
                    message: 'OK',
                    data: {
                      quality_inspections: [createdInspection],
                      total: 1,
                      limit: Number(params.limit || 20),
                      offset: Number(params.offset || 0),
                    },
                  },
                }),
              })
              return
            }
            if (method === 'list_outsourcing_return_quality_inspections') {
              const inspections = createdInspection
                ? [createdInspection].filter(
                    (inspection) =>
                      !params.fact_id ||
                      Number(inspection.source_id) === Number(params.fact_id)
                  )
                : []
              await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  id,
                  result: {
                    code: 0,
                    message: 'OK',
                    data: {
                      quality_inspections: inspections,
                      total: inspections.length,
                      limit: Number(params.limit || 50),
                      offset: Number(params.offset || 0),
                    },
                  },
                }),
              })
              return
            }
            if (
              method !== 'create_quality_inspection_from_outsourcing_return'
            ) {
              await route.fallback()
              return
            }
            createdInspection = {
              id: 712,
              inspection_no: params.inspection_no,
              inventory_lot_id: 402,
              warehouse_id: 1,
              source_type: 'OUTSOURCING_FACT',
              source_id: 3,
              inspection_type: 'OUTSOURCING_RETURN',
              subject_type: 'PRODUCT',
              subject_id: 1,
              status: 'DRAFT',
              result: null,
              decision_note: params.note || null,
              created_at: 1_784_000_000,
              updated_at: 1_784_000_000,
            }
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                jsonrpc: '2.0',
                id,
                result: {
                  code: 0,
                  message: 'OK',
                  data: { quality_inspection: createdInspection },
                },
              }),
            })
          })
        },
        verify: async (page) => {
          await expectHeading(page, '委外管理')
          await selectRow(page, 'SIM-OUTSOURCE-CONTRACT-L1')
          await clickSelectionAction(page, getBusinessDocumentTitle('outsourcing_fact'))

          const recordsModal = page
            .getByRole('dialog', { name: /委外记录/u })
            .last()
          await recordsModal.waitFor({ state: 'visible', timeout: 10_000 })
          const postedRow = recordsModal
            .getByRole('row')
            .filter({ hasText: 'OUT-RR-POSTED-L1' })
            .first()
          await postedRow.waitFor({ state: 'visible', timeout: 10_000 })
          assert(
            String((await postedRow.innerText()) || '').includes(
              'SKU-OUTSOURCE-SNAPSHOT-L1'
            ),
            '委外回货记录必须显示来源行冻结的产品规格'
          )
          assert(
            String((await postedRow.innerText()) || '').includes('待发起质检'),
            '未发起质检的委外回货必须显示待质检状态'
          )
          await postedRow.click()
          assert.equal(
            await recordsModal
              .getByRole('button', { name: '生成应付', exact: true })
              .isDisabled(),
            true
          )
          const createButton = recordsModal.getByRole('button', {
            name: '发起质检',
            exact: true,
          })
          assert.equal(await createButton.isEnabled(), true)
          await createButton.click()

          const qualityModal = page
            .locator('.ant-modal:visible')
            .filter({ hasText: '发起委外回货质检' })
            .last()
          await qualityModal.waitFor({ state: 'visible', timeout: 10_000 })
          await assertCompactSettingsModal(page, qualityModal, assert, { label: 'outsourcing-return-quality', maxWidth: 480 })
          const modalText = String((await qualityModal.innerText()) || '')
            .replace(/\s+/gu, ' ')
            .trim()
          for (const expected of [
            'SIM-OUTSOURCE-CONTRACT-L1',
            'OUT-RR-POSTED-L1',
            '已过账',
            '回货数量',
            'SKU-OUTSOURCE-SNAPSHOT-L1',
            '质检单号（自动）',
            '送检备注',
          ]) {
            assert(
              modalText.includes(expected),
              `委外回货质检弹窗缺少 ${expected}: ${modalText}`
            )
          }
          const formLabels = await qualityModal
            .locator('.ant-form-item-label label')
            .allTextContents()
          assert.deepEqual(
            formLabels.map((label) => label.trim()),
            ['质检单号（自动）', '送检备注']
          )
          for (const technicalCopy of [
            'fact_id',
            'source_type',
            'source_id',
            'inventory_lot_id',
            'warehouse_id',
            'subject_id',
            'idempotency_key',
          ]) {
            assert.equal(
              modalText.includes(technicalCopy),
              false,
              `委外回货质检弹窗不应显示技术字段 ${technicalCopy}`
            )
          }
          await qualityModal
            .locator('.ant-form-item')
            .filter({ hasText: /^送检备注/ })
            .locator('textarea')
            .fill('委外回货抽检')
          await page.waitForTimeout(700)
          await qualityModal.screenshot({
            path: path.resolve(
              outputDir,
              'outsourcing-return-quality-create-modal-desktop.png'
            ),
          })
          await qualityModal
            .getByRole('button', { name: '生成质检草稿' })
            .click()
          await expectText(page, '质检草稿已生成，请在委外记录中继续办理')

          assert.equal(createParams.length, 1)
          const params = createParams[0]
          assert.deepEqual(Object.keys(params).sort(), [
            'customer_key',
            'fact_id',
            'inspection_no',
            'note',
          ])
          assert.equal(params.customer_key, 'yoyoosun')
          assert.equal(params.fact_id, 3)
          assert.equal(params.note, '委外回货抽检')

          await recordsModal.waitFor({ state: 'visible', timeout: 10_000 })
          await recordsModal
            .getByRole('row')
            .filter({ hasText: 'OUT-RR-POSTED-L1' })
            .first()
            .click()
          const refreshedPostedRow = recordsModal
            .getByRole('row')
            .filter({ hasText: 'OUT-RR-POSTED-L1' })
            .first()
          assert(
            String((await refreshedPostedRow.innerText()) || '').includes(
              '质检草稿'
            ),
            '质检草稿必须保持委外回货应付入口不可用'
          )
          assert.equal(
            await recordsModal
              .getByRole('button', { name: '生成应付', exact: true })
              .isDisabled(),
            true
          )
          const completedButton = recordsModal.getByRole('button', {
            name: '已发起质检',
            exact: true,
          })
          await completedButton.waitFor({ state: 'visible', timeout: 10_000 })
          assert.equal(await completedButton.isDisabled(), true)

          await page.keyboard.press('Escape')
          await recordsModal.waitFor({ state: 'hidden', timeout: 10_000 })
          await page.goto(
            new URL(
              '/erp/production/quality-inspections',
              page.url()
            ).toString(),
            { waitUntil: 'domcontentloaded' }
          )
          await expectHeading(page, '质量检验')
          const qualityRow = page
            .getByRole('row')
            .filter({ hasText: params.inspection_no })
            .first()
          await qualityRow.waitFor({ state: 'visible', timeout: 10_000 })
          await qualityRow.getByText(/PROD-STYLE-L1/u).first().waitFor({ state: 'visible', timeout: 10_000 })
          await qualityRow.getByText(/SKU-LOT-STYLE-L1/u).first().waitFor({ state: 'visible', timeout: 10_000 })
          const qualityRowText = String((await qualityRow.innerText()) || '')
            .replace(/\s+/gu, ' ')
            .trim()
          for (const expected of [
            '委外回货',
            '委外回货记录已关联',
            'PROD-STYLE-L1',
            'SKU-LOT-STYLE-L1',
          ]) {
            assert(
              qualityRowText.includes(expected),
              `委外回货质检读模型缺少 ${expected}: ${qualityRowText}`
            )
          }
          assert.equal(qualityRowText.includes('采购入库已关联'), false)
          assert.equal(qualityRowText.includes('材料已关联'), false)
          await assertNoHorizontalOverflow(
            page,
            'outsourcing-return-quality-create-desktop'
          )
        },
      }
    })(),
    (() => {
      let createParams = []
      let createdInspection = null
      const shipment = {
        id: 44,
        shipment_no: 'SHIP-FG-QI-STYLE-L1',
        status: 'DRAFT',
        sales_order_id: 1,
        customer_id: 1,
        customer_snapshot: '客户出货验货客户',
        planned_ship_at: 1_784_172_800,
        shipped_at: null,
        total_net_weight_g: null,
        note: '等待客户出货验货',
        items: [
          {
            id: 441,
            shipment_id: 44,
            sales_order_item_id: 1,
            product_id: 1,
            product_sku_id: 1,
            warehouse_id: 1,
            unit_id: 1,
            lot_id: 402,
            quantity: '8',
            note: '同批次第一行',
          },
          {
            id: 442,
            shipment_id: 44,
            sales_order_item_id: 1,
            product_id: 1,
            product_sku_id: 1,
            warehouse_id: 1,
            unit_id: 1,
            lot_id: 402,
            quantity: '4.5',
            note: '同批次第二行',
          },
        ],
        created_at: 1_784_086_400,
        updated_at: 1_784_086_400,
      }

      return {
        name: 'shipment-finished-goods-quality-create-desktop',
        path: '/erp/warehouse/shipments',
        auth: 'admin',
        viewport: { width: 1440, height: 900 },
        adminProfile: {
          username: 'style-l1-shipment-quality',
          is_super_admin: true,
          permissions: [
            'shipment.read',
            'quality.inspection.read',
            'quality.inspection.create',
            'warehouse.inventory.read',
          ],
        },
        effectiveSession: {
          ...customerRuntimeEffectiveSession,
          actions: [
            ...(customerRuntimeEffectiveSession?.actions || []),
            'shipment.read',
            'quality.inspection.read',
            'quality.inspection.create',
            'warehouse.inventory.read',
          ],
        },
        beforeNavigate: async (page) => {
          createParams = []
          createdInspection = null
          await page.route('**/rpc/operational_fact', async (route) => {
            const body = route.request().postDataJSON() || {}
            if (body.method !== 'list_shipments') {
              await route.fallback()
              return
            }
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                jsonrpc: '2.0',
                id: body.id || 'shipment-quality-list',
                result: {
                  code: 0,
                  message: 'OK',
                  data: stylePaginatedRpcData(
                    [shipment],
                    'shipments',
                    body.params || {},
                    20
                  ),
                },
              }),
            })
          })
          await page.route('**/rpc/quality', async (route) => {
            const body = route.request().postDataJSON() || {}
            const { id = 'shipment-quality', method, params = {} } = body
            if (method === 'list_finished_goods_quality_inspections') {
              const inspections = createdInspection ? [createdInspection] : []
              await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  id,
                  result: {
                    code: 0,
                    message: 'OK',
                    data: stylePaginatedRpcData(
                      inspections,
                      'quality_inspections',
                      params
                    ),
                  },
                }),
              })
              return
            }
            if (method === 'create_finished_goods_quality_inspection_draft') {
              createParams.push(params)
              createdInspection = {
                id: 944,
                inspection_no: params.inspection_no,
                purchase_receipt_id: null,
                purchase_receipt_item_id: null,
                inventory_lot_id: 402,
                material_id: null,
                warehouse_id: 1,
                source_type: 'SHIPMENT',
                source_id: shipment.id,
                source_no: shipment.shipment_no,
                inspection_type: 'FINISHED_GOODS',
                subject_type: 'PRODUCT',
                subject_id: 1,
                status: 'DRAFT',
                result: null,
                decision_note: params.decision_note || null,
                created_at: 1_784_172_800,
                updated_at: 1_784_172_800,
              }
              await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  id,
                  result: {
                    code: 0,
                    message: 'OK',
                    data: { quality_inspection: createdInspection },
                  },
                }),
              })
              return
            }
            if (
              method === 'get_quality_inspection' &&
              createdInspection &&
              Number(params.id) === createdInspection.id
            ) {
              await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  id,
                  result: {
                    code: 0,
                    message: 'OK',
                    data: { quality_inspection: createdInspection },
                  },
                }),
              })
              return
            }
            if (method === 'list_quality_inspections' && createdInspection) {
              await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  id,
                  result: {
                    code: 0,
                    message: 'OK',
                    data: stylePaginatedRpcData(
                      [createdInspection],
                      'quality_inspections',
                      params,
                      20
                    ),
                  },
                }),
              })
              return
            }
            await route.fallback()
          })
        },
        verify: async (page) => {
          await expectHeading(page, '成品出货')
          await selectRow(page, shipment.shipment_no)
          await clickSelectionAction(page, '发起客户出货验货')

          const modal = page
            .locator('.ant-modal:visible')
            .filter({ hasText: '发起客户出货验货' })
            .last()
          await modal.waitFor({ state: 'visible', timeout: 10_000 })
          const modalText = String((await modal.innerText()) || '').replace(
            /\s+/gu,
            ' '
          )
          for (const expected of [
            shipment.shipment_no,
            '不启动任务流程',
            '不代表已经出货',
            'SKU-STYLE-L1',
            'SKU-LOT-STYLE-L1',
            '12.5（合并 2 条相同批次明细）',
          ]) {
            assert(
              modalText.includes(expected),
              `客户出货验货弹窗缺少 ${expected}: ${modalText}`
            )
          }
          const formLabels = await modal
            .locator('.ant-form-item-label label')
            .allTextContents()
          assert.deepEqual(
            formLabels.map((label) => label.trim()),
            ['送检批次', '检验单号（自动）', '送检备注']
          )
          assert.equal(
            await modal.getByLabel('检验单号（自动）').isEditable(),
            false,
            '自动检验单号必须保持只读，作为未知结果重试锚点'
          )
          for (const technicalCopy of [
            'source_id',
            'subject_id',
            'warehouse_id',
            'inventory_lot_id',
            'idempotency_key',
          ]) {
            assert.equal(
              modalText.includes(technicalCopy),
              false,
              `客户出货验货弹窗不应显示技术字段 ${technicalCopy}`
            )
          }
          await modal.getByLabel('送检备注').fill('出货前批次抽检')
          await modal.screenshot({
            path: path.resolve(
              outputDir,
              'shipment-finished-goods-quality-create-modal-desktop.png'
            ),
          })
          const sourceURL = page.url()
          await modal.getByRole('button', { name: '生成检验草稿' }).click()
          const notice = page.getByRole('status').filter({ hasText: '已生成客户出货验货草稿' })
          await notice.waitFor()
          assert.equal(page.url(), sourceURL)
          assert.ok((await notice.innerText()).includes(createParams[0].inspection_no))
          await page.getByRole('button', { name: '打开检验草稿', exact: true }).click()
          await page.waitForURL(
            /quality-inspections\?quality_inspection_id=944/u
          )
          await expectHeading(page, '质量检验')

          assert.equal(createParams.length, 1)
          assert.deepEqual(Object.keys(createParams[0]).sort(), [
            'customer_key',
            'decision_note',
            'finished_goods_lot_id',
            'inspection_no',
            'product_id',
            'shipment_id',
            'warehouse_id',
          ])
          assert.equal(createParams[0].shipment_id, shipment.id)
          assert.equal(createParams[0].finished_goods_lot_id, 402)
          assert.equal(createParams[0].product_id, 1)
          assert.equal(createParams[0].warehouse_id, 1)
          assert.equal(createParams[0].decision_note, '出货前批次抽检')
          await page
            .getByRole('row')
            .filter({ hasText: createdInspection.inspection_no })
            .first()
            .waitFor({ state: 'visible', timeout: 10_000 })
          await assertNoHorizontalOverflow(
            page,
            'shipment-finished-goods-quality-create-desktop'
          )
        },
      }
    })(),
  ]
}
