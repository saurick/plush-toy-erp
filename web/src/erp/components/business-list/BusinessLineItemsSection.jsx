import React from 'react'
import { Form } from 'antd'
import { BusinessLineItemsEmpty } from './BusinessCompactFieldTable.jsx'

import BusinessLineItemsFooter, {
  BusinessLineItemsHeader,
  BusinessLineItemsAddButton,
} from './BusinessLineItemsFooter.jsx'
import BusinessLineItemsTable from './BusinessLineItemsTable.jsx'
import BusinessGroupedLineItems from './BusinessGroupedLineItems.jsx'
import BusinessLineEditor from './BusinessLineEditor.jsx'

function classNames(...values) {
  return values.filter(Boolean).join(' ')
}

export default function BusinessLineItemsSection({
  addLineAriaLabel,
  className,
  columns,
  description,
  emptyDescription = '暂无明细',
  lineControls,
  name = 'items',
  renderBeforeHeader,
  headerActions,
  headerNotice,
  grouping,
  renderRow,
  title,
}) {
  return (
    <section className={classNames('erp-sales-order-lines-form', 'erp-line-editor-surface', className)} data-table-scroll-scope>
      <Form.List name={name}>
        {(fields, operations, meta) => {
          const context = { fields, ...operations, meta }
          const { stats, ...addProps } = lineControls(context)
          const actions = (
            <>
              {headerActions}
              <BusinessLineItemsAddButton {...addProps} />
            </>
          )

          const header = (
            <BusinessLineItemsHeader title={title} description={description} notice={headerNotice} scrollControls>
              {actions}
            </BusinessLineItemsHeader>
          )

          return (
            <>
              {renderBeforeHeader ? renderBeforeHeader(context) : null}
              {grouping && fields.length > 0 ? (
                <BusinessGroupedLineItems
                  title={title}
                  description={description}
                  notice={headerNotice}
                  headerActions={actions}
                  fields={fields}
                  form={grouping.form}
                  getGroup={grouping.getGroup}
                  name={name}
                  tableProps={{ columns, label: addLineAriaLabel || title }}
                >
                  {(field, index) => renderRow({ ...context, field, index })}
                </BusinessGroupedLineItems>
              ) : (
                <BusinessLineEditor>
                  {fields.length === 0 ? (
                    <>
                      {header}
                      <BusinessLineItemsEmpty>{emptyDescription}</BusinessLineItemsEmpty>
                    </>
                  ) : (
                    <BusinessLineItemsTable header={header} columns={columns} label={addLineAriaLabel || title} scrollControlsInToolbar>
                      {fields.map((field, index) => renderRow({ ...context, field, index }))}
                    </BusinessLineItemsTable>
                  )}
                </BusinessLineEditor>
              )}
              <BusinessLineItemsFooter stats={stats} />
            </>
          )
        }}
      </Form.List>
    </section>
  )
}
