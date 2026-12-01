import React from 'react'
import { Button, Tooltip } from 'antd'
import {
  PushpinFilled,
  PushpinOutlined,
} from '@ant-design/icons'
import { Link } from 'react-router-dom'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import {
  DEV_PAGE_TITLE_BY_ROUTE,
  DEV_WORKSPACE_NAV_ITEMS,
} from '../config/devRoutes.mjs'

export default function DevToolTable({
  items,
  ariaLabel = '开发工具清单',
  showGroup = false,
  showAddress = false,
  pinnedRoutes = [],
  onTogglePinned,
  onReset,
  emptyDescription = '没有匹配的工具',
  descriptionLabel = '用来做什么',
}) {
  if (!items.length) {
    return (
      <Empty
        description={emptyDescription}
      >
        {onReset ? <Button onClick={onReset}>清除筛选</Button> : null}
      </Empty>
    )
  }
  return (
    <div className="erp-dev-tool-table-wrap erp-dev-tool-directory">
      <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label={ariaLabel}>
        <thead>
          <tr>
            <th scope="col">工具</th>
            {showGroup ? <th scope="col">所属领域</th> : null}
            <th scope="col">{descriptionLabel}</th>
            {onTogglePinned ? (
              <th scope="col" className="erp-dev-tool-table__pin">
                常用
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const title = item.label || DEV_PAGE_TITLE_BY_ROUTE[item.route] || item.title
            const to = item.route + (item.search || '') + (item.hash || '')
            const pinned = pinnedRoutes.includes(to)
            return (
              <tr key={item.key} data-tool-key={item.key}>
                <th scope="row">
                  <div className="erp-dev-tool-table__identity">
                    <Link to={to}>{title}</Link>
                  </div>
                  {showAddress ? <code className="erp-dev-tool-table__source">{to}</code> : null}
                </th>
                {showGroup ? (
                  <td className="erp-dev-tool-table__group">
                    {
                      DEV_WORKSPACE_NAV_ITEMS.find(
                        (area) => area.key === item.areaKey
                      )?.label
                    }
                  </td>
                ) : null}
                <td>{item.description}</td>
                {onTogglePinned ? (
                  <td className="erp-dev-tool-table__pin">
                    <Tooltip title={pinned ? '取消置顶' : '置顶入口'}>
                      <Button
                        size="small"
                        type="text"
                        icon={pinned ? <PushpinFilled /> : <PushpinOutlined />}
                        aria-label={`${pinned ? '取消置顶' : '置顶'}${title}`}
                        aria-pressed={pinned}
                        onClick={() => onTogglePinned(to)}
                      />
                    </Tooltip>
                  </td>
                ) : null}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
