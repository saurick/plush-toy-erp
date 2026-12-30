import React from 'react'
import { Button } from 'antd'
import { DownOutlined, RightOutlined } from '@ant-design/icons'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import './businessLineItemCards.css'
import './businessLineItemGroups.css'
import BusinessLineTable, { BusinessLineTableSurface, useBusinessLineTable } from './BusinessLineTable.jsx'
import SelectPresentationContext from '@/common/components/select/SelectPresentationContext.jsx'
import { useBusinessLineItemGroup } from './BusinessLineItemGroupContext.js'
import { useBusinessLineItemErrorCount, useBusinessLineItemGroupErrors } from './useBusinessLineItemGroups.js'
import BusinessLineEditor, { BusinessLineEditorRowControls, useBusinessLineEditor, useBusinessLineEditorRow } from './BusinessLineEditor.jsx'
import { BusinessLineItemsHeader } from './BusinessLineItemsFooter.jsx'

const LineItemCardsContext = React.createContext(null)

export default function BusinessLineItemsTable({ label, ...props }) {
  const editor = useBusinessLineEditor()
  return editor ? <LineItemsTableContent {...props} label={label} /> : (
    <BusinessLineEditor data-table-scroll-scope>
      <LineItemsTableContent {...props} label={label} header={props.header ?? <BusinessLineItemsHeader title={label} scrollControls />} />
    </BusinessLineEditor>
  )
}

function LineItemsTableContent({
  columns,
  desktopColumns = columns,
  children,
  header,
  label = '单据明细',
  scrollControlsInToolbar = false,
}) {
  const { taskBusiness } = useBusinessPageContext() || {}
  const editor = useBusinessLineEditor()
  if (editor?.compact || taskBusiness?.device === 'mobile') return <BusinessLineTableSurface header={header}><LineItemCardsContext.Provider value={columns}><div className="erp-task-line-cards" role="region" aria-label={label}>{children}</div></LineItemCardsContext.Provider></BusinessLineTableSurface>
  return (
    <BusinessLineTable
      header={header}
      label={label}
      columns={[
        { key: 'sequence', label: '序号', width: 'var(--erp-line-item-sequence-width, 44px)', className: 'erp-line-item-table__index' },
        ...desktopColumns,
      ]}
      minWidth={desktopColumns.reduce((total, column) => total + (column.width ?? 0), 44)}
      scrollControlsInToolbar={scrollControlsInToolbar}
    >
      {children}
    </BusinessLineTable>
  )
}

export function BusinessLineItemGroupHeading({ children, columnCount, count, countLabel = '条明细', controller, groupId, standalone = false }) {
  const cardColumns = React.useContext(LineItemCardsContext)
  const table = useBusinessLineTable()
  const errors = useBusinessLineItemGroupErrors(controller).get(groupId) || 0
  const content = (
    <div className="erp-line-item-group-heading">
      <div className="erp-line-item-group-heading__title">{children}</div>
      <span className="erp-line-item-identity-group__count">{count} {countLabel}</span>
      {errors ? <span className="erp-line-item-group-heading__errors">{errors} 项待修改</span> : null}
    </div>
  )
  if (standalone) return content
  if (cardColumns) return <div className="erp-line-item-identity-group">{content}</div>
  return (
    <tbody className="erp-line-item-identity-group">
      <tr><td className="erp-line-item-group-cell" colSpan={table?.columnCount ?? columnCount}>{content}</td></tr>
    </tbody>
  )
}

export function BusinessLineResult({ label, value, emptyLabel }) {
  const empty = value == null || value === ''
  return (
    <output
      aria-label={label}
      aria-live="off"
      className="erp-line-item-result"
      data-empty={empty || undefined}
    >
      {empty ? emptyLabel : value}
    </output>
  )
}

