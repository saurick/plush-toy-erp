import React, { useMemo, useRef } from 'react'
import { Alert, Button } from 'antd'
import { clearLinkedDocumentParams } from '../../utils/relatedDocumentNavigation.mjs'
import { getBusinessModule } from '../../config/businessModules.mjs'
import useBusinessPageContext, {
  BusinessPageContext,
} from '../../hooks/useBusinessPageContext.js'
import useBusinessPageState from '../../hooks/useBusinessPageState.js'
import useBusinessSearchParams from '../../hooks/useBusinessSearchParams.js'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { createSourceBusinessActionAttemptStore } from '../../utils/sourceBusinessAction.mjs'
import {
  getFinanceWorkspaceViews,
  resolveFinanceWorkspaceView,
} from '../../utils/financeWorkspaceViews.mjs'
import {
  BusinessPageLayout,
  BusinessToolbarWorkspace,
  PageHeaderCard,
} from '../business-list/BusinessListLayout.jsx'
import { BusinessViewSwitch } from '../business-visualizations/BusinessVisualizationFrame.jsx'
import { adminAccessRequestIdentity } from '../../utils/adminAccessRequestIdentity.mjs'
import { purchaseInvoiceAccess } from '../../utils/purchaseInvoiceAccess.mjs'
import FinanceInvoiceChecksPanel from './FinanceInvoiceChecksPanel.jsx'
import FinanceCreditNotesPanel from './FinanceCreditNotesPanel.jsx'
import FinanceSourceAdjustmentsPanel from './FinanceSourceAdjustmentsPanel.jsx'
import FinanceStatementPanel from './FinanceStatementPanel.jsx'

export default function FinanceWorkspace({ moduleKey, children, reconciliationRecords }) {
  const context = useBusinessPageContext()
  const adminProfile = context?.adminProfile || {}
  const [searchParams, setSearchParams] = useBusinessSearchParams()
  const [savedView, setSavedView] = useBusinessPageState(
    'financeWorkspaceView',
    ''
  )
  const attemptsRef = useRef(createSourceBusinessActionAttemptStore())
  const views = getFinanceWorkspaceViews(moduleKey, adminProfile)
  const activeView = resolveFinanceWorkspaceView({
    views,
    requestedView: searchParams.get('workspace') ||
      (searchParams.get('finance_view') === 'reconciliation' ? 'records' : undefined),
    savedView,
    hasRecordContext: [
      'link_keyword',
      'fact_id',
      'finance_fact_id',
      'finance_payment_id',
      'source_id',
      'sales_order_id',
    ].some((key) => searchParams.has(key)),
  })
  const pageContext = useMemo(
    () => ({
      ...context,
      financeWorkspace: {
        contentView: activeView,
        attemptsRef,
      },
    }),
    [context, activeView]
  )
  const can = (permission) => hasActionPermission(adminProfile, permission)
  const customerKey = adminProfile?.effective_session?.customer?.key || ''
  const changeView = (view) => {
    setSavedView(view)
    setSearchParams((current) => {
      const next = clearLinkedDocumentParams(current)
      for (const key of ['fact_id', 'finance_fact_id', 'source_type', 'source_id', 'sales_order_id']) next.delete(key)
      next.delete('finance_view')
      next.set('workspace', view)
      return next
    })
  }
  if (context?.taskBusiness) {
    return views.some(({ value }) => ['list', 'payments'].includes(value)) ? children : null
  }
  if (!activeView) {
    return <Alert
      type="info"
      message="当前岗位无法查看此记录"
      description={views.length
      ? <Button onClick={() => changeView(views[0].value)}>查看{views[0].label}</Button>
    : undefined}
    />
  }

  return (
    <BusinessPageContext.Provider value={pageContext}>
      <BusinessPageLayout className="erp-finance-workspace" inWorkspace>
        <PageHeaderCard
          compact
          title={getBusinessModule(moduleKey)?.title}
        />
        <BusinessToolbarWorkspace
          contentSwitch={
            views.length > 1 ? (
              <BusinessViewSwitch
                value={activeView}
                options={views}
                onChange={changeView}
              />
            ) : null
          }
        >
          {activeView === 'records' ? (
            reconciliationRecords
          ) : activeView === 'credits' ? (
            <FinanceCreditNotesPanel key={moduleKey} moduleKey={moduleKey} attemptsRef={attemptsRef} />
          ) : activeView === 'statement' ? (
            <FinanceStatementPanel
              key={`${moduleKey}:${adminAccessRequestIdentity(adminProfile)}:${searchParams.get('month') || 'current'}`}
              adminProfile={adminProfile}
              reviewMonth={searchParams.get('month')}
              inWorkspace
              moduleKey={moduleKey}
            />
          ) : activeView === 'invoice-checks' ? (
            <FinanceInvoiceChecksPanel
              key={adminAccessRequestIdentity(adminProfile)}
              canSave={purchaseInvoiceAccess(adminProfile).save}
            />
          ) : activeView === 'source-adjustments' ? (
            <FinanceSourceAdjustmentsPanel
              inWorkspace
              customerKey={customerKey}
              canCreate={can(PermissionCode.FINANCE_CREDIT_NOTE_CREATE)}
              attemptsRef={attemptsRef}
            />
          ) : (
            children
          )}
        </BusinessToolbarWorkspace>
      </BusinessPageLayout>
    </BusinessPageContext.Provider>
  )
}
