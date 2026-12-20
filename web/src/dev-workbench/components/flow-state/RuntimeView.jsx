import React, { useContext, useMemo, useState } from 'react'
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
} from '@ant-design/icons'
import { Alert, Button, Spin, Tag } from 'antd'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import AppTable from '@/common/components/table/AppTable.jsx'
import { warningDestinationKeys } from '@/common/components/diagram/mermaidGraph.mjs'
import { PermissionLabel } from '@/common/consts/permissions.generated.mjs'
import WorkbenchObject from '../WorkbenchObject.jsx'
import { WorkbenchEmpty, WorkbenchFacts, WorkbenchSection, WorkbenchSurface, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import {
  getProcessOwnerPoolLabel,
  BusinessChainProjectionContext,
} from './FlowTaskContext.jsx'
import { useRuntimeContext } from './useFlowRuntime.mjs'
import {
  formatQueryTime,
  Text,
  asArray,
  FlowEvidence,
  KeyValue,
} from './FlowStateShared.jsx'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'
import DefinitionSelect from './DefinitionSelect.jsx'
import { FlowDiagramPrintContext } from './FlowDiagramPrintContext.mjs'
import {
  formatProcessStartedAt,
  getProcessLabel,
  getProcessNodeLabel,
  buildWorkflowProcessStageModel,
  getProcessStatusLabel,
  getWorkflowTaskDisplayName,
} from '@/erp/utils/processRuntimePresentation.mjs'
import {
  getWorkflowTaskOwnerRoleLabel,
  getWorkflowTaskStatusMeta,
} from '@/erp/utils/workflowTaskBoard.mjs'
import { getDevFlowStateTaskRuntimeAssociation } from '../../pages/devFlowStateTaskLookup.mjs'
import { buildProcessDefinitionSelectOptions } from '../../pages/devFlowDefinitionSelectOptions.mjs'
import { buildDevFlowRuntimeResponsibility } from '../../pages/devFlowRuntimeResponsibility.mjs'

const PROCESS_STATUS_COLORS = Object.freeze({
  active: 'orange',
  blocked: 'red',
  completed: 'blue',
  waiting: 'default',
})

const PROCESS_NODE_TYPES = {
  approval: '审批节点',
  task: '任务节点',
  human_task: '人工任务',
  domain_command: '领域命令',
  end: '流程终点',
}

export function ProcessDefinitionCard({ definition, selectedNodeKey, onSelectNode, initialGraphViewport, graphViewportRef }) {
  const printing = useContext(FlowDiagramPrintContext)
  const nodeByKey = new Map(definition.nodes.map((node) => [node.key, node]))
  const [localKey, selectLocal] = useState(null)
  const selectedKey = onSelectNode ? selectedNodeKey : localKey
  const select = onSelectNode || selectLocal
  const selected = nodeByKey.get(selectedKey)
  const detailed = !printing && definition.edges.some((edge) => edge.branchPolicy)
  const flow = useMemo(
    () => {
      const diagramTypes = detailed
        ? { approval: 'task', human_task: 'task', domain_command: 'system' }
        : { task: 'task' }
      const edges = definition.edges.map((edge) => ({
        ...edge,
        label: edge.branchLabel,
        kind: edge.branchPolicy ? 'branches_to' : undefined,
        warning: /_(?:approval_rejected|rejection_applied|rejection_recorded)$/u.test(edge.handoffType),
      }))
      const warningDestinations = warningDestinationKeys(edges, [definition.initial])
      return {
        direction: 'LR',
        entryNodeKeys: [definition.initial],
        nodes: definition.nodes.map((node) => ({
          ...node,
          kind: 'state',
          diagramType: diagramTypes[node.type] ?? (node.source?.type === 'domain_command' ? 'system' : undefined),
          terminal: node.type === 'end',
          risk: warningDestinations.has(node.key),
          role: node.ownerPool ? getProcessOwnerPoolLabel(node.ownerPool) : null,
        })),
        edges,
      }
    },
    [definition, detailed]
  )
  return (
    <WorkbenchSection flat className="erp-dev-flow-process-definition" aria-label={definition.label}>
      {onSelectNode && !printing ? (
        <WorkbenchObject
          embedded
          heading={definition.label}
          label={selected?.label || definition.label}
          summary={<><Tag>{definition.processVersion}</Tag><Text type="secondary">正式登记定义 · {definition.variantKey}</Text></>}
          actions={selected && <Button onClick={() => select(null)}>清除选中</Button>}
          detail={selected && (
            <WorkbenchFacts
              layout="rows"
              items={[
                { label: '流程', value: definition.label },
                { label: '节点类型', value: PROCESS_NODE_TYPES[selected.type] || selected.type },
                { label: '责任池', value: selected.ownerPool ? getProcessOwnerPoolLabel(selected.ownerPool) : '—' },
                { label: '权限', value: selected.permission.map((key) => PermissionLabel[key] || key).join('、') || '—' },
              ]}
            />
          )}
        />
      ) : onSelectNode ? (
        <header className="erp-dev-rule-heading">
          <h2>{definition.label}</h2>
          <Tag>{definition.processVersion}</Tag>
          <Text type="secondary">正式登记定义 · {definition.variantKey}</Text>
        </header>
      ) : <h2 className="erp-dev-flow-print-title">{definition.label}</h2>}
      <BusinessFlowDiagram
        relationships
        detailed={detailed}
        title={onSelectNode ? '审批流程定义图' : undefined}
        connectionScope={definition.key}
        flow={flow}
        label={`${definition.label}定义图`}
        selectedKey={selectedKey}
        onSelect={(key) => select(key === selectedKey ? null : key)}
        preserveReadingZoom={Boolean(onSelectNode)}
        initialReadingViewport={initialGraphViewport}
        readingViewportRef={graphViewportRef}
      />
      {selected ? (
        <div className="erp-dev-fulfillment-guide__focus" aria-live="polite">
          <strong>{selected.label}</strong>
          <p>
            {selected.type === 'human_task' || selected.type === 'approval'
            ? '人工协同节点'
            : selected.type === 'domain_command'
              ? '领域命令节点'
              : '流程结束节点'}
            {selected.ownerPool
            ? ` · ${getProcessOwnerPoolLabel(selected.ownerPool)}`
            : ''}
          </p>
        </div>
      ) : null}
      <details className="erp-dev-process-node-contracts" data-rule-disclosure={onSelectNode ? '节点合同' : undefined}>
        <summary>节点合同 · {definition.nodes.length} 项</summary>
        <AppTable
          aria-label="审批流程节点合同"
          rowKey="key"
          pagination={false}
          size="small"
          tableLayout="fixed"
          scroll={{ x: 650 }}
          dataSource={definition.nodes}
          columns={[
            { title: '节点', dataIndex: 'label', render: (label, node) => printing ? label : <Button size="small" type="link" aria-pressed={selectedKey === node.key} onClick={() => select(selectedKey === node.key ? null : node.key)}>{label}</Button> },
            { title: '类型', dataIndex: 'type', width: 120, render: (type) => PROCESS_NODE_TYPES[type] || type },
            { title: '责任池', dataIndex: 'ownerPool', width: '18%', render: (pool) => pool ? getProcessOwnerPoolLabel(pool) : '—' },
            { title: '领域动作', dataIndex: 'action', render: (action) => action ? <code>{action}</code> : '—' },
            { title: '权限', dataIndex: 'permission', width: '23%', render: (permissions) => permissions.length ? permissions.map((key) => <div key={key}>{PermissionLabel[key]} <code>{key}</code></div>) : '—' },
          ]}
        />
      </details>
      {onSelectNode ? <Text type="secondary">审批结果见流程记录。过账结果见所属领域的业务事实。</Text> : null}
    </WorkbenchSection>
  )
}

function RuntimeResponsibilityEvidence({ model }) {
  const definitionCopy = model.matchedDefinitions.length
    ? `${model.processKey} · ${model.processVersion} · ${model.matchedDefinitions.length} 个匹配 variant`
    : '未找到与运行实例节点相符的版本化定义'
  const staticPoolCopy = model.currentItems.length
    ? model.currentItems
        .map((item) => {
          const roles = item.staticOwnerPoolKeys.map(getProcessOwnerPoolLabel)
          return `${item.nodeLabel}：${roles.length ? roles.join('、') : '静态定义未声明人工责任池'}`
        })
        .join('；')
    : '当前没有运行中节点'
  const runtimeResponsibilityCopy = model.currentItems.length
    ? model.currentItems
        .map(
          (item) =>
            `${item.nodeLabel}：${
              item.runtimeRoleKey
                ? getProcessOwnerPoolLabel(item.runtimeRoleKey)
                : '运行实例未返回责任岗位'
            }`
        )
        .join('；')
    : '当前没有运行中节点'
  return (
    <WorkbenchFacts
      aria-label="流程责任来源核对"
      items={[
      { label: '版本化静态定义', value: definitionCopy },
      { label: '当前节点定义责任池', value: staticPoolCopy },
      { label: '运行实例当前责任', value: runtimeResponsibilityCopy },
      { label: '当前任务岗位', value: model.taskRoleKey ? getProcessOwnerPoolLabel(model.taskRoleKey) : '任务未返回负责岗位' },
    ]}
    />
  )
}

function RuntimeUnlinkedTaskBoundary({ task, taskId }) {
  const status = task ? getWorkflowTaskStatusMeta(task) : null
  return (
    <WorkbenchSection
      flat
      className="erp-dev-flow-unlinked-task"
      data-task-runtime-boundary="unlinked"
      title={task ? getWorkflowTaskDisplayName(task) : `任务 ${taskId}`}
      description="已找到任务，但它没有正式流程轨迹"
      actions={status ? <Tag color={status.color}>{status.label}</Tag> : null}
    >
      <WorkbenchFacts items={[
        { label: '来源单号', value: task?.source_no || '未记录来源单号' },
        { label: '负责岗位', value: task ? getWorkflowTaskOwnerRoleLabel(task) : '待确认' },
      ]}
      />
      <FlowEvidence label="任务关联依据">
        <WorkbenchFacts items={[
          { label: '任务编号', value: task?.task_code || '未记录' },
          { label: '内部任务标识', value: <KeyValue value={taskId} /> },
          { label: '流程轨迹', value: '未关联正式 ProcessRuntime' },
        ]}
        />
      </FlowEvidence>
    </WorkbenchSection>
  )
}

function RuntimeView({
  catalog,
  projection,
  definition,
  taskId,
  selectedTask,
  onSelectDefinition,
  selectedNodeKey,
  onSelectNode,
  onOpenState,
  initialGraphViewport,
  graphViewportRef,
  onClearChainContext,
  onBrowseDefinitions,
  ruleTools,
}) {
  const definitions = projection ? projection.processDefinitions : catalog.processDefinitions
  const scopedCatalog = useMemo(() => ({ ...catalog, processDefinitions: definitions }), [catalog, definitions])
  const definitionOptions = useMemo(() => buildProcessDefinitionSelectOptions(scopedCatalog), [scopedCatalog])
  const association = getDevFlowStateTaskRuntimeAssociation(selectedTask)
  const [revision, setRevision] = useState(0)
  const runtime = useRuntimeContext(taskId, association, revision)
  const nodes = asArray(runtime.context?.nodes)
  const stageModel = runtime.status === 'ready' ? buildWorkflowProcessStageModel(runtime.context) : null
  const runtimeResponsibility = useMemo(() => buildDevFlowRuntimeResponsibility({
    definitions: catalog.processDefinitions,
    context: runtime.context,
    task: selectedTask,
  }), [catalog.processDefinitions, runtime.context, selectedTask])
  const responsibilityMismatch = runtimeResponsibility.definitionAlignment === 'different' || runtimeResponsibility.taskAlignment === 'different'
  const currentNodes = asArray(runtime.context?.current_nodes)
  return (
    <div className="erp-dev-flow-view-stack">
      {taskId ? <BusinessChainProjectionContext projection={projection} onClearChainContext={onClearChainContext} /> : null}
      {!taskId ? (
        <>
          <WorkbenchToolbar surface className="erp-dev-flow-definition-selector">
            <DefinitionSelect
              id="dev-flow-process-select"
              label="选择流程定义"
              value={definition?.key}
              selectedLabel={definition?.label}
              groups={definitionOptions}
              onChange={onSelectDefinition}
            />
            {ruleTools}
            {onOpenState ? <Button onClick={onOpenState}>查看状态规则</Button> : null}
          </WorkbenchToolbar>
          {definition ? (
            <WorkbenchSurface>
              <ProcessDefinitionCard
                key={definition.key}
                definition={definition}
                selectedNodeKey={selectedNodeKey}
                onSelectNode={onSelectNode}
                initialGraphViewport={initialGraphViewport}
                graphViewportRef={graphViewportRef}
              />
            </WorkbenchSurface>
          ) : <WorkbenchEmpty title={definitions.length ? '请选择流程定义' : '当前范围内没有登记流程定义'} />}
        </>
      ) : null}
      {runtime.status === 'loading' ? <div className="erp-dev-flow-loading" role="status"><Spin /><span>正在读取具体运行实例…</span></div> : null}
      {runtime.status === 'error' ? (
        <Alert showIcon type="error" message="运行实例读取失败" description={runtime.error} action={<Button onClick={() => setRevision((value) => value + 1)}>重试</Button>} />
      ) : null}
      {runtime.status === 'unlinked' ? <RuntimeUnlinkedTaskBoundary task={selectedTask} taskId={taskId} /> : null}
      {runtime.status === 'ready' ? (
        <WorkbenchSection
          flat
          className="erp-dev-flow-runtime-instance"
          title={getProcessLabel(runtime.context.process_instance)}
          actions={<Tag color={PROCESS_STATUS_COLORS[runtime.context.process_instance.status]}>{getProcessStatusLabel(runtime.context.process_instance)}</Tag>}
        >
          <WorkbenchFacts items={[
            { label: '来源单号', value: runtime.context.source?.no || '未声明' },
            { label: '发起时间', value: formatProcessStartedAt(runtime.context.process_instance.started_at) },
            ...(runtime.context.process_instance.resolved_at ? [{ label: '结束时间', value: formatProcessStartedAt(runtime.context.process_instance.resolved_at) }] : []),
            ...(runtime.context.process_instance.resolution_reason ? [{ label: '结束原因', value: runtime.context.process_instance.resolution_reason }] : []),
            { label: '当前环节', value: currentNodes.map(getProcessNodeLabel).join('、') || '无运行中节点' },
            { label: '负责岗位', value: runtimeResponsibility.currentItems.map((item) => item.runtimeRoleKey ? getProcessOwnerPoolLabel(item.runtimeRoleKey) : '运行实例未返回责任岗位').join('、') || '无运行中节点' },
            ...(selectedTask?.blocked_reason ? [{ label: '当前原因', value: selectedTask.blocked_reason }] : []),
          ]}
          />
          {responsibilityMismatch ? <Alert type="warning" showIcon message="流程与任务的责任岗位存在差异，请核对责任来源。" /> : null}
          <ol className="erp-dev-flow-runtime-nodes" aria-label="实际流程节点">
            {stageModel.items.map((item) => (
              <li key={item.key} data-node-status={nodes.find((node) => node.id === item.id)?.status} data-node-tone={item.tone} aria-current={item.current ? 'step' : undefined}>
                <span>{item.tone === 'blocked' || item.tone === 'rejected' ? <ExclamationCircleOutlined /> : item.completed ? <CheckCircleOutlined /> : <ClockCircleOutlined />}</span>
                <div>
                  <strong>{item.label}</strong>{item.attemptLabel ? <small>{item.attemptLabel}</small> : null}
                  {item.startedAtLabel ? <small>开始：{item.startedAtLabel}</small> : null}
                  {item.completedAtLabel ? <small>结束：{item.completedAtLabel}</small> : null}
                </div>
                <Tag color={item.tone === 'blocked' || item.tone === 'rejected' ? 'red' : item.current ? 'orange' : 'default'}>{item.statusLabel}</Tag>
              </li>
            ))}
          </ol>
          {stageModel.items.length === 0 ? <Empty description="尚无已发生的流程步骤" /> : null}
          {stageModel.hasUndecidedRoute ? <p>尚有待确定的后续路径；未激活分支不列为已发生步骤。</p> : null}
          <Text type="secondary">流程节点完成不代表库存、出货或财务结果已生效。</Text>
          <FlowEvidence label="运行依据与责任核对">
            <WorkbenchFacts items={[
              { label: '实例标识', value: <KeyValue value={String(runtime.context.process_instance.id)} /> },
              { label: '流程标识', value: <KeyValue value={runtime.context.process_instance.process_key} /> },
              { label: '流程版本', value: runtime.context.process_instance.process_version },
              { label: '数据来源', value: 'workflow.get_task_process_context' },
              { label: '查询时间', value: formatQueryTime(runtime.queriedAt) },
            ]}
            />
            <RuntimeResponsibilityEvidence model={runtimeResponsibility} />
            <ul>{nodes.map((node) => <li key={node.id}><KeyValue value={node.node_key} /> · 尝试次数：{node.attempt || 1}</li>)}</ul>
          </FlowEvidence>
        </WorkbenchSection>
      ) : null}
      {taskId ? <div className="erp-dev-flow-inline-note"><Button onClick={onBrowseDefinitions}>浏览流程定义</Button></div> : null}
    </div>
  )
}

export { RuntimeView }
