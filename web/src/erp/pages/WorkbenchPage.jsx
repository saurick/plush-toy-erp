import React, { useEffect, useState } from 'react'
import { Card } from 'antd'
import { useLocation, useOutletContext } from 'react-router-dom'
import usePaneSearchParams from '../hooks/usePaneSearchParams.js'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import { canOpenRelatedDocumentPath } from '../utils/relatedDocumentNavigation.mjs'
import { progressBoardAccess, progressTaskNavigation } from '../utils/progressBoardAccess.mjs'
import useBusinessStatistics from '../components/business-visualizations/useBusinessStatistics.jsx'
import BusinessProgressDrawer from '../components/business-visualizations/BusinessProgressDrawer.jsx'
import '../styles/app/progress-board.css'
import useBusinessNavigate from '../hooks/useBusinessNavigate.js'

import Empty from '@/common/components/empty/AppEmpty.jsx'
import { PageHeaderCard } from '../components/business-list/BusinessListLayout.jsx'
import WorkbenchSummaries from '../components/workbench/WorkbenchSummaries.jsx'
import { ProductCoreDashboard } from '../components/workflow/WorkflowDashboardViews.jsx'
import { desktopSummaryOptions } from '../utils/workbenchSummary.mjs'

export default function WorkbenchPage() {
  const { adminProfile, allowedMenuPaths } = useOutletContext()
  const navigate = useBusinessNavigate()
  if (adminProfile?.is_super_admin === true && !adminProfile.effective_session?.customer?.key) {
    return <ProductCoreDashboard onNavigate={navigate} />
  }
  const options = desktopSummaryOptions(adminProfile, allowedMenuPaths)
  if (!options.length) return <Card><Empty description="当前岗位没有可查看的业务汇总" /></Card>
  return <SummaryView options={options} />
}

function SummaryView({ options }) {
  const outlet = useOutletContext()
  const { adminProfile, registerPageRefresh, allowedMenuPaths } = outlet
  const [params, setParams, readParams] = usePaneSearchParams()
  const location = useLocation()
  const navigate = useBusinessNavigate()
  const [refreshRevision, setRefreshRevision] = useState(0)
  const selected = options.find((option) => option.value === params.get('summary'))?.value || options[0]?.value
  const active = selected === 'statistics'
  const access = progressBoardAccess(adminProfile)
  const openTask = progressTaskNavigation(outlet, navigate)
  const [selection, setSelection] = useState(() => {
    const saved = location.state?.progressReturn
    if (!active || !access.sales || saved?.adminID !== adminProfile?.id || saved?.detail?.view !== 'orders') return null
    return { ...saved.detail, profile: adminProfile }
  })
  const openOrderTask = (taskID, context) => {
    const { profile: _profile, ...detail } = selection
    openTask(taskID, { rowID: detail.id, orderNo: detail.orderNo, detail: { ...detail, ...context } })
  }
  const statistics = useBusinessStatistics({
    active,
    adminProfile,
    outlet,
    params,
    setParams,
    navigate,
    canOpen: (path) => canOpenRelatedDocumentPath({ path, adminProfile, allowedMenuPaths }),
    onOpenOrder: (row) => setSelection({ id: row.id, view: row.view, orderNo: row.order_no, profile: adminProfile }),
  })
  useEffect(() => {
    if (active || !selected) return undefined
    return registerPageRefresh?.(() => {
      setRefreshRevision((current) => current + 1)
      return true
    })
  }, [registerPageRefresh, active, selected])

  return (
    <section aria-label="业务汇总" data-table-scroll-scope={active || undefined} className={active ? 'erp-progress-board erp-progress-board--statistics' : 'erp-dashboard-page erp-business-page-layout'}>
      <PageHeaderCard
        compact
        title="业务汇总"
        viewSwitch={options.length > 0 && (
          <SlidingTabList
            aria-label="业务汇总一级页签"
            value={selected}
            options={options}
            onChange={(value) => {
              const next = readParams()
              next.set('summary', value)
              setSelection(null)
              setParams(next)
            }}
          />
        )}
      />
      {active ? (
        <>
          {statistics.content}
          <BusinessProgressDrawer
            sourceOrder={statistics.sourceOrders?.find((row) => row.id === selection?.id)}
            selection={selection?.profile === adminProfile ? selection : null}
            onOpenTask={openTask ? openOrderTask : undefined}
            onClose={() => {
              setSelection(null)
              if (location.state?.progressReturn) setParams(params, { replace: true, state: { ...location.state, progressReturn: undefined } })
            }}
            adminProfile={adminProfile}
            canReadProduction={access.production}
          />
        </>
      ) : (
        <WorkbenchSummaries selected={selected} refreshRevision={refreshRevision} />
      )}
    </section>
  )
}
