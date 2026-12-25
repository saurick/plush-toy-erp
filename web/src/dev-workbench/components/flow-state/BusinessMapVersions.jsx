import { Space } from 'antd'
import { DevReferenceLink } from '../DevReadingNavigation.jsx'
import { WorkbenchSection } from '../WorkbenchPattern.jsx'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'
import { modelConfigurationURL, modelSubprocesses } from '../../config/devBusinessModeling.mjs'
import { DEV_PRODUCT_CORE_ROUTE, DEV_VERSION_CENTER_ROUTE } from '../../config/devRoutes.mjs'

export default function BusinessMapVersions({ chainKey, showLinks }) {
  const chain = catalog.businessChains.find(({ key }) => key === chainKey)
  const processes = chain ? modelSubprocesses(chain, catalog) : catalog.processDefinitions
  const configurationURL = modelConfigurationURL(chainKey)
  return (
    <div className="erp-workbench-stack">
      <WorkbenchSection flat title={chain?.label || '全部链路'}>
        {processes.length ? (
          <div className="erp-dev-tool-table-wrap">
            <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="登记流程版本">
              <thead><tr><th>流程与变体</th><th>登记版本</th></tr></thead>
              <tbody>
                {processes.map((item) => (
                  <tr key={item.key}><th scope="row">{item.label}</th><td>{item.processVersion}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p>这条链路没有单独登记的子流程版本。</p>}
        <p>同一流程可登记多种变体。新实例按已激活的客户配置启动，在途实例沿用启动时冻结的版本。</p>
        {showLinks && <DevReferenceLink to={configurationURL} returnFocusLabel="版本依据">核对客户配置与差异</DevReferenceLink>}
      </WorkbenchSection>
      {showLinks && (
        <WorkbenchSection flat title="变更与交付">
          <p>正式变更按决定、提交和部署回执追溯。</p>
          <Space wrap>
            <DevReferenceLink to={DEV_PRODUCT_CORE_ROUTE} returnFocusLabel="版本依据">查看需求变更</DevReferenceLink>
            <DevReferenceLink to={DEV_VERSION_CENTER_ROUTE} returnFocusLabel="版本依据">查看版本与部署</DevReferenceLink>
          </Space>
        </WorkbenchSection>
      )}
    </div>
  )
}
