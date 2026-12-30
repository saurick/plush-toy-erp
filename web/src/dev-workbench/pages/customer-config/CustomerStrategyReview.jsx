import { createPortal } from 'react-dom'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Space, Tag, Typography } from 'antd'
import { ReadingSwitch } from '../../components/WorkbenchReadingViews.jsx'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { configRecordRow, CustomerConfigRecord } from './CustomerConfigRecord.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import { customerPackageTraceForItem } from '../../../../../config/schemas/customerPackageFieldTrace.mjs'
import { buildRuntimeProcessSelection } from '../../config/devFlowStateCatalog.mjs'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchSection } from '../../components/WorkbenchPattern.jsx'
import { DevReferenceLink } from '../../components/DevReadingNavigation.jsx'
import { approvalDefinitionURL } from '../devFlowStateQuery.mjs'
import { CustomerConfigTrace } from './CustomerConfigTrace.jsx'
import CustomerChainReview from './CustomerChainReview.jsx'
import { RELEASE_TASK } from './navigation.mjs'

const { Text } = Typography

function PolicyDeclarationDiagram({ policy }) {
  const [selectedNode, setSelectedNode] = useState(undefined)
  const graph = useMemo(() => buildBusinessFlowMermaid({
    direction: 'LR',
    nodes: policy.ruleItems.flatMap((item) => [
      { key: `${item.key}-trigger`, label: item.triggerLabel, summary: item.note || policy.guardrail },
      { key: `${item.key}-result`, label: item.resultLabel, summary: policy.guardrail },
    ]),
    edges: policy.ruleItems.map((item) => ({ from: `${item.key}-trigger`, to: `${item.key}-result` })),
  }), [policy])
  return (
    <>
      {policy.ruleItems.length > 0 ? (
        <DiagramViewer
          notation="dependency"
          graph={graph}
          label={`${policy.label}草案图`}
          interactiveNodes={graph.nodes}
          selectedNodeId={selectedNode}
          onNodeSelect={setSelectedNode}
          showSourceOnError={false}
        />
      ) : <Text>这个草案没有声明条件或结果。</Text>}
      <Text type="secondary">{policy.guardrail}</Text>
    </>
  )
}

