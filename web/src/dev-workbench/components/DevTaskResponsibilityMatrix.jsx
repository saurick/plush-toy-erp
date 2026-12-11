import { useMemo } from 'react'
import { Button } from 'antd'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import { downloadCSVRows } from '../../erp/utils/csvExport.mjs'
import DevVisualizationMermaid from './DevVisualizationMermaid.jsx'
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

function buildResponsibilityGraph(view, roleLabel) {
  const nodes = view.roles.map((role) => ({ key: `role/${role}`, label: roleLabel(role) }))
  const actions = view.rows.flatMap((row) => row.roleKeys.map((role) => ({
    key: `duty/${role}/${row.key}`,
    label: row.label,
    accessibleLabel: `查看 ${roleLabel(role)} ${row.label} 的办理要求`,
    data: { 'duty-action': row.key, 'duty-role': role },
  })))
  const graph = buildBusinessFlowMermaid({
    direction: 'LR',
    nodes: [...nodes, ...actions],
    edges: actions.map(({ key, data }) => ({ from: `role/${data['duty-role']}`, to: key })),
  }, { nodeLabelWidth: 32 })
  return { ...graph, nodes: graph.nodes.filter((node) => node.key.startsWith('duty/')) }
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
      flat
      title={graphView ? '岗位职责图' : '岗位办理责任矩阵'}
      description="按登记职责查看参与岗位。选择事项可核对办理条件、结果交接和权限依据。"
    >
      <p className="erp-dev-permission-matrix__count" role="status">
        {roleLabel(view.role)} · {view.rows.length} / {view.total} 项职责
      </p>
      {!view.rows.length ? (
        <WorkbenchEmpty
          title={missingRole ? '未读到所选岗位' : !view.role ? '请选择岗位' : view.total ? '没有匹配的职责' : '当前岗位暂无登记的职责'}
          action={view.total ? <Button onClick={onClear}>清除筛选</Button> : null}
        />
      ) : needsScope ? (
        <WorkbenchEmpty title="请选择一个业务范围或岗位后查看职责图" />
      ) : graph ? (
        <DevVisualizationMermaid
          chart={graph.chart}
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
          <table
            className="erp-dev-tool-table erp-dev-permission-matrix__table"
            data-table-lines="appearance"
            data-role-compare={view.roles.length > 1 || undefined}
            aria-label="岗位与办理事项"
          >
            <thead>
              <tr>
                <th scope="col">办理事项</th>
                <th scope="col">业务范围</th>
                {view.roles.map((role) => <th key={role} scope="col">{roleLabel(role)}</th>)}
              </tr>
            </thead>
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
                          type="link"
                          aria-label={`查看 ${roleLabel(role)} ${row.label}`}
                          data-duty-role={role}
                          data-duty-action={row.key}
                          aria-pressed={row.key === selectedAction && role === selectedRole}
                          onClick={(event) => onCell(role, row, event.currentTarget)}
                        >
                          登记办理
                        </Button>
                      ) : '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </WorkbenchSection>
  )
}
