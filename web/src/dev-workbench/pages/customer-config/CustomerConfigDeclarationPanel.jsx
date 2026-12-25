import { useMemo } from 'react'
import { WorkbenchSection } from '../../components/WorkbenchPattern.jsx'
import CustomerConfigDeclarationTable from './CustomerConfigDeclarationTable.jsx'
import { buildCustomerConfigDeclarations } from './customerConfigDeclarations.mjs'

export default function CustomerConfigDeclarationPanel({ overview, controlsHost }) {
  const { sources, rows } = useMemo(() => buildCustomerConfigDeclarations(overview), [overview])

  return (
    <WorkbenchSection
      id="dev-customer-declaration-detail"
      flat
      title="配置声明"
      description={overview.customerPackageSummary.label}
    >
      <CustomerConfigDeclarationTable sources={sources} rows={rows} controlsHost={controlsHost} />
    </WorkbenchSection>
  )
}
