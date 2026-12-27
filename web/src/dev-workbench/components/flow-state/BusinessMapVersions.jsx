import { WorkbenchSection } from '../WorkbenchPattern.jsx'
import { DEV_FLOW_STATE_CATALOG as catalog } from '../../config/devFlowStateCatalog.mjs'
import { modelSubprocesses } from '../../config/devBusinessModeling.mjs'
import { useReviewSettings } from '../../pages/model-review/useReviewSettings.mjs'

export default function BusinessMapVersions({ chainKey }) {
  const chain = catalog.businessChains.find(({ key }) => key === chainKey)
  const processes = chain ? modelSubprocesses(chain, catalog) : catalog.processDefinitions
  const { settings, overview } = useReviewSettings()
  const variants = settings.filter(
    (item) =>
      item.source === '流程变体' &&
      (!chain || processes.some((process) => process.key === item.definitionKey))
  )
  return (
    <div className="erp-workbench-stack">
      <WorkbenchSection flat title={chain?.label || '全部链路'}>
        {processes.length ? (
          <div className="erp-dev-tool-table-wrap">
            <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="登记流程版本">
              <thead>
                <tr>
                  <th>流程与变体</th>
                  <th>登记版本</th>
                </tr>
              </thead>
              <tbody>
                {processes.map((item) => (
                  <tr key={item.key}>
                    <th scope="row">{item.label}</th>
                    <td>{item.processVersion}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>这条链路没有单独登记的子流程版本。</p>
        )}
        <p>同一流程可登记多种变体。新实例按已激活的客户配置启动，在途实例沿用启动时冻结的版本。</p>
        {overview.status === 'ready' ? (
          <>
            <h3>候选配置 · {overview.customerKey}</h3>
            {variants.length ? (
              variants.map((v) => <p key={v.key}>{v.description}</p>)
            ) : (
              <p>候选配置未匹配到当前范围的登记变体。</p>
            )}
          </>
        ) : (
          <p role="status">未能读取候选配置，当前仅展示登记版本。</p>
        )}
      </WorkbenchSection>
    </div>
  )
}
