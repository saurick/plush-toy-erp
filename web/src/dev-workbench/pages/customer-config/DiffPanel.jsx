import { createPortal } from 'react-dom'
import { useLayoutEffect, useRef, useState } from 'react'
import { Button, Checkbox, Space, Tag, Typography } from 'antd'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import SearchInput from '@/common/components/SearchInput'
import WorkbenchObject from '../../components/WorkbenchObject.jsx'
import { WorkbenchToolbar, WorkbenchFacts } from '../../components/WorkbenchPattern.jsx'
import { CONFIG_DIFFERENCE_LABELS, CONFIG_FIELD_KEY_LABEL, DEFAULT_VALUE_COLUMN, PREVIEW_VALUE_COLUMN } from './customerConfigFieldRows.mjs'
import { REVIEW_FIELDS, REVIEW_FLOW } from './navigation.mjs'
import { useCustomerConfigCompactTable } from './useCustomerConfigCompactTable.mjs'

const { Text } = Typography

export function FieldValue({ label, value }) {
  return (
    <>
      {label ? <span>{label}</span> : null}
      {value !== undefined ? (
        <code className="erp-dev-customer-field-value">
          {typeof value === 'string' && value.trim() ? value : JSON.stringify(value)}
        </code>
      ) : !label ? <Text type="secondary">未声明</Text> : null}
    </>
  )
}

export function DiffPanel({ rows, baseline, route, onOpenPreview, controlsHost }) {
  const compact = useCustomerConfigCompactTable()
  const located = useRef(null)
  const { fieldQuery, fieldScope } = route
  const selectedField = route.activeSection === REVIEW_FIELDS ? route.selectedField : ''
  const keyword = fieldQuery.toLocaleLowerCase()
  const matches = (row) => !keyword || [row.label, row.key, row.path, ...(row.conditions?.flat() || [])]
    .some((part) => String(part).toLocaleLowerCase().includes(keyword))
  const overrideCount = rows.filter((item) => item.overridden).length
  const changedCount = rows.filter(({ difference }) => difference !== 'same').length
  const filterActive = !fieldScope && overrideCount > 0
  const visibleRows = rows.filter((row) => row.key === selectedField || matches(row) && (
    fieldScope === 'changes' ? row.difference !== 'same' : !filterActive || row.overridden
  ))
  const [picked, setPicked] = useState('')
  const current = visibleRows.find((row) => row.key === picked) || visibleRows.find((row) => row.key === selectedField) || visibleRows[0]
  const baselineColumn = baseline ? '基线配置值' : DEFAULT_VALUE_COLUMN
  useLayoutEffect(() => {
    setPicked(selectedField)
    if (!selectedField) return
    located.current?.scrollIntoView({ block: 'nearest' })
    located.current?.focus({ preventScroll: true })
  }, [selectedField, fieldQuery, fieldScope])
  const locationHelp = (
    <SupplementalHelp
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
      label="字段取值"
      title="怎么看这两列取值"
      placement="bottomLeft"
      content={<p>这里显示当前工作区的客户包取值。客户没单独设置时，沿用系统默认值。服务器实际生效的值需到目标环境核对。</p>}
    />
  )
  const controls = (
    <>
      <WorkbenchToolbar
        tools={(
          <>
            {overrideCount > 0 ? (
              <Space size={4}>
                <Checkbox checked={filterActive} onChange={(event) => route.selectFieldScope(event.target.checked ? '' : 'all')}>
                  只看客户单独设置
                </Checkbox>
                <SupplementalHelp
                  label="客户单独设置"
                  placement="bottomRight"
                  content={<p>勾选后只显示为客户明确设置过的字段，值和系统默认一样也会显示。取消勾选可查看全部字段，包括沿用系统默认的项。</p>}
                />
              </Space>
            ) : null}
            <Checkbox checked={fieldScope === 'changes'} onChange={(event) => route.selectFieldScope(event.target.checked ? 'changes' : 'all')}>
              仅查看差异
            </Checkbox>
            {onOpenPreview ? <Button onClick={onOpenPreview}>界面预览</Button> : null}
          </>
        )}
      >
        <Space size={4} wrap>
          <SearchInput allowClear value={fieldQuery} onFilter={route.searchFields} maxLength={100} placeholder="搜索配置字段" />
          <Text type="secondary" role="status">
            显示 {visibleRows.length} 项 · 基线差异 {changedCount} 项
          </Text>
          {compact ? valueHelp : null}
          {compact ? locationHelp : null}
        </Space>
      </WorkbenchToolbar>
      {current && (
        <WorkbenchObject
          embedded
          label={current.label}
          summary={<Tag>{CONFIG_DIFFERENCE_LABELS[current.difference]}</Tag>}
          actions={<Button onClick={() => route.selectField(current.key, REVIEW_FLOW)}>配置关系</Button>}
          detail={(
            <WorkbenchFacts
              layout="rows"
              items={[
                { label: CONFIG_FIELD_KEY_LABEL, value: current.path },
                { label: baselineColumn, value: <FieldValue label={current.defaultLabel} value={current.defaultValue} /> },
                { label: PREVIEW_VALUE_COLUMN, value: <FieldValue label={current.valueLabel} value={current.value} /> },
                { label: '用途与影响', value: current.description },
                ...(current.reason ? [{ label: '设置原因', value: current.reason }] : []),
              ]}
            />
          )}
        />
      )}
    </>
  )
  const table = (
    <div className="erp-dev-tool-table-wrap">
      <table
        role="table"
        className="erp-dev-tool-table erp-dev-customer-review-table erp-dev-customer-fields"
        data-table-lines="appearance"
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
          {visibleRows.map((row) => (
            <tr
              role="row"
              key={row.key}
              aria-selected={current === row}
              onClick={() => setPicked(row.key)}
              aria-current={row.key === selectedField ? 'location' : undefined}
              tabIndex={row.key === selectedField ? -1 : undefined}
              ref={row.key === selectedField ? located : undefined}
            >
              <th role="rowheader" scope="row">
                <Button type="link" aria-pressed={current === row} onClick={() => setPicked(row.key)}>{row.label}</Button>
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
              <td data-customer-value-label={PREVIEW_VALUE_COLUMN}><FieldValue label={row.overridden ? row.valueLabel : row.value === undefined ? undefined : '沿用系统默认'} value={row.value} /></td>
              <td>
                {row.description}
                {row.reason ? <div><Text type="secondary">设置原因 {row.reason}</Text></div> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {visibleRows.length ? null : <p role="status">没有符合当前条件的配置字段。</p>}
    </div>
  )
  return controlsHost ? (
    <>{createPortal(controls, controlsHost)}{table}</>
  ) : (
    <section className="erp-workbench-stack" aria-label="配置字段对照">
      {controls}
      {table}
    </section>
  )
}