export default function CustomerStrategyReview({
  route, summary, onOpenReference, controlsHost,
}) {
  const { state } = useLocation()
  const [selectedKey, select] = useState('')
  const saved = useRef(state?.flowRestoreFrame?.sourceContext?.customerFlow).current
  const origin = useRef(null)
  // 返回时先定位候选行，再打开详情，让共用分栏记住关闭后的焦点和滚动位置。
  useLayoutEffect(() => {
    if (!origin.current || saved?.customerKey !== summary.customerKey) return
    origin.current.focus({ preventScroll: true })
    select(saved.key)
  }, [saved, summary.customerKey])
  const close = () => select('')
  const { flows, policies } = useMemo(() => {
    const flows = summary.runtimeProcessSelections.map((item, index) => {
      const selection = buildRuntimeProcessSelection(item, summary.customerKey, summary.sourcePath)
      return {
        value: `flow:${selection.key}:${index}`,
        label: selection.canonicalProcessDefinition?.label || `未匹配流程选择 ${index + 1}`,
        selection,
        index,
      }
    })
    const policies = summary.processPolicies.map((policy, index) => ({
      value: `policy:${policy.key}`,
      label: policy.label,
      policy,
      index,
    }))
    return { flows, policies }
  }, [summary])
  const choices = [...policies, ...flows]
  const current = choices.find((choice) => choice.value === selectedKey)
  const [view, setView] = useState(() => policies.some((p) => p.value === saved?.key) ? 'policies' : 'flows')
  const controls = (
    <ReadingSwitch
      label="流程与策略查阅方式"
      value={view}
      onChange={setView}
      options={[
        { value: 'flows', label: '发布候选流程', count: flows.length },
        { value: 'policies', label: '策略草案', count: policies.length },
      ]}
    />
  )
  const scopeLabel = current?.policy
    ? current.policy.status === 'preview_only' ? '仅预览 · 不执行' : '草案状态待核对'
    : '发布候选 · 未核验目标'
  const traceKey = current?.policy ? 'processPolicies' : 'runtimeProcessSelections'
  return (
    <section className="erp-dev-strategy" aria-label="本包的流程与策略">
      {route ? <CustomerChainReview
        controlsHost={controlsHost}
        route={route}
        summary={summary}
        onRelease={() => route.navigate(RELEASE_TASK)}
      /> : null}
      {controlsHost ? createPortal(controls, controlsHost) : controls}
      {view === 'flows' ? (
        <WorkbenchSection flat title="发布候选流程" description={`${flows.length} 项 · 未核验目标`}>
          {flows.length ? (
            <AppReadTable className="erp-dev-tool-table erp-dev-customer-choice-table" data-layout="compact" aria-label="发布候选流程">
              <thead><tr><th scope="col">流程与走法</th><th scope="col">版本</th><th scope="col">节点数</th></tr></thead>
              <tbody>
                {flows.map((choice) => (
                  <tr key={choice.value} ref={saved?.key === choice.value ? origin : null} {...configRecordRow(current === choice, () => select(choice.value), close)}>
                    <th scope="row">
                      {choice.label}
                      {!choice.selection.canonicalProcessDefinition && <Text type="danger">此流程选择未匹配登记定义</Text>}
                    </th>
                    <td>{choice.selection.processVersion}</td>
                    <td>{choice.selection.canonicalProcessDefinition?.nodes.length ?? '待核对'}</td>
                  </tr>
                ))}
              </tbody>
            </AppReadTable>
          ) : <Text type="secondary">暂无发布候选流程</Text>}
        </WorkbenchSection>
      ) : (
        <WorkbenchSection
          flat
          title="策略草案"
          description={`${policies.length} 条 · 仅供评审`}
          tools={onOpenReference && <ToolbarButton onClick={onOpenReference}>其他草案与通用审批规则</ToolbarButton>}
        >
          {policies.length ? (
            <AppReadTable className="erp-dev-tool-table erp-dev-customer-choice-table" data-layout="compact" aria-label="流程策略草案">
              <thead><tr><th scope="col">策略</th><th scope="col">触发条件与预期处理</th></tr></thead>
              <tbody>
                {policies.map((choice) => (
                  <tr key={choice.value} ref={saved?.key === choice.value ? origin : null} {...configRecordRow(current === choice, () => select(choice.value), close)}>
                    <th scope="row">
                      {choice.label}
                      {choice.policy.status !== 'preview_only' && <Tag color="warning">状态待核对</Tag>}
                    </th>
                    <td>
                      {choice.policy.ruleItems.length ? choice.policy.ruleItems.map((item) => (
                        <div className="erp-dev-strategy-rule" key={item.key}>
                          <span>{item.triggerLabel}</span>
                          <strong>{item.resultLabel}</strong>
                        </div>
                      )) : choice.policy.guardrail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </AppReadTable>
          ) : <Text type="secondary">暂无流程策略草案</Text>}
        </WorkbenchSection>
      )}
      <CustomerConfigRecord title={current?.label} onClose={close}>
        {current ? (
          <div key={current.value} className="erp-workbench-stack" aria-label="当前流程或策略">
            <Space wrap><Tag>{scopeLabel}</Tag>{current.policy && <code>{current.policy.key} · {current.policy.status}</code>}</Space>
            {current.selection && (
              <WorkbenchFacts
                layout="rows"
                items={[
                  { label: '流程标识', value: <code>{current.selection.processKey}</code> },
                  { label: '业务来源', value: <code>{current.selection.businessRefType}</code> },
                  { label: '变体', value: <code>{current.selection.variantKey}</code> },
                  { label: '版本', value: current.selection.processVersion },
                ]}
              />
            )}
            {current.policy ? (
              <PolicyDeclarationDiagram policy={current.policy} />
            ) : current.selection.canonicalProcessDefinition ? (
              <div>
                <DevReferenceLink
                  buttonType="default"
                  to={approvalDefinitionURL(current.selection.canonicalProcessDefinition)}
                  captureSourceContext={() => ({ customerFlow: { customerKey: summary.customerKey, key: current.value } })}
                >
                  查看审批流程
                </DevReferenceLink>
              </div>
            ) : <WorkbenchNotice tone="warning" title="此流程选择未匹配登记定义" description="请在工作区配置中核对流程、变体、版本和业务来源。" />}
            <CustomerConfigTrace trace={customerPackageTraceForItem(traceKey, current.index)} />
          </div>
        ) : null}
      </CustomerConfigRecord>
    </section>
  )
}
