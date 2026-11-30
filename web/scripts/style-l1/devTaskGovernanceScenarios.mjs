import { openDesignMobileSearch } from './mobileListSearchActions.mjs'
import { chooseUIDesignScene, openUIDesignMobileTasks, visibleUIDesignFrame } from './devUIDesignNavigation.mjs'
import { chooseSelectOption } from './selectControlActions.mjs'
import { writeFile } from 'node:fs/promises'

export function createDevTaskGovernanceScenarios({ assert, outputDir, path }) {
  return [false, true].map((mobile) => ({
    name: `dev-ui-task-fulfillment-${mobile ? 'mobile' : 'desktop'}`,
    path: '/__dev/ui-design?page=task-handling',
    viewport: mobile ? { width: 390, height: 844 } : { width: 1920, height: 1080 },
    deviceScaleFactor: 2,
    verify: async (page) => {
      const navigation = await page.getByLabel('设计预览界面', { exact: true }).evaluate((node) => {
        const labels = [...node.querySelectorAll('.ant-segmented-item-label')].map((label) => ({
          title: label.textContent,
          fits: label.scrollWidth <= label.clientWidth + 1,
        }))
        return { width: node.clientWidth, scrollWidth: node.scrollWidth, labels }
      })
      await writeFile(path.join(outputDir, `ui-preview-navigation-${mobile ? 'mobile' : 'desktop'}.json`), JSON.stringify(navigation, null, 2))
      assert(navigation.labels.every((label) => label.fits), `预览入口文字不应重叠：${JSON.stringify(navigation)}`)
      await page.getByRole('button', { name: /全屏预览/u }).click()
      const frame = page.frameLocator(visibleUIDesignFrame)
      if (mobile) {
        await openUIDesignMobileTasks(frame)
        await chooseUIDesignScene(page, '预览身份', '超级管理员')
      }
      else await frame.locator('[data-action="board-status"][data-value="all"]').click()
      if (!mobile) {
        await frame.locator('#board-search').fill('审批工程用料申请')
        await frame.locator('#board-search').press('Enter')
        await frame.locator('.task-handling-table button[data-id="T01"]').click()
        const task = frame.locator('.drawer')
        const materials = task.getByRole('button', { name: '查看材料汇总', exact: true })
        assert.equal(await materials.evaluate((node) => Boolean(node.closest('.drawer-foot'))), true)
        assert.equal(await task.locator('.drawer-body').getByRole('button', { name: '查看材料汇总', exact: true }).count(), 0)
        assert.deepEqual((await task.locator('.drawer-foot button').allTextContents()).map((label) => label.trim()), ['查看附件', '查看材料汇总', '任务办理'])
        assert.equal(await task.locator('.task-steps button').count(), 3)
        await materials.click()
        const summary = frame.getByRole('dialog', { name: '材料汇总', exact: true })
        await summary.waitFor()
        await summary.getByRole('button', { name: '关闭材料汇总', exact: true }).click()
        await summary.waitFor({ state: 'hidden' })
        assert.equal(await materials.evaluate((node) => node === document.activeElement), true)
        await page.screenshot({ path: path.join(outputDir, 'task-material-footer-prototype.png'), scale: 'device' })
        await task.locator('.drawer-head [data-action="close-drawer"]').click()
      }
      const open = async (id, title) => {
        if (mobile) {
          await openDesignMobileSearch(frame, 'mobile-task-search')
          await frame.locator('#mobile-task-search').fill(title)
          await frame.locator('#mobile-task-search').press('Enter')
          await frame.locator(`[data-action="mobile-open-task"][data-id="${id}"]`).click()
        } else {
          await frame.locator('#board-search').fill(title)
          await frame.locator('#board-search').press('Enter')
          await frame.locator(`.task-handling-table button[data-id="${id}"]`).click()
        }
        const chain=frame.getByRole('region',{name:'任务进度',exact:true})
        await chain.getByRole('button',{name:'定位本任务',exact:true}).waitFor()
        const anchor=chain.locator('[data-group-key][aria-current="step"]')
        const anchorButton=anchor.locator(':scope > button')
        assert.equal(await anchorButton.getAttribute('aria-expanded'),'true')
        const current=anchor.locator('[data-task-row][aria-current="step"]')
        assert.equal(await current.count(),1)
        await chain.getByRole('button',{name:'定位本任务',exact:true}).click()
        const toggleTask=current.locator('button').first()
        assert.equal(await toggleTask.getAttribute('aria-expanded'),'true')
        assert.equal(await toggleTask.evaluate(node=>node===document.activeElement),true)
        if (await chain.locator('[data-group-key]:not([aria-current]) > button').count()) {
          const other=chain.locator('[data-group-key]:not([aria-current]) > button').first()
          await other.press('Enter')
          assert.equal(await other.getAttribute('aria-expanded'),'true')
          assert.equal(await toggleTask.getAttribute('aria-expanded'),'true')
        }
        const ids=await chain.locator('[data-task-row]').evaluateAll(nodes=>nodes.map(node=>node.dataset.taskRow))
        assert.equal(new Set(ids).size,ids.length)
        await chain.scrollIntoViewIfNeeded()
        await page.screenshot({path:path.join(outputDir,`task-progress-unified-${id}-${mobile?'mobile':'desktop'}.png`),animations:'disabled'})
        if (mobile) {
          const footer = frame.locator('.rm-action-bar')
          assert.equal(await footer.locator('[data-action="mobile-attachments"]').count(), 1)
          assert.equal(await frame.locator('.rm-flow-scroll').getByRole('button', { name: '复制任务信息', exact: true }).count(), 0)
          const menu = frame.locator('.rm-flow-topbar .task-copy-menu')
          await menu.locator('summary').click()
          await menu.getByRole('button', { name: '复制任务信息', exact: true }).waitFor()
          await menu.locator('summary').click()
          await footer.locator('[data-action="mobile-open-process"]').click()
        } else {
          await frame.locator('.drawer-foot').getByRole('button', { name: '任务办理', exact: true }).click()
        }
      }
      const close = () => frame.locator(mobile ? '[data-action="mobile-return-list"]' : '.drawer-foot [data-action="close-drawer"]').click()
      const back = () => frame.locator(mobile ? '.rm-flow-head [data-action="mobile-back"]' : '.drawer-head [data-action="close-drawer"]').click()
      const submit = () => frame.locator('[data-action="handling-fulfillment"]').click()
      const field = (key) => frame.locator(`[data-handling-field="${key}"]`)
      await open('H08', '办理实际发货')
      await submit()
      await frame.getByRole('alert').filter({ hasText: '禁止实际发货' }).waitFor()
      await back()
      if (mobile) await frame.locator('.rm-flow-head [data-action="mobile-back"]').click()
      await open('H05', '手工成品正式入库')
      assert.equal(await field('counted').inputValue(), '', '实点数量不得默认代填')
      await field('counted').fill('239')
      await chooseSelectOption(field('warehouse'), 'finished')
      await submit()
      await frame.getByRole('alert').waitFor()
      await field('counted').fill('240')
      await submit()
      await frame.getByText(/成品仓库存增加 240/u).waitFor()
      if (mobile) {
        await frame.locator('[data-action="mobile-step"][data-value="process"]').click()
        assert.equal(await field('counted').inputValue(), '240', '回看办理资料保留原结果')
        assert.equal(await frame.locator('[data-action="handling-fulfillment"]').count(), 0, '已结束操作不能重新提交')
        await frame.locator('[data-action="mobile-step"][data-value="receipt"]').click()
        await frame.getByText(/成品仓库存增加 240/u).waitFor()
      }
      await close()
      await open('H09', '办理成品质量关口')
      await chooseSelectOption(field('inspection'), 'passed')
      await submit()
      await close()
      await open('H06', '查货与包装')
      await chooseSelectOption(field('checked'), 'passed')
      await chooseSelectOption(field('packing'), 'packed')
      await submit()
      await frame.getByText(/库存仍为 240/u).waitFor()
      await close()
      await open('H08', '办理实际发货')
      await submit()
      await frame.getByText(/业务已办理 240/u).waitFor()
      await close()
      await open('H07', '决定裁片异常处理方案')
      await chooseSelectOption(field('plan'), 'switch')
      await chooseSelectOption(field('supplier'), 'original')
      await field('note').fill('尺寸不符，由另一加工厂重新加工并复检。')
      await submit()
      await frame.getByRole('alert').filter({ hasText: '其他加工厂' }).waitFor()
      await chooseSelectOption(field('supplier'), 'replacement')
      await submit()
      await frame.getByText(/尚未执行库存处置/u).waitFor()
      const geometry = await frame.locator(mobile ? '.role-mobile-device' : '.drawer-body').evaluate((node) => ({ width: node.clientWidth, scroll: node.scrollWidth }))
      assert(geometry.scroll <= geometry.width + 1, '办理区域无横向溢出')
      await page.screenshot({ path: path.join(outputDir, `task-fulfillment-${mobile ? 'mobile' : 'desktop-4k'}.png`), scale: 'device' })
    },
  }))
}
