import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement } from 'react'
import { createReactTestHarness } from '../../../scripts/test/reactRuntime.mjs'

test('图文速览按当前正文定位章节，保留句子、链接和代码边界', async (t) => {
  const ui = await createReactTestHarness(t)
  const { Markdown } = await import('../../common/components/markdown/index.jsx')
  const { renderDevDocsScan } = await import('./DevDocsScan.jsx')
  const { renderDevDocsGuide } = await import('./DevDocsGuide.jsx')
  const selected = []
  const source = [
    '# 规则',
    '## 范围 / Scope',
    `选择[该批报告](#报告)。${'核对提交和工作区。'.repeat(11)}保留 \`A；B\`。`,
    '1. 选择\n2. 核对',
    '## 报告',
    '| 批次 | 时间 |\n| --- | --- |\n| 本批 | 无 |',
    '<!-- dev-docs:steps -->',
    '1. **登记** 日期\n2. **提供** 回执',
    '<!-- dev-docs:cards -->',
    '- [看报告](#报告)\n- [查规则](#规则)',
    '<!-- dev-docs:checks -->',
    '- **范围** 已选定\n- **版本** 已核对',
    '~~~md\n| 样例 |\n| --- |\n| x |\n~~~',
  ].join('\n\n')
  const renderBlocks = (nodes) => renderDevDocsScan(nodes, (id) => selected.push(id))
  const doc = (props) => createElement(Markdown, { source, renderGuide: renderDevDocsGuide, cardLists: true, ...props })
  await ui.render(doc({}))
  const original = ui.container.textContent
  await ui.render(doc({ renderBlocks }))
  const nav = ui.container.querySelector('nav')
  assert.match(nav.textContent, /表格1/u)
  assert.match(nav.textContent, /编号清单2/u)
  assert.match(nav.textContent, /阅读指引2/u)
  assert.equal(ui.container.querySelector('.erp-dev-scan-points code').textContent, 'A；B')
  assert.equal(ui.container.querySelector('.erp-dev-scan-points a').getAttribute('href'), '#报告')
  assert.equal(ui.container.textContent.replace(nav.textContent, ''), original)
  const filter = [...nav.querySelectorAll('button')].find((element) => element.textContent.includes('表格'))
  await act(async () => filter.click())
  const choice = nav.querySelector('.erp-dev-scan__sections button')
  assert.match(choice.textContent, /报告/u)
  await act(async () => choice.click())
  assert.deepEqual(selected, ['报告'])
  await ui.render(doc({ source: '# 短文\n\n无表格。', renderBlocks }))
  assert.equal(ui.container.querySelector('.erp-dev-scan__sections'), null)
  assert.equal(ui.container.querySelector('nav').textContent.includes('表格'), false)
  await ui.render(doc({ source: '# 清单\n\n- 核对**来源**\n- 补齐记录', renderBlocks }))
  const points = [...nav.querySelectorAll('button')].find((element) => element.textContent.includes('章节速读'))
  await act(async () => points.click())
  assert.equal(nav.querySelector('.erp-dev-scan__excerpt').textContent, '核对来源')
  await ui.render(doc({ key: 'restored', renderBlocks: (nodes) => renderDevDocsScan(nodes, () => {}, 'guide') }))
  assert.match(ui.container.querySelector('.erp-dev-scan__sections[data-kind="guide"]').textContent, /报告/u)
})
