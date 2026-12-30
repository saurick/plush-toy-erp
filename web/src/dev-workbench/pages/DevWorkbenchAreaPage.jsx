import './delivery/delivery-workflow.css'
import { useSearchParams } from 'react-router-dom'
import { Typography } from 'antd'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { WorkbenchSurface, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import { DevRouteAction } from '../components/DevReadingNavigation.jsx'
import DevVerificationEvidence from '../components/DevVerificationEvidence.jsx'
import { deliveryScopeSearch } from '../config/devWorkspaceTools.mjs'
import { DEV_VERSION_CENTER_ROUTE } from '../config/devRoutes.mjs'
import { DeliveryWorkspace } from './delivery/DeliveryWorkspace.jsx'
import DevEnvironmentEvidencePanel from '../components/DevEnvironmentEvidencePanel.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import useDevCustomerScope from '../hooks/useDevCustomerScope.mjs'

export default function DevWorkbenchAreaPage() {
  const [params, setParams] = useSearchParams()
  const customerScope = useDevCustomerScope({ searchParams: params, setSearchParams: setParams, normalize: true })
  const environment = params.get('view') === 'environments'
  const facts = params.get('section') === 'facts'
  const topology = new URLSearchParams(deliveryScopeSearch(params))
  topology.set('view', 'topology')
  return (
    <div className="erp-dev-hub-page erp-dev-hub-page--area erp-dev-workspace-page erp-dev-tool-page erp-dev-area-page erp-dev-delivery-workspace">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-hub-header"
        title={(
          <div className="erp-dev-hub-header__copy">
            <Typography.Title level={1} className="erp-dev-hub-title">交付核对</Typography.Title>
          </div>
        )}
      />
      <main className="erp-dev-hub-shell">
        {environment ? (
          <section className="erp-workbench-stack" id="dev-delivery-panel-environments" aria-label="环境证据">
            <WorkbenchToolbar
              surface
              tools={(
                <DevRouteAction to={`${DEV_VERSION_CENTER_ROUTE}?${topology}`}>版本与发布 → 部署拓扑</DevRouteAction>
              )}
            >
              <FixedFilterPicker
                label="环境查阅方式"
                value={facts ? 'facts' : 'results'}
                options={[{ value: 'results', label: '验证结果' }, { value: 'facts', label: '环境与验收事实' }]}
                onChange={(value) => {
                  const next = new URLSearchParams(params)
                  if (value === 'facts') next.set('section', value)
                  else next.delete('section')
                  setParams(next)
                }}
              />
            </WorkbenchToolbar>
            <WorkbenchSurface>
              {facts ? <DevEnvironmentEvidencePanel /> : <DevVerificationEvidence targetsOnly />}
            </WorkbenchSurface>
          </section>
        ) : (
          <div id="dev-delivery-panel-prepare"><DeliveryWorkspace scope={customerScope} /></div>
        )}
      </main>
    </div>
  )
}
