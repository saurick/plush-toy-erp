import React, { forwardRef, useRef } from 'react'
import { PlusOutlined } from '@ant-design/icons'
import { Button, Popover } from 'antd'
import BusinessActionTooltip from './BusinessActionTooltip.jsx'
import './businessFormSections.css'
import { useTableStickyToolbar } from '@/common/components/table/TableStickyHeader.jsx'
import { BusinessLineEditorActionHost, useBusinessLineEditor } from './BusinessLineEditor.jsx'

function classNames(...values) {
  return values.filter(Boolean).join(' ')
}

export function BusinessLineItemsAddButton({
  addLabel = '添加明细',
  addDisabled = false,
  disabledReason,
  addButtonProps,
  onAdd,
}) {
  if (!onAdd) return null

  const button = (
    <Button
      {...addButtonProps}
      icon={<PlusOutlined aria-hidden="true" />}
      aria-label={addLabel}
      className="erp-line-items-form__add-button"
      disabled={addDisabled}
      onClick={onAdd}
    >
      {addLabel}
    </Button>
  )
  return addDisabled && disabledReason ? (
    <BusinessActionTooltip disabled disabledReason={disabledReason}>{button}</BusinessActionTooltip>
  ) : button
}

export function BusinessLineItemsHeader({ title, description, notice, children, groupCount, groupActions, scrollControls = false }) {
  const editor = useBusinessLineEditor()
  const headerRef = useRef(null)
  const hasToolbar = Boolean(groupActions || scrollControls || children)
  useTableStickyToolbar(headerRef, Boolean(groupActions || scrollControls), 'var(--erp-form-reading-top, 0px)')
  return (
    <>
      <div ref={headerRef} className={classNames(editor && 'erp-line-editor__heading', title && 'erp-business-form-heading', 'erp-sales-order-lines-form__head')} data-line-items-title={title ? 'true' : 'false'} data-line-items-toolbar={hasToolbar ? 'true' : 'false'}>
        <div className="erp-line-items-form__head-identity">
          {title ? (
            <strong role="heading" aria-level={3} tabIndex={-1}>
              {title}
            </strong>
          ) : null}
          {groupCount !== undefined ? <span className="erp-line-items-form__group-count">{groupCount} 组</span> : null}
          {description ? <span className="erp-line-items-form__head-description">{description}</span> : null}
        </div>
        <BusinessLineEditorActionHost />
        {hasToolbar ? (
          <div className="erp-line-items-form__head-actions">
            {groupActions}
            {scrollControls ? <span className="erp-line-items-form__scroll-tools" data-table-scroll-toolbar /> : null}
            {children ? <div className="erp-line-items-form__head-extra-actions">{children}</div> : null}
          </div>
        ) : null}
      </div>
      {notice}
    </>
  )
}

export function BusinessLineAmountDetails({ stats }) {
  const detailsLabel = '金额明细'
  return (
    <Popover
      trigger="click"
      placement="bottomRight"
      title={detailsLabel}
      content={
        <dl className="erp-line-items-form__amount-details">
          {stats.map((stat) => (
            <div key={stat.key}>
              <dt>{stat.label}</dt>
              <dd>
                {stat.value}
                {stat.suffix}
              </dd>
            </div>
          ))}
        </dl>
      }
    >
      <Button>
        {detailsLabel}
      </Button>
    </Popover>
  )
}

function BusinessLineItemsFooter({ summary, stats = [] }, ref) {
  return (
    <div className="erp-line-items-form__footer" ref={ref}>
      {summary ? <div className="erp-line-items-form__footer-summary">{summary}</div> : null}
      {stats.length > 0 ? (
        <div className="erp-line-items-form__stats">
          {stats.map((stat) => (
            <span
              className={classNames(
                'erp-line-items-form__stat',
                stat.emphasis && 'erp-line-items-form__stat--emphasis'
              )}
              key={stat.key}
            >
              {stat.label}
              <strong className="erp-line-items-form__stat-value">
                {stat.value}
              </strong>
              {stat.suffix}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export default forwardRef(BusinessLineItemsFooter)
