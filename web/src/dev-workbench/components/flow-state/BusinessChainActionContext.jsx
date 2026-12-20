import React from 'react'
import {
  ApartmentOutlined, ArrowDownOutlined, ArrowRightOutlined, ArrowUpOutlined,
  AuditOutlined, DatabaseOutlined, LinkOutlined, RightOutlined, StopOutlined,
} from '@ant-design/icons'
import { Link } from 'react-router-dom'
import DiagramNodeIcon from '@/common/components/diagram/DiagramNodeIcon.jsx'
import { diagramNodeType } from '@/common/components/diagram/diagramSemantics.mjs'
import { DevReadingLink } from '../DevReadingNavigation.jsx'
import { WorkbenchFacts } from '../WorkbenchPattern.jsx'
import { buildDevDocsLocation } from '../../pages/devDocsNavigation.mjs'
import { DEV_CUSTOMER_CONFIG_ROUTE, DEV_FLOW_EXPLORER_ROUTE, devFlowExplorerChainURL } from '../../config/devRoutes.mjs'
import { CHAIN_READING_LAYERS } from '../../config/devBusinessChainReading.mjs'

const statusLabels = {
  scheduled: '协同交接',
  compatible: '状态相符',
  incompatible: '状态不符',
  related: '需核对',
}

function ActionLane({ catalog, chain, step, endpoint, list, handoffs, incoming }) {
  const direct = list.filter(({ status }) => status === 'compatible' || status === 'scheduled')
  const references = list.filter(({ status }) => status === 'related' || status === 'incompatible')
  const Direction = incoming ? ArrowUpOutlined : ArrowDownOutlined
  const renderAction = ({ step: item, status }) => (
    <DevReadingLink
      key={item.key}
      title={item.condition || undefined}
      aria-description={statusLabels[status]}
      className="erp-chain-lane__action"
      underline={false}
      to={`${DEV_FLOW_EXPLORER_ROUTE}?${new URLSearchParams({ chain: chain.key, step: item.key, panel: 'relations' })}`}
      fromLabel={step.label}
      aria-label={item.label}
    >
      <span data-connection={status}>
        {status === 'related' ? <LinkOutlined /> : status === 'incompatible' ? <StopOutlined /> : <Direction />}
        {statusLabels[status]}
      </span>
      <strong>{item.label}</strong>
    </DevReadingLink>
  )
  return (
    <section className="erp-chain-lane">
      <h3>{incoming ? '上游动作' : '下游动作'}</h3>
      <div className="erp-chain-lane__port">
        <DiagramNodeIcon type={diagramNodeType(endpoint.node)} />
        {endpoint.node.label}
      </div>
      {direct.length || handoffs.length ? (
        <div className="erp-chain-lane__links">
          {direct.map(renderAction)}
          {handoffs.map(({ edge, layer, destination }) => {
            const peer = catalog.businessChains.find(({ key }) => key === destination.chainKey)
            const peerNode = peer.nodes.find(({ key }) => key === destination.nodeKey)
            const kind = CHAIN_READING_LAYERS.find(({ value }) => value === layer).label
            return (
              <DevReadingLink
                key={edge.key}
                className="erp-chain-lane__action"
                underline={false}
                to={devFlowExplorerChainURL(peer.key, peerNode.key)}
                fromLabel={step.label}
                aria-label={`${incoming ? '来自' : '进入'}${peer.label} · ${peerNode.label}`}
              >
                <span data-connection="cross"><ApartmentOutlined /> 跨链 · {kind}</span>
                <strong>{peerNode.label}</strong>
                <span>{incoming ? '来自' : '进入'}{peer.label}</span>
                <span>{edge.label}</span>
              </DevReadingLink>
            )
          })}
        </div>
      ) : <span className="erp-chain-lane__empty">无直接衔接</span>}
      {references.length === 1 ? references.map(renderAction) : references.length > 1 && (
        <details>
          <summary>同对象相关动作（{references.length}）</summary>
          {references.map(renderAction)}
        </details>
      )}
    </section>
  )
}

export default function BusinessChainActionContext({ catalog, chain, step, context }) {
  const tables = new Map([...context.input.tables, ...context.output.tables].map((table) => [table.name, table]))
  const facts = new Map([...context.input.facts, ...context.output.facts].map((fact) => [fact.factKey, fact]))
  return (
    <>
      <div className="erp-verification-board erp-chain-lanes" role="group" aria-label="上下游交接图">
        <ActionLane catalog={catalog} chain={chain} step={step} endpoint={context.input} list={context.upstream} handoffs={context.handoffs.filter(({ incoming }) => incoming)} incoming />
        {step.ports.outcomeKind === 'requires'
          ? <LinkOutlined aria-label="前置依赖" />
          : <ArrowRightOutlined aria-label="办理流向" />}
        <ActionLane catalog={catalog} chain={chain} step={step} endpoint={context.output} list={context.downstream} handoffs={context.handoffs.filter(({ incoming }) => !incoming)} incoming={false} />
      </div>
      <section className="erp-verification-folds" aria-label="单据、记录与数据字典">
        {[...facts.values()].map((fact) => (
          <details key={fact.factKey}>
            <summary><DiagramNodeIcon type="record" /><strong>{fact.label}</strong><span>凭据与纠正</span><RightOutlined /></summary>
            <WorkbenchFacts items={[
              { label: '业务来源', value: fact.sourceDocument },
              { label: '写入真源', value: fact.authority },
              { label: '凭据', value: fact.voucher },
              { label: '纠正', value: fact.correction },
            ]}
            />
          </details>
        ))}
        <div className="erp-verification-links">
          <DatabaseOutlined aria-label="数据字典" />
          {tables.size ? [...tables.values()].map((table) => (
            <Link key={table.name} target="_blank" rel="noopener noreferrer" title={table.purpose} to={buildDevDocsLocation({ path: table.document, headingId: table.anchor })}>
              {table.title}
            </Link>
          )) : <span>未登记数据表</span>}
        </div>
      </section>
      <div className="erp-verification-links" role="group" aria-label="登记场景">
        <AuditOutlined />
        {context.scenarios.map(({ key, label }) => <span key={key}>{label}</span>)}
        <DevReadingLink to={`${DEV_FLOW_EXPLORER_ROUTE}?${new URLSearchParams({ chain: chain.key, step: step.key, panel: 'evidence' })}`} fromLabel={step.label}>
          查看验证结果
        </DevReadingLink>
      </div>
      {context.customerPackages.map(({ overlay, selected }) => (
        <div key={overlay.key} className="erp-verification-links">
          <DevReadingLink to={`${DEV_CUSTOMER_CONFIG_ROUTE}?${new URLSearchParams({ customer: overlay.key, view: 'preflight', section: 'flow' })}`} fromLabel={step.label}>
            {overlay.label}
          </DevReadingLink>
          <span>{overlay.status === 'draft' ? '工作区草稿' : '工作区候选'} · {selected.map(({ canonicalProcessDefinition }) => canonicalProcessDefinition.label).join('、')}</span>
        </div>
      ))}
    </>
  )
}
