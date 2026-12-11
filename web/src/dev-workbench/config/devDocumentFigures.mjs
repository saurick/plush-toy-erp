import { DEV_VISUALIZATION_ROUTE } from './devRoutes.mjs'

export const DOCUMENT_FIGURES = Object.freeze([
  { key: 'erp-layers', path: 'docs/architecture/README.md', anchor: 'six-layers' },
  { key: 'purchase-inbound', path: 'docs/architecture/业务节点驱动规范.md', anchor: 'node-input-execution-output' },
])

export function documentFigureLocation(figure) {
  return { pathname: DEV_VISUALIZATION_ROUTE, search: `?${new URLSearchParams({ figure: figure.key })}` }
}
