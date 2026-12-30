import React from 'react'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import SalesOrderSummaryPanel from './SalesOrderSummaryPanel.jsx'
import EngineeringMaterialSummaryPanel from './EngineeringMaterialSummaryPanel.jsx'
import FinancePaymentSummaryPanel from './FinancePaymentSummaryPanel.jsx'
import './workbenchSummaries.css'

const summaryPanels = {
  'sales-orders': SalesOrderSummaryPanel,
  materials: EngineeringMaterialSummaryPanel,
  payments: FinancePaymentSummaryPanel,
}

export default function WorkbenchSummaries({ selected, refreshRevision = 0 }) {
  const { adminProfile } = useBusinessPageContext() || {}
  const accessKey = adminAccessRequestIdentity(adminProfile)
  const Panel = summaryPanels[selected]
  return (
    <section
      className="erp-business-toolbar-workspace erp-workbench-summaries"
      aria-label="业务汇总明细"
      data-page-table-region
      data-table-scroll-scope
    >
      <Panel key={`${selected}:${accessKey}`} refreshRevision={refreshRevision} />
    </section>
  )
}
