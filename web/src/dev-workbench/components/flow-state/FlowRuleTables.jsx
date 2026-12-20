import React, { useContext, useState } from 'react'
import { ArrowRightOutlined, CheckCircleOutlined, StopOutlined } from '@ant-design/icons'
import { Button, Checkbox } from 'antd'
import Select from '@/common/components/select/AppSelect'
import { WorkbenchSection, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { buildDevDocsLocation } from '../../pages/devDocsNavigation.mjs'
import { chainRuleTestingURL } from '../../config/devBusinessChainVerification.mjs'
import { BUSINESS_RULES } from '../../config/devBusinessRules.mjs'
import { buildMasterLifecycleGraph } from '../../config/devBusinessRuleGraphs.mjs'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'
import { FlowDiagramPrintContext } from './FlowDiagramPrintContext.mjs'

function RuleReader({ rules, title, selectLabel, states, lifecycle = false, selectedKey, onSelect }) {
  const [localKey, setLocalKey] = useState(null)
  const [expanded, setExpanded] = useState(false)
  const printing = useContext(FlowDiagramPrintContext)
  const key = onSelect ? selectedKey : localKey
  const rule = key === '' ? null : rules.find((item) => item.key === key) || (onSelect && key != null ? null : rules[0])
  const path = printing || expanded ? rule : rule?.pathLabels
  if (!rules.length) return null
  return (
    <WorkbenchSection
      flat
      headingLevel={3}
      title={title}
      className="erp-dev-flow-rule-table"
      data-action-rules={!lifecycle || undefined}
      data-master-lifecycle-rules={lifecycle || undefined}
    >
      <WorkbenchToolbar
        tools={rule && !printing ? (
          <Checkbox checked={expanded} onChange={(event) => setExpanded(event.target.checked)}>完整规则</Checkbox>
        ) : null}
      >
        <Select
          aria-label={selectLabel}
          className="erp-state-action-select"
          allowClear
          placeholder={`选择${selectLabel}`}
          virtual={false}
          value={rule?.key}
          options={rules.map((item) => ({ value: item.key, label: item.label }))}
          onChange={(key) => (onSelect || setLocalKey)(key ?? '')}
        />
        {printing && rule && <strong>{rule.label}</strong>}
        {rule?.states && <span>适用状态 · {rule.states.map((value) => lifecycle ? (value ? '启用' : '停用') : states.get(value)).join('、')}</span>}
        {rule?.authority && <span className="erp-state-boundary">{rule.authority}</span>}
        {lifecycle && rule && <span>{rule.key === 'warehouse' ? '编辑仓库后保存启停值' : '对象专属启用／停用动作'}</span>}
      </WorkbenchToolbar>
      {rule ? (
        <>
          {lifecycle ? <BusinessFlowDiagram key={rule.key} relationships flow={buildMasterLifecycleGraph(rule)} label={`${rule.label}启停与引用规则图`} legend="可重新启用" /> : null}
          <div className="erp-dev-flow-rule-detail">
            <section aria-label="办理条件与结果">
              <h4><CheckCircleOutlined aria-hidden />办理条件</h4>
              <span>{path.condition}</span>
              <ArrowRightOutlined aria-hidden />
              <h4>结果</h4>
              <span>{path.effect}</span>
            </section>
            <section aria-label="受阻与恢复" data-blocked>
              <h4><StopOutlined aria-hidden />受阻原因</h4>
              <span>{path.blocked}</span>
              <ArrowRightOutlined aria-hidden />
              <h4>纠正与恢复</h4>
              <span>{path.recovery}</span>
            </section>
          </div>
          {rule.relatedDocuments?.length || rule.verificationRuleIds?.length ? (
            <WorkbenchToolbar role="navigation" aria-label="关联说明与验证">
              {rule.relatedDocuments?.map((document) => {
                const location = buildDevDocsLocation(document)
                return (
                  <Button type="link" key={document.path + document.headingId} href={`${location.pathname}${location.search}${location.hash}`}>
                    {document.label}
                  </Button>
                )
              })}
              {rule.verificationRuleIds?.map((id) => (
                <Button type="link" key={id} href={chainRuleTestingURL(id)}>
                  {BUSINESS_RULES.find((item) => item.id === id)?.label}测试
                </Button>
              ))}
            </WorkbenchToolbar>
          ) : null}
        </>
      ) : null}
    </WorkbenchSection>
  )
}

export function FlowActionRules({ flow, stateKey = '', selectedKey, onSelect }) {
  const rules = stateKey
    ? flow.actionRules.filter((rule) => rule.states.includes(stateKey))
    : flow.actionRules
  return (
    <RuleReader
      rules={rules}
      title="办理规则"
      selectLabel="办理动作"
      selectedKey={selectedKey}
      onSelect={onSelect}
      states={new Map(flow.states.map((state) => [state.key, state.label]))}
    />
  )
}

export function MasterLifecycleRules({ flow, selectedKey, onSelect }) {
  return (
    <RuleReader
      rules={flow.lifecycleRules}
      title="启停规则"
      selectLabel="主数据对象"
      selectedKey={selectedKey}
      onSelect={onSelect}
      states={new Map(flow.states.map((state) => [state.key, state.label]))}
      lifecycle
    />
  )
}
