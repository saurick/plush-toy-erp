import React from 'react'
import { ArrowRightOutlined } from '@ant-design/icons'
import DiagramNodeIcon from './DiagramNodeIcon.jsx'
import { DIAGRAM_NODE_TYPES, diagramDomainStyle } from './diagramSemantics.mjs'
import './businessStepFlow.css'

export default function BusinessStepFlow({
  input,
  action,
  result,
  role,
  domain,
  type = 'business_action',
  typeLabel = DIAGRAM_NODE_TYPES[type],
  typeIcon = <DiagramNodeIcon type={type} />,
  inputLabel = '业务输入',
  resultLabel = '办理结果',
  reference = false,
}) {
  return (
    <div
      className="erp-node-flow"
      role="group"
      aria-label="输入、办理与结果"
      style={diagramDomainStyle(domain)}
    >
      <div>
        <small>{inputLabel}</small>
        <span>{input}</span>
      </div>
      <ArrowRightOutlined aria-hidden="true" />
      <div className="erp-node-flow__core">
        <small>
          {typeIcon}{' '}
          {typeLabel} · {role}
        </small>
        <strong>{action}</strong>
      </div>
      <ArrowRightOutlined aria-hidden="true" />
      <div data-reference={reference || undefined}>
        <small>{resultLabel}</small>
        <span>{result}</span>
      </div>
    </div>
  )
}
