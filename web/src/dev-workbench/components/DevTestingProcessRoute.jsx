import { useId, useMemo } from 'react'
import { Alert, Tag } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import Directory, { DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import Select from '@/common/components/select/AppSelect.jsx'
import { QUALITY_GATE_FLOWS } from '../config/devQualityGateGuide.mjs'
import { WorkbenchSection, WorkbenchToolbar } from './WorkbenchPattern.jsx'

export function ChangePicker({ guide: { change, selection, update } }) {
  if (!change) return <Alert type="warning" message="选测关联不完整，请在测试方式页核对正式策略。" showIcon />
  const jump = (method) => update({ method, tool: null }, 'methods')
  return (
    <div className="erp-dev-test-pick">
      <WorkbenchToolbar>
        <FixedFilterPicker
          label="本次改动"
          value={change.label}
          options={selection.options.map(({ label }) => ({ label, value: label }))}
          onChange={(label) => update({ change: label, method: null, tool: null })}
        />
        <span>{change.hint}</span>
      </WorkbenchToolbar>
      <div className="erp-dev-test-pick__methods">
        <strong>建议方式 · {change.methods.length}</strong>
        {change.methods.map((method) => (
          <ToolbarButton size="small" key={method} onClick={() => jump(method)}>{method}</ToolbarButton>
        ))}
        <span>仅提供选测建议</span>
      </div>
    </div>
  )
}

function GateOverview({ paths, process, current, onStep }) {
  const nodes = (path) => path.map(([id, label, object]) => {
    const step = process.steps.find((entry) => entry.id === id)
    return (
      <button
        type="button"
        key={id}
        disabled={!step}
        aria-pressed={current === id}
        data-map-node={`step:${id}`}
        onClick={() => onStep(id)}
      >
        <strong>{step?.title || label}</strong>
        <span>{step ? object : '未读取到步骤'}</span>
      </button>
    )
  })
  return (
    <WorkbenchSection title={process.label} tools={<Tag>执行关系 · 非测试结果</Tag>}>
      <div className="erp-dev-test-path">
        <div className="erp-dev-test-path__main" role="group" aria-label="提交与推送主线">
          {nodes(paths.main)}
        </div>
        <div className="erp-dev-test-path__branch" role="group" aria-label="可选本地诊断">
          <span>{paths.local[0][3]}</span>
          {nodes(paths.local)}
          <span>{paths.local[1][3]}，服务器 CI 单独核对</span>
        </div>
      </div>
    </WorkbenchSection>
  )
}

function GateTopic({ flow, process, current, onStep, onReady }) {
  const nodes = useMemo(() => process.steps.map(({ id, title, expected }) => ({
    id, label: title, description: expected.join(' '), data: { 'map-node': `step:${id}` },
  })), [process])
  return (flow.charts || [{ label: flow.title, chart: flow.chart }]).map(({ label, chart }) => (
    <DiagramViewer
      key={label}
      chart={chart}
      label={label}
      flowchartHtmlLabels={false}
      showSourceOnError={false}
      interactiveNodes={nodes}
      selectedNodeId={current}
      onNodeSelect={onStep}
      onStatusChange={onReady}
    />
  ))
}

export default function DevTestingProcessRoute({
  tree, groups, groupCount, group, selection, process, orderLabel, onGroup, onProcess, onStep, onReset, onReady, children,
}) {
  const catalogId = useId()
  const gate = group?.id === 'gates' && process?.id.startsWith('flow-')
    ? QUALITY_GATE_FLOWS[process.id.slice('flow-'.length)] : null
  return (
    <SplitLayout
      className="erp-dev-test-route"
      resizable
      ref={tree}
      label="调整验证分类宽度"
      controls={catalogId}
      storageKey="plush_dev_test_process_width"
      initialRatio={0.25}
      min={164}
      max={360}
      minOther={520}
      stackAt={899}
    >
      <Directory id={catalogId} aria-label="验证分类" title={<strong>验证分类 · {groups.length}</strong>}>
        <div className="erp-directory-list">
          {groups.map((entry) => (
            <DirectoryItem
              key={entry.id}
              aria-label={entry.label}
              aria-pressed={entry.id === selection.group}
              data-map-node={`group:${entry.id}`}
              onClick={() => onGroup(entry.id)}
            >
              <span>{entry.label}<small>{groupCount(entry)}</small></span>
            </DirectoryItem>
          ))}
        </div>
        <ToolbarButton onClick={onReset} data-map-node="root">测试流程总览</ToolbarButton>
      </Directory>
      <div className="erp-dev-test-route__body">
        {group ? (
          <div className="erp-dev-test-route__topic">
            <label htmlFor="testing-process">{group.label}</label>
            <Select
              id="testing-process"
              showSearch
              optionFilterProp="label"
              allowClear={false /* 不可清空：步骤和回执必须对应已选专题。 */}
              value={process?.id}
              options={group.processes.map(({ id, label }) => ({ value: id, label }))}
              onChange={onProcess}
            />
          </div>
        ) : null}
        {gate?.paths ? (
          <GateOverview paths={gate.paths} process={process} current={selection.step} onStep={onStep} />
        ) : null}
        {process && !gate?.paths ? (
          <WorkbenchSection title={process.label} description={process.description} tools={<Tag>{orderLabel}</Tag>}>
            {gate ? <GateTopic flow={gate} process={process} current={selection.step} onStep={onStep} onReady={onReady} /> : (
              <ul className="erp-dev-test-route__steps" aria-label="验证步骤">
                {process.steps.map(({ id, title, parallel }, index) => (
                  <li key={id}>
                    <button type="button" data-map-node={`step:${id}`} onClick={() => onStep(id)} aria-pressed={selection.step === id}>
                      {process.order === 'sequence' ? `${index + 1}. ` : null}
                      {parallel ? <Tag>并行</Tag> : null}
                      {process.chain && index >= process.chain.stepCount ? '场景 · ' : null}{title}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </WorkbenchSection>
        ) : null}
        {children}
      </div>
    </SplitLayout>
  )
}
