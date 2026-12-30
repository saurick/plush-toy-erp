import { DEV_WORKSPACE_TOOLS } from './devWorkspaceTools.mjs'

// 工作域只定义侧栏分组和顺序，工具登记负责地址与责任区。
const tools = new Map(DEV_WORKSPACE_TOOLS.map((tool) => [tool.key, tool]))
const assigned = new Set()
function domain(key, label, keys) {
  const entries = keys.map((id) => {
    if (!tools.has(id) || assigned.has(id)) throw new Error(`工作域工具缺失或重复：${id}`)
    assigned.add(id)
    return tools.get(id)
  })
  return { key, label, tools: entries }
}

export const DEV_WORKSPACE_DOMAINS = [
  domain('business-map', '业务地图', ['flow-explorer', 'product-core', 'task-handling']),
  domain('rules-contracts', '规则与契约', ['business-rules', 'integration', 'ui-design']),
  domain('quality-receipts', '质量与回执', ['coverage', 'quality', 'execution', 'quality-gates']),
  domain('config-release', '配置与版本', ['customer-config', 'version-center', 'delivery', 'drill-recovery']),
  domain('knowledge-collab', '知识与协作', ['docs', 'project-skills', 'infrastructure']),
]
if (assigned.size !== DEV_WORKSPACE_TOOLS.length) throw new Error('工作域未覆盖全部工具')
