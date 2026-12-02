import React, { useId, useMemo, useRef, useState } from 'react'
import { Button } from 'antd'
import { useSearchParams } from 'react-router-dom'
import { DevReadingLink, DevReadingReturn } from './DevReadingNavigation.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'
import BusinessChainHandoffMap from './flow-state/BusinessChainHandoffMap.jsx'
import { DEV_FLOW_STATE_CATALOG } from '../config/devFlowStateCatalog.mjs'
import { businessChainHandoffDestination, businessChainHandoffs } from '../config/devBusinessChainReading.mjs'
import { DEV_FLOW_EXPLORER_ROUTE, devFlowExplorerChainURL } from '../config/devRoutes.mjs'
import './flow-state/businessChainDesigner.css'

const catalog = DEV_FLOW_STATE_CATALOG
const chains = new Map(catalog.businessChains.map((chain) => [chain.key, chain]))
const chainName = (key) => chains.get(key).label
const directionText = ({ fromChainKey, toChainKey }) => `${chainName(fromChainKey)} → ${chainName(toChainKey)}`

export default function DevHubBusinessMap() {
  const id = useId()
  const trigger = useRef(null)
  const [params, setParams] = useSearchParams()
  const [relationKey, setRelationKey] = useState('')
  const selected = chains.get(params.get('chain'))
  const relations = useMemo(() => selected ? businessChainHandoffs(catalog, selected.key) : [], [selected])
  const relation = relations.find(({ key }) => key === relationKey)
  const destination = relation ? businessChainHandoffDestination(relation, selected.key) : null
  const changeChain = (key) => {
    setRelationKey('')
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (key) next.set('chain', key)
      else next.delete('chain')
      return next
    }, { replace: true })
  }

  return (
    <WorkbenchSection
      title="业务地图"
      flat
      aria-label="业务地图"
      description="按业务领域进入链路，或展开当前链路的直接交接。"
      tools={(
        <DevReadingLink to={`${DEV_FLOW_EXPLORER_ROUTE}?library=all`} fromLabel="业务地图">
          查看节点输入与输出
        </DevReadingLink>
      )}
    >
      <DevReadingReturn />
      {catalog.businessChainOverview.lanes.map(({ key, label, chainKeys }) => (
        <section key={key} aria-label={label} className="erp-dev-hub-map__lane">
          <h3>{label}</h3>
          <div className="erp-dev-hub-map__chains">
            {chainKeys.map((chainKey) => (
              <article key={chainKey} className="erp-dev-hub-map__chain">
                <DevReadingLink to={devFlowExplorerChainURL(chainKey)} fromLabel="业务地图">{chainName(chainKey)}</DevReadingLink>
                <Button
                  size="small"
                  aria-label={`查看${chainName(chainKey)}的上下游`}
                  aria-expanded={selected?.key === chainKey}
                  onClick={(event) => { trigger.current = event.currentTarget; changeChain(chainKey) }}
                >
                  上下游
                </Button>
              </article>
            ))}
          </div>
          {selected && chainKeys.includes(selected.key) ? (
            <section className="erp-dev-hub-map__neighbors" aria-label={`${selected.label}的上下游`}>
              <header>
                <strong>{selected.label}</strong>
                <Button size="small" onClick={() => { changeChain(''); trigger.current?.focus({ preventScroll: true }) }}>收起上下游</Button>
              </header>
              <BusinessChainHandoffMap
                id={id}
                chainKey={selected.key}
                label={chainName}
                directionText={directionText}
                relations={relations}
                relationKey={relation?.key}
                onRelation={setRelationKey}
              />
              {destination ? (
                <DevReadingLink to={devFlowExplorerChainURL(destination.chainKey, destination.nodeKey)} fromLabel="业务地图">
                  {destination.nodeKey ? '查看交接节点' : '进入对方链路'}
                </DevReadingLink>
              ) : null}
            </section>
          ) : null}
        </section>
      ))}
    </WorkbenchSection>
  )
}
