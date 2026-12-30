import { DEV_PROJECT_SKILLS_ROUTE } from './devRoutes.mjs'

export const VISUALIZATION_DOCUMENT = 'docs/design/可视化表达规范.md'
export const PROJECT_RULES_VIEW = 'rules'
export const PROJECT_RULES_LOCATION = `${DEV_PROJECT_SKILLS_ROUTE}?view=${PROJECT_RULES_VIEW}`
export const AGENT_ROLES_VIEW = 'agent-roles'
export const AGENT_ROLES_LOCATION = `${DEV_PROJECT_SKILLS_ROUTE}?view=${AGENT_ROLES_VIEW}`

export const HARNESS_VIEW = 'harness'
export const HARNESS_LOCATION = `${DEV_PROJECT_SKILLS_ROUTE}?view=${HARNESS_VIEW}`

export const PROJECT_SKILL_VIEWS = [
  { label: '项目 Skill', shortLabel: 'Skill', search: '', keywords: ['Agent Harness', 'AI 工程约束', '工程规范与 Skill', '项目 Skill', 'Project Skills'] },
  { label: '项目规则', shortLabel: '规则', search: `?view=${PROJECT_RULES_VIEW}`, keywords: ['项目规则', 'AGENTS.md', '授权边界'] },
  { label: 'Agent 分工', shortLabel: '分工', search: `?view=${AGENT_ROLES_VIEW}`, keywords: ['子代理', 'Agent 运行与分工'] },
  { label: 'CLI 与门禁映射', shortLabel: 'CLI 与门禁', search: `?view=${HARNESS_VIEW}`, keywords: ['CLI Harness', '软硬约束', '门禁闭环'] },
]

export const VISUALIZATION_DOCUMENT_VIEWS = [
  { value: 'directory', label: '图形目录' },
  { value: 'modeling', label: '建模规范' },
  { value: 'semantics', label: '图例与交互' },
]

export function resolveVisualizationDocumentView(value) {
  return VISUALIZATION_DOCUMENT_VIEWS.find((item) => item.value === value) ?? VISUALIZATION_DOCUMENT_VIEWS[0]
}
