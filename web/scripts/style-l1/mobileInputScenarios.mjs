import assert from 'node:assert/strict'
import { assertMobileEditableInputSize } from './inputControlAssertions.mjs'
import { getContrastRatio, parseRgb } from './colorAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

const fixturePath = '/__mobile-input-fixture'
const fixtureHTML = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script type="module">
import RefreshRuntime from '/@react-refresh';
RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$ = () => {};
window.$RefreshSig$ = () => (type) => type;
window.__vite_plugin_react_preamble_installed__ = true;
</script></head><body><div id="root"></div>
<script type="module" src="/scripts/test/MobileInputFixture.jsx"></script></body></html>`

const node = {
  id: 98003,
  process_instance_id: 98002,
  node_key: 'approve_production_exception',
  node_type: 'approval',
  form_profile_key: 'production_exception_approval',
  attempt: 1,
  version: 1,
  status: 'active',
  outcome: '',
}

export function createMobileInputScenarios({ outputDir }) {
  return ['light', 'dark'].map((themeMode) => ({
    name: `mobile-input-controls-${themeMode}`,
    path: `${fixturePath}?theme=${themeMode}`,
    auth: 'admin',
    viewport: { width: 390, height: 844 },
    beforeNavigate: async (page) => {
      await page.route(`**${fixturePath}?*`, (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: fixtureHTML,
        })
      )
      let contextReads = 0
      await page.route('**/rpc/workflow', (route) => {
        const body = route.request().postDataJSON()
        if (body.method === 'list_task_events') {
          return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { code: 0, data: { items: [], truncated: false } } } })
        }
        assert.equal(body.method, 'get_task_process_context')
        assert.equal(body.params.task_id, 98001)
        contextReads += 1
        // 概况与审批输入分别核对流程，首次读取均失败，手动重读才恢复。
        if (contextReads <= 2) {
          return route.fulfill({
            json: { jsonrpc: '2.0', id: body.id, result: { code: 1, message: '读取失败' } },
          })
        }
        return route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              code: 0,
              data: {
                process_context: {
                  source: {
                    type: 'production_report',
                    id: 98004,
                    no: 'STYLE-L1-INPUT',
                  },
                  process_instance: {
                    id: 98002,
                    process_key: 'production_exception_approval',
                    process_version: 'v1',
                    status: 'active',
                    started_at: 1900000000,
                  },
                  nodes: [node],
                  current_nodes: [node],
                  completed_nodes: [],
                  linked_node: node,
                  current_responsibilities: [
                    { node_instance_id: node.id, owner_role_key: 'boss' },
                  ],
                  approval_form: {
                    profile_key: 'production_exception_approval',
                    reason_required: true,
                    approved_quantity: {
                      required: false,
                      precision: 20,
                      scale: 6,
                    },
                  },
                },
              },
            },
          }),
        })
      })
    },
    verify: async (page) => {
      const reason = page.getByRole('textbox', { name: '审批意见' })
      const quantity = page.getByRole('textbox', {
        name: '批准数量',
        exact: true,
      })
      const submit = page.getByRole('button', {
        name: '确认审批通过',
        exact: true,
      })
      const checkPrimary = async (button, state) => {
        await page.mouse.move(1, 1)
        await waitForFiniteAnimations(page)
        assert(await button.isEnabled(), `可提交的审批操作不可用 ${themeMode}/${state}`)
        const paint = await button.evaluate((element) => ({
          foreground: getComputedStyle(element).color,
          background: getComputedStyle(element).backgroundColor,
        }))
        const contrast = getContrastRatio(parseRgb(paint.foreground), parseRgb(paint.background))
        assert(contrast >= 4.5, `审批按钮文字难辨 ${themeMode}/${state} ${JSON.stringify(paint)}`)
        console.log('[mobile-approval-contrast]', themeMode, state, JSON.stringify({ ...paint, contrast }))
        await page.screenshot({ path: `${outputDir}/mobile-approval-${themeMode}-${state}.png` })
      }
      const output = page.getByTestId('input-submission')
      const blocked = page.getByTestId('mobile-task-action-screen').getByRole('alert').filter({ hasText: '审批表单读取或核对失败' })
      await blocked.waitFor()
      assert.equal(await submit.isEnabled(), false)
      const draft = '等待审批表单时填写的意见'
      await reason.fill(draft)
      await blocked.getByRole('button', { name: '重新读取流程表单', exact: true }).click()
      await blocked.waitFor({ state: 'hidden' })
      await quantity.waitFor()
      assert.equal(await reason.inputValue(), draft)
      await reason.fill('')
      const quantityHint = page.getByText('留空时按申请数量批准。', { exact: true })
      await quantityHint.waitFor({ state: 'visible' })
      assert.equal(await quantity.getAttribute('placeholder'), '选填')
      const titlePaint = await page
        .locator('[data-testid="mobile-task-detail-screen"] .workflow-task-info-card__title')
        .first()
        .evaluate((title) => ({
          color: getComputedStyle(title).color,
          background: getComputedStyle(title.closest('section'))
            .backgroundColor,
        }))
      assert(
        getContrastRatio(
          parseRgb(titlePaint.color),
          parseRgb(titlePaint.background)
        ) >= 4.5,
        JSON.stringify(titlePaint)
      )
      const controls = page.locator('.mobile-task-action-input, .mobile-task-action-choice__radio:not(:checked)')
      await waitForFiniteAnimations(page)
      const borders = await controls.evaluateAll((fields) => fields.map((field) => {
        const style = getComputedStyle(field)
        return { tag: field.tagName, border: style.borderColor, width: style.borderWidth, background: style.backgroundColor }
      }))
      assert(borders.length >= 3, '审批意见、数量、未选中的审批选项均应可见')
      for (const item of borders) {
        assert(Number.parseFloat(item.width) >= 1 && getContrastRatio(parseRgb(item.border), parseRgb(item.background)) >= 3,
          `手机审批控件边框过浅 ${themeMode} ${JSON.stringify(item)}`)
      }
      await assertMobileEditableInputSize(page, `审批输入 ${themeMode}`)
      assert.equal(await quantity.getAttribute('inputmode'), 'decimal')

      await submit.click()
      await page
        .getByRole('alert')
        .filter({ hasText: '审批意见为必填项' })
        .waitFor()
      assert(
        await reason.evaluate((element) => element === document.activeElement)
      )
      assert.equal(await output.textContent(), 'null')
      const feedback = '已核对申请数量与处理依据。\n下一岗位按批准数量办理。'
      await reason.fill(feedback)
      await reason.focus()
      await assertMobileEditableInputSize(page, `审批输入聚焦 ${themeMode}`)
      assert.equal(await reason.getAttribute('aria-invalid'), 'false')
      for (const invalid of ['0', '-1', '1.1234567']) {
        await quantity.fill(invalid)
        await submit.click()
        await page
          .getByRole('alert')
          .filter({ hasText: '批准数量必须大于 0' })
          .waitFor()
        assert.equal(await quantity.getAttribute('aria-invalid'), 'true')
        assert(
          await quantity.evaluate(
            (element) => element === document.activeElement
          )
        )
        assert.match(
          await quantity.getAttribute('aria-describedby'),
          /approved-quantity-error$/u
        )
        assert.equal(await output.textContent(), 'null')
      }
      await quantity.fill('12.345678')
      await checkPrimary(submit, 'approve')
      assert.equal(await quantityHint.isVisible(), true, '填写数量后仍可查看留空规则')
      assert.equal(await quantity.getAttribute('aria-invalid'), 'false')
      await submit.click()
      assert.deepEqual(JSON.parse(await output.textContent()), {
        action: 'done',
        approvedQuantity: '12.345678',
        reason: feedback,
      })
      await quantity.fill('')
      await submit.click()
      assert.equal(JSON.parse(await output.textContent()).approvedQuantity, '')

      assert.deepEqual(
        await page.getByRole('radio').evaluateAll((radios) => radios.map((radio) => radio.value)),
        ['done', 'rejected'],
        '审批表单只提供业务决定，阻塞与催办属于独立协作入口'
      )
      const reject = page.getByRole('radio', { name: '审批退回', exact: true })
      await reject.check()
      assert(await reject.isChecked())
      assert.equal(
        await page.getByRole('radio').evaluateAll((radios) => radios.filter((radio) => radio.checked).length),
        1
      )
      await quantity.waitFor({ state: 'detached' })
      assert.equal(await quantity.count(), 0, '离开审批通过后不残留批准数量输入')
      const rejectSubmit = page.getByRole('button', { name: '确认审批退回', exact: true })
      await checkPrimary(rejectSubmit, 'reject')
      await rejectSubmit.click()
      assert.equal(JSON.parse(await output.textContent()).action, 'rejected')
      await page.getByRole('radio', { name: '审批通过', exact: true }).check()
      await quantity.waitFor()
      assert.equal(await quantity.inputValue(), '')
      await page.setViewportSize({ width: 320, height: 360 })
      await reason.focus()
      await assertMobileEditableInputSize(page, `短屏输入 ${themeMode}`)
      await submit.scrollIntoViewIfNeeded()
      await submit.click({ trial: true })
      const geometry = await submit.evaluate((element) => {
        if (!element.closest('[data-testid="workflow-task-processing-section"]')) throw new Error('审批按钮不在任务处理区')
        const rect = element.getBoundingClientRect()
        return { top: rect.top, bottom: rect.bottom, height: rect.height, viewport: innerHeight }
      })
      assert(
        geometry.height >= 44 &&
          geometry.top >= 0 &&
          geometry.bottom <= geometry.viewport + 1,
        JSON.stringify(geometry)
      )
      await page.setViewportSize({ width: 390, height: 844 })
      await waitForFiniteAnimations(page)
    },
  }))
}
