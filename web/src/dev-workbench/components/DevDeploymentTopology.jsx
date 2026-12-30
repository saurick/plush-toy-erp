import { useState } from 'react'
import { Tag } from 'antd'
import { useLocation } from 'react-router-dom'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import { DEV_DEPLOYMENT_TOPOLOGY } from '../config/devSystemArchitecture.mjs'
import { DEV_DELIVERY_ROUTE } from '../config/devRoutes.mjs'
import { DevReadingLink } from './DevReadingNavigation.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import WorkbenchObject from './WorkbenchObject.jsx'
import { WorkbenchFacts, WorkbenchSection, WorkbenchSectionHeading } from './WorkbenchPattern.jsx'

const graph = buildBusinessFlowMermaid({
  notation: DEV_DEPLOYMENT_TOPOLOGY.notation,
  mainLabel: '部署连接',
  direction: 'LR',
  nodes: DEV_DEPLOYMENT_TOPOLOGY.nodes.map(({ id, label, description, shape }) => ({ key: id, label, summary: description, shape })),
  edges: DEV_DEPLOYMENT_TOPOLOGY.edges,
  groups: DEV_DEPLOYMENT_TOPOLOGY.groups,
}, { nodeLabelWidth: 20 })

const validSha = (value) => /^[a-f0-9]{40}$/u.test(value || '')

export default function DevDeploymentTopology({
  id, target, runtime, publicEntry, verification, operation, stale = false, tools, environmentSearch,
}) {
  const restored = useLocation().state?.flowRestoreFrame?.sourceContext?.deploymentNode
  const [selected, select] = useState(graph.ids.get(restored) ?? graph.ids.get('web'))
  const item = graph.nodes.find(({ id }) => id === selected)
  const definition = DEV_DEPLOYMENT_TOPOLOGY.nodes.find(({ id }) => id === item.key)
  const identity = (value) => validSha(value) ? <code>{value}</code> : '版本待证明'
  const client = { label: '共用 Web 制品', value: identity(runtime?.webSha) }
  const facts = {
    desktop: client,
    mobile: client,
    public: { label: '入口读回', value: stale ? '待重新核对' : publicEntry?.status === 'passed' ? identity(publicEntry.gitSha) : '可达性待证明' },
    web: { label: 'Web 运行版本', value: identity(runtime?.webSha) },
    application: { label: 'Go 运行版本', value: identity(runtime?.serverSha) },
    postgres: { label: '结构版本读回', value: /^\d{14}$/u.test(runtime?.migrationVersion || '') ? <code>{runtime.migrationVersion}</code> : '结构版本待证明' },
    attachments: { label: '附件恢复依据', value: '查配套备份和逐对象恢复回执' },
    backup: { label: '部署回执中的备份', value: !stale && verification?.recovery ? operation?.evidence?.backup?.alias || '已核对' : '恢复点待证明' },
  }
  return (
    <WorkbenchSection
      flat
      id={id}
      tabIndex={id ? -1 : undefined}
      aria-label="部署拓扑"
    >
      <WorkbenchObject
        embedded
        controls={(
          <WorkbenchSectionHeading
            title="部署拓扑"
            tools={(
              <>
                {tools}
                {environmentSearch && target ? (
                  <DevReadingLink
                    buttonType="default"
                    to={`${DEV_DELIVERY_ROUTE}?${environmentSearch}`}
                    fromLabel="版本与环境"
                    captureSourceContext={() => ({ deploymentNode: item.key })}
                  >
                    核对所选环境
                  </DevReadingLink>
                ) : null}
              </>
            )}
            description={<>{target?.shortLabel || '选择目标环境'} {stale ? <Tag>上次读取 · 待核实</Tag> : null}</>}
          />
        )}
        label={definition.label}
        summary={<span><strong>{facts[item.key].label}</strong> · {facts[item.key].value}</span>}
        footer={<span>{definition.description}</span>}
        detail={<WorkbenchFacts layout="rows" items={[{ label: '所选对象', value: definition.label }, facts[item.key], { label: '职责', value: definition.description }]} />}
      >
        <DiagramViewer
          notation={graph.notation}
          responsive
          graph={graph}
          label="ERP 部署服务与存储拓扑"
          interactiveNodes={graph.nodes}
          interactiveEdges={graph.edges}
          selectedNodeId={selected}
          onNodeSelect={select}
        />
      </WorkbenchObject>
    </WorkbenchSection>
  )
}
