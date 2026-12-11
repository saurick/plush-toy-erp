import React from 'react'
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
  showDetailsHeading = false,
  detailsIdentity,
  evidence,
}) {
  const cardColumns = React.useContext(LineItemCardsContext)
  const group = useBusinessLineItemGroup()
  const [active, setActive] = React.useState(false)
  const errorCount = useBusinessLineItemErrorCount(group?.lineErrors, group?.index ?? index)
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
  const selection = useBusinessLineEditorRow({ actions, rowRef, onFocus: focusProps.onFocusCapture })
  if (cardColumns) { return (
    <section className="erp-task-line-card erp-editable-line-group" aria-label={`第 ${index + 1} 条明细`} data-line-item-index={group?.index} {...focusProps} {...selection.rowProps}>
      <div className="erp-task-line-card__heading"><strong>第 <span className="erp-editable-line-group__number">{index + 1}</span> 条明细</strong>{status}</div>
      <div className="erp-task-line-card__fields">
        {hiddenFields}
        {cells.map((cell, cellIndex) => <div className="erp-task-line-card__field" key={cellIndex}><div className="erp-task-line-card__label">{cardColumns[cellIndex]?.label}{cardColumns[cellIndex]?.required ? <span aria-label="必填"> *</span> : null}</div>{cell}</div>)}
        {children ? <section className="erp-line-item-details" aria-label={detailsLabel}><div className="erp-line-item-details__heading">{detailsLabel}</div><div className="erp-line-item-details__fields" data-field-layout={detailsLayout}>{children}</div></section> : null}
        {evidence}
        {actions ? <div className="erp-task-line-card__actions">{actions}</div> : null}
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
          rowSpan={children ? 2 : 1}
        >
          <BusinessLineEditorRowControls selection={selection} index={index} identity={detailsIdentity || group?.identity} actions={actions}>
            <span className="erp-editable-line-group__number">{index + 1}</span>
          </BusinessLineEditorRowControls>
          {hiddenFields}
        </td>
        {cells.map((cell, cellIndex) => (
          <td className="erp-line-item-table__cell" key={cellIndex}>
            <SelectPresentationContext.Provider value="reference">{cell}</SelectPresentationContext.Provider>
          </td>
        ))}
      </tr>
      {children ? (
        <tr className="erp-line-item-table__details-row">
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
