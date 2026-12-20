import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { readXlsxWorkbook } from '../../src/erp/utils/xlsxWorkbook.mjs'

export async function readListWorkbook(download) {
  assert.match(download.suggestedFilename(), /\.xlsx$/u)
  const { sheets } = await readXlsxWorkbook(await readFile(await download.path()), { literalOnly: true })
  assert.deepEqual(sheets.map((sheet) => sheet.name), ['筛选结果'])
  const { rows } = sheets[0]
  const headers = rows[0].values
  // 空单元格在工作簿中可能没有节点，按列位置核对，保留编号和缺值。
  return rows.map(({ values }) => headers.map((_, i) => values[i] ?? ''))
}

export async function openBusinessTableTool(page, label) {
  const name = new RegExp(label.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u')
  const direct = page.getByRole('button', { name })
  if (await direct.isVisible()) {
    await direct.click()
    return direct
  }
  const trigger = page.getByRole('button', { name: '表格工具', exact: true })
  await trigger.click()
  await page.getByRole('menuitem', { name }).click()
  return trigger
}
