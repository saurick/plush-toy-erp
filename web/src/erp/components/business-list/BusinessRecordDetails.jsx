import React from 'react'
import { FileTextOutlined } from '@ant-design/icons'
import { Descriptions } from 'antd'
import WorkSectionHeading from '../WorkSectionHeading.jsx'
import { resolveBusinessDetailCopyText, resolveBusinessTableCopyLabel } from '../../utils/businessTableCopy.mjs'
import { getWorkflowTaskSourceNo } from '../../utils/dashboardTaskDisplay.mjs'
import { isTerminalWorkflowTask } from '../../utils/workflowTaskLifecycle.mjs'
import { getColumnLabel } from './ColumnOrderModal.jsx'
import { BusinessCopyField } from './BusinessCopyButton.jsx'
import { visibleDetailValue } from './BusinessRowItemCards.jsx'

function readDataIndex(record, dataIndex) {
  if (Array.isArray(dataIndex)) {
    return dataIndex.reduce((current, key) => current?.[key], record)
  }
  if (typeof dataIndex === 'string' && dataIndex.includes('.')) {
    return dataIndex.split('.').reduce((current, key) => current?.[key], record)
  }
  return dataIndex ? record?.[dataIndex] : undefined
}

function detailValue(column, record) {
  if (typeof column.detailValue === 'function') {
    return column.detailValue(record)
  }
  if (typeof column.exportValue === 'function') {
    return column.exportValue(record)
  }
  const rawValue = readDataIndex(record, column.dataIndex)
  if (typeof column.render === 'function') {
    return column.render(rawValue, record)
  }
  return rawValue
}

export default function BusinessRecordDetails({ columns = [], record, column = { xs: 1, sm: 2, lg: 3 }, presentation = 'desktop', title = '本次业务资料', task, overviewTask, inTaskInformation = false }) {
  const taskPresentation = presentation === 'mobile-task'
  if (taskPresentation && !record) return <span>无</span>
  const sourceNo = taskPresentation && record?.id && task?.source_id === record.id ? getWorkflowTaskSourceNo(task) : ''
  const detailColumns = columns.filter(
    (column) =>
      column &&
      column.hidden !== true &&
      column.hiddenByEffectiveFieldPolicy !== true &&
      column.detailHidden !== true &&
      !(sourceNo && column.taskDetailRole === 'identity' && readDataIndex(record, column.dataIndex) === sourceNo) &&
      getColumnLabel(column)
  )

  const items = detailColumns.map((column, index) => {
          const columnLabel = getColumnLabel(column)
          const label = column.detailLabel?.(record) || columnLabel
          const key =
            column.key ||
            (Array.isArray(column.dataIndex)
              ? column.dataIndex.join('.')
              : column.dataIndex) ||
            `${columnLabel}-${index}`
          const value = visibleDetailValue(taskPresentation && column.taskDetailValue
            ? column.taskDetailValue(record || {}, task, overviewTask)
            : detailValue(column, record || {}))
          const copyText = resolveBusinessDetailCopyText(column, record)
          const empty = taskPresentation && typeof value === 'string' && (!value.trim() || value === '-') && !copyText
          const emptyValue = taskPresentation
            ? column.taskDetailEmptyValue?.(record || {})
            : null
          return {
            key,
            label,
            role: ['identity', 'status', 'media'].includes(column.taskDetailRole) ? column.taskDetailRole : 'field',
            order: column.taskDetailOrder ?? 100 + index,
            wide: Boolean(emptyValue?.reason) || copyText.length > 24 || (typeof value === 'string' && value.length > 24),
            children: emptyValue?.text ? (
              <>
                <span className="mobile-task-facts__status" data-missing-tone={emptyValue.tone === 'warning' ? 'warning' : 'neutral'}>{emptyValue.text}</span>
                {emptyValue.reason ? <p className="mobile-task-facts__note">{emptyValue.reason}</p> : null}
              </>
            ) : copyText ? (
              <BusinessCopyField label={resolveBusinessTableCopyLabel(column, record)} value={copyText}>
                {value}
              </BusinessCopyField>
            ) : (
              empty ? '无' : value
            ),
          }
        })

  if (taskPresentation) {
    const ordered = items.sort((left, right) => left.order - right.order)
    if (!ordered.length) return <span>无</span>
    const fields = (rows, className, hideLabels = false) => rows.length ? (
      <dl className={className}>
        {rows.map((item) => (
          <div key={item.key} data-field-key={item.key} className={item.wide ? 'mobile-task-facts__field mobile-task-facts__field--wide' : 'mobile-task-facts__field'}>
            <dt className={hideLabels ? 'erp-sr-only' : undefined}>{item.label}</dt>
            <dd>{item.children}</dd>
          </div>
        ))}
      </dl>
    ) : null
    const status = fields(ordered.filter((item) => item.role === 'status'), 'mobile-task-facts__state', true)
    const detailFields = fields(ordered.filter((item) => item.role === 'field'), 'mobile-task-facts__grid')
    const showTitle = !inTaskInformation || isTerminalWorkflowTask(task)
    return (
      <section className="mobile-task-facts" data-layout="compact" aria-label={title}>
        {task && !inTaskInformation ? (
          <WorkSectionHeading className="mobile-task-facts__heading" icon={FileTextOutlined} title={title}>
            {status}
          </WorkSectionHeading>
        ) : showTitle || status ? (
          <div className="mobile-task-facts__heading">
            {showTitle && <h3>{title}</h3>}
            {status}
          </div>
        ) : null}
        {fields(ordered.filter((item) => item.role === 'identity'), 'mobile-task-facts__identity')}
        {detailFields ? (
          <div className="mobile-task-facts__table">
            <div className="mobile-task-facts__column-headings" aria-hidden="true">
              <div className="mobile-task-facts__column-pair"><span>字段</span><span>内容</span></div>
              <div className="mobile-task-facts__column-pair mobile-task-facts__column-pair--wide-only"><span>字段</span><span>内容</span></div>
            </div>
            {detailFields}
          </div>
        ) : null}
        {fields(ordered.filter((item) => item.role === 'media'), 'mobile-task-facts__media')}
      </section>
    )
  }

  return <Descriptions bordered column={column} size="small" items={items.map(({ key, label, children }) => ({ key, label, children }))} />
}