export function BusinessLineItemRow({
  index,
  cells,
  actions,
  hiddenFields,
  children,
  rowRef,
  status,
  detailsLabel = '补充信息',
  detailsLayout,
  collapsibleDetails = false,
  showDetailsHeading = false,
  detailsIdentity,
  evidence,
}) {
  const cardColumns = React.useContext(LineItemCardsContext)
  const group = useBusinessLineItemGroup()
  const [active, setActive] = React.useState(false)
  const errorCount = useBusinessLineItemErrorCount(group?.lineErrors, group?.index ?? index)
  const detailsID = React.useId()
  const [expanded, setExpanded] = React.useState(true)
  const canFold = Boolean(collapsibleDetails && children && !cardColumns)
  const detailsRef = React.useRef(null)
  const [detailsInvalid, setDetailsInvalid] = React.useState(false)
  const visibleDetails = !canFold || expanded
  // 主行短暂缺少数量等输入时不打断连续录入。只在本行有错误时跟踪补充区，修正后依然保持展开。
  React.useLayoutEffect(() => {
    const panel = detailsRef.current
    if (!canFold || !errorCount || !panel) {
      setDetailsInvalid(false)
      return undefined
    }
    const inspect = () => {
      const invalid = Boolean(panel.querySelector('.ant-form-item-has-error'))
      setDetailsInvalid(invalid)
      if (invalid) setExpanded(true)
    }
    inspect()
    const observer = new MutationObserver(inspect)
    observer.observe(panel, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [canFold, errorCount])
  // React focus events include this row's portals without changing section navigation.
  const focusProps = {
    'data-line-active': active ? 'true' : undefined,
    onFocusCapture: (event) => {
      if (event.target.closest?.('.erp-line-editor__action-host')) return
      setActive(true)
    },
    onBlurCapture: (event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setActive(false)
    },
  }
  const selection = useBusinessLineEditorRow({ index, actions, rowRef, onFocus: focusProps.onFocusCapture })
  if (cardColumns) { return (
    <section className="erp-task-line-card erp-editable-line-group" aria-label={`第 ${index + 1} 条明细`} data-line-item-index={group?.index} {...focusProps} {...selection.rowProps}>
      <div className="erp-task-line-card__heading">
        <BusinessLineEditorRowControls selection={selection} index={index} identity={detailsIdentity || group?.identity} actions={actions}>
          <strong>第 <span className="erp-editable-line-group__number">{index + 1}</span> 条明细</strong>
        </BusinessLineEditorRowControls>
        {status}
      </div>
      <div className="erp-task-line-card__fields">
        {hiddenFields}
        {cells.map((cell, cellIndex) => <div className="erp-task-line-card__field" key={cellIndex}><div className="erp-task-line-card__label">{cardColumns[cellIndex]?.label}{cardColumns[cellIndex]?.required ? <span aria-label="必填"> *</span> : null}</div>{cell}</div>)}
        {children ? <section className="erp-line-item-details" aria-label={detailsLabel}><div className="erp-line-item-details__heading">{detailsLabel}</div><div className="erp-line-item-details__fields" data-field-layout={detailsLayout}>{children}</div></section> : null}
        {evidence}
      </div>
    </section>
  ) }
  return (
    <tbody
      className="erp-sales-order-lines-form__row erp-editable-line-group"
      aria-label={`第 ${index + 1} 条明细`}
      data-line-parity={index % 2 ? 'even' : 'odd'}
      data-line-item-index={group?.index}
      {...focusProps}
      {...selection.rowProps}
    >
      <tr className="erp-line-item-table__main-row">
        <td
          className="erp-line-item-table__index erp-editable-line-group__sequence"
          data-has-details={canFold || undefined}
          rowSpan={children && visibleDetails ? 2 : 1}
        >
          <BusinessLineEditorRowControls selection={selection} index={index} identity={detailsIdentity || group?.identity} actions={actions}>
            <span className="erp-editable-line-group__number">{index + 1}</span>
          </BusinessLineEditorRowControls>
          {canFold ? (
            <Button
              data-business-cell-interaction="expand"
              className="erp-line-editor__details-toggle"
              size="small"
              type="text"
              disabled={detailsInvalid}
              title={detailsInvalid ? '请先修正本行资料' : detailsLabel}
              aria-controls={detailsID}
              aria-expanded={visibleDetails}
              aria-label={`${visibleDetails ? '收起' : '展开'}第 ${index + 1} 行资料`}
              icon={visibleDetails ? <DownOutlined /> : <RightOutlined />}
              onClick={() => setExpanded(!expanded)}
            />
          ) : null}
          {hiddenFields}
        </td>
        {cells.map((cell, cellIndex) => (
          <td className="erp-line-item-table__cell" key={cellIndex}>
            <SelectPresentationContext.Provider value="reference">{cell}</SelectPresentationContext.Provider>
          </td>
        ))}
      </tr>
      {children ? (
        <tr className="erp-line-item-table__details-row" ref={detailsRef} id={detailsID} hidden={!visibleDetails}>
          <td colSpan={cells.length} className="erp-line-item-table__more">
            <div className="erp-line-item-supplement">
              <section
                className="erp-line-item-details"
                aria-label={detailsLabel}
              >
                {showDetailsHeading || status || errorCount ? (
                  <div className="erp-line-item-details__heading">
                    {showDetailsHeading ? <span className="erp-line-item-details__label">{detailsLabel}</span> : null}
                    {errorCount ? <span className="erp-line-item-details__errors" role="status">{errorCount} 项待修改</span> : null}
                    {status ? (
                      <span className="erp-line-item-details__status">
                        {status}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                <div className="erp-line-item-details__fields" data-field-layout={detailsLayout}>{children}</div>
              </section>
              {evidence}
            </div>
          </td>
        </tr>
      ) : null}
    </tbody>
  )
}
