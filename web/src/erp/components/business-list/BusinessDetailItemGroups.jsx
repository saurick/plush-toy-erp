import React from 'react'
import { adjacentLineItemRuns } from '../../utils/adjacentLineItemRuns.mjs'
import BusinessRowItemCards from './BusinessRowItemCards.jsx'
import { BusinessLineItemsHeader } from './BusinessLineItemsFooter.jsx'
import './businessDetailGroups.css'

export default function BusinessDetailItemGroups({
  config,
  items,
  record,
  startIndex,
  title,
  total,
}) {
  const entries = items.map((item, localIndex) => {
    const index = startIndex + localIndex
    const context = { index, record }
    return {
      item,
      index,
      key: config.getItemKey?.(item, context) ?? item?.id ?? index,
      label: config.getItemLabel?.(item, context) || `明细 ${index + 1}`,
      summary: config.getItemSummary?.(item, context),
      fields: config.getItemFields?.(item, context) || [],
      group: config.getItemGroup(item, context),
    }
  })
  const groups = adjacentLineItemRuns(entries, (entry) => entry.group?.key).map((run) => ({
    id: String(entries[run.start].key),
    label: entries[run.start].group?.title || entries[run.start].group?.label || entries[run.start].label,
    entries: entries.slice(run.start, run.start + run.count),
  }))
  return (
    <div className="erp-business-detail-groups">
      <BusinessLineItemsHeader
        title={title}
        description={`${groups.length} 组${total > items.length ? ' · 本页' : ''}`}
      />
      {groups.map((group) => (
        <section className="erp-business-detail-group" key={group.id}>
          <header className="erp-business-detail-group__heading">
            <h3>{group.label}</h3>
            <span>{group.entries.length} 条</span>
          </header>
          <div className="erp-business-detail-group__items">
            <BusinessRowItemCards
              items={group.entries}
              record={record}
              getItemKey={(entry) => entry.key}
              getItemLabel={(entry) => entry.label}
              getItemSummary={(entry) => entry.summary}
              getItemFields={(entry) => entry.fields}
            />
          </div>
        </section>
      ))}
    </div>
  )
}
