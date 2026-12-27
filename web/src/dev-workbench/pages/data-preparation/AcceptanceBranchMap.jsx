import { useMemo, useState } from 'react'
import { Descriptions, Space, Tag } from 'antd'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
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

function buildAcceptanceBranchGraph(steps) {
  const labels = [...new Set(steps.flatMap((step) => [step.fromLabel, step.toLabel]))]
  return buildBusinessFlowMermaid({
    notation: 'dependency',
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
  })
}

export default function AcceptanceBranchMap({ chain, regression, scenarioLabelByKey }) {
  const [stepKey, setStepKey] = useState(null)
  const { steps } = chain
  const graph = useMemo(() => buildAcceptanceBranchGraph(steps), [steps])
  const step = steps.find((entry) => entry.key === stepKey) || steps[0]
  if (!step) return <p>当前业务链尚无办理步骤。</p>

  const diagram = (
    <WorkbenchSection flat headingLevel={4} title="办理路径">
      <DiagramViewer notation={graph.notation} graph={graph} label="业务步骤分支图" detailed showSourceOnError={false} />
      <p>沿箭头查看办理动作和去向。勾选图例可突出对应路径，选择办理步骤可核对岗位、前置状态和结果。</p>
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
        {diagram}
      </div>
    )
  }
  return (
    <div className="erp-dev-data-branches">
      {diagram}
      <WorkbenchSection flat headingLevel={4} title="步骤核对" className="erp-dev-data-chain-step">
        <FixedFilterPicker
          label="办理步骤"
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
