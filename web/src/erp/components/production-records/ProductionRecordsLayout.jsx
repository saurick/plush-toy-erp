import React, { Suspense } from 'react'
import { Outlet } from 'react-router-dom'
import useResponsiveSwitch from '@/common/components/navigation/useResponsiveSwitch.js'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { lazyWithDynamicImportRetry } from '@/common/utils/lazyImportRetry.mjs'
import { WarehouseProductionKind } from '../../../common/consts/statuses.generated.mjs'
import { resolveProductionRecordView } from '../../utils/productionRecordViews.mjs'
import useBusinessSearchParams from '../../hooks/useBusinessSearchParams.js'
import { BusinessPageStateScopeProvider } from '../../hooks/useBusinessPageState.js'
import { BusinessViewSwitch } from '../business-visualizations/BusinessVisualizationFrame.jsx'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { Loading } from '@/common/components/loading'
import { BusinessPageLayout, BusinessToolbarWorkspace } from '../business-list/BusinessListLayout.jsx'
import './productionRecords.css'

const ProductionExceptionDecisionPanel = lazyWithDynamicImportRetry(() => import('../production-exceptions/ProductionExceptionDecisionPanel.jsx'))
const WarehouseProductionWorkPage = lazyWithDynamicImportRetry(() => import('../../pages/WarehouseProductionWorkPage.jsx'))

export default function ProductionRecordsLayout() {
  const context = useBusinessPageContext()
  const [params, setParams] = useBusinessSearchParams()
  const { options, activeKey } = resolveProductionRecordView(params, context?.adminProfile)
  const switching = useResponsiveSwitch(activeKey, params.toString())
  const changeView = (display) => {
    if (display === activeKey) {
      switching.cancel()
      return
    }
    switching.request(display, () => setParams({ display }), { before: context?.confirmPageLeave })
  }
  const scope = ['list', 'process'].includes(activeKey) ? 'records' : activeKey
  const workspaceContext = React.useMemo(
    () => ({
      ...context,
      productionRecordsWorkspace: true,
      productionDisplay: activeKey,
    }),
    [context, activeKey]
  )

  if (!activeKey) return <Empty description="当前账号没有可查看的生产执行或异常记录" />
  const switcher = (
    <BusinessViewSwitch
      aria-label="生产执行与异常"
      value={switching.selected}
      options={options}
      onChange={changeView}
      onReselect={changeView}
    />
  )
  return (
    <BusinessPageLayout className="erp-production-record-workspace">
      <BusinessToolbarWorkspace contentSwitch={switcher} switching={switching.pending}>
        <BusinessPageStateScopeProvider key={scope} value={scope}>
          <Suspense fallback={<Loading />}>
            {activeKey === 'exceptions' ? (
              <ProductionExceptionDecisionPanel adminProfile={context.adminProfile} />
            ) : activeKey === 'process-return' ? (
              <WarehouseProductionWorkPage kind={WarehouseProductionKind.RETURN} />
            ) : (
              <Outlet context={workspaceContext} />
            )}
          </Suspense>
        </BusinessPageStateScopeProvider>
      </BusinessToolbarWorkspace>
    </BusinessPageLayout>
  )
}
