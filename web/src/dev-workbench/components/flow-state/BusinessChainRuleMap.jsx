import React from 'react'
import { ArrowRightOutlined, LinkOutlined, LockOutlined, RightOutlined, SafetyCertificateOutlined, SyncOutlined } from '@ant-design/icons'
import DiagramNodeIcon from '@/common/components/diagram/DiagramNodeIcon.jsx'
import { diagramNodeType } from '@/common/components/diagram/diagramSemantics.mjs'
import { PermissionLabel } from '../../../common/consts/permissions.generated.mjs'
import { describeDevBusinessChainResponsibility } from '../../config/devBusinessChainProjection.mjs'
import { chainStepSourceAccessFacts } from '../../config/devBusinessChainVerification.mjs'
import { WorkbenchFacts } from '../WorkbenchPattern.jsx'

function StatePath({ from, to, showObject }) {
  const state = from || to
  const unchanged = from && to && from.stateKey === to.stateKey
  return (
    <span className="erp-rule-path" aria-label={state.object} title={state.object} role="group">
      {showObject && <strong>{state.object}</strong>}
      {from && !unchanged && <span>{from.label}</span>}
      {from && to && (unchanged ? <SyncOutlined aria-label="状态保持" /> : <ArrowRightOutlined aria-label="变为" />)}
      {to && <span data-result>{to.label}</span>}
    </span>
  )
}

function Endpoint({ endpoint, title, paths, reference }) {
  const { node, kind } = endpoint
  return (
    <section className="erp-rule-map__node" data-reference={reference || undefined} aria-label={title}>
      <span className="erp-rule-map__caption">
        <DiagramNodeIcon type={diagramNodeType(node)} /><span>{title}</span>
        {paths.length > 0 && <span>· {kind}</span>}
      </span>
      <strong>{node.label}</strong>
      {paths.length ? paths.map(({ from, to }) => (
        <StatePath key={pathKey(from, to)} from={from} to={to} showObject={node.machineKeys.length > 1} />
      )) : <span>{kind}</span>}
    </section>
  )
}

const pathKey = (from, to) => [(from || to).machineKey, from?.stateKey, to?.stateKey].join(':')

export default function BusinessChainRuleMap({ chain, step, context, rules, children }) {
  const { input, output, states } = context
  const { ports, responsibility } = step
  const reference = ports.outcomeKind === 'requires'
  const references = ports.requiredReferences.filter(({ objectKey }) => !reference || objectKey !== output.node.key)
  const access = chainStepSourceAccessFacts(step)
  const permission = !access.length && responsibility.capabilityKeys.map((key) => PermissionLabel[key]).join('、')
  // 同一单据可以原地变更。只将所属对象明确的状态放进端点，其他对象独立展示。
  const paths = [
    ...states.preconditions.map((from) => ({ from })),
    ...states.transitions,
    ...states.results.map((to) => ({ to })),
  ]
  const byPort = Object.groupBy(paths, ({ from, to }) => {
    if (from && to && states.transitions.length > 1) return 'other'
    if (to && output.node.machineKeys.includes(to.machineKey)) return 'output'
    if (!to && input.node.machineKeys.includes(from.machineKey)) return 'input'
    return 'other'
  })
  return (
    <>
      <div className="erp-verification-board" role="group" aria-label="办理规则图">
        <div className="erp-rule-map" data-outcome={ports.outcomeKind}>
          <Endpoint title="必需输入" endpoint={input} paths={byPort.input || []} />
          <span className="erp-rule-map__wire" aria-hidden="true" />
          <section className="erp-rule-map__node erp-rule-map__owner" aria-label="办理岗位">
            <span className="erp-rule-map__caption">
              <DiagramNodeIcon type={responsibility.mode === 'human' ? 'role' : 'system'} /> 办理岗位
            </span>
            <strong>{describeDevBusinessChainResponsibility(responsibility)}</strong>
            {permission && <span><LockOutlined aria-label="动作权限" /> {permission}</span>}
          </section>
          <span className="erp-rule-map__wire" data-reference={reference || undefined} aria-hidden="true" />
          <Endpoint title={reference ? '交接对象' : '业务产出'} endpoint={output} paths={byPort.output || []} reference={reference} />
        </div>
        {byPort.other || references.length ? (
          <div className="erp-rule-map__states">
            {references.map(({ objectKey }) => (
              <span key={objectKey}><LinkOutlined /> 还需核对 {chain.nodes.find(({ key }) => key === objectKey).label}</span>
            ))}
            {byPort.other?.map(({ from, to }) => (
              <span key={pathKey(from, to)}>
                {from && to ? null : from ? '前提' : '结果'}
                <StatePath from={from} to={to} showObject />
              </span>
            ))}
          </div>
        ) : null}
        {step.condition && (
          <div className="erp-rule-map__condition">
            <SafetyCertificateOutlined aria-label="办理条件" />
            <span>{step.condition}</span>
          </div>
        )}
      </div>
      {children}
      <section className="erp-verification-folds" aria-label="通用办理规则">
        {access.length > 0 && (
          <details>
            <summary><LockOutlined /> <strong>来源读取与权限</strong><span>{access.length} 项</span><RightOutlined /></summary>
            <WorkbenchFacts items={access} />
          </details>
        )}
        {rules.map((rule) => (
          <details key={rule.id} data-step-rule={rule.id}>
            <summary>
              <SafetyCertificateOutlined />
              <strong>{rule.label}</strong>
              <span>{ports.quantityRuleIds.includes(rule.id) ? '数量或金额' : '办理规则'}</span>
              <RightOutlined />
            </summary>
            <p>{rule.standard}</p>
          </details>
        ))}
      </section>
    </>
  )
}
