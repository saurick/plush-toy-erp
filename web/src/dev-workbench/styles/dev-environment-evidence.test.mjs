import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const panel = readFileSync(
  new URL('../components/DevEnvironmentEvidencePanel.jsx', import.meta.url),
  'utf8'
)

test('environment evidence distinguishes target facts from workbench history', () => {
  assert.match(panel, /环境与验收事实/u)
  assert.match(panel, /最近控制台操作/u)
  assert.match(panel, /最严重阻断/u)
  assert.match(panel, /最后核对/u)
  assert.match(panel, /buildDevDeliveryOperationOverview/u)
  assert.match(panel, /从顶栏 GitLab 查看/u)
  assert.doesNotMatch(panel, /发布与部署耗时/u)
  assert.match(panel, /Release \/ SHA/u)
  assert.match(panel, /客户配置 revision/u)
  assert.match(panel, /数据版本 \/ run/u)
  assert.match(panel, /权威读回于/u)
  assert.match(panel, /当前下一步/u)
  assert.match(panel, /Semantic digest/u)
  assert.match(panel, /card\.health/u)
  assert.match(panel, /card\.rollbackBoundary/u)
})
