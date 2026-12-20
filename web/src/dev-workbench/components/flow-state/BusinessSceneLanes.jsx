import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import { Button } from 'antd'
import { BranchesOutlined, TableOutlined, UserOutlined } from '@ant-design/icons'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import TableScrollRegion from '@/common/components/table/TableScrollRegion.jsx'
import { PRODUCTION_SCENE, sceneLaneConnections, sceneResultSection } from '../../config/devBusinessScenes.mjs'
import { scenePorts } from '../../config/devBusinessComposition.mjs'
import { useWorkbenchDrawerFocus } from '../WorkbenchPattern.jsx'
import './businessSceneLanes.css'

function RoleMatrix({ scene, row, select, detailId }) {
  const sections = scene.routes.map((item) => [
    item,
    ...scene.branches.filter((branch) => branch.branch.at === item.key),
  ])
  return (
    <TableScrollRegion className="erp-scene__scroll" role="region" tabIndex={0} aria-label="岗位与环节对照">
      <table data-table-lines="fixed" className="erp-scene__grid erp-scene__lanes">
        <thead>
          <tr>
            <th scope="col">办理岗位</th>
            {scene.routes.map((item) => (
              <th key={item.key} scope="col">
                {item.title}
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
                        aria-pressed={action === row}
                        aria-controls={detailId}
                        onClick={() => select(item, action)}
                      >
                        {item.branch && <BranchesOutlined aria-hidden="true" />}
                        {action.label}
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

function lanePath(source, target, review, kind) {
  const turn = (source.right + target.left) / 2
  if (review && kind !== 'branch') {
    return {
      d: `M${source.x} ${source.bottom}V${target.y}H${target.left}`,
      x: (source.x + target.left - 7) / 2,
      y: target.y - 8,
    }
  }
  if (Math.abs(source.y - target.y) < 1) {
    return {
      d: `M${source.right} ${source.y}H${target.left}`,
      x: turn - 3.5,
      y: source.y - 8,
    }
  }
  // Separate the manager's rejection from the applicant's withdrawal.
  const end = target.y + (review ? 11 : 0)
  return {
    d: `M${source.right} ${source.y}H${turn}V${end}H${target.left}`,
    x: turn,
    y: (source.y + end) / 2,
    verticalLabel: true,
  }
}

function LanePaths({ links, plan, row }) {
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
        ...lanePath(boxes[link.from.id], boxes[link.to.id], plan, link.kind),
      })))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(board)
    nodes.forEach((node) => observer.observe(node))
    return () => observer.disconnect()
  }, [links, plan])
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

function LaneAction({ scene, section, action, row, plan, select, detailId, composition, column }) {
  const reviewAction = plan && Object.keys(plan).find((key) => plan[key] === action)
  const target = sceneResultSection(scene, section, action, composition)
  const result = target && scenePorts(composition, action, section.check)[1]
  return (
    <div className="erp-lanes__node" style={{ '--lane-column': column }}>
      <button
        type="button"
        className="erp-scene__pick erp-lanes__action"
        aria-label={action.label}
        aria-pressed={action === row}
        aria-controls={detailId}
        data-lane-id={action.id}
        data-review-action={reviewAction}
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
  const [open, setOpen] = useState(false)
  const summaryId = useId()
  const focus = useWorkbenchDrawerFocus()
  const openMatrix = (event) => {
    focus.remember(event.currentTarget)
    setOpen(true)
  }
  const closeMatrix = () => {
    focus.close()
    setOpen(false)
  }
  const production = scene.key === PRODUCTION_SCENE && !section.check
  const current = section.branch?.at || section.key
  const branches = scene.branches.filter((item) => item.branch.at === current)
  const { lanes, plan, previous, next, visible } = group
  const links = production ? sceneLaneConnections(group, composition) : []
  const number = (action) => section.rows.indexOf(action) + 1
  const summary = links.map(({ from, to, label }) => `${number(from)} → ${number(to)} ${label}`).join(' · ')
  const columns = plan ? 3 : visible.length
  function columnFor(action) {
    if (!links.length) return undefined
    if (action === plan?.declined) return 3
    return visible.indexOf(action) + 1
  }
  const scope = section.check ? '校验情形' : production ? '生产环节' : '业务对象'
  const matrixTitle = section.check ? '校验情形岗位分工' : '全链岗位分工'
  return (
    <section className="erp-lanes" aria-label="岗位与环节对照">
      <div className="erp-lanes__routes" role="group" aria-label={scope} data-mainline={production || undefined}>
        {scene.routes.map((item) => (
          <button type="button" key={item.key} aria-label={item.title} aria-pressed={item.key === current} onClick={() => select(item)}>
            {item.title}
          </button>
        ))}
      </div>
      <div className="erp-lanes__heading">
        <strong>{section.title}</strong>
        <span>{section.hint}</span>
        {branches.filter((item) => item !== section).map((item) => (
          <Button key={item.key} type="link" size="small" icon={<BranchesOutlined aria-hidden />} onClick={() => select(item)}>
            {item.title}
          </Button>
        ))}
        {previous && <Button size="small" onClick={() => select(section, previous)}>上一组动作</Button>}
        {next && <Button size="small" onClick={() => select(section, next)}>下一组动作</Button>}
        <Button type="link" size="small" aria-haspopup="dialog" icon={<TableOutlined aria-hidden />} onClick={openMatrix}>
          {matrixTitle}
        </Button>
      </div>
      <div
        className="erp-lanes__board"
        role="group"
        aria-label={`${section.title}岗位泳道`}
        aria-describedby={summary ? summaryId : undefined}
        data-review={plan ? true : undefined}
        data-four={columns === 4 || undefined}
        data-connections={links.length || undefined}
      >
        {links.length > 0 && <LanePaths links={links} plan={plan} row={row} />}
        {lanes.map(({ roles, actions }) => (
          <div className="erp-lanes__lane" key={roles.join('、')} data-system={roles[0] === '系统' || undefined}>
            <strong><UserOutlined aria-hidden />{roles.join('、')}</strong>
            <div className="erp-lanes__track" style={{ '--lane-count': links.length ? columns : actions.length }}>
              {actions.map((action) => (
                <LaneAction
                  key={action.id}
                  column={columnFor(action)}
                  {...{ scene, section, action, row, plan, select, detailId, composition }}
                />
              ))}
            </div>
          </div>
        ))}
        {summary && <div id={summaryId} className="erp-lanes__paths">{summary}</div>}
        {section.check && <div className="erp-lanes__outcome">{row.result}</div>}
      </div>
      <AppDrawer title={matrixTitle} open={open} onClose={closeMatrix} afterOpenChange={focus.afterOpenChange} width="min(1500px, 96vw)">
        {open && (
          <div className="erp-scene">
            <RoleMatrix
              scene={scene}
              row={row}
              detailId={detailId}
              select={(item, action) => {
                select(item, action)
                closeMatrix()
              }}
            />
          </div>
        )}
      </AppDrawer>
    </section>
  )
}
