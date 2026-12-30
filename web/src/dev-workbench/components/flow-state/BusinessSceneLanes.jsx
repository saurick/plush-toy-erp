import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import { BranchesOutlined, UserOutlined } from '@ant-design/icons'
import DiagramNotationHelp from '@/common/components/diagram/DiagramNotationHelp.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import TableScrollRegion from '@/common/components/table/TableScrollRegion.jsx'
import { PRODUCTION_SCENE, sceneLaneConnections, sceneResultSection } from '../../config/devBusinessScenes.mjs'
import { scenePorts } from '../../config/devBusinessComposition.mjs'
import { BpmnFlow } from './TaskSwimlanes.jsx'
import './businessSceneLanes.css'

export function RoleMatrix({ scene, row, select, detailId }) {
  const sections = scene.routes.map((item) => [
    item,
    ...scene.branches.filter((branch) => branch.branch.at === item.key),
  ])
  return (
    <TableScrollRegion useToolbar stickyHeader className="erp-scene__scroll" role="region" tabIndex={0} aria-label="岗位与环节对照">
      <table data-table-lines="fixed" className="erp-scene__grid erp-scene__lanes">
        <thead>
          <tr>
            <th scope="col">办理岗位</th>
            {scene.routes.map((item) => (
              <th key={item.key} scope="col">
                {item.title} · {item.routeLabel}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {scene.roles.map((role) => (
            <tr key={role}>
              <th scope="row">
                <UserOutlined aria-hidden="true" /> {role}
              </th>
              {sections.map((group) => (
                <td key={group[0].key}>
                  {group.map((item) => {
                    const related = item.rows.filter((action) => action.roles.includes(role))
                    if (!related.length) return null
                    return related.map((action) => (
                      <button
                        key={item.key + action.id}
                        type="button"
                        className="erp-scene__pick"
                        data-branch={Boolean(item.branch)}
                        data-route-role={item.routeRole}
                        aria-label={action.label}
                        title={item.routeLabel}
                        aria-pressed={action === row}
                        aria-controls={detailId}
                        onClick={() => select(item, action)}
                      >
                        {item.branch && <BranchesOutlined aria-hidden="true" />}
                        {item.branch && `${item.routeLabel} · `}{action.label}
                      </button>
                    ))
                  })}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScrollRegion>
  )
}

function lanePath(source, target) {
  const turn = (source.right + target.left) / 2
  if (Math.abs(source.y - target.y) < 1) {
    return {
      d: `M${source.right} ${source.y}H${target.left}`,
      x: turn - 3.5,
      y: source.y - 8,
    }
  }
  const end = target.y
  return {
    d: `M${source.right} ${source.y}H${turn}V${end}H${target.left}`,
    x: turn,
    y: (source.y + end) / 2,
    verticalLabel: true,
  }
}

function LanePaths({ links, row }) {
  const svg = useRef(null)
  const marker = useId().replaceAll(':', '')
  const [paths, setPaths] = useState([])
  useLayoutEffect(() => {
    const drawing = svg.current
    const board = drawing.parentElement
    const nodes = [...board.querySelectorAll('[data-lane-id]')]
    const measure = () => {
      const origin = drawing.getBoundingClientRect()
      if (!origin.width) return
      const boxes = {}
      for (const node of nodes) {
        const rect = node.getBoundingClientRect()
        const left = rect.left - origin.left
        const top = rect.top - origin.top
        boxes[node.dataset.laneId] = {
          left,
          right: left + rect.width,
          bottom: top + rect.height,
          x: left + rect.width / 2,
          y: top + rect.height / 2,
        }
      }
      setPaths(links.map((link) => ({
        ...link,
        ...lanePath(boxes[link.from.id], boxes[link.to.id]),
      })))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(board)
    nodes.forEach((node) => observer.observe(node))
    return () => observer.disconnect()
  }, [links])
  return (
    <svg className="erp-scene__wires" ref={svg} aria-hidden="true">
      <defs>
        {['submit', 'branch', 'resume'].map((kind) => (
          <marker key={kind} id={marker + kind} data-kind={kind} markerUnits="userSpaceOnUse" markerWidth="7" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0 0L7 4L0 8Z" />
          </marker>
        ))}
      </defs>
      {paths.map(({ from, to, label, kind, d, x, y, verticalLabel }) => (
        <g key={from.id + to.id} data-kind={kind}>
          <path data-scene-wire={kind} data-active={row === from || row === to || undefined} d={d} markerEnd={`url(#${marker + kind})`} />
          <text x={x} y={y} dominantBaseline={verticalLabel ? 'central' : undefined} textAnchor="middle">{label}</text>
        </g>
      ))}
    </svg>
  )
}

function LaneAction({ scene, section, action, row, select, detailId, composition, column }) {
  const target = sceneResultSection(scene, section, action, composition)
  const result = target && scenePorts(composition, action)[1]
  return (
    <div className="erp-lanes__node" style={{ '--lane-column': column }}>
      <button
        type="button"
        className="erp-scene__pick erp-lanes__action"
        aria-label={action.label}
        aria-pressed={action === row}
        aria-controls={detailId}
        data-lane-id={action.id}
        onClick={() => select(section, action)}
      >
        <span>{section.rows.indexOf(action) + 1}</span>
        <strong>{action.required && '需核对 · '}{action.label}</strong>
      </button>
      {target && (
        <button type="button" className="erp-lanes__result" aria-label={`查看业务对象：${target.title}`} onClick={() => select(target)}>
          {result}
        </button>
      )}
    </div>
  )
}

export default function BusinessSceneLanes({ scene, section, row, select, composition, detailId, group }) {
  const summaryId = useId()
  const production = scene.key === PRODUCTION_SCENE
  const { lanes, plan, previous, next, visible } = group
  const links = production ? sceneLaneConnections(group, composition) : []
  const number = (action) => section.rows.indexOf(action) + 1
  const summary = links.map(({ from, to, label }) => `${number(from)} → ${number(to)} ${label}`).join(' · ')
  // 场景中的审批片段有正式办理顺序。其余矩阵还包含业务对象、过账和纠正，保留原有关系。
  if (production && (plan || section.key === 'exception')) {
    const model = {
      key: section.key,
      nodes: visible.map((action) => ({
        key: action.id,
        label: action.label,
        kind: action === plan?.declined ? 'end' : 'user',
        role: lanes.find((lane) => lane.actions.includes(action)).roles.join('、'),
      })),
      edges: links.map(({ from, to, label }) => ({ from: from.id, to: to.id, label })),
    }
    return (
      <section className="erp-lanes" aria-label="环节交接" data-approval-stage={section.key}>
        <BpmnFlow
          inline
          label={`${section.title}岗位泳道`}
          model={model}
          selectedKey={row.id}
          onSelect={(key) => select(section, visible.find((action) => action.id === key))}
        />
      </section>
    )
  }
  const columns = visible.length
  return (
    <section className="erp-lanes" aria-label="环节交接">
      <div className="erp-lanes__heading">
        <strong>{section.title} · 岗位交接</strong>
        <DiagramNotationHelp notation="association" />
        {previous && <ToolbarButton onClick={() => select(section, previous)}>上一组动作</ToolbarButton>}
        {next && <ToolbarButton onClick={() => select(section, next)}>下一组动作</ToolbarButton>}
      </div>
      <div
        className="erp-lanes__board"
        role="group"
        aria-label={`${section.title}岗位泳道`}
        aria-describedby={summary ? summaryId : undefined}
        data-four={columns === 4 || undefined}
        data-connections={links.length || undefined}
      >
        {links.length > 0 && <LanePaths links={links} row={row} />}
        {lanes.map(({ roles, actions }) => (
          <div className="erp-lanes__lane" key={roles.join('、')} data-system={roles[0] === '系统' || undefined}>
            <strong><UserOutlined aria-hidden />{roles.join('、')}</strong>
            <div className="erp-lanes__track" style={{ '--lane-count': links.length ? columns : actions.length }}>
              {actions.map((action) => (
                <LaneAction
                  key={action.id}
                  column={links.length ? visible.indexOf(action) + 1 : undefined}
                  {...{ scene, section, action, row, select, detailId, composition }}
                />
              ))}
            </div>
          </div>
        ))}
        {summary && <div id={summaryId} className="erp-lanes__paths">{summary}</div>}
      </div>
    </section>
  )
}
