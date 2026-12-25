import { useMemo, useRef, useState } from 'react'
import { Button, Space, Tag, Typography } from 'antd'
import AppSelect from '@/common/components/select/AppSelect'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import { DevReadingLink } from '../../components/DevReadingNavigation.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { WorkbenchFacts, WorkbenchSection } from '../../components/WorkbenchPattern.jsx'
import { DEV_PERMISSION_RELATIONSHIPS_ROUTE } from '../../config/devRoutes.mjs'
import { CONFIG_DIFFERENCE_LABELS, CONFIG_FIELD_KEY_LABEL, PREVIEW_VALUE_COLUMN } from './customerConfigFieldRows.mjs'
import { CustomerConfigTrace } from './CustomerConfigTrace.jsx'
import { REVIEW_FIELDS } from './navigation.mjs'

const { Text } = Typography

function fieldText(value) {
  return typeof value === 'string' && value.trim() ? value : JSON.stringify(value)
}

export function FieldValue({ label, value }) {
  return (
    <>
      {label ? <span>{label}</span> : null}
      {value !== undefined ? (
        <code className="erp-dev-customer-field-value">
          {fieldText(value)}
        </code>
      ) : !label ? <Text type="secondary">未声明</Text> : null}
    </>
  )
}

export function previewLabel(row) {
  return row.overridden ? row.valueLabel : row.value === undefined ? undefined : '沿用系统默认'
}

function assignmentGraph(row) {
  const nodes = [
    { key: 'baseline', label: row.defaultLabel || fieldText(row.defaultValue) || '未声明' },
    { key: 'candidate', label: row.valueLabel || fieldText(row.value) || '未声明' },
    { key: 'field', label: row.label, summary: row.path },
  ]
  return buildBusinessFlowMermaid({
    mainLabel: '配置关系',
    direction: 'LR',
    nodes,
    edges: [
      { from: 'baseline', to: 'field', label: '基线', branch: row.difference === 'changed' || row.difference === 'removed' },
      { from: 'candidate', to: 'field', label: `候选 · ${CONFIG_DIFFERENCE_LABELS[row.difference]}` },
    ],
  })
}

export function CustomerConfigRelations({ route, rows, baselineSelect }) {
  const row = rows.find(({ key }) => key === route.selectedField) ??
    rows.find(({ key }) => key === 'workPoolRoleOverrides.order_review') ??
    rows.find(({ kind }) => kind === 'role') ?? rows[0]
  const options = useMemo(() => rows.map(({ key, label, path }) => ({ value: key, label, path })), [rows])
  if (!row) return null
  return (
    <CustomerFieldDetail
      key={row.key}
      row={row}
      route={route}
      tools={(
        <Space wrap>
          {baselineSelect}
          <AppSelect
            aria-label="图中配置项"
            showSearch
            value={row.key}
            options={options}
            filterOption={(input, option) => [option.label, option.path].some((value) => value.toLocaleLowerCase().includes(input.toLocaleLowerCase()))}
            onChange={(key) => route.selectField(key)}
          />
        </Space>
      )}
    />
  )
}

export function CustomerFieldDetail({ row, route, tools, baselineColumn }) {
  const facts = useRef(null)
  const [selected, setSelected] = useState()
  const graph = useMemo(() => assignmentGraph(row), [row])
  const focusFacts = (node) => {
    setSelected(node)
    facts.current?.focus({ preventScroll: true })
  }
  const values = (
    <div tabIndex={-1} ref={facts}>
      <WorkbenchFacts
        layout="rows"
        items={[
          ...(baselineColumn ? [{ label: '与基线对比', value: <Tag>{CONFIG_DIFFERENCE_LABELS[row.difference]}</Tag> }] : []),
          { label: CONFIG_FIELD_KEY_LABEL, value: <code>{row.path}</code> },
          ...(row.conditions?.length ? [{ label: '记录条件', value: row.conditions.map(([key, value]) => <div key={key}><code>{key} = {value}</code></div>) }] : []),
          { label: baselineColumn || '基线', inSource: Boolean(baselineColumn), value: <FieldValue label={row.defaultLabel} value={row.defaultValue} /> },
          { label: baselineColumn ? PREVIEW_VALUE_COLUMN : '候选', inSource: Boolean(baselineColumn), value: <FieldValue label={previewLabel(row)} value={row.value} /> },
          ...(baselineColumn ? [{ label: '用途与影响', value: row.description, inSource: true }] : []),
          ...(row.reason ? [{ label: '设置原因', value: row.reason, inSource: Boolean(baselineColumn) }] : []),
        ]}
      />
    </div>
  )
  return (
    <>
      {baselineColumn && values}
      {baselineColumn && row.trace && <CustomerConfigTrace trace={row.trace} />}
      <WorkbenchSection flat title="配置关系图" tools={tools}>
        <DiagramViewer
          notation="association"
          responsive
          graph={graph}
          label="基线与候选配置关系"
          connectionScope={row.key}
          interactiveNodes={graph.nodes}
          interactiveEdges={graph.edges}
          selectedNodeId={selected}
          onNodeSelect={focusFacts}
        />
        {!baselineColumn && values}
        {(route || row.roleKey) && (
          <Space wrap>
            {route && <Button onClick={() => route.selectField(row.key, REVIEW_FIELDS)}>定位字段</Button>}
            {row.roleKey ? (
              <DevReadingLink
                buttonType="default"
                fromLabel="客户配置"
                to={`${DEV_PERMISSION_RELATIONSHIPS_ROUTE}?${new URLSearchParams({ target: row.roleKey, tab: 'details' })}`}
              >
                岗位矩阵
              </DevReadingLink>
            ) : null}
          </Space>
        )}
        {row.roleKey ? <p><Text type="secondary">岗位矩阵显示登记的标准分工。候选配置的实际效果还需按所选目标读回核对。</Text></p> : null}
      </WorkbenchSection>
    </>
  )
}
