import { DEV_BUSINESS_USABILITY_ROUTE, DEV_PROJECT_SKILLS_ROUTE, DEV_VISUALIZATION_ROUTE } from './devRoutes.mjs'

export const VISUALIZATION_DOCUMENT = 'docs/design/可视化表达规范.md'
export const VISUALIZATION_CHOICES_VIEW = 'choose'
export const VISUALIZATION_CHOICES_PATH = `${DEV_VISUALIZATION_ROUTE}?view=${VISUALIZATION_CHOICES_VIEW}`
export const ENGINEERING_DOCUMENT_VIEWS = [
  { value: 'skills', label: '项目 Skill', to: DEV_PROJECT_SKILLS_ROUTE },
  { value: 'scope', label: '页面说明检查', to: `${DEV_BUSINESS_USABILITY_ROUTE}?view=scope` },
  { value: 'results', label: '说明检查结果', to: `${DEV_BUSINESS_USABILITY_ROUTE}?view=results` },
]
export const VISUALIZATION_DOCUMENT_VIEWS = [
  { value: 'directory', label: '图形目录' },
  { value: 'semantics', label: '语义与样式', anchor: 'visual-semantics' },
  { value: 'interactions', label: '交互规范', anchor: 'visual-interaction' },
]

export function resolveVisualizationDocumentView(value) {
  return VISUALIZATION_DOCUMENT_VIEWS.find((item) => item.value === value) ?? VISUALIZATION_DOCUMENT_VIEWS[0]
}
