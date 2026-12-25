import { createPortal } from 'react-dom'
import { useMemo, useRef, useState } from 'react'
import { Button, Typography } from 'antd'
import { useWorkbenchPagination } from '@/dev-workbench/config/devPagination.mjs'
import SearchInput from '@/common/components/SearchInput'
import AppPagination from '@/common/components/pagination/AppPagination'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker'
import { mapSourcePathLabel } from '../../config/devCustomerConfig.mjs'
import { WorkbenchEmpty, WorkbenchToolbar } from '../../components/WorkbenchPattern.jsx'
import { CustomerConfigTrace } from './CustomerConfigTrace.jsx'
import { useCustomerConfigCompactTable } from './useCustomerConfigCompactTable.mjs'

const { Text } = Typography

export default function CustomerConfigDeclarationTable({ sources, rows, controlsHost }) {
  const tableStart = useRef(null)
  const [keyword, setKeyword] = useState('')
  const [sourcePath, setSourcePath] = useState('')
  const compact = useCustomerConfigCompactTable()
  const filtered = useMemo(() => {
    const terms = keyword.toLowerCase().split(/\s+/u).filter(Boolean)
    return rows.filter((row) => {
      if (sourcePath && row.sourcePath !== sourcePath) return false
      if (!terms.length) return true
      const searchable = [
        mapSourcePathLabel(row.sourcePath), row.path, row.label, row.value, row.description, ...row.conditions,
      ].join(' ').toLowerCase()
      return terms.every((term) => searchable.includes(term))
    })
  }, [rows, keyword, sourcePath])
  const pagination = useWorkbenchPagination(filtered.length, JSON.stringify([keyword, sourcePath]))
  const { current, pageSize } = pagination
  const pageRows = filtered.slice((current - 1) * pageSize, current * pageSize)
  const groups = sources
    .map((path) => ({ path, rows: pageRows.filter((row) => row.sourcePath === path) }))
    .filter((group) => group.rows.length > 0)

  const controls = (
    <WorkbenchToolbar
      tools={<Text type="secondary" role="status">共 {filtered.length} 项声明</Text>}
    >
      <SearchInput
        className="erp-dev-customer-declaration-search"
        allowClear
        aria-label="搜索配置声明"
        placeholder="搜索配置声明"
        searchHint="可搜索字段、记录条件、声明值和说明"
        value={keyword}
        onSearch={setKeyword}
      />
      {sources.length > 1 ? (
        <FixedFilterPicker
          className="erp-dev-customer-declaration-source"
          label="配置来源"
          emptyLabel="全部配置"
          value={sourcePath}
          options={sources.map((path) => ({ value: path, label: mapSourcePathLabel(path) }))}
          onChange={setSourcePath}
        />
      ) : null}
    </WorkbenchToolbar>
  )
  return (
    <>
      {controlsHost && createPortal(controls, controlsHost)}

      {groups.length ? (
        <>
          <div ref={tableStart} className="erp-dev-tool-table-wrap">
            <table
              role="table"
              className="erp-dev-tool-table erp-dev-customer-review-table erp-dev-customer-declaration-table"
              data-table-lines="appearance"
              data-layout={compact ? 'compact' : undefined}
              aria-label="客户包声明"
            >
              <colgroup><col /><col /><col /><col /></colgroup>
              <thead>
                <tr role="row">
                  <th role="columnheader" scope="col">配置字段</th>
                  <th role="columnheader" scope="col">记录条件</th>
                  <th role="columnheader" scope="col">声明值</th>
                  <th role="columnheader" scope="col">字段含义</th>
                </tr>
              </thead>
              {groups.map((group) => (
                <tbody key={group.path}>
                  <tr role="row" className="erp-dev-customer-declaration-source-row">
                    <th scope="rowgroup" colSpan={4}>{mapSourcePathLabel(group.path)}</th>
                  </tr>
                  {group.rows.map((row) => (
                    <tr role="row" key={row.path}>
                      <th role="rowheader" scope="row">
                        {row.label ? <span>{row.label}</span> : null}
                        <code className={row.label ? 'erp-dev-customer-field-value erp-dev-customer-field-ref' : undefined}>{row.path}</code>
                      </th>
                      <td data-customer-value-label="记录条件">
                        {row.conditions.length ? row.conditions.map((condition) => (
                          <code className="erp-dev-customer-field-value" key={condition}>{condition}</code>
                        )) : '—'}
                      </td>
                      <td data-customer-value-label="声明值">
                        <code className="erp-dev-customer-field-value">{row.value}</code>
                      </td>
                      <td className="erp-dev-customer-declaration-description" data-customer-value-label="字段含义">
                        {row.description || (row.trace ? null : '—')}
                        {row.trace && <CustomerConfigTrace trace={row.trace} />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          <AppPagination
            aria-label="声明表格分页"
            {...pagination}
            onChange={(nextPage, size) => {
              pagination.onChange(nextPage, size)
              tableStart.current?.scrollIntoView({ block: 'start' })
            }}
          />
        </>
      ) : (
        <WorkbenchEmpty
          title="没有匹配的配置字段"
          action={keyword || sourcePath ? (
            <Button
              onClick={() => {
                setKeyword('')
                setSourcePath('')
              }}
            >
              清除筛选
            </Button>
          ) : null}
        />
      )}
    </>
  )
}
