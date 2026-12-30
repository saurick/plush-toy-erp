import React, { useMemo } from 'react'
import { ArrowRightOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import BusinessChainSymbol from './BusinessChainSymbol.jsx'
import BusinessStepFlow from '@/common/components/diagram/BusinessStepFlow.jsx'
import BusinessFlowDiagram from './BusinessFlowDiagram.jsx'
import {
  CHAIN_DESIGN_DOMAINS,
  CHAIN_DESIGN_TYPES,
} from '../../config/devBusinessChainDesign.mjs'
import { nodePathDiagram, nodeRelationDiagram } from '../../config/devBusinessNodeDiagrams.mjs'
import { nodeAliases } from '../../config/devBusinessChainNodeCatalog.mjs'
import WorkbenchReadingViews from '../WorkbenchReadingViews.jsx'
import { WorkbenchFacts } from '../WorkbenchPattern.jsx'
import './businessNodeFlow.css'

export const ownerText = (node) =>
  node.type === 'system'
    ? '系统处理'
    : node.roleLabels.join('、') ||
      (node.type === 'business_action' ? '岗位待核对' : '按关联动作查看岗位')

export function NodeFlow({ node, row, ports, role }) {
  const [input, output] = ports
  const reference =
    row?.required ?? node?.source.ports?.outcomeKind === 'requires'
  const type = node?.type || 'business_action'
  return (
    <BusinessStepFlow
      input={input}
      inputLabel={row?.exception ? '对应工序' : '业务输入'}
      action={row?.label || node.label}
      domain={node?.domain}
      type={type}
      typeIcon={<BusinessChainSymbol type={type} terminal={node?.terminal} />}
      typeLabel={row?.stageKey ? '履约工序' : CHAIN_DESIGN_TYPES[type]}
      role={role}
      result={output}
      resultLabel={row?.stageKey
        ? '工序结果'
        : reference
          ? '交接对象'
          : node?.splitInto
            ? '分组内容'
            : !node?.input && !node?.processNode
              ? '下游关系'
              : '办理结果'}
      reference={reference}
    />
  )
}

export function NodeReferences({ uses, renderReference }) {
  if (!uses.length) return null
  return (
    <section className="erp-node-references" aria-label="场景与履约引用">
      <strong className="erp-node-references__heading">场景与履约引用 · {uses.length} 处</strong>
      {uses.map((use) => {
        const { scene, stage, at, fulfillment, substep, action, label } = use
        return (
          <div key={scene ? `${scene}:${stage}:${at}` : `${fulfillment}:${substep}:${action}`}>
            <span className="erp-node-references__type">
              {renderReference ? (scene ? 'L1 阶段路线' : 'L0 订单履约全景') : (scene ? '场景' : '履约')}
            </span>
            {renderReference ? renderReference(use) : <span>{label}</span>}
          </div>
        )
      })}
    </section>
  )
}

export function NodePath({ flow, node }) {
  return (
    <BusinessFlowDiagram
      notation="lineage"
      title="办理路径"
      label="输入、办理与结果"
      connectionScope={`node-path:${node.id}`}
      flow={flow}
      detailed
      selectedKey={node.id}
    />
  )
}

export function NodeComposition({ library, entry, context, facts, condition, summary, children }) {
  const { node, uses } = entry
  const aliases = nodeAliases(node)
  const { flow, ports } = useMemo(() => nodePathDiagram(library, entry, facts), [library, entry, facts])
  const inputs = facts ? [!ports.has('input') && !facts.input.isState && facts.input, facts.before].filter(Boolean) : []
  const outputs = facts ? [!ports.has('output') && !facts.output.isState && facts.output, facts.after].filter(Boolean) : []
  const shown = new Set([node.label, node.input, node.output, node.atomicEvidence?.responsibility,
    ...inputs.map(({ value }) => value), ...outputs.map(({ value }) => value)])
  const descriptions = node.processNode ? [node.type === 'task' ? null : condition] : [node.definition, condition]
  const conditions = [...new Set(descriptions.filter((text) => text && !shown.has(text)))]
  return (
    <section className="erp-node-profile" aria-label="输入与输出">
      <div className="erp-node-profile__source">
        {[...new Set([CHAIN_DESIGN_DOMAINS[node.domain], node.chainLabel, node.variantLabel].filter(Boolean))].join(' · ')}
        {aliases.length > 0 && <span>常用说法 {aliases.join('、')}</span>}
      </div>
      {summary.length > 0 && <WorkbenchFacts aria-label="节点办理总览" layout="rows" items={summary} />}
      <WorkbenchReadingViews
        key={node.id}
        label="节点关系图"
        initial="path"
        options={[
          { value: 'path', label: '办理路径', content: <NodePath flow={flow} node={node} /> },
          { value: 'relations', label: '任务与单据', content: <NodeRelations library={library} node={node} context={context} /> },
        ]}
      />
      <div className="erp-node-profile__facts">
        {inputs.length || outputs.length ? (
          <div className="erp-node-profile__states">
            {inputs.length > 0 && <WorkbenchFacts items={inputs} />}
            {inputs.length > 0 && outputs.length > 0 && <ArrowRightOutlined aria-hidden="true" />}
            {outputs.length > 0 && <WorkbenchFacts items={outputs} />}
          </div>
        ) : null}
        {conditions.map((text) => (
          <div key={text} className="erp-node-profile__guard">
            <SafetyCertificateOutlined aria-label="接入条件" /> {text}
          </div>
        ))}
      </div>
      {node.representedBy && <span>对应流程动作 · {library.byId.get(node.representedBy).label}</span>}
      {children}
      <NodeReferences uses={uses} />
    </section>
  )
}

export function NodeRelations({ library, node, context }) {
  const flow = useMemo(() => nodeRelationDiagram(library, node, context), [library, node, context])
  return (
    <BusinessFlowDiagram
      notation="lineage"
      title="任务与单据"
      label="任务与单据关系图"
      viewerLabel="任务与单据关联"
      connectionScope={`node-relations:${node.id}`}
      flow={flow}
      detailed
      selectedKey={node.id}
    />
  )
}
