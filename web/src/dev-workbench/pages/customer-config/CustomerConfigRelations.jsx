import { useMemo, useRef, useState } from 'react'
import { Button, Space, Typography } from 'antd'
import AppSelect from '@/common/components/select/AppSelect'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import { DevReadingLink } from '../../components/DevReadingNavigation.jsx'
import DevVisualizationMermaid from '../../components/DevVisualizationMermaid.jsx'
import { WorkbenchFacts, WorkbenchSection } from '../../components/WorkbenchPattern.jsx'
import { DEV_PERMISSION_RELATIONSHIPS_ROUTE } from '../../config/devRoutes.mjs'
import { CONFIG_DIFFERENCE_LABELS } from './customerConfigFieldRows.mjs'
import { FieldValue } from './DiffPanel.jsx'
import { REVIEW_FIELDS } from './navigation.mjs'

const { Text } = Typography

function assignmentGraph(row) {
  const nodes = [
    { key: 'baseline', label: row.defaultLabel ?? row.defaultValue ?? '未登记' },
    { key: 'candidate', label: row.valueLabel ?? row.value ?? '未登记' },
    { key: 'field', label: row.label, summary: row.path },
  ]
  return buildBusinessFlowMermaid({
    direction: 'LR',
    nodes,
    edges: [
      { from: 'baseline', to: 'field', label: '基线', branch: row.difference === 'changed' || row.difference === 'removed' },
      { from: 'candidate', to: 'field', label: `候选 · ${CONFIG_DIFFERENCE_LABELS[row.difference]}` },
    ],
  })
}

export function CustomerConfigRelations({ route, rows, disabled }) {
  const facts = useRef(null)
  const [selected, setSelected] = useState()
  const row = rows.find(({ key }) => key === route.selectedField) ??
    rows.find(({ key }) => key === 'workPoolRoleOverrides.order_review') ??
    rows.find(({ kind }) => kind === 'role') ?? rows[0]
  const options = useMemo(() => rows.map(({ key, label, path }) => ({ value: key, label, path })), [rows])
  const graph = useMemo(() => row && assignmentGraph(row), [row])
  if (!row) return null

  const focusFacts = (node) => {
    setSelected(node)
    facts.current?.focus({ preventScroll: true })
  }
  return (
    <WorkbenchSection
      flat
      title="配置关系图"
      tools={(
        <AppSelect
          aria-label="图中配置项"
          showSearch
          value={row.key}
          disabled={disabled}
          options={options}
          filterOption={(input, option) => [option.label, option.path].some((value) => value.toLocaleLowerCase().includes(input.toLocaleLowerCase()))}
          onChange={(key) => route.selectField(key)}
        />
    )}
    >
      <DevVisualizationMermaid
        chart={graph.chart}
        label="基线与候选配置关系"
        interactiveNodes={graph.nodes}
        interactiveEdges={graph.edges}
        selectedNodeId={selected}
        onNodeSelect={focusFacts}
      />
      <div tabIndex={-1} ref={facts}>
        <WorkbenchFacts items={[
          { label: '配置文件位置', value: <code>{row.path}</code> },
          { label: '基线', value: <FieldValue label={row.defaultLabel} value={row.defaultValue} /> },
          { label: '候选', value: <FieldValue label={row.valueLabel} value={row.value} /> },
        ]}
        />
        <Space wrap>
          <Button onClick={() => route.selectField(row.key, REVIEW_FIELDS)} disabled={disabled}>定位字段</Button>
          {row.roleKey ? (
            <DevReadingLink
              fromLabel="客户配置"
              to={`${DEV_PERMISSION_RELATIONSHIPS_ROUTE}?${new URLSearchParams({ target: row.roleKey, tab: 'details' })}`}
            >
              岗位矩阵
            </DevReadingLink>
          ) : null}
        </Space>
        {row.roleKey ? <p><Text type="secondary">岗位矩阵显示登记的标准分工。候选配置的实际效果还需按所选目标读回核对。</Text></p> : null}
      </div>
    </WorkbenchSection>
  )
}
