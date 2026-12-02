import React from 'react'
import { Link } from 'react-router-dom'
import { DevReadingLink } from '../DevReadingNavigation.jsx'
import { WorkbenchFacts } from '../WorkbenchPattern.jsx'
import { buildDevDocsLocation } from '../../pages/devDocsNavigation.mjs'
import { DEV_CUSTOMER_CONFIG_ROUTE, DEV_FLOW_EXPLORER_ROUTE, devFlowExplorerChainURL } from '../../config/devRoutes.mjs'
import { CHAIN_READING_LAYERS } from '../../config/devBusinessChainReading.mjs'

export default function BusinessChainActionContext({ catalog, chain, step, context }) {
  const groups = [
    { label: '上游动作', list: context.upstream },
    { label: '下游动作', list: context.downstream },
  ]
  const tables = new Map([...context.input.tables, ...context.output.tables].map((table) => [table.name, table]))
  const facts = new Map([...context.input.facts, ...context.output.facts].map((fact) => [fact.factKey, fact]))
  return (
    <>
      {groups.map(({ label, list }) => {
        const direct = list.filter(({ status }) => status === 'compatible' || status === 'scheduled')
        const references = list.filter(({ status }) => status === 'related' || status === 'incompatible')
        const renderLink = (item) => (
          <DevReadingLink to={`${DEV_FLOW_EXPLORER_ROUTE}?${new URLSearchParams({ chain: chain.key, step: item.key, panel: 'relations' })}`} fromLabel={step.label}>
            {item.label}
          </DevReadingLink>
        )
        return (
          <section key={label} className="erp-dev-reading-section">
            <h3>{label}</h3>
            {direct.length ? (
              <ul>
                {direct.map(({ step: item, status }) => (
                  <li key={item.key}>
                    {renderLink(item)}
                    <p>
                      {status === 'scheduled'
                        ? '已登记的协同交接，按当前流程条件推进。'
                        : '交接对象状态相符，办理前仍须核对其余前置条件。'}
                    </p>
                    {item.condition ? <p>{item.condition}</p> : null}
                  </li>
                ))}
              </ul>
            ) : <p>没有可按已登记状态直接衔接的动作。</p>}
            {references.length ? (
              <details>
                <summary>同对象相关动作（{references.length}）</summary>
                <ul>
                  {references.map(({ step: item, status }) => (
                    <li key={item.key}>
                      {renderLink(item)}
                      <p>{status === 'incompatible' ? '交接状态和前置状态无法直接衔接。' : '依实际对象核对前置条件或中间动作。'}</p>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </section>
        )
      })}
      {context.handoffs.length ? (
        <section className="erp-dev-reading-section">
          <h3>跨链交接节点</h3>
          <ul>
            {context.handoffs.map(({ edge, layer, incoming, destination }) => {
              const peer = catalog.businessChains.find(({ key }) => key === destination.chainKey)
              const peerNode = peer.nodes.find(({ key }) => key === destination.nodeKey)
              return (
                <li key={edge.key}>
                  <DevReadingLink to={devFlowExplorerChainURL(peer.key, peerNode.key)} fromLabel={step.label}>
                    {incoming ? '来自' : '进入'}{peer.label} · {peerNode.label}
                  </DevReadingLink>
                  <p>{CHAIN_READING_LAYERS.find(({ value }) => value === layer).label} · {edge.label}</p>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}
      <section className="erp-dev-reading-section">
        <h3>单据、记录与数据字典</h3>
        {facts.size ? [...facts.values()].map((fact) => (
          <section key={fact.factKey}>
            <strong>{fact.label}</strong>
            <WorkbenchFacts items={[
              { label: '业务来源', value: fact.sourceDocument },
              { label: '写入真源', value: fact.authority },
              { label: '凭据', value: fact.voucher },
              { label: '纠正', value: fact.correction },
            ]}
            />
          </section>
        )) : null}
        {tables.size ? (
          <ul>
            {[...tables.values()].map((table) => (
              <li key={table.name}>
                <Link target="_blank" rel="noopener noreferrer" to={buildDevDocsLocation({ path: table.document, headingId: table.anchor })}>
                  {table.title} <code>{table.name}</code>
                </Link>
                <p>{table.purpose}</p>
              </li>
            ))}
          </ul>
        ) : <p>此处的业务交接未登记到具体数据表。</p>}
      </section>
      <section className="erp-dev-reading-section">
        <h3>登记场景和代码依据</h3>
        <p>{context.scenarios.map(({ label }) => label).join('、')}</p>
        <DevReadingLink to={`${DEV_FLOW_EXPLORER_ROUTE}?${new URLSearchParams({ chain: chain.key, step: step.key, panel: 'evidence' })}`} fromLabel={step.label}>
          查看本动作的具名用例和结果
        </DevReadingLink>
        <ul>
          {step.sourceRefs.map((source) => <li key={source}><code>{source}</code></li>)}
        </ul>
      </section>
      {context.customerPackages.length ? (
        <section className="erp-dev-reading-section">
          <h3>选择本动作所属流程变体的客户包</h3>
          <ul>
            {context.customerPackages.map(({ overlay, selected }) => (
              <li key={overlay.key}>
                <DevReadingLink to={`${DEV_CUSTOMER_CONFIG_ROUTE}?${new URLSearchParams({ customer: overlay.key, view: 'preflight', section: 'flow' })}`} fromLabel={step.label}>
                  {overlay.label}
                </DevReadingLink>
                <p>{overlay.status === 'draft' ? '工作区草稿' : '工作区候选'} · {selected.map(({ canonicalProcessDefinition }) => canonicalProcessDefinition.label).join('、')}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}
