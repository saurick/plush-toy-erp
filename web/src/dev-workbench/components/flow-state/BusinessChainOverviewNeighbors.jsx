import React from 'react'
import { Button } from 'antd'
import BusinessChainHandoffMap from './BusinessChainHandoffMap.jsx'
import { businessChainHandoffPeer } from '../../config/devBusinessChainReading.mjs'

export default function BusinessChainOverviewNeighbors({
  id, panelRef, style, chainKey, chainDefinitions, relations, relationKey, branchKeys, onRelation, onChain, onClose, onFocus,
}) {
  const label = (key) => chainDefinitions.get(key).label
  const picked = relations.find((relation) => relation.key === relationKey)
  const directionText = (relation) => `${label(relation.fromChainKey)} → ${label(relation.toChainKey)}`
  return (
    <section
      ref={panelRef}
      id={id}
      aria-labelledby={`${id}-title`}
      className="erp-chain-design__neighbors"
      style={style}
      onFocus={(event) => onFocus(event.target)}
    >
      <header className="erp-chain-design__neighbors-heading">
        <div>
          <strong id={`${id}-title`}>{label(chainKey)}的上下游</strong>
          <p>{relations.length} 条直接关系</p>
        </div>
        <Button size="small" data-close-overview-neighbors onClick={onClose}>收起上下游</Button>
      </header>
      <BusinessChainHandoffMap
        id={`${id}-graph`}
        chainKey={chainKey}
        label={label}
        directionText={directionText}
        relations={relations}
        branchKeys={branchKeys}
        relationKey={relationKey}
        onRelation={onRelation}
      />
      {picked && (
        <footer className="erp-chain-design__neighbor-selection" data-neighbor-selection>
          <div role="status">
            <strong>{directionText(picked)}</strong>
            <p>{picked.label}</p>
          </div>
          <Button type="primary" size="small" data-neighbor-steps onClick={() => onChain(businessChainHandoffPeer(picked, chainKey))}>
            查看对方步骤
          </Button>
        </footer>
      )}
    </section>
  )
}
