import { AGENT_ROLES_LOCATION } from './devWorkspaceDocumentViews.mjs'
import { extractMarkdownHeadings, stripMarkdownHeading } from '../../common/components/markdown/anchors.mjs'
import {
  DEV_PROJECT_SKILLS_ROUTE,
  DEV_DATABASE_MIGRATION_ROUTE,
  DEV_VERSION_CENTER_ROUTE,
  DEV_QUALITY_ROUTE,
  DEV_QUALITY_GATES_ROUTE,
  DEV_PRODUCT_CORE_ROUTE,
  DEV_INTEGRATION_ROUTE,
  DEV_BUSINESS_RULES_ROUTE,
  DEV_BUSINESS_CHAIN_AUDIT_ROUTE,
  DEV_UI_DESIGN_ROUTE,
  DEV_TESTING_ROUTE,
  DEV_DRILL_RECOVERY_ROUTE,
} from './devRoutes.mjs'

export const ruleColumns = [
  { key: 'routine', label: '按约定执行' },
  { key: 'review', label: '先确认' },
  { key: 'stop', label: '禁止或暂停' },
]

// Each cell points to a specific phrase in a named section. Never infer
// permission from keywords, an unmatched paragraph or a missing column.
const migration = '部署、迁移与收口'
const workspace = '个人开发方式与工作区'
const tests = '测试与验收'
const git = 'Git 与交接'
const core = 'Product Core 与客户差异'
const operations = 'plush-operations-governance'
const domain = 'plush-domain-boundary-governance'
const collaboration = 'plush-chat-collaboration'
const entries = [
  {
    id: 'migration',
    group: 'delivery',
    label: '开发库迁移',
    aliases: '数据库迁移 自动升级 回滚 备份',
    skill: operations,
    topic: 'release',
    node: 'ready',
    cells: [
      [migration, '通过审计与恢复演练后自动迁移、切换、验证并留痕，免人工确认', '常规变更演练后自动迁移'],
      [migration, '数据损失风险或无法判定时先审查并取得当次确认', '可能丢数据或风险不明'],
      [migration, '预检失败、身份漂移、结果未知则停止并读回', '预检失败、漂移或结果未知'],
    ],
    links: [
      ['数据库迁移', DEV_DATABASE_MIGRATION_ROUTE],
      ['迁移操作记录', `${DEV_DATABASE_MIGRATION_ROUTE}?view=history`],
    ],
  },
  {
    id: 'git',
    group: 'collaboration',
    label: 'Git 提交与推送',
    skill: 'plush-git-conflict-coordination',
    topic: 'coordinate',
    node: 'identity',
    cells: [
      [git, '首次写入前和收口按全局只读 Git 规则核对', '写入前后只读核对工作区'],
      [git, '获准提交后仅用', '提交、推送分别授权', '获推送授权'],
      [git, '禁止外部预暂存、通用脚本和裸提交', '禁止外部预暂存和裸提交'],
    ],
    links: [
      ['改动核对', DEV_QUALITY_ROUTE],
      ['门禁证据', `${DEV_QUALITY_GATES_ROUTE}?view=checks`],
    ],
  },
  {
    id: 'validation',
    group: 'delivery',
    label: '测试与验收',
    skill: 'plush-test-governance',
    topic: 'select',
    node: 'environment',
    cells: [
      [tests, '同版同范围同状态只补缺口', '同版同范围同状态只补缺口'],
      [tests, '超范围或预算先说明并确认', '超出测试范围或预算'],
      [tests, '非标准目标和本地 `--full` 不静默升级', '不擅自换目标或跑本地全量'],
    ],
    links: [
      ['业务用例', `${DEV_TESTING_ROUTE}?view=coverage&coverage=rules`],
      ['质量门禁', `${DEV_QUALITY_GATES_ROUTE}?view=governance`],
    ],
  },
  {
    id: 'release',
    group: 'delivery',
    label: '发布与恢复',
    skill: operations,
    topic: 'release',
    node: 'formal',
    cells: [
      [migration, '核对提交/镜像、迁移、配置、回滚、副本与恢复回执', '核对发布版本与恢复回执'],
      [tests, 'Git、发布分别授权', '发布单独授权'],
      [migration, '失败保留原进程，不报新版启动', '验证失败时保留原服务'],
    ],
    links: [
      ['版本与发布', DEV_VERSION_CENTER_ROUTE],
      ['备份记录', `${DEV_DRILL_RECOVERY_ROUTE}?view=backups`],
    ],
  },
  {
    id: 'collaboration',
    group: 'collaboration',
    label: '开发协作',
    skill: collaboration,
    topic: 'chat-handoff',
    node: 'request',
    cells: [
      [workspace, '共用本地 `main`，单一写入者', '共用 main，单一写入者。两端均可独立做高保真原型。Gemini 起手时，原型与极小微调由其本地实测交付。其余获准实施、修复或跑测的任务，无锁且有百分比额度时自动单向调用本机 Codex，停写等待并复核', '均可统筹产品与工程全场景，独立完成高保真原型与可视化'],
      [workspace, '并行写入、分支、PR、Worktree 须明确授权', '并行写入、分支、PR、Worktree 须明确授权。零额度默认由 Gemini 本地完成，仍调用须用户明确指定', '仅允许 Gemini 在确认 Codex 仍有百分比额度时单向调用本机 Codex。百分比额度归零默认不调，除非用户明确指定无额度仍调用'],
      [git, '不联系或唤醒其他会话', '严禁 Codex 调用 Gemini，提交时不唤醒其他会话', '严禁 Codex 调用 Gemini', workspace],
    ],
    links: [['Agent 分工', AGENT_ROLES_LOCATION]],
  },
  {
    id: 'changes',
    group: 'collaboration',
    label: '需求与反馈',
    skill: 'plush-docs-governance',
    topic: 'maintain',
    node: 'sync',
    cells: [
      ['需求变更', '查重登记或续记', '获准实施后查重登记'],
      ['甲方输入', '问答、仅评估遇新反馈只提示未登记，明确要求才写', '仅评估时登记甲方反馈'],
      ['需求变更', '不另建台账或冒认关联', '专用库不可用时不另建台账'],
    ],
    links: [['需求变更', DEV_PRODUCT_CORE_ROUTE]],
  },
  {
    id: 'data',
    group: 'delivery',
    label: '试用数据',
    skill: 'plush-manual-acceptance-governance',
    topic: 'local',
    node: 'dataset',
    cells: [
      ['试用模拟与数据', '试用仅 seed、fixture 或手工模拟', '使用模拟数据试用'],
      [tests, '共享配置、真实数据、Git、发布分别授权', '使用真实数据或改共享配置'],
      [core, '普通构建、测试、CI、源码包和镜像不得依赖私有仓', '普通构建测试不依赖私有仓'],
    ],
    links: [['数据准备记录', `${DEV_TESTING_ROUTE}?view=data-records`]],
  },
  {
    id: 'facts',
    group: 'implementation',
    label: '业务事实',
    skill: domain,
    topic: 'domain',
    node: 'truth',
    cells: [
      ['字段与主路径修复', '正式写入只经受控 Go repository/usecase', '统一由后端受控入口写入'],
      null,
      ['系统分层与 Workflow / Fact', 'Workflow task done 不等于 Fact posted', '任务完成不能代替业务入账'],
    ],
    links: [['规则与事实', DEV_BUSINESS_RULES_ROUTE]],
  },
  {
    id: 'contract',
    group: 'implementation',
    label: '接口与契约',
    skill: domain,
    topic: 'contract',
    node: 'verify',
    cells: [
      ['前端、原型与错误', '同轮同步正式合同、模拟样例、消费者', '同步合同、样例和使用方'],
      null,
      ['字段与主路径修复', '禁止临时 SQL、页面脚本或其他服务旁路写表', '禁止绕过正式入口写表'],
    ],
    links: [['接口与数据', DEV_INTEGRATION_ROUTE]],
  },
  {
    id: 'design',
    group: 'implementation',
    label: '页面与交互',
    skill: 'plush-page-design-governance',
    topic: 'understand',
    node: 'design',
    cells: [
      ['前端、原型与错误', '同权限任务的核心信息、动作、追踪和结果两端一致', '同权限任务两端信息一致'],
      null,
      ['前端、原型与错误', '禁止折叠正文或整表', '禁止折叠正文或整表'],
    ],
    links: [['设计与组件', DEV_UI_DESIGN_ROUTE]],
  },
  {
    id: 'workbench-reading',
    group: 'implementation',
    label: '全项目可读性',
    aliases: '控制台可读性 人类友好 人类可读 AI 可读 机器可读',
    skill: 'plush-workbench-visualization',
    topic: 'visual-review',
    node: 'verify',
    cells: [
      ['前端、原型与错误', '凡是给人看的信息都要便于理解和查证', '人看结论与风险，需要时查明细，AI 按同一来源核验'],
      null,
      ['前端、原型与错误', '禁止让人解读机器输出才能判断', '不靠原始数据堆砌说明，不从界面文案推断事实'],
    ],
    links: [['链路实测', DEV_BUSINESS_CHAIN_AUDIT_ROUTE]],
  },
]

