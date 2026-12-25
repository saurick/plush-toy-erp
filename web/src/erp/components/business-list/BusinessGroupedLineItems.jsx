import React, { useMemo, useState } from 'react'
import { Button, Form, Space } from 'antd'
import { adjacentLineItemRuns } from '../../utils/adjacentLineItemRuns.mjs'
import BusinessLineItemsTable, { BusinessLineItemGroupHeading } from './BusinessLineItemsTable.jsx'
import { BusinessLineItemGroupContext } from './BusinessLineItemGroupContext.js'
import BusinessLineItemGroupControls from './BusinessLineItemGroupControls.jsx'
import useBusinessLineItemGroups from './useBusinessLineItemGroups.js'
import { BusinessLineItemsHeader } from './BusinessLineItemsFooter.jsx'
import BusinessLineEditor from './BusinessLineEditor.jsx'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'

function GroupedLine({ index, identity, form, lineErrors, field, renderRow }) {
  const value = useMemo(() => ({ index: field.name, identity, form, lineErrors }), [field.name, identity, form, lineErrors])
  return <BusinessLineItemGroupContext.Provider value={value}>{renderRow(field, index)}</BusinessLineItemGroupContext.Provider>
}

const GroupedRow = React.memo(GroupedLine)

// 用当前表单比较分组信息，普通数量、单价或备注变化交给本行及合计字段。
export default function BusinessGroupedLineItems(props) {
  const { name = 'items', fields, getGroup } = props
  const changed = (previous, current) => {
    const before = previous[name]
    const after = current[name]
    if (before === after) return false
    return fields.some((field, index) => {
      const left = before?.[field.name]
      const right = after?.[field.name]
      if (left === right) return false
      const a = getGroup(left || {}, field, index)
      const b = getGroup(right || {}, field, index)
      return a.key !== b.key || a.label !== b.label || a.title !== b.title
    })
  }
  return (
    <Form.Item noStyle shouldUpdate={changed}>
      {() => <GroupedTable {...props} />}
    </Form.Item>
  )
}

function GroupedTable({
  fields,
  form,
  name = 'items',
  getGroup,
  children,
  table: Table = BusinessLineItemsTable,
  tableProps,
  columnCount,
  label = tableProps?.label || '明细',
  title,
  description,
  headerActions,
  notice,
}) {
  const { taskBusiness } = useBusinessPageContext() || {}
  const mobile = taskBusiness?.device === 'mobile'
  const [groupView, setGroupView] = useState(false)
  const items = form.getFieldValue(name) || []
  const descriptors = new Map(fields.map((field, index) => [field.name, getGroup(items[field.name] || {}, field, index)]))
  const groups = adjacentLineItemRuns(fields, (field) => descriptors.get(field.name)?.key).map((run) => ({
    ...run,
    id: String(fields[run.start].key),
    indexes: fields.slice(run.start, run.start + run.count).map((field) => field.name),
    descriptor: descriptors.get(fields[run.start].name),
  }))
  const controller = useBusinessLineItemGroups({ form, groups, name })
  const rows = new Map(groups.flatMap((group) => group.indexes.map((index) => [index, group])))
  const headings = new Map(groups.map((group) => [group.start, group]))
  const actionColumns = (tableProps?.columns || []).filter((column) => column.actions).length
  const columns = columnCount ?? ((tableProps?.columns || []).length - actionColumns + (Table === BusinessLineItemsTable ? 1 : Number(Boolean(tableProps?.showSequence))))
  const canGroup = fields.length > 1
  const grouped = canGroup && (mobile || groupView)

  return (
    <BusinessLineEditor className="erp-line-item-groups" rowActions={Table === BusinessLineItemsTable || actionColumns > 0} data-table-scroll-scope ref={controller.rootRef}>
      <Table
        {...tableProps}
        scrollControlsInToolbar
        header={title || fields.length > 0 || headerActions ? (
          <BusinessLineItemsHeader
            title={title}
            description={description}
            notice={notice}
            groupCount={grouped ? groups.length : undefined}
            groupActions={(
              <Space size={4} wrap>
                {!mobile ? <Button type="text" disabled={false} onClick={() => setGroupView((current) => !current)}>{groupView ? '取消归组' : '分组显示'}</Button> : null}
                <BusinessLineItemGroupControls controller={controller} form={form} label={label} />
              </Space>
          )}
            scrollControls
          >
            {headerActions}
          </BusinessLineItemsHeader>
      ) : notice}
      >
        {fields.map((field, index) => {
          const group = rows.get(field.name)
          const heading = headings.get(index)
          return (
            <React.Fragment key={field.key}>
              {grouped && heading ? (
                <BusinessLineItemGroupHeading
                  key="heading"
                  columnCount={columns}
                  count={group.count}
                  controller={controller}
                  groupId={group.id}
                >
                  {group.descriptor?.title || group.descriptor?.label || `第 ${index + 1} 条明细`}
                </BusinessLineItemGroupHeading>
              ) : null}
              <GroupedRow key="row" index={index} field={field} renderRow={children} identity={group.descriptor?.label} form={form} lineErrors={controller.lineErrors} />
            </React.Fragment>
          )
        })}
      </Table>
    </BusinessLineEditor>
  )
}
