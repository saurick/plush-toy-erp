import { DEV_PROJECT_SKILLS_ROUTE } from './devRoutes.mjs'

export const VISUALIZATION_DOCUMENT = 'docs/design/可视化表达规范.md'
export const PROJECT_RULES_VIEW = 'rules'
export const PROJECT_RULES_LOCATION = `${DEV_PROJECT_SKILLS_ROUTE}?view=${PROJECT_RULES_VIEW}`
export const AGENT_ROLES_VIEW = 'agent-roles'
export const AGENT_ROLES_LOCATION = `${DEV_PROJECT_SKILLS_ROUTE}?view=${AGENT_ROLES_VIEW}`

export const ENGINEERING_DOCUMENT_VIEWS = [
  { value: PROJECT_RULES_LOCATION, label: '项目规则' },
  { value: DEV_PROJECT_SKILLS_ROUTE, label: '项目 Skill' },
  { value: AGENT_ROLES_LOCATION, label: 'Agent 分工' },
]

export function resolveEngineeringDocumentView(params) {
  if (params.get('view') === PROJECT_RULES_VIEW) return PROJECT_RULES_LOCATION
  if (params.get('view') === AGENT_ROLES_VIEW) {
    return AGENT_ROLES_LOCATION
  }
  return DEV_PROJECT_SKILLS_ROUTE
}

export const VISUALIZATION_DOCUMENT_VIEWS = [
  { value: 'directory', label: '图形目录' },
  { value: 'modeling', label: '建模规范' },
  { value: 'semantics', label: '图例与交互' },
]

export function resolveVisualizationDocumentView(value) {
  return VISUALIZATION_DOCUMENT_VIEWS.find((item) => item.value === value) ?? VISUALIZATION_DOCUMENT_VIEWS[0]
}
