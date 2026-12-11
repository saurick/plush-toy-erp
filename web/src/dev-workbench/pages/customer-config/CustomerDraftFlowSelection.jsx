import { lazy, Suspense, useState } from 'react'
import { Button } from 'antd'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { customerProcessPreviewDefinition, DEV_FLOW_STATE_CATALOG } from '../../config/devFlowStateCatalog.mjs'
import { WorkbenchFacts } from '../../components/WorkbenchPattern.jsx'

const flowGroups = Object.groupBy(DEV_FLOW_STATE_CATALOG.processDefinitions, ({ processKey }) => processKey)
const ProcessDefinitionCard = lazy(async () => ({
  default: (await import('../../components/flow-state/RuntimeView.jsx')).ProcessDefinitionCard,
}))
const flowOptions = Object.entries(flowGroups).map(([value, definitions]) => ({
  value,
  label: definitions[0].label.split('（')[0],
}))

export function draftRuntimeSelections(overrides) {
  return DEV_FLOW_STATE_CATALOG.processDefinitions
    .filter(({ processKey, key }) => overrides[processKey] === key)
    .map(({ processKey, processVersion, variantKey, businessRefType }) =>
      ({ processKey, processVersion, variantKey, businessRefType }))
}

export default function CustomerDraftFlowSelection({
  disabled, overrides, onChange, templateSelections, editing = false, checked, initialProcessKey,
}) {
  const [processKey, setProcessKey] = useState(() => flowGroups[initialProcessKey] ? initialProcessKey : flowOptions[0].value)
  const [showDiagram, setShowDiagram] = useState(editing)
  const variants = flowGroups[processKey]
  const template = templateSelections.find((item) => item.processKey === processKey)
  const baseline = variants.find((definition) => definition.variantKey === template?.variantKey &&
    definition.businessRefType === template.businessRefType && definition.processVersion === template.processVersion)
  const choice = variants.find(({ key }) => key === overrides[processKey]) || (editing ? null : baseline)
  const secondOption = variants.find(({ key }) => key !== choice?.key)
  const other = baseline?.key !== choice?.key ? baseline : secondOption
  const changed = choice?.nodes.filter(({ key }) => !other?.nodes.some((node) => node.key === key))
  const removed = other?.nodes.filter(({ key }) => !choice?.nodes.some((node) => node.key === key))
  const includesOtherNodes = changed?.length === 1 && removed?.length === 0
  const excludesOtherNodes = removed?.length === 1 && changed?.length === 0
  const optionalNode = includesOtherNodes ? changed[0] : excludesOtherNodes ? removed[0] : null
  const compiled = choice && customerProcessPreviewDefinition(choice, checked)

  return (
    <details open={editing || undefined}>
      <summary>选择登记流程{Object.keys(overrides).length ? `（已选择 ${Object.keys(overrides).length} 项）` : ''}</summary>
      <p>
        {editing
          ? '每个流程只能选择一个已登记的完整变体。取消选择会移除草稿中的该流程。'
          : '每个流程只能选择一个已登记的完整变体。模板的其他流程和配置继续保留。'}
      </p>
      <WorkbenchFacts
        items={[
          {
            label: '选择流程',
            value: <AppSelect aria-label="选择流程" value={processKey} allowClear={false /* 不可清空：查看变体时需要确定当前流程。 */} options={flowOptions} onChange={setProcessKey} disabled={disabled} />,
          },
          {
            label: '草稿变体',
            value: (
              <AppSelect
                aria-label="草稿变体"
                value={overrides[processKey] || null}
                placeholder={editing ? '未选择此流程' : baseline ? `沿用模板 · ${baseline.label}` : '模板未预选'}
                options={variants.map(({ key, label }) => ({ value: key, label }))}
                onChange={(key) => onChange(processKey, key)}
                disabled={disabled}
              />
            ),
          },
          ...(choice ? [
            { label: '登记节点', value: choice.nodes.map(({ label }) => label).join('、') },
            ...(other ? [
              { label: '比较范围', value: other.label },
              ...(changed.length ? [{ label: '此选项多出', value: changed.map(({ label }) => label).join('、') }] : []),
              ...(removed.length ? [{ label: '另一选项多出', value: removed.map(({ label }) => label).join('、') }] : []),
            ] : []),
          ] : baseline && editing ? [{ label: '此次移除', value: baseline.label }] : []),
        ]}
      />
      {choice ? (
        <>
          {optionalNode ? (
            <Button disabled={disabled} onClick={() => onChange(processKey, other.key)}>
              {includesOtherNodes ? '略过' : '加入'}{optionalNode.label}
            </Button>
          ) : <p>当前登记走法的节点按产品合同办理。</p>}
          <Button type="text" aria-expanded={showDiagram} onClick={() => setShowDiagram((open) => !open)}>
            {showDiagram ? '收起选中流程图' : '查看选中流程图'}
          </Button>
          {showDiagram ? (
            <Suspense fallback={<p role="status">正在读取登记流程图…</p>}>
              <p>
                {compiled
                  ? `客户候选编译图 · ${checked.previewRevision}`
                  : '产品基准走法 · 客户审批条件以候选编译为准'}
                {compiled && checked.approvalEnabled?.[choice.key] === false ? ' · 审批已停用，办理受阻' : ''}
              </p>
              <ProcessDefinitionCard key={choice.key} definition={compiled || choice} />
            </Suspense>
          ) : null}
        </>
      ) : null}
    </details>
  )
}
