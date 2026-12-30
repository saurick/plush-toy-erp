import { createPortal } from 'react-dom'
import { useId, useLayoutEffect, useRef } from 'react'
import { Checkbox, Space, Tag, Typography } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import AppPagination from '@/common/components/pagination/AppPagination.jsx'
import { useWorkbenchTablePage } from '../../config/devPagination.mjs'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import SearchInput from '@/common/components/SearchInput'
import { configRecordRow, CustomerConfigRecord } from './CustomerConfigRecord.jsx'
import { CustomerFieldDetail, FieldValue, previewLabel } from './CustomerConfigRelations.jsx'
import { WorkbenchToolbar } from '../../components/WorkbenchPattern.jsx'
import { CONFIG_DIFFERENCE_LABELS, CONFIG_FIELD_KEY_LABEL, DEFAULT_VALUE_COLUMN, PREVIEW_VALUE_COLUMN } from './customerConfigFieldRows.mjs'
import { useCustomerConfigCompactTable } from './useCustomerConfigCompactTable.mjs'

const { Text } = Typography

export function DiffPanel({ rows, baseline, route, baselineSelect, controlsHost, picked, openKey, onPick, onClose, onFilterChange }) {
  const tableId = useId()
  const compact = useCustomerConfigCompactTable()
  const located = useRef(null)
  const { fieldQuery, fieldScope, selectedField } = route
  const keyword = fieldQuery.toLocaleLowerCase()
  const matches = (row) => !keyword || [row.label, row.key, row.path, ...(row.conditions?.flat() || [])]
    .some((part) => String(part).toLocaleLowerCase().includes(keyword))
  const overrideCount = rows.filter((item) => item.overridden).length
  const changedCount = rows.filter(({ difference }) => difference !== 'same').length
  const selectScope = (scope) => {
    onFilterChange()
    route.selectFieldScope(scope)
  }
  const filterActive = !fieldScope && overrideCount > 0
  const visibleRows = rows.filter((row) => row.key === selectedField || matches(row) && (
    fieldScope === 'changes' ? row.difference !== 'same' : !filterActive || row.overridden
  ))
  const { pagination, pageRows, scrollRef } = useWorkbenchTablePage(
    visibleRows,
    [route.overview?.customerKey, route.baselineKey, fieldQuery, fieldScope, selectedField],
    visibleRows.findIndex((row) => row.key === (selectedField || picked))
  )
  const current = pageRows.find((row) => row.key === openKey)
  const baselineColumn = baseline ? '基线配置值' : DEFAULT_VALUE_COLUMN
  useLayoutEffect(() => {
    if (!selectedField) return
    located.current?.scrollIntoView({ block: 'nearest' })
    located.current?.focus({ preventScroll: true })
  }, [selectedField, fieldQuery, fieldScope])
  const locationHelp = (
    <SupplementalHelp
      toolbar={compact}
      label={CONFIG_FIELD_KEY_LABEL}
      title="怎么按字段键核对配置"
      placement="bottomLeft"
      content={(
        <p>
          <code>moduleStates[].state</code> 里的 <code>[]</code> 表示模块清单中的一条记录。
          按记录条件 <code>moduleKey = production_orders</code> 找到「生产订单」那一条，再查看它的 <code>state</code> 状态字段。
        </p>
      )}
    >
      {compact ? CONFIG_FIELD_KEY_LABEL : null}
    </SupplementalHelp>
  )
  const valueHelp = (
    <SupplementalHelp
      toolbar={compact}
      label="字段取值"
      title="怎么看这两列取值"
      placement="bottomLeft"
      content={<p>这里显示当前工作区的客户包取值。客户没单独设置时，沿用系统默认值。服务器实际生效的值需到目标环境核对。</p>}
    />
  )
  const controls = (
    <WorkbenchToolbar aria-controls={tableId}>
      <SearchInput
        className="erp-dev-customer-field-search"
        allowClear
        value={fieldQuery}
        onFilter={(query) => {
          onFilterChange()
          route.searchFields(query)
        }}
        maxLength={100}
        placeholder="搜索配置字段"
      />
      {baselineSelect}
      {overrideCount > 0 ? (
        <Space size={4}>
          <Checkbox checked={filterActive} onChange={(event) => selectScope(event.target.checked ? '' : 'all')}>
            只看客户单独设置
          </Checkbox>
          <SupplementalHelp
            toolbar
            label="客户单独设置"
            placement="bottomRight"
            content={<p>勾选后只显示为客户明确设置过的字段，值和系统默认一样也会显示。取消勾选可查看全部字段，包括沿用系统默认的项。</p>}
          />
        </Space>
      ) : null}
      <Checkbox checked={fieldScope === 'changes'} onChange={(event) => selectScope(event.target.checked ? 'changes' : 'all')}>
        仅查看差异
      </Checkbox>
      {compact ? valueHelp : null}
      {compact ? locationHelp : null}
    </WorkbenchToolbar>
  )
  const table = (
    <div ref={scrollRef} className="erp-dev-tool-table-wrap erp-dev-tool-table-wrap--paged">
      <AppReadTable
        id={tableId}
        role="table"
        className="erp-dev-tool-table erp-dev-customer-review-table erp-dev-customer-fields"
        data-layout={compact ? 'compact' : undefined}
        aria-label="配置字段及影响"
      >
        <thead>
          <tr role="row">
            <th role="columnheader" scope="col">配置字段</th>
            <th role="columnheader" scope="col" aria-label={CONFIG_FIELD_KEY_LABEL}>
              <Space size={4}>
                <span>{CONFIG_FIELD_KEY_LABEL}</span>
                {compact ? null : locationHelp}
              </Space>
            </th>
            <th role="columnheader" scope="col">{baselineColumn}</th>
            <th role="columnheader" scope="col" aria-label={PREVIEW_VALUE_COLUMN}>
              <Space size={4}>
                <span>{PREVIEW_VALUE_COLUMN}</span>
                {compact ? null : valueHelp}
              </Space>
            </th>
            <th role="columnheader" scope="col">用途与影响</th>
          </tr>
        </thead>
        <tbody>
          {pageRows.map((row) => (
            <tr
              role="row"
              key={row.key}
              {...configRecordRow(current === row, () => onPick(row.key), onClose)}
              aria-current={row.key === picked ? 'location' : undefined}
              ref={row.key === selectedField ? located : undefined}
            >
              <th role="rowheader" scope="row">
                <span>{row.label}</span>
                <div><Tag color={row.difference === 'same' ? 'default' : row.difference === 'removed' ? 'orange' : 'blue'}>{CONFIG_DIFFERENCE_LABELS[row.difference]}</Tag></div>
              </th>
              <td className="erp-dev-customer-field-location" data-customer-value-label={CONFIG_FIELD_KEY_LABEL}>
                <code>{row.path}</code>
                {row.conditions?.length > 0 ? (
                  <div className="erp-dev-customer-field-ref">
                    <span>记录条件</span>
                    <span>
                      {row.conditions.map(([name, value], index) => (
                        <span key={name}>
                          {index > 0 ? ' · ' : null}<code>{name}</code> 为 <code>{value}</code>
                        </span>
                      ))}
                    </span>
                  </div>
                ) : null}
              </td>
              <td data-customer-value-label={baselineColumn}><FieldValue label={row.defaultLabel} value={row.defaultValue} /></td>
              <td data-customer-value-label={PREVIEW_VALUE_COLUMN}><FieldValue label={previewLabel(row)} value={row.value} /></td>
              <td>
                {row.description}
                {row.reason ? <div><Text type="secondary">设置原因 {row.reason}</Text></div> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </AppReadTable>
      {visibleRows.length ? null : <p role="status">没有符合当前条件的配置字段。</p>}
    </div>
  )
  return (
    <>
      {controlsHost && createPortal(controls, controlsHost)}
      <Text type="secondary" role="status">
        显示 {visibleRows.length} 项 · 全部字段差异 {changedCount} 项
      </Text>
      {table}
      {visibleRows.length > 0 && (
        <AppPagination
          aria-label="配置字段分页"
          {...pagination}
          onChange={(page, size) => {
            onClose()
            pagination.onChange(page, size)
          }}
        />
      )}
      <CustomerConfigRecord title={current?.label} onClose={onClose}>
        {current && <CustomerFieldDetail key={current.key} row={current} baselineColumn={baselineColumn} />}
      </CustomerConfigRecord>
    </>
  )
}
