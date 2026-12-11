import { useMemo, useState } from 'react'
import { Descriptions, Space, Tag } from 'antd'
import { MermaidDiagram } from '@/common/components/diagram/MermaidDiagram.jsx'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import Select from '@/common/components/select/AppSelect.jsx'
import { WorkbenchFacts, WorkbenchSection } from '../../components/WorkbenchPattern.jsx'

function StepDetails({ step, regression, scenarioLabelByKey }) {
  const items = [
        {
          key: 'route',
          label: '办理去向',
          children: `${step.fromLabel} → ${step.toLabel}`,
        },
        {
          key: 'responsibility',
          label: '责任岗位',
          children: step.responsibleRole,
        },
        {
          key: 'preconditions',
          label: '前置状态',
          children: step.preconditions.join('；'),
        },
        ...(step.actions.length === 1 && step.actions[0] === step.label ? [] : [{
          key: 'actions',
          label: '允许动作',
          children: step.actions.join('；'),
        }]),
        {
          key: 'results',
          label: '结果状态',
          children: step.results.join('；'),
        },
        {
          key: 'facts',
          label: '业务事实',
          children: step.facts.join('；'),
        },
        {
          key: 'scenarios',
          label: '覆盖场景',
          children: (
            <Space wrap size={[4, 4]}>
              {step.scenarioKinds.map((kind) => (
                <Tag key={kind}>{scenarioLabelByKey.get(kind) || kind}</Tag>
              ))}
            </Space>
          ),
        },
  ]
  if (!regression) {
    return <WorkbenchFacts layout="rows" items={items.map(({ key, label, children }) => ({ key, label, value: children }))} />
  }
  return <Descriptions size="small" bordered column={1} classNames={{ label: 'erp-dev-data-step-label' }} items={items} />
}

function buildAcceptanceBranchChart(steps) {
  const labels = [...new Set(steps.flatMap((step) => [step.fromLabel, step.toLabel]))]
  return buildBusinessFlowMermaid({
    nodes: labels.map((label) => ({ key: label, label })),
    edges: steps.map((step) => ({
      key: step.key,
      from: step.fromLabel,
      to: step.toLabel,
      label: step.label,
      branch: !step.scenarioKinds.includes('happy_path'),
      warning: !step.scenarioKinds.includes('happy_path') &&
        step.scenarioKinds.some((kind) => kind === 'interruption_recovery' || kind === 'correction'),
    })),
  }).chart
}

export default function AcceptanceBranchMap({ chain, regression, scenarioLabelByKey }) {
  const [stepKey, setStepKey] = useState(null)
  const [showMap, setShowMap] = useState(false)
  const { steps } = chain
  const chart = useMemo(() => buildAcceptanceBranchChart(steps), [steps])
  const step = steps.find((entry) => entry.key === stepKey) || steps[0]
  if (!step) return <p>当前业务链尚无办理步骤。</p>

  const diagram = (
    <WorkbenchSection flat headingLevel={4} title="办理路径">
      <MermaidDiagram chart={chart} label="业务步骤分支图" detailed showSourceOnError={false} />
      <p>箭头标明办理动作和去向，虚线表示正常办理之外的分支，橙色标出阻塞、退回或纠正路径。</p>
    </WorkbenchSection>
  )
  if (!regression) {
    return (
      <div className="erp-dev-data-branches">
        <FilterChipGroup
          aria-label="选择办理步骤"
          options={steps.map(({ key, label }, index) => ({ value: key, label: `${index + 1}. ${label}` }))}
          value={step.key}
          onChange={setStepKey}
        />
        <div className="erp-dev-data-selected-step">
          <WorkbenchSection flat headingLevel={4} title={step.label} aria-label="步骤核对">
            <StepDetails step={step} scenarioLabelByKey={scenarioLabelByKey} />
          </WorkbenchSection>
        </div>
        <details className="erp-dev-data-disclosure" onToggle={(event) => setShowMap(event.currentTarget.open)}>
          <summary>查看分支图</summary>
          {showMap ? diagram : null}
        </details>
      </div>
    )
  }
  return (
    <div className="erp-dev-data-branches">
      {diagram}
      <WorkbenchSection flat headingLevel={4} title="步骤核对" className="erp-dev-data-chain-step">
        <Select
          label="办理步骤"
          aria-label="选择办理步骤"
          allowClear={false /* 不可清空：始终核对当前链路中的一个步骤。 */}
          virtual={false}
          value={step.key}
          onChange={setStepKey}
          options={steps.map((entry) => ({
            value: entry.key,
            label: entry.label,
            title: `${entry.fromLabel} → ${entry.toLabel}`,
          }))}
        />
        <StepDetails step={step} regression={regression} scenarioLabelByKey={scenarioLabelByKey} />
      </WorkbenchSection>
    </div>
  )
}
