import React from 'react'
import { Tag, Typography } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { roleTasks } from '../config/devPermissionReview.mjs'
import { WorkbenchEmpty } from './WorkbenchPattern.jsx'

const { Text } = Typography

export function DevPermissionMobileOverview({ entries, rows }) {
  if (!entries.length)
    { return <WorkbenchEmpty title="暂无可核对的岗位手机入口" /> }
  return (
    <div className="erp-permission-relationship__tab-panel">
      <Text type="secondary">
        手机仅办理已分派且状态允许的任务。入口授权与各事项办理条件分别核对。
      </Text>
      <div className="erp-dev-tool-table-wrap">
        <AppReadTable
          className="erp-dev-tool-table"
          aria-label="手机入口授权"
        >
          <thead>
            <tr>
              <th scope="col">岗位与入口</th>
              <th scope="col">入口授权</th>
              <th scope="col">标准事项</th>
              <th scope="col">手机范围</th>
              <th scope="col">办理权限核对</th>
            </tr>
          </thead>
          <tbody>
            {entries.map(({ key, label, permissionKey, status }) => {
              const tasks = roleTasks(key, rows)
              const count = tasks.length || 1
              return (tasks.length ? tasks : [null]).map((task, index) => {
                const issues = task?.checks.filter(
                  (check) => check.status !== '已生效'
                )
                return (
                  <tr key={`${key}/${task?.key || 'empty'}`}>
                    {!index && (
                      <>
                        <th scope="rowgroup" rowSpan={count}>
                          {label}
                          <br />
                          <Text type="secondary">
                            {permissionKey || '未登记手机任务入口'}
                          </Text>
                        </th>
                        <td rowSpan={count}>
                          <Tag
                            color={status === '已生效' ? 'green' : 'default'}
                          >
                            {status}
                          </Tag>
                        </td>
                      </>
                    )}
                    <td>
                      {task
                        ? [task.group, task.label].join(' · ')
                        : '暂无职责依据'}
                    </td>
                    <td>{task?.mobile || '待核对'}</td>
                    <td>
                      {!task?.checks.length
                        ? '待核对'
                        : issues.length
                          ? issues
                              .map(
                                (check) => `${check.target} · ${check.status}`
                              )
                              .join('、')
                          : '所需功能已授权'}
                    </td>
                  </tr>
                )
              })
            })}
          </tbody>
        </AppReadTable>
      </div>
    </div>
  )
}

export default function DevPermissionNavigationOverview({
  model,
  menu,
  hidden,
  onPage,
  available,
}) {
  const closed = menu.pages.filter((page) => !page.visible)
  const other = menu.pages.filter((page) => page.visible && !page.inMenu)
  const groups = hidden
    ? [
        {
          key: 'closed',
          title: '未开放页面',
          items: closed.map((page) => ({ ...page, pages: [page] })),
        },
      ]
    : [
        ...menu.sections,
        ...(other.length
          ? [
              {
                key: 'other',
                title: '无独立侧栏入口',
                items: [{ key: 'other', label: '关联页面', pages: other }],
              },
            ]
          : []),
      ]
  return (
    <section
      className="erp-permission-navigation"
      aria-label="实际侧栏 / 可用菜单"
    >
      <div className="erp-permission-relationship__section-head">
        <Text strong>
          {model.contextLabel} · {hidden ? '未开放原因' : '菜单与关联页面'}
        </Text>
        {!hidden && (
          <Text type="secondary">
            每页统计跨模块可用功能，同一功能可关联多个页面。
          </Text>
        )}
        {model.modeLabel &&
          !['按业务模块', '系统推荐'].includes(model.modeLabel) && (
            <Tag>{model.modeLabel}</Tag>
          )}
      </div>
      {hidden && !closed.length ? (
        <WorkbenchEmpty title="当前没有未开放页面" />
      ) : null}
      {!hidden && !groups.length ? (
        <WorkbenchEmpty title="当前没有可显示入口" />
      ) : null}
      {groups.map((group) => (
        <article key={group.key} className="erp-permission-navigation__group">
          <div className="erp-permission-navigation__group-head">
            <strong>{group.title}</strong>
            <Text type="secondary">{group.items.length}</Text>
          </div>
          <ul className="erp-permission-navigation__items">
            {group.items.map((entry) => (
              <li key={entry.path || entry.key}>
                <Text strong>{entry.label}</Text>
                <div className="erp-dev-permission-lookups">
                  {entry.pages.length ? (
                    entry.pages.map((page) => {
                      const matches = [...page.keys].filter((key) =>
                        available.has(key)
                      )
                      const title = hidden
                        ? '核对所需权限'
                        : page.history
                          ? page.label
                          : page.label === entry.label
                            ? '查看授权'
                            : page.label
                      return (
                        <React.Fragment key={page.key + page.label}>
                          {hidden && (
                            <Text type="secondary">
                              {page.reasons.join('、')}
                            </Text>
                          )}
                          {page.keys.size ? (
                            <ToolbarButton
                              size="small"
                              onClick={() => onPage(page.key)}
                            >
                              {title}
                              {!hidden && !page.history
                                ? ` · ${matches.length} 项可用`
                                : ''}
                            </ToolbarButton>
                          ) : (
                            <Text type="secondary">
                              {title} · 未登记关联功能
                            </Text>
                          )}
                        </React.Fragment>
                      )
                    })
                  ) : (
                    <Text type="secondary">尚未读取页面依据</Text>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </article>
      ))}
    </section>
  )
}
