import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { readDevWorkbenchPageSource } from '../../../scripts/test/pageSources.mjs'

const css = readFileSync(
  new URL('./dev-drill-recovery.css', import.meta.url),
  'utf8'
)
const styleIndex = readFileSync(new URL('./index.css', import.meta.url), 'utf8')
const page = readDevWorkbenchPageSource('DevDrillRecoveryPage.jsx')

test('drill recovery styles: stay page-scoped and use one imported surface', () => {
  assert.match(styleIndex, /@import '.\/dev-drill-recovery\.css';/u)
  assert.match(css, /\.erp-dev-recovery-page/u)
  assert.doesNotMatch(css, /^\.ant-(?:card|list|alert|btn)\s*\{/mu)
})

test('drill recovery page leads with the operational conclusion and evidence boundary', () => {
  assert.match(page, /当前恢复准备度/u)
  assert.match(page, /当前建议/u)
  const folded = [...page.matchAll(/<details\b[\s\S]*?<\/details>/gu)]
  assert.equal(folded.length, 1)
  assert.match(folded[0][0], /<summary>备份详情<\/summary>[\s\S]*?formatDeliveryBytes\(row\.sizeBytes\)/u)
  assert.doesNotMatch(folded[0][0], /当前恢复准备度|当前建议|overview\.drills|核验目标|完成证据/u)
  assert.doesNotMatch(page.replace(folded[0][0], ''), /<(?:details|summary)\b/u)
  assert.match(page, /overview\.drills\.map/u)
  assert.doesNotMatch(page, /function DrillCard|erp-dev-recovery-drills/u)
  assert.match(page, /优先级[\s\S]*演练[\s\S]*状态[\s\S]*建议频率/u)
  assert.match(page, /变化时触发/u)
  assert.match(page, /完成证据/u)
  assert.match(page, /erp-dev-recovery-row__purpose/u)
  assert.doesNotMatch(page, /recentOperations|最近交付记录/u)
  assert.doesNotMatch(page, /查看交付记录|查看版本中心的手动操作指引/u)
  assert.match(page, /核验目标/u)
  assert.match(page, /<EmergencyPanel\b/u)
  assert.match(page, /hidden=\{activeView !== 'emergency'\}\s*id="dev-recovery-panel-emergency"\s*role="tabpanel"/u)
  assert.match(page, /<WorkbenchSection title=\{.*应急检查清单.*\} className="erp-dev-recovery-emergency__content">/u)
})

test('drill recovery page exposes business labels without executable high-risk placeholders', () => {
  assert.match(page, /安全与恢复/u)
  assert.match(page, /overview.next/u)
  assert.match(page, /return <Text type="secondary">\{action\.label\}<\/Text>/u)
  assert.match(page, /普通成功部署不自动算作演练/u)
  assert.match(page, /禁止对当前试用或正式环境临时注入故障/u)
})
