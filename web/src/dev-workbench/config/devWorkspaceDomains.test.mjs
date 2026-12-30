import assert from 'node:assert/strict'
import test from 'node:test'
import { DEV_WORKSPACE_DOMAINS } from './devWorkspaceDomains.mjs'
import { DEV_WORKSPACE_TOOLS, resolveDevWorkspaceTool } from './devWorkspaceTools.mjs'

test('五域完整覆盖原工具，保留对象、默认入口及共享地址的查询归属', () => {
  assert.equal(new Set(DEV_WORKSPACE_DOMAINS.map((domain) => domain.key)).size, 5)
  assert.deepEqual(DEV_WORKSPACE_DOMAINS.map(({ label }) => label), ['业务地图', '规则与契约', '质量与回执', '配置与版本', '知识与协作'])
  assert.deepEqual(DEV_WORKSPACE_DOMAINS.map(({ tools }) => tools.map((item) => item.key)), [
    ['flow-explorer', 'product-core', 'task-handling'],
    ['business-rules', 'integration', 'ui-design'],
    ['coverage', 'quality', 'execution', 'quality-gates'],
    ['customer-config', 'version-center', 'delivery', 'drill-recovery'],
    ['docs', 'project-skills', 'infrastructure'],
  ])
  const tools = DEV_WORKSPACE_DOMAINS.flatMap((domain) => domain.tools)
  assert.equal(tools.length, 17)
  assert.deepEqual(new Set(tools), new Set(DEV_WORKSPACE_TOOLS))
  for (const tool of tools) {
    assert.equal(resolveDevWorkspaceTool(tool.route, tool.search)?.tool, tool, tool.key)
  }
  for (const [route, search, domain] of [
    ['testing', '?view=matrix', 'quality-receipts'],
    ['testing', '?view=archive&section=batches', 'quality-receipts'],
    ['flow-explorer', '?library=all&node=step%3Apurchase_accepted%3Aposts_fact%3Apurchase_lot', 'business-map'],
    ['integration', '?view=architecture&architectureTab=relationships', 'rules-contracts'],
    ['version-center', '?view=overview', 'config-release'],
    ['visualization', '?view=semantics', 'knowledge-collab'],
  ]) {
    const tool = resolveDevWorkspaceTool(`/__dev/${route}`, search)?.tool
    assert.equal(DEV_WORKSPACE_DOMAINS.find((group) => group.tools.includes(tool))?.key, domain)
  }
})
