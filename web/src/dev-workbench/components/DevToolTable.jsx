import React from 'react'
import { Link } from 'react-router-dom'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { DEV_PAGE_TITLE_BY_ROUTE } from '../config/devRoutes.mjs'

export default function DevToolTable({
  items,
  ariaLabel = '开发工具清单',
  emptyDescription = '没有匹配的工具',
}) {
  if (!items.length) {
    return <Empty description={emptyDescription} />
  }
  return (
    <div className="erp-dev-tool-table-wrap erp-dev-tool-directory">
      <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label={ariaLabel}>
        <thead>
          <tr>
            <th scope="col">工具</th>
            <th scope="col">用来做什么</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const title = item.label || DEV_PAGE_TITLE_BY_ROUTE[item.route] || item.title
            const to = item.route + (item.search || '') + (item.hash || '')
            return (
              <tr key={item.key} data-tool-key={item.key}>
                <th scope="row">
                  <div className="erp-dev-tool-table__identity">
                    <Link to={to}>{title}</Link>
                  </div>
                </th>
                <td>{item.description}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
