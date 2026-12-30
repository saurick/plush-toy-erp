import { NODE_RULES_REFERENCE } from './devProjectSkillsRoles.mjs'
import { projectRuleReference } from './devProjectSkillsRules.mjs'
import { PUSH_NODE_BATCH_GUIDE, QUALITY_GATE_HOOK_FILES } from './devQualityGateGuide.mjs'
import { DEV_SYSTEM_ARCHITECTURE_EXTENSIONS, DEV_SYSTEM_ARCHITECTURE_SOURCES } from './devSystemArchitecture.mjs'
import {
  DEV_DATABASE_MIGRATION_ROUTE, devFlowExplorerLibraryURL, DEV_INTEGRATION_ROUTE,
  DEV_PROJECT_SKILLS_ROUTE, DEV_QUALITY_GATES_ROUTE, DEV_QUALITY_ROUTE,
} from './devRoutes.mjs'
import { PROJECT_RULES_LOCATION } from './devWorkspaceDocumentViews.mjs'

export const harnessNode = DEV_SYSTEM_ARCHITECTURE_EXTENSIONS.nodes.find(({ id }) => id === 'harness')
const parity = 'node scripts/qa/business-map.mjs --erp-parity'
const truth = { label: '同源真源核对', to: `${DEV_QUALITY_GATES_ROUTE}?view=truth` }
const ci = { label: 'CI 与原型门禁', to: `${DEV_QUALITY_GATES_ROUTE}?view=ci` }
const governance = { label: '门禁规则', to: `${DEV_QUALITY_GATES_ROUTE}?view=governance` }
const consistency = { label: '规则一致性', to: `${DEV_QUALITY_ROUTE}?view=consistency` }
const commit = QUALITY_GATE_HOOK_FILES['scripts/git-hooks/commit-scope.py']

export const harnessDomains = [
  { value: '', label: '全部' },
  { value: 'model', label: '业务建模' },
  { value: 'guidance', label: '项目规范' },
  { value: 'implementation', label: '接口与页面' },
  { value: 'delivery', label: '迁移与交付' },
]

