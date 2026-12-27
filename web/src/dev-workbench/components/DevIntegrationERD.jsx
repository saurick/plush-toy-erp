import React from 'react'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { integrationERD as diagram } from '../config/devIntegrationErdSource.mjs'
import { WorkbenchNotice } from './WorkbenchPattern.jsx'
import DevIntegrationDiagram from './DevIntegrationDiagram.jsx'

export default function DevIntegrationERD(props) {
  if (!diagram) return <WorkbenchNotice tone="error" title="采购表关系待核对" description="图中的字段、关系或布局与当前数据库字典不完整。" />
  return <DiagramViewer renderer={DevIntegrationDiagram} diagram={diagram} {...props} />
}
