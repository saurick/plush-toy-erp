import React, { useMemo, useState } from 'react'
import { Checkbox } from 'antd'
import { ReadingSwitch } from '../WorkbenchReadingViews.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppTable from '@/common/components/table/AppTable.jsx'
import { PermissionLabel } from '@/common/consts/permissions.generated.mjs'
import WorkbenchObject from '../WorkbenchObject.jsx'
import { WorkbenchEmpty, WorkbenchFacts, WorkbenchSection, WorkbenchSectionHeading, WorkbenchSurface, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { Text } from './FlowStateShared.jsx'
import { approvalGraph, getProcessOwnerPoolLabel } from '../../config/devBpmn.mjs'
import { BpmnFlow } from './TaskSwimlanes.jsx'
import DefinitionSelect from './DefinitionSelect.jsx'
import { buildProcessDefinitionSelectOptions } from '../../pages/devFlowDefinitionSelectOptions.mjs'

const PROCESS_NODE_TYPES = {
  approval: '审批节点',
  task: '任务节点',
  human_task: '人工任务',
  domain_command: '系统处理',
  end: '流程终点',
}

function poolLabel(node) {
  if (node.type === 'domain_command') return '系统'
  return node.ownerPool ? getProcessOwnerPoolLabel(node.ownerPool) : '—'
}

function ProcessNodeContracts({ nodes, selectedKey, select, showCodes, setShowCodes }) {
  return (
    <section data-reading-group className="erp-dev-process-node-contracts">
      <WorkbenchSectionHeading
        headingLevel={3}
        title={`办理节点 · ${nodes.length} 项`}
        tools={<Checkbox checked={showCodes} onChange={(event) => setShowCodes(event.target.checked)}>显示技术标识</Checkbox>}
      />
      <AppTable
        aria-label="审批流程节点合同"
        rowKey="key"
        pagination={false}
        size="small"
        tableLayout="fixed"
        scroll={{ x: showCodes ? 780 : 540 }}
        dataSource={nodes}
        onRow={(node) => ({
          ...recordRowAction(() => select(selectedKey === node.key ? null : node.key), { popup: false }),
          'aria-current': selectedKey === node.key || undefined,
        })}
        columns={[
          { title: '节点', dataIndex: 'label', render: (label, node) => <>{label}{showCodes && <div><code>{node.key}</code></div>}</> },
          { title: '类型', dataIndex: 'type', width: 120, render: (type) => PROCESS_NODE_TYPES[type] || type },
          { title: '办理岗位', key: 'pool', width: '18%', render: (_, node) => poolLabel(node) },
          ...(showCodes ? [{ title: '领域动作', dataIndex: 'action', render: (action) => action ? <code>{action}</code> : '—' }] : []),
          {
            title: '办理权限',
            dataIndex: 'permission',
            width: showCodes ? '25%' : '30%',
            render: (permissions) => permissions.length ? permissions.map((key) => (
              <div key={key}>{PermissionLabel[key] || '权限名称待核对'}{showCodes && <div><code>{key}</code></div>}</div>
            )) : '—',
          },
        ]}
      />
    </section>
  )
}

const processViews = [
  { value: 'process', label: '审批流程图' },
  { value: 'contracts', label: '办理节点' },
]

function ProcessDefinitionCard({
  view,
  definition,
  selectedNodeKey: selectedKey,
  onSelectNode: select,
  initialGraphViewport,
  graphViewportRef,
}) {
  const [local, setLocal] = useState('process')
  const [showCodes, setShowCodes] = useState(false)
  const selected = definition.nodes.find((node) => node.key === selectedKey)
  const pool = selected && poolLabel(selected)
  const model = useMemo(() => approvalGraph(definition), [definition])
  return (
    <WorkbenchSection flat className="erp-dev-flow-process-definition" aria-label={definition.label}>
      {!view && <ReadingSwitch label="审批查阅方式" options={processViews} value={local} onChange={setLocal} />}
      {(view ?? local) === 'process' ? (
        <BpmnFlow
          model={model}
          label={definition.label}
          metadata={
            <div>
              <strong>登记版本</strong> {definition.processVersion} · <code>{definition.variantKey}</code>
            </div>
          }
          selectedKey={selectedKey}
          onSelect={(key) => select(key === selectedKey ? null : key)}
          initialViewport={initialGraphViewport}
          readingViewportRef={graphViewportRef}
        />
      ) : (
        <ProcessNodeContracts
          nodes={definition.nodes}
          selectedKey={selectedKey}
          select={select}
          {...{ showCodes, setShowCodes }}
        />
      )}
      {selected && (
        <WorkbenchObject
          embedded
          heading="所选步骤"
          label={selected.label}
          summary={
            <Text type="secondary">
              {PROCESS_NODE_TYPES[selected.type] || selected.type}
              {pool !== '—' && ` · ${pool}`}
            </Text>
          }
          actions={<ToolbarButton onClick={() => select(null)}>清除选中</ToolbarButton>}
          detail={
            <WorkbenchFacts
              layout="rows"
              items={[
                { label: '流程', value: definition.label },
                { label: '节点类型', value: PROCESS_NODE_TYPES[selected.type] || selected.type },
                { label: '办理岗位', value: pool },
                {
                  label: '办理权限',
                  value: selected.permission.map((key) => PermissionLabel[key] || '权限名称待核对').join('、') || '—',
                },
              ]}
            />
          }
        />
      )}
      <Text type="secondary">审批结果见流程记录。流程走完不代表业务事实已经生效，过账结果见所属领域的业务事实。</Text>
    </WorkbenchSection>
  )
}

function RuntimeView({
  catalog,
  projection,
  definition,
  onSelectDefinition,
  selectedNodeKey,
  onSelectNode,
  onOpenState,
  initialGraphViewport,
  graphViewportRef,
  ruleTools,
}) {
  const [view, setView] = useState('process')
  const definitions = projection ? projection.processDefinitions : catalog.processDefinitions
  const scopedCatalog = useMemo(() => ({ ...catalog, processDefinitions: definitions }), [catalog, definitions])
  const definitionOptions = useMemo(() => buildProcessDefinitionSelectOptions(scopedCatalog), [scopedCatalog])
  return (
    <div className="erp-dev-flow-view-stack">
      <WorkbenchToolbar
        surface
        view={definition && <ReadingSwitch label="审批查阅方式" options={processViews} value={view} onChange={setView} />}
        actions={onOpenState ? <ToolbarButton onClick={onOpenState}>查看状态规则</ToolbarButton> : null}
        className="erp-dev-flow-definition-selector"
      >
        <DefinitionSelect
          id="dev-flow-process-select"
          label="选择流程定义"
          value={definition?.key}
          selectedLabel={definition?.label}
          groups={definitionOptions}
          onChange={onSelectDefinition}
        />
        {ruleTools}
      </WorkbenchToolbar>
      <WorkbenchSurface>
        {definition ? (
          <ProcessDefinitionCard
            key={definition.key}
            view={view}
            definition={definition}
            selectedNodeKey={selectedNodeKey}
            onSelectNode={onSelectNode}
            initialGraphViewport={initialGraphViewport}
            graphViewportRef={graphViewportRef}
          />
        ) : <WorkbenchEmpty title={definitions.length ? '请选择流程定义' : '当前范围内没有登记流程定义'} />}
      </WorkbenchSurface>
    </div>
  )
}

export { RuntimeView, ProcessDefinitionCard }