// 只登记核验方法和失败条件。命令来自固定目录，不拼接查询参数，也不从入口推断执行结果。
export const harnessChecks = [
  {
    id: 'nodes',
domain: 'model',
label: '业务节点与连线',
    constraint: '动作按五元组登记，载体无写入口，异常回接有明确去向。',
    source: { ...NODE_RULES_REFERENCE, label: '业务节点五元组' },
    inspect: '查询节点与连线规则',
commands: [NODE_RULES_REFERENCE.command],
    gate: '连线契约测试',
example: '来料检验拒收后回到错误环节，规则表校验失败。--rules 只列定义，不能证明连线通过。',
    related: { label: '建模工作台 · 节点契约字典', to: devFlowExplorerLibraryURL() },
    evidence: consistency,
  },
  {
    id: 'view-ownership',
domain: 'model',
label: '视图唯一归属与反冗余',
    constraint: '完整状态机、审批泳道与决策总表只归唯一主入口，节点与拓扑侧栏仅保留本步差量切片。',
    source: { path: 'docs/engineering/模块实施治理.md', headingId: 'implementation-workbench-entrypoints', label: '控制台信息架构' },
    inspect: '核对重型视图唯一挂载与节点切片边界',
    commands: ['node scripts/qa/run-test-gate.mjs --kind node --label dev-view-ownership -- node --test web/src/dev-workbench/config/devViewOwnership.test.mjs'],
    gate: '视图归属 AST 与切片门禁',
    example: '在节点档案或拓扑侧栏重铺完整对象状态机或叠二级套娃页签时，门禁测试直接失败。',
    related: { label: '建模工作台 · 节点契约字典', to: devFlowExplorerLibraryURL() },
    evidence: truth,
  },
  {
    id: 'parity',
domain: 'model',
label: '建模与 ERP 六维映射',
    constraint: '页面、权限、RPC、领域方法、状态与存储、验证依据按登记位置对照。',
    source: { ...DEV_SYSTEM_ARCHITECTURE_SOURCES.nodes, headingId: 'model-erp-parity' },
    inspect: '核对 ERP 绑定',
commands: [parity],
    gate: '六维映射审计',
example: '登记的 RPC 找不到分发目标或 Go 方法时，核验返回 1。用例登记数不能证明用例执行过。',
    evidence: truth,
  },
  {
    id: 'formulas',
domain: 'model',
label: '业务公式与计算口径',
    constraint: '在「规则与事实 → 公式体系」按编号核对定义和禁止推导，区分预览与正式结果。',
    source: { path: 'docs/business/业务公式与计算口径.md', label: '业务公式与计算口径' },
    inspect: '核对公式登记与原文',
commands: [parity],
    gate: '公式审计',
example: '公式编号重复或标题错配会计入六维核验问题。金额和舍入结果仍要用业务样例验证。',
    evidence: truth,
  },
  {
    id: 'skills',
domain: 'guidance',
label: '项目 Skill 与流程图',
    constraint: '目录、元数据和引用一致，分支能到达出口，步骤有原文依据。',
    source: { path: '.agents/skills/README.md', headingId: 'skill-validation', label: '项目 Skill 维护与验证' },
    inspect: '检查 Skill 结构、文档归属和源码符号',
    commands: ['node scripts/qa/skill-health.mjs', 'node scripts/qa/check-source-probes.mjs'],
    gate: '结构检查与流程测试',
example: '索引漏项会阻断结构检查。分支缺出口另由流程检查和定向测试核对，不能仅凭结构通过放行。',
    related: { label: '项目 Skill · 流程检查', to: DEV_PROJECT_SKILLS_ROUTE },
    evidence: consistency,
  },
  {
    id: 'rules',
domain: 'guidance',
label: 'AGENTS.md 与规则锚点',
    constraint: '常驻约定控制体积，规则场景能定位到对应段落和 Skill。',
    source: { path: 'AGENTS.md', headingId: 'agents-体积治理', label: 'AGENTS 体积治理' },
    inspect: '检查规则文件体积',
commands: ['bash scripts/qa/agents-size.sh'],
    gate: '体积上限与规则测试',
example: '达到 24 KiB 预警，达到 32 KiB 阻断。段落或步骤失联由项目规则测试另查。',
    related: { label: '项目规则 · 操作边界', to: PROJECT_RULES_LOCATION },
    evidence: consistency,
  },
  {
    id: 'contracts',
domain: 'implementation',
label: '跨层公共契约',
    constraint: 'RPC、权限和错误码从正式合同生成，调用方与服务端保持一致。',
    source: { ...DEV_SYSTEM_ARCHITECTURE_SOURCES.contracts, headingId: '修改步骤--maintenance' },
    inspect: '比对公共契约生成物',
commands: ['node scripts/gen-public-contracts.mjs --check'],
    gate: '生成物一致性检查',
example: '权限登记变化后仍使用旧生成物，检查报差异并退出。越权拒绝还要验证服务端行为。',
    related: { label: '接口与数据 · 接口变更', to: `${DEV_INTEGRATION_ROUTE}?view=changes` },
    evidence: { label: '改动核对 · 门禁证据', to: `${DEV_QUALITY_ROUTE}?view=checks` },
  },
  {
    id: 'layout',
domain: 'implementation',
label: '共享控件与控制台分区',
    constraint: '控件样式由所属组件管理，页头、操作区与正文分开。',
    source: { path: 'docs/design/ui-design/交互设计说明.md', headingId: 'workbench-patterns', label: '控制台页面组合' },
    inspect: '检查 CSS 归属',
commands: ['pnpm --dir web css'],
    gate: 'CSS 检查与 style:l1',
example: '跨层接管控件样式会触发归属检查。操作区嵌套、分区间距或主题底色错误由 style:l1 实页场景拦截。',
    related: projectRuleReference('design'),
evidence: ci,
  },
  {
    id: 'migration',
domain: 'delivery',
label: '数据库 Schema 与存量迁移',
    constraint: '结构变化同步 Ent、Atlas 迁移与校验和，存量升级要有恢复演练。',
    source: projectRuleReference('migration'),
    inspect: '核对结构与离线合同',
commands: ['bash scripts/qa/db-guard.sh', 'make -C server migrate_check'],
    gate: '数据库变更守卫',
example: '需要迁移的结构改动缺迁移文件会被阻断。离线检查不连库，存量数据和零漂移另查审计与演练回执。',
    related: { label: '数据库迁移', to: DEV_DATABASE_MIGRATION_ROUTE },
evidence: ci,
  },
  {
    id: 'git',
domain: 'delivery',
label: 'Git 范围提交与推送',
    constraint: '提交与推送分别授权，核对候选、暂存范围和实际推送输入。',
    source: projectRuleReference('git'),
    inspect: '列出暂存范围',
commands: ['GIT_OPTIONAL_LOCKS=0 git -c diff.autoRefreshIndex=false diff --cached --name-only'],
    gate: '提交 Hook 与推送前分批门禁',
    example: `范围外暂存不能混入候选。commit-scope.py 用于${commit.label}，须另获授权。${PUSH_NODE_BATCH_GUIDE}批次失败时停止推送准备。`,
    related: { label: '改动核对 · 门禁证据', to: `${DEV_QUALITY_ROUTE}?view=checks` },
evidence: governance,
  },
]

export function filterHarnessChecks(domain, keyword) {
  const terms = keyword.trim().toLowerCase().split(/\s+/u).filter(Boolean)
  return harnessChecks.filter((row) => {
    if (domain && domain !== row.domain) return false
    const text = [row.label, row.constraint, row.source.label, row.inspect, ...row.commands,
      row.gate, row.example, row.related?.label, row.evidence.label].join(' ').toLowerCase()
    return terms.every((term) => text.includes(term))
  })
}
