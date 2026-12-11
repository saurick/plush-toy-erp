import React from 'react'
import { PRODUCTION_WIP_OPERATION_LABELS } from '../../utils/productionWipModel.mjs'

const steps = [
  { operation: 'FABRIC_PROCESSING' },
  { operation: 'SEWING', method: '本厂或外发' },
  { operation: 'HANDWORK', method: '本厂或外发' },
  { operation: 'PACKAGING' },
]

export default function ProductionRouteHelp() {
  return (
    <div className="erp-business-page-help__flow">
      <ol aria-label="生产路线工序顺序">
        {steps.map(({ operation, method }, index) => (
          <li key={operation}>
            <span aria-hidden="true">{index + 1}</span>
            <p><strong>{PRODUCTION_WIP_OPERATION_LABELS[operation]}</strong>{method ? ` · ${method}` : null}</p>
          </li>
        ))}
      </ol>
    </div>
  )
}
