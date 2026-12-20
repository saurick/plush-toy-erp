import { useEffect, useMemo, useRef } from 'react'
import { WorkbenchSection } from '../../components/WorkbenchPattern.jsx'
import CustomerConfigDeclarationTable from './CustomerConfigDeclarationTable.jsx'
import { buildCustomerConfigDeclarations } from './customerConfigDeclarations.mjs'

export default function CustomerConfigDeclarationPanel({ overview }) {
  const title = useRef(null)
  const { sources, rows } = useMemo(() => buildCustomerConfigDeclarations(overview), [overview])

  useEffect(() => {
    title.current?.focus({ preventScroll: true })
  }, [])

  return (
    <WorkbenchSection
      flat
      title={<span ref={title} tabIndex={-1}>配置声明</span>}
      description={overview.customerPackageSummary.label}
    >
      <CustomerConfigDeclarationTable sources={sources} rows={rows} />
    </WorkbenchSection>
  )
}
