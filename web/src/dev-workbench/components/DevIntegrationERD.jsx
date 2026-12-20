import React from 'react'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import purchaseSchema from '../../../../server/docs/database/销售与采购.md?raw'
import inventorySchema from '../../../../server/docs/database/库存与质检.md?raw'
import financeSchema from '../../../../server/docs/database/出货与财务.md?raw'
import { buildIntegrationERD } from '../config/devIntegrationArchitecture.mjs'
import { WorkbenchNotice } from './WorkbenchPattern.jsx'
import DevIntegrationDiagram from './DevIntegrationDiagram.jsx'

const diagram = buildIntegrationERD({
  'server/docs/database/销售与采购.md': purchaseSchema,
  'server/docs/database/库存与质检.md': inventorySchema,
  'server/docs/database/出货与财务.md': financeSchema,
})

export default function DevIntegrationERD(props) {
  if (!diagram) return <WorkbenchNotice tone="error" title="采购表关系待核对" description="图中的字段、关系或布局与当前数据库字典不完整。" />
  return <DiagramViewer renderer={DevIntegrationDiagram} diagram={diagram} {...props} />
}
