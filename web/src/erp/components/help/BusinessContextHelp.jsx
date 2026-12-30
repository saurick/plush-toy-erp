import React from 'react'
import { Tag } from 'antd'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import BusinessLink from '../business-list/BusinessLink.jsx'
import {
  BUSINESS_HELP_TYPE_PRESENTATION,
  BUSINESS_HELP_TYPES,
  getBusinessHelpItem,
} from '../../config/businessUsabilityCatalog.mjs'

export { BusinessLineageEmptyState, useBusinessLineage } from './BusinessLineage.jsx'

// 只展示调用方已核准的去向。未提供去向时，单号保留为可读文本。
export function BusinessSourceDocument({ label, number, to, onClick }) {
  return (
    <>
      {label && <Tag>{label}</Tag>}
      {to ? (
        <BusinessLink
          data-business-cell-interaction="identity"
          className="erp-source-document-link"
          to={to}
          onClick={(event) => {
            event.stopPropagation()
            onClick?.(event)
          }}
        >{number}
        </BusinessLink>
      ) : number}
    </>
  )
}

function ExplanationDetails({ item }) {
  if (!item) return null

  const isFormula = item.type === BUSINESS_HELP_TYPES.FORMULA
  const details = [
    item.source ? { label: '数据来源', value: item.source } : null,
    item.updateRule ? { label: '变化时注意', value: item.updateRule } : null,
    item.example ? { label: '举个例子', value: item.example } : null,
    item.effect ? { label: '会影响什么', value: item.effect } : null,
  ].filter(Boolean)

  return (
    <div className={isFormula ? 'erp-business-help-explanation erp-business-help-explanation--formula' : 'erp-business-help-explanation'}>
      <div className="erp-business-help-explanation__heading">
        {!isFormula && <Tag>{BUSINESS_HELP_TYPE_PRESENTATION[item.type]?.label || '说明'}</Tag>}
        <strong>{item.title}</strong>
      </div>
      {isFormula ? (
        <div className="erp-business-help-formula" role="group" aria-label="计算口径">
          <p>{item.explanation}</p>
        </div>
      ) : <p>{item.explanation}</p>}
      {details.length > 0 ? (
        <dl>
          {details.map((detail) => (
            <React.Fragment key={detail.label}>
              <dt>{detail.label}</dt>
              <dd>{detail.value}</dd>
            </React.Fragment>
          ))}
        </dl>
      ) : null}
    </div>
  )
}

export function BusinessHelpLabel({ label, pageKey = '', itemKey = '', description = '', iconOnly = false, renderContent, width = 420 }) {
  const item = getBusinessHelpItem(pageKey, itemKey)
  if (!item && !description && !renderContent) return iconOnly ? null : label
  return (
    <span className="erp-business-help-label">
      {iconOnly ? null : <span>{label}</span>}
      <SupplementalHelp
        label={label}
        aria-label={`查看${label}说明`}
        width={width}
        className="erp-business-inline-help-trigger"
        popoverClassName="erp-business-inline-help-popover"
        renderContent={(closeHelp) => renderContent ? renderContent(closeHelp) : description ? <p>{description}</p> : <ExplanationDetails item={item} />}
      />
    </span>
  )
}
