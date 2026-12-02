import { DEV_BUSINESS_USABILITY_ROUTE, DEV_DOCS_ROUTE, DEV_PROJECT_SKILLS_ROUTE, DEV_VISUALIZATION_ROUTE } from './devRoutes.mjs'

export const VISUALIZATION_DOCUMENT = 'docs/engineering/可视化表达规范.md'
const guidePath = `${DEV_DOCS_ROUTE}?path=${encodeURIComponent(VISUALIZATION_DOCUMENT)}`
export const ENGINEERING_DOCUMENT_VIEWS = [
  { value: 'skills', label: '项目 Skill', to: DEV_PROJECT_SKILLS_ROUTE },
  { value: 'scope', label: '页面说明检查', to: `${DEV_BUSINESS_USABILITY_ROUTE}?view=scope` },
  { value: 'results', label: '说明检查结果', to: `${DEV_BUSINESS_USABILITY_ROUTE}?view=results` },
]
export const VISUALIZATION_DOCUMENT_VIEWS = [
  { value: 'directory', label: '图形目录', to: DEV_VISUALIZATION_ROUTE },
  { value: 'semantics', label: '语义与样式', to: `${guidePath}#visual-semantics` },
  { value: 'interactions', label: '交互规范', to: `${guidePath}#visual-interaction` },
]
