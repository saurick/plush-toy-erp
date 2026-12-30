import { useMemo, useState } from 'react'
import { Button } from 'antd'
import { AppMatrixTable } from '@/common/components/table/AppReadTable.jsx'
import { buildResponsibilityGraph } from '../config/devRoleResponsibilities.mjs'
import { downloadCSVRows } from '../../erp/utils/csvExport.mjs'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { WorkbenchEmpty, WorkbenchSection } from './WorkbenchPattern.jsx'

export function exportTaskResponsibilityMatrix({ scope, rows, roles }, roleLabel) {
  downloadCSVRows({
    filename: `岗位办理责任矩阵-${scope === 'all' ? '全部业务范围' : scope}.csv`,
    rows: [
      ['办理事项', '业务范围', ...roles.map(roleLabel)],
      ...rows.map((row) => [
        row.label, row.group, ...roles.map((role) => row.roleKeys.includes(role) ? '登记办理' : ''),
      ]),
    ],
  })
}

function DutyTable({ roles, roleLabel, children }) {
  const [hovered, setHovered] = useState(null)
  const [focused, setFocused] = useState(null)
  const activeRole = hovered ?? focused
  const roleAt = (target) => {
    const cell = target.closest('th, td')
    return cell && cell.cellIndex >= 2 ? roles[cell.cellIndex - 2] : null
  }
  return (
    <AppMatrixTable
      className="erp-dev-tool-table erp-dev-permission-matrix__table"
      data-role-compare={roles.length > 1 || undefined}
      style={{ '--duty-role-count': roles.length }}
      aria-label="岗位与办理事项"
      onMouseOver={(event) => setHovered(roleAt(event.target))}
      onMouseLeave={() => setHovered(null)}
      onFocus={(event) => {
        setHovered(null)
        setFocused(roleAt(event.target))
      }}
      onBlur={() => setFocused(null)}
    >
      <colgroup>
        <col />
        <col />
        {roles.map((role) => <col key={role} data-active={role === activeRole || undefined} />)}
      </colgroup>
      <thead>
        <tr>
          <th scope="col">办理事项</th>
          <th scope="col">业务范围</th>
          {roles.map((role) => (
            <th key={role} scope="col" data-active={role === activeRole || undefined}>{roleLabel(role)}</th>
          ))}
        </tr>
      </thead>
      {children}
    </AppMatrixTable>
  )
}

export default function DevTaskResponsibilityMatrix({
  view, graphView, missingRole, roleLabel, selectedRole, selectedAction, onCell, onClear, tableRef, onTableScroll,
}) {
  const needsScope = graphView && view.role === 'all' && view.scope === 'all'
  const graph = useMemo(
    () => graphView && !needsScope && view.rows.length ? buildResponsibilityGraph(view, roleLabel) : null,
    [graphView, needsScope, view, roleLabel],
  )
  const openDutyNode = (id, opener = document.activeElement) => {
    const point = graph.nodes.find((node) => node.id === id)
    const row = view.rows.find(({ key }) => key === point?.data['duty-action'])
    if (row) onCell(point.data['duty-role'], row, opener)
  }
  return (
    <WorkbenchSection
      title={graphView ? '岗位职责图' : '岗位办理责任矩阵'}
      description={graphView
        ? '选择事项可核对办理条件、结果交接和权限依据。'
        : '点击「办理」查看条件、交接和权限依据。空白表示该岗位未登记此项职责。'}
      tools={(
        <span className="erp-dev-permission-matrix__count" role="status">
          {roleLabel(view.role)} · {view.rows.length} / {view.total} 项职责
        </span>
      )}
    >
      {!view.rows.length ? (
        <WorkbenchEmpty
          title={missingRole ? '未读到所选岗位' : !view.role ? '请选择岗位' : view.total ? '没有匹配的职责' : '当前岗位暂无登记的职责'}
          action={view.total ? <Button onClick={onClear}>清除筛选</Button> : null}
        />
      ) : needsScope ? (
        <WorkbenchEmpty title="请选择一个业务范围或岗位后查看职责图" />
      ) : graph ? (
        <DiagramViewer
          notation={graph.notation}
          responsive
          graph={graph}
          label="岗位与办理事项关系"
          interactiveNodes={graph.nodes}
          selectedNodeId={graph.ids.get(`duty/${selectedRole}/${selectedAction}`)}
          onNodeSelect={openDutyNode}
          onFullscreenNodeOpen={openDutyNode}
        />
      ) : (
        /* eslint-disable jsx-a11y/no-noninteractive-tabindex -- 窄屏矩阵支持键盘滚动。 */
        <div
          className="erp-dev-tool-table-wrap erp-dev-permission-matrix__scroll"
          role="region"
          aria-label="可滚动的岗位办理责任矩阵"
          tabIndex={0}
          ref={tableRef}
          onScroll={onTableScroll}
        >
          {/* eslint-enable jsx-a11y/no-noninteractive-tabindex */}
          <DutyTable roles={view.roles} roleLabel={roleLabel}>
            <tbody>
              {view.rows.map((row) => (
                <tr key={row.key} data-duty-row={row.key}>
                  <th scope="row">{row.label}</th>
                  <td>{row.group}</td>
                  {view.roles.map((role) => (
                    <td key={role}>
                      {row.roleKeys.includes(role) ? (
                        <Button
                          size="small"
                          color="primary"
                          variant="filled"
                          aria-haspopup="dialog"
                          aria-label={`查看 ${roleLabel(role)} ${row.label}`}
                          data-duty-role={role}
                          data-duty-action={row.key}
                          aria-pressed={row.key === selectedAction && role === selectedRole}
                          onClick={(event) => onCell(role, row, event.currentTarget)}
                        >
                          办理
                        </Button>
                      ) : null}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </DutyTable>
        </div>
      )}
    </WorkbenchSection>
  )
}
