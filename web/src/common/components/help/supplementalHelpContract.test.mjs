import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const sourceRoot = fileURLToPath(new URL('../../../', import.meta.url))
const questionIcon = /QuestionCircle(?:Outlined|Filled|TwoTone)|QuestionOutlined|HelpCircle|CircleHelp|QuestionMarkCircle/u
// ERP 页面和字段共用信息图标。控制台的完整读图指南和运行说明保留独立入口。
const fullHelpEntries = new Map([
  ['dev-workbench/components/flow-state/BusinessFlowProposal.jsx', /onClick=\{\(\) => setVisible\(true\)\}[\s\S]+<AppPanel\s+title="如何读懂业务地图"\s+open=\{visible\}/u],
  ['dev-workbench/components/quality-gates/QualityGateRunView.jsx', /onClick=\{\(event\) => \{ helpFocus\.remember\(event\.currentTarget\); setHelpOpen\(true\) \}\}[\s\S]+<AppPanel\s+title="诊断说明"/u],
])

test('页头直接打开完整指南，字段说明保留公共补充气泡', async () => {
  const source = await readFile(path.join(sourceRoot, 'erp/components/help/BusinessContextHelp.jsx'), 'utf8')
  assert.doesNotMatch(source, questionIcon)
  const pageTrigger = source.slice(source.indexOf('export function BusinessPageHelpTrigger'), source.indexOf('export function BusinessHelpLabel'))
  assert.doesNotMatch(pageTrigger, /<BusinessHelpLabel\b|<SupplementalHelp\b|这页怎么用/u)
  assert.match(pageTrigger, /aria-haspopup="dialog"/u)
  assert.match(pageTrigger, /onClick=\{\(\) => \{\s*leaving\.current = false\s*setOpen\(true\)/u)
  assert.match(pageTrigger, /afterClose=.*focus/u)
  assert.match(pageTrigger, /entry\.task/u)
  assert.match(pageTrigger, /<PageGuideContent\b/u)
  assert.match(source.slice(source.indexOf('export function BusinessHelpLabel')), /<SupplementalHelp\b/u)
})

test('question icons remain limited to complete help, while supplementary explanations share the information icon', async () => {
  const files = await readdir(sourceRoot, { recursive: true })
  const found = []
  for (const name of files) {
    if (!/\.(?:jsx?|tsx?|mjs)$/u.test(name) || /\.test\./u.test(name)) continue
    const source = await readFile(path.join(sourceRoot, name), 'utf8')
    if (!questionIcon.test(source)) continue
    const expected = fullHelpEntries.get(name)
    assert.ok(expected, `补充说明不能新增问号图标：${name}`)
    assert.match(source, expected, `${name} 仍须保留完整帮助用途`)
    assert.equal((source.match(/<QuestionCircleOutlined\b/gu) || []).length, 1, `${name} 不新增第二处问号说明`)
    found.push(name)
  }
  assert.equal(found.length, fullHelpEntries.size)
  const shared = await readFile(path.join(sourceRoot, 'common/components/help/SupplementalHelp.jsx'), 'utf8')
  assert.match(shared, /icon=\{<InfoCircleOutlined\b/u)
})
