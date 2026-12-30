import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Tag } from 'antd'
import { ToolbarButton as Button } from '@/common/components/ToolbarButton.jsx'
import { WorkbenchNotice } from '../../components/WorkbenchPattern.jsx'
import { BusinessMapToolbar as Toolbar } from '../../components/flow-state/BusinessMapViewSwitch.jsx'
import { ConnectionExampleViewer } from '../../components/DevInteractionExamples.jsx'
import '../../components/flow-state/businessConnectionRules.css'
import { businessConnectionRules as links } from '../../config/devBusinessConnectionRuleSource.mjs'
import { workspaceURL } from '../../config/devModelWorkspace.mjs'
import { ModelTopicDirectory, Split, LinkRow, Slice } from './ModelParts.jsx'

export function Wires({ selected, chain }) {
  const [r, set] = React.useState({})
  const { state } = useLocation()
  const navigate = useNavigate()
  const update = (patch) => set((prev) => ({ ...prev, ...patch }))
  const rule = selected ? links.get(selected) : links.values().next().value
  if (!rule) {
    return (
      <>
        <Toolbar surface />
        <WorkbenchNotice
          title="未读取到该连线规则"
          tone="error"
          action={links.size ? <Button onClick={() => navigate(workspaceURL('connections'), { state, replace: true })}>重选连线规则</Button> : null}
        />
      </>
    )
  }
  const interaction = {
    node: r.point,
    path: rule.paths[r.wire],
    onNode: (point) => update({ point, wire: null }),
    onPath: (path) => update({ wire: rule.paths.indexOf(path), point: null }),
  }
  return (
    <>
      <Toolbar surface>
        <small>核对连接方向、条件、去向与交接对象</small>
      </Toolbar>
      <Split
        left={
          <ModelTopicDirectory
            items={[...links.values()]}
            title="关系类型"
            value={rule.key}
            onPick={(key) => {
              set({})
              navigate(workspaceURL('connections', chain, key), { state, replace: true })
            }}
          />
        }
      >
        <div className="erp-model-stack">
          <div className="erp-model-note">
            <ConnectionExampleViewer key={rule.key} rule={rule} interaction={interaction} />
            <p>{rule.example}</p>
            {interaction.path ? (
              <strong>
                当前连线 {interaction.path.from} → {interaction.path.to} · {interaction.path.label}
              </strong>
            ) : interaction.node ? (
              <strong>当前对象 {interaction.node}</strong>
            ) : (
              <small>点选端点或连线可定位对应关系。</small>
            )}
          </div>
          <Slice title="连接时需说明">
            <div className="erp-model-row">
              {rule.fields.map((f) => (
                <Tag key={f.key}>{f.label}</Tag>
              ))}
            </div>
            {rule.paths.map((p, i) => (
              <LinkRow
                key={i}
                onClick={() => interaction.onPath(p)}
                aria-pressed={interaction.path === p || [p.from, p.to].includes(interaction.node)}
                sub={p.label}
              >
                {p.from} → {p.to}
              </LinkRow>
            ))}
          </Slice>
        </div>
      </Split>
    </>
  )
}
