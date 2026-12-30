import React, { useCallback, useContext } from 'react'
import { BranchesOutlined } from '@ant-design/icons'
import { ConfigProvider } from 'antd'
import SupplementalHelp from '../help/SupplementalHelp.jsx'
import { diagramNotations, resolveDiagramNotation } from './diagramNotation.mjs'

import './diagramViewControls.css'

export function DiagramHeading({ title, notation, section, counts, metadata, children }) {
  return (
    <div className="erp-diagram-view-controls__heading">
      {section ? <h3 tabIndex={-1}>{title}</h3> : <h2>{title}</h2>}
      <DiagramNotationHelp notation={notation} metadata={metadata} />
      {children}
      {counts && <span className="erp-diagram-view-controls__counts">{counts}</span>}
    </div>
  )
}

export default function DiagramNotationHelp({ notation, metadata }) {
  const guide = diagramNotations[resolveDiagramNotation({ notation })]
  const { getPopupContainer } = useContext(ConfigProvider.ConfigContext)
  // 原生全屏和手动弹出层都位于顶层，挂在 body 下的提示会被遮住。
  const container = useCallback((trigger) => {
    const doc = trigger.ownerDocument
    const viewer = trigger.closest('[data-mermaid-fullscreen="true"][popover]')
    if (viewer) return viewer
    return doc.fullscreenElement?.contains(trigger)
      ? doc.fullscreenElement
      : getPopupContainer?.(trigger) ?? doc.body
  }, [getPopupContainer])
  return (
    <ConfigProvider getPopupContainer={container}>
      <span data-diagram-notation={notation} className="erp-diagram-notation-badge">
        <SupplementalHelp
          key={notation}
          aria-label="查看图形规范"
          label="图形规范"
          title={guide.title}
          iconPosition="end"
          width={360}
          placement="bottom"
          content={(
            <div className="erp-diagram-notation">
              {metadata}
              <div><strong>读图方法</strong> {guide.read}</div>
              <div><strong>适用范围</strong> {guide.scope}</div>
              <div><strong>规范依据</strong> {guide.source}</div>
            </div>
          )}
        >
          {notation === 'bpmn' && <BranchesOutlined aria-hidden />}
          {guide.badge}
        </SupplementalHelp>
      </span>
    </ConfigProvider>
  )
}
