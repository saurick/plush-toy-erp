import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { openERPAppearance } from './themeAssertions.mjs'
import { waitForFiniteAnimations } from './browserReadiness.mjs'

export async function setDensity(page, label) {
  await openERPAppearance(page)
  const dialog = page.getByRole('dialog', { name: '外观与密度' })
  await dialog.getByText('表格密度', { exact: true }).waitFor()
  await dialog.getByText(label, { exact: true }).click()
  await dialog
    .locator('.ant-modal-footer')
    .getByRole('button', { name: '关闭', exact: true })
    .click()
  await dialog.waitFor({ state: 'hidden' })
  await waitForFiniteAnimations(page)
  assert.equal(await page.locator('html').getAttribute('data-erp-density'), label === '紧凑' ? 'compact' : 'standard')
}

async function measure(row) {
  await row.waitFor()
  return row.evaluate((node) => ({
    height: node.getBoundingClientRect().height,
    padding: [...node.children].map((cell) =>
      Number.parseFloat(getComputedStyle(cell).paddingTop)
    ),
    controls: [...node.querySelectorAll('input, textarea, button, .ant-select')]
      .filter((control) => control.getBoundingClientRect().width > 0)
      .map((control) => ({
        height: control.getBoundingClientRect().height,
        value: control.value ?? control.textContent,
      })),
  }))
}

export async function checkTableDensity(page, selector, name, { open, close, outputDir, verifyTokens = false } = {}) {
  const samples = []
  for (const label of ['标准', '紧凑', '标准']) {
    await setDensity(page, label)
    await open?.()
    const row = page.locator(`${selector}:visible`).first()
    await waitForFiniteAnimations(page)
    const sample = await measure(row)
    if (verifyTokens) {
      const expected = await row.evaluate((node) => {
        const probe = document.createElement('span')
        probe.style.cssText = 'position:absolute;visibility:hidden;padding-top:var(--erp-table-cell-padding-block)'
        document.documentElement.append(probe)
        const padding = parseFloat(getComputedStyle(probe).paddingTop)
        probe.remove()
        return {
          height: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--erp-row-height')),
          padding,
          bottoms: [...node.children].map((cell) => parseFloat(getComputedStyle(cell).paddingBottom)),
        }
      })
      assert(sample.height >= expected.height, `${name} ${label} 行高小于设计值`)
      assert([...sample.padding, ...expected.bottoms].every((value) => Math.abs(value - expected.padding) <= 0.5),
        `${name} ${label} 单元格上下留白应为 ${expected.padding}px`)
    }
    samples.push(sample)
    if (outputDir && label === '紧凑') {
      await page.screenshot({ path: `${outputDir}/${name}-compact.png` })
    }
    await close?.()
  }
  const [standard, compact, restored] = samples
  assert.ok(
    compact.height < standard.height,
    `${name}: ${JSON.stringify(samples)}`
  )
  assert.ok(compact.height >= 42, `${name}: 内容高度不得被强制截断`)
  assert.ok(
    compact.padding.some(
      (padding, index) => padding < standard.padding[index]
    ),
    `${name}: 表格单元格留白应随密度变化`
  )
  assert.deepEqual(
    compact.controls,
    standard.controls,
    `${name}: 控件尺寸和值应保留`
  )
  assert.deepEqual(restored, standard, `${name}: 恢复标准密度应无残留`)
  if (outputDir) {
    await writeFile(`${outputDir}/${name}-metrics.json`, JSON.stringify(samples, null, 2))
  }
  return samples.map(({ height, padding }) => ({ height, padding }))
}
