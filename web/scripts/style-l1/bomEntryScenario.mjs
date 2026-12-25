import { expect } from 'playwright/test'
import { stylePaginatedRpcData, styleRpcResult } from './rpcMockResult.mjs'

export function createBOMEntryScenario(deps, base) {
  return {
    ...base,
    name: 'bom-entry-sheet',
    viewport: { width: 1520, height: 818 },
    deviceScaleFactor: 2,
    adminProfile: { erp_preferences: { appearance: { formDisplay: 'section', accent: 'pink', density: 'compact' } } },
    beforeNavigate: async (page) => {
      const materials = Array.from({ length: 24 }, (_, i) => ({
        id: i + 1,
        name: ['蓝色短毛绒', '蓝色长毛绒', '填充棉', '黑色绣花线', '安全眼'][i] || `示例物料 ${i + 1}`,
        code: `M-${1001 + i}`,
        supplier_item_no: `CL-${1001 + i}`,
        spec: '58 英寸',
        default_unit_id: 1,
        is_active: true,
      }))
      const items = Array.from({ length: 51 }, (_, i) => ({
        id: i + 1,
        material_id: i === 50 ? undefined : i === 0 ? 1 : i <= 4 ? 2 : i <= 9 ? 3 : Math.min(i - 6, 24),
        unit_id: 1,
        position: ['身体前片', '耳外片', '尾巴', '手掌', '耳内片'][i] || `裁片 ${i + 1}`,
        piece_count: '1',
        quantity: i === 0 ? '0.2' : '0.042',
        loss_rate: i ? '0.05' : '0',
        process_base: '顺毛',
        process_method: '热裁',
        note: i ? '毛向朝外' : '颜色按样板',
      }))
      await page.route('**/rpc/masterdata', async (route) => {
        const { id, method, params } = route.request().postDataJSON()
        if (method !== 'list_materials') return route.fallback()
        return route.fulfill({
          json: { jsonrpc: '2.0', id, result: styleRpcResult(stylePaginatedRpcData(materials, 'materials', params)) },
        })
      })
      await page.route('**/rpc/bom', async (route) => {
        const { id, method, params } = route.request().postDataJSON()
        if (method !== 'get_bom_version') return route.fallback()
        const bom = {
          id: params.id,
          product_id: 1,
          version: 'V3',
          status: 'DRAFT',
          edit_version: 1,
          source_order_no: 'SO-DEMO-1201',
          quantity_text: '7900',
          items,
        }
        return route.fulfill({
          json: { jsonrpc: '2.0', id, result: styleRpcResult({ bom_version: bom, bom_items: items }) },
        })
      })
    },
    verify: async (page) => {
      await page.getByText('BOM-STYLE-DRAFT', { exact: true }).dblclick()
      const root = page.locator('.erp-bom-editor:visible')
      const field = (name) => root.getByLabel(name, { exact: true })
      await root.locator('tr[data-bom-part-index="50"]').waitFor({ state: 'attached' })
      await expect(field('部位 2')).toBeVisible()
      await field('部位 2').focus()
      for (const [width, height] of [
        [1520, 818],
        [1920, 818],
        [1920, 1080],
        [1440, 818],
        [1280, 720],
        [1024, 768],
        [700, 800],
        [390, 844],
      ]) {
        if (width === 1920) await field('加工基础 2').fill('按色卡确认底料')
        if (width === 1440) await field('加工基础 2').fill('顺毛')
        await page.setViewportSize({ width, height })
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(350)
        const result = await root.evaluate((editor) => {
          const rect = (selector) => editor.querySelector(selector).getBoundingClientRect()
          const end = Math.min(
            rect('.erp-business-form-page__footer').top,
            rect('.erp-business-form-page__body').bottom,
            innerHeight
          )
          const rows = [...editor.querySelectorAll('tr[data-bom-part-index]')].map((node) =>
            node.getBoundingClientRect()
          )
          const table = editor.querySelector('.erp-bom-parts-scroll')
          const frame = editor.getBoundingClientRect()
          const actions = [...editor.querySelectorAll('.erp-business-form-page__actions button')]
            .filter((button) => button.getClientRects().length)
          const edges = [
            rect('.erp-business-form-page__header'),
            rect('.erp-business-form-page__footer'),
            rect('.erp-bom-context'),
            ...Array.from(editor.querySelectorAll(
              '.erp-business-form-page__header button:not([role="tab"]), .erp-bom-context > *, .erp-bom-stats > *'
            ))
              .filter((node) => node.getClientRects().length > 0)
              .map((node) => node.getBoundingClientRect()),
            ...actions.map((button) => button.getBoundingClientRect()),
          ]
          return {
            frameOverflow: Math.max(0, ...edges.map((box) =>
              Math.max(frame.left - box.left, box.right - frame.right)
            )),
            footerActions: actions.map((button) => button.textContent.trim()),
            width: innerWidth,
            first: rows[0].top,
            heights: rows.slice(0, 6).map((row) => row.height),
            textCells: Array.from(editor.querySelectorAll('tr[data-bom-part-index="1"] textarea'), (node) => {
              const style = getComputedStyle(node)
              return [node.clientWidth, node.clientHeight, style.paddingInline, style.fontSize, style.lineHeight]
            }),
            visible: rows.filter((row) => row.height > 0 && row.top >= 0 && row.bottom <= end + 0.5).length,
            end,
            body:
              editor.querySelector('.erp-business-form-page__body').scrollWidth -
              editor.querySelector('.erp-business-form-page__body').clientWidth,
            tools:
              editor.querySelector('.erp-line-items-form__head-extra-actions').scrollWidth -
              editor.querySelector('.erp-line-items-form__head-extra-actions').clientWidth,
            overflow: document.documentElement.scrollWidth - innerWidth,
            scroll: table.scrollWidth - table.clientWidth,
            sizes: [
              '.erp-business-form-page__header',
              '.erp-bom-context',
              '.erp-sales-order-lines-form__head',
              'thead',
              '.erp-business-form-page__footer',
            ].map((s) => rect(s).height),
          }
        })
        console.log('[bom-entry]', JSON.stringify(result))
        expect(result.body).toBeLessThanOrEqual(1)
        expect(result.overflow).toBeLessThanOrEqual(1)
        expect(result.footerActions).toEqual(['返回列表', '保存草稿'])
        expect(result.frameOverflow, '页头、产品资料和保存区都应在编辑器可见宽度内').toBeLessThanOrEqual(1)
        if (width >= 1440) {
          expect(result.sizes[2], '页签模式明细操作区与目录模式同高').toBe(46)
          expect(result.visible).toBeGreaterThanOrEqual(15)
          expect(result.scroll).toBe(0)
          if (width === 1920) expect(result.heights[1]).toBe(36)
        } else if (width >= 1024) expect(result.visible).toBeGreaterThanOrEqual(11)
        else expect(result.visible).toBeGreaterThanOrEqual(4)
        await page.screenshot({ path: `${deps.outputDir}/sheet-${width}-${height}.png` })
        if (width === 390) {
          const save = root.getByRole('button', { name: '保存草稿', exact: true })
          await save.focus()
          await expect(save).toBeFocused()
          expect(await save.evaluate((button) => {
            const box = button.getBoundingClientRect()
            return button.contains(document.elementFromPoint(box.right - 4, box.top + box.height / 2))
          }), '窄窗键盘聚焦后，保存草稿按钮右端仍可点').toBe(true)
        }
      }
      await page.setViewportSize({ width: 1520, height: 818 })
      await field('本版计算数量').fill('8000')
      await expect(root.locator('[data-bom-part-index="0"] .erp-bom-number-cell')).toHaveText('1600')
      await expect(root.getByRole('button', { name: '打印', exact: true })).toBeDisabled()
      await field('本版计算数量').fill('7900')
      await field('单位用量 2').press('Enter')
      await expect(field('单位用量 3')).toBeFocused()
      await root.getByRole('button', { name: '复制部位' }).click()
      await expect(root.locator('[data-bom-part-index]')).toHaveCount(52)
      await expect(root.getByRole('button', { name: '撤销明细操作' })).toHaveCount(0)
      await root.getByRole('button', { name: '移除部位' }).click()
      await expect(root.locator('[data-bom-part-index]')).toHaveCount(51)
      await expect(field('部位 4')).toBeVisible()
      await page.setViewportSize({ width: 1920, height: 1080 })
      const partValue = await field('部位 4').inputValue()
      await page.screenshot({ path: `${deps.outputDir}/bom-parts-expanded.png` })
      await root.getByRole('button', { name: '收起多部位' }).click()
      await expect(field('部位 4')).toBeHidden()
      await expect(field('部位 2')).toBeVisible()
      await expect(root.locator('[data-bom-part-index]')).toHaveCount(51)
      await expect(root.locator('[data-bom-parts-toggle][aria-expanded="true"]')).toHaveCount(0)
      await page.screenshot({ path: `${deps.outputDir}/bom-parts-collapsed.png` })
      await root.getByRole('button', { name: '展开全部部位' }).click()
      await expect(field('部位 4')).toHaveValue(partValue)
      await root.getByRole('button', { name: '收起第 2 行物料的部位' }).click()
      await expect(field('部位 4')).toBeHidden()
      await field('查找料号、部位或备注').fill('手掌')
      await field('查找料号、部位或备注').press('Enter')
      await expect(field('部位 4')).toBeFocused()
      await root.getByRole('button', { name: '待选物料 1' }).click()
      await expect(root.getByRole('combobox', { name: '物料名称 51', exact: true })).toBeFocused()
    },
  }
}

export function createBOMSourceScenario(deps, base) {
  return {
    ...createBOMEntryScenario(deps, base),
    name: 'bom-source-part',
    path: '/erp/purchase/material-bom?source_bom=1&source_part=46',
    verify: async (page) => {
      const source = page.locator('.erp-bom-editor:visible [data-source-part]')
      await expect(source).toHaveCount(1)
      await expect(source).toHaveAttribute('data-bom-part-index', '45')
      await expect(source).toBeInViewport()
      await expect(source.locator('textarea').first()).toBeDisabled()
      await expect(page.locator('.erp-bom-editor:visible .erp-bom-selection-actions')).toHaveCount(0)
      await page.screenshot({ path: `${deps.outputDir}/bom-source-part.png` })
      await page.getByRole('button', { name: '返回列表', exact: true }).click()
      await expect(page.locator('.erp-bom-editor:visible')).toHaveCount(0)
      expect(new URL(page.url()).searchParams.has('source_bom')).toBe(false)
    },
  }
}
