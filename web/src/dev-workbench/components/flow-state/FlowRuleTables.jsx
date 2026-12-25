import React, { useState } from 'react'
import { ArrowRightOutlined, CheckCircleOutlined, StopOutlined } from '@ant-design/icons'
import { DevReferenceLink } from '../DevReadingNavigation.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { WorkbenchSection, WorkbenchToolbar } from '../WorkbenchPattern.jsx'
import { buildDevDocsLocation } from '../../pages/devDocsNavigation.mjs'
import { chainRuleTestingURL } from '../../config/devBusinessChainVerification.mjs'
import { BUSINESS_RULES } from '../../config/devBusinessRules.mjs'
import { buildMasterLifecycleGraph } from '../../config/devBusinessRuleGraphs.mjs'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'

function RuleReader({ rules, title, selectLabel, states, lifecycle = false, selectedKey, onSelect }) {
  const [localKey, setLocalKey] = useState(null)
  const key = onSelect ? selectedKey : localKey
  const rule = key === '' ? null : rules.find((item) => item.key === key) || (onSelect && key != null ? null : rules[0])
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
      <WorkbenchToolbar>
        <FixedFilterPicker
          label={selectLabel}
          className="erp-state-action-select"
          emptyLabel={`选择${selectLabel}`}
          value={rule?.key}
          options={rules.map((item) => ({ value: item.key, label: item.label }))}
          onChange={(key) => (onSelect || setLocalKey)(key ?? '')}
        />
        {rule?.states && <span>适用状态 · {rule.states.map((value) => lifecycle ? (value ? '启用' : '停用') : states.get(value)).join('、')}</span>}
        {rule?.authority && <span className="erp-state-boundary">{rule.authority}</span>}
        {lifecycle && rule && <span>{rule.key === 'warehouse' ? '编辑仓库后保存启停值' : '对象专属启用／停用动作'}</span>}
      </WorkbenchToolbar>
      {rule ? (
        <>
          {lifecycle ? <BusinessFlowDiagram notation="association" key={rule.key} relationships flow={buildMasterLifecycleGraph(rule)} label={`${rule.label}启停与引用规则图`} legend="可重新启用" /> : null}
          <div className="erp-dev-flow-rule-detail">
            <section aria-label="办理条件与结果">
              <h4><CheckCircleOutlined aria-hidden />办理条件</h4>
              <span>{rule.condition}</span>
              <ArrowRightOutlined aria-hidden />
              <h4>结果</h4>
              <span>{rule.effect}</span>
            </section>
            <section aria-label="受阻与恢复" data-blocked>
              <h4><StopOutlined aria-hidden />受阻原因</h4>
              <span>{rule.blocked}</span>
              <ArrowRightOutlined aria-hidden />
              <h4>纠正与恢复</h4>
              <span>{rule.recovery}</span>
            </section>
          </div>
          {rule.relatedDocuments?.length || rule.verificationRuleIds?.length ? (
            <WorkbenchToolbar role="navigation" aria-label="关联说明与验证">
              {rule.relatedDocuments?.map((document) => {
                const location = buildDevDocsLocation(document)
                return (
                  <DevReferenceLink key={document.path + document.headingId} to={`${location.pathname}${location.search}${location.hash}`}>
                    {document.label}
                  </DevReferenceLink>
                )
              })}
              {rule.verificationRuleIds?.map((id) => (
                <DevReferenceLink key={id} to={chainRuleTestingURL(id)}>
                  {BUSINESS_RULES.find((item) => item.id === id)?.label}测试
                </DevReferenceLink>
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