function indexRules(source) {
  const lines = source.split(/\r?\n/u)
  const headings = extractMarkdownHeadings(source, [2, 3], { includeSourceLine: true })
  return headings.flatMap(({ id, title, sourceLine }, index) =>
    lines
      .slice(sourceLine, headings[index + 1]?.sourceLine)
      .flatMap((line, offset) =>
        line.startsWith('- ') ? [{ heading: title, id, line: sourceLine + offset + 1, text: line.slice(2) }] : []
      )
  )
}

export function buildProjectRules(source, skills) {
  const paragraphs = indexRules(source)
  return entries.map((entry) => {
    const skill = skills.find(({ name }) => name === entry.skill)
    const topic = skill?.topics.find(({ id }) => id === entry.topic)
    const node = topic?.nodes.find(({ id }) => id === entry.node)
    const branches =
      topic?.check.status === 'ok' && node
        ? topic.edges
            .filter(({ from }) => from === node.id)
            .map(({ condition, to }) => ({
              condition,
              target: topic.nodes.find((step) => step.id === to),
              stop: topic.stopIds.includes(to),
            }))
        : []
    const cells = entry.cells.map((cell, index) => {
      if (!cell) return null
      const [heading, phrase, label, extra, extraHeading = heading] = cell
      const locate = (section, quote) => paragraphs.filter((p) => p.heading === section && p.text.includes(quote))
      const matches = [locate(heading, phrase)]
      if (extra) matches.push(locate(extraHeading, extra))
      const missing = matches.some((list) => list.length !== 1)
      return {
        ...ruleColumns[index],
        label: missing ? '原文需核对' : label,
        missing,
        heading,
        sources: missing ? [] : matches.flat(),
      }
    })
    const sources = [
      ...new Map(cells.flatMap((cell) => cell?.sources || []).map((line) => [line.line, line])).values(),
    ]
    const mismatch =
      entry.id === 'migration' &&
      !branches.some(
        ({ condition, target }) =>
          condition === '常规变更或风险计划已确认' &&
          target?.id === 'confirm' &&
          node.operation.includes('常规结构变更自动继续')
      )
    const issue = cells.some((cell) => cell?.missing) || mismatch || !branches.length
    if (mismatch && node && !cells[0].missing) cells[0].label = '自动执行条件需核对'
    // A destination lets the reader inspect or register an object. It is
    // never proof of an execution. Only the migration client supplies a receipt.
    const [[label, to], ...references] = entry.links
    const destination = { label, to, purpose: to === DEV_PRODUCT_CORE_ROUTE ? '登记' : '查阅' }
    const search = [
      ...entry.links.map(([name]) => name),
      destination.purpose,
      entry.label,
      entry.aliases,
      entry.skill,
      skill?.title,
      topic?.title,
      node?.label,
      ...cells.map((cell) => cell?.label),
      ...sources.map(({ text, heading }) => `${heading} ${stripMarkdownHeading(text)}`),
      ...branches.map(({ condition }) => condition),
    ]
      .join(' ')
      .toLowerCase()
    return {
      ...entry,
      cells,
      sources,
      skill,
      topic,
      node,
      branches,
      mismatch,
      issue,
      search,
      destination,
      references,
    }
  })
}

export function filterProjectRules(rows, filter, keyword) {
  const terms = keyword.trim().toLowerCase().split(/\s+/u).filter(Boolean)
  return rows.filter(
    (row) =>
      (!filter || (filter === 'issues' ? row.issue : row.group === filter)) &&
      terms.every((term) => row.search.includes(term))
  )
}

// Only link to a verified node. The Skill page otherwise falls back to its
// first topic, which would make a broken association look valid.
export function projectRuleSkillLocation(row, step = row.node?.id) {
  if (!row.skill || !row.branches.length || !row.topic?.nodes.some(({ id }) => id === step)) return null
  const params = new URLSearchParams({ skill: row.skill.name, topic: row.topic.id, step })
  return `${DEV_PROJECT_SKILLS_ROUTE}?${params}`
}
