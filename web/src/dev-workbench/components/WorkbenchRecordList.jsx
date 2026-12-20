import { useState } from 'react'
import { Button } from 'antd'
import { EyeOutlined } from '@ant-design/icons'
import { WorkbenchSectionHeading } from './WorkbenchPattern.jsx'
import {
  BusinessDataTable,
  BusinessOperationPanel,
  SelectionActionBar,
  SelectionClearAction,
} from '@/erp/components/business-list/BusinessListLayout.jsx'
import BusinessDetailsModal from '@/erp/components/business-list/BusinessDetailsModal.jsx'

// 记录只由本次查询提供。跨页、换条件和刷新后不把旧对象交给当前操作。
export default function WorkbenchRecordList({
  scope,
  rowKey = 'id', dataSource, columns, pagination, loading, onRow, onChange,
  recordLabel, onOpen, actionLabel = '查看详情', renderActions, filters, tools,
  detailTitle, beforeTable, embeddedTitle, renderControls, chart, ...table
}) {
  const [selection, setSelection] = useState(null)
  const [previousScope, setPreviousScope] = useState(scope)
  const [reading, setReading] = useState(false)
  if (scope !== previousScope) {
    setPreviousScope(scope)
    setSelection(null)
    setReading(false)
  }
  const keyOf = (row) => typeof rowKey === 'function' ? rowKey(row) : row[rowKey]
  const current = !loading && selection != null ? dataSource.find((row) => keyOf(row) === selection) : null
  if (selection != null && !current) {
    setSelection(null)
    setReading(false)
  }
  const label = current && String(recordLabel(current))
  const choose = (row) => {
    setSelection(row ? keyOf(row) : null)
    setReading(false)
  }
  const open = (row, event) => {
    choose(row)
    if (onOpen) onOpen(row, event.currentTarget)
    else setReading(true)
  }
  const selectedCount = current ? 1 : 0
  const embedded = Boolean(embeddedTitle || renderControls)
  const actions = (
    <>
      {(!embedded || current) && <SelectionClearAction compact={embedded} selectedCount={selectedCount} onClear={() => choose(null)} />}
      <Button
        icon={<EyeOutlined aria-hidden />}
        data-business-action-role="view"
        disabled={!current}
        onClick={(event) => open(current, event)}
      >
        {actionLabel}
      </Button>
      {renderActions?.(current)}
    </>
  )
  return (
    <div className={embedded ? 'erp-workbench-stack' : 'erp-workbench-records'} data-table-scroll-scope="">
      {renderControls ? renderControls(chart ? null : actions) : embeddedTitle ? (
        <WorkbenchSectionHeading title={embeddedTitle} description={tools} actions={filters} tools={actions} />
      ) : (
        <BusinessOperationPanel compact commandSummary={filters} actions={tools}>
          <SelectionActionBar embedded selectedCount={selectedCount} selectedLabel={label} selectedItems={current ? [{ label }] : []}>
            {actions}
          </SelectionActionBar>
        </BusinessOperationPanel>
      )}
      {beforeTable}
      {chart || (
        <BusinessDataTable
          {...table}
          rowKey={rowKey}
          columns={columns}
          dataSource={dataSource}
          loading={loading}
          pagination={pagination}
          rowSelection={{
            type: 'radio',
            selectedRowKeys: current ? [keyOf(current)] : [],
            getCheckboxProps: (row) => ({ 'aria-label': `选择${recordLabel(row)}`, disabled: Boolean(loading) }),
            onSelect: choose,
          }}
          onRow={(row, index) => {
            const props = onRow?.(row, index)
            return {
              ...props,
              onClick: (event) => {
                props?.onClick?.(event)
                if (!loading && !event.defaultPrevented && !event.target.closest('input, label, summary')) choose(row)
              },
            }
          }}
          onOpenRecord={!loading ? open : undefined}
          onChange={(...args) => { choose(null); onChange?.(...args) }}
        />
      )}
      {reading && current && (
        <BusinessDetailsModal open title={detailTitle || label} record={current} columns={columns} summaryTitle="记录信息" onClose={() => setReading(false)} />
      )}
    </div>
  )
}
