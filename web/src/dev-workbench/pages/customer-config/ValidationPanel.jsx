import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ReadingSwitch } from '../../components/WorkbenchReadingViews.jsx'
import { DevPageRefresh } from '../../components/DevPageHeader.jsx'
import { WorkbenchSection, WorkbenchSurface } from '../../components/WorkbenchPattern.jsx'
import { DryRunSummary } from './DryRunSummary.jsx'
import { PackageValidationChecks } from './ReviewEvidence.jsx'

export function ValidationPanel({
  route,
  controlsHost,
  dryRunState,
  onReload,
}) {
  const [view, setView] = useState('checks')
  const { packageConsoleSummary } = route.overview
  const checks = packageConsoleSummary.validationChecks
  const blocked = checks.filter(({ status }) => status === 'blocked').length

  return (
    <div className="erp-dev-customer-task">
      {controlsHost &&
        createPortal(
          <>
            <ReadingSwitch
              label="整包校验查阅方式"
              value={view}
              onChange={setView}
              options={[
                { value: 'checks', label: '配置校验' },
                { value: 'sample', label: '样本试跑' },
              ]}
            />
            <DevPageRefresh local label="重读报告" loading={dryRunState.status === 'loading'} onClick={onReload} />
          </>,
          controlsHost
        )}
      <WorkbenchSurface className="erp-workbench-stack">
        <WorkbenchSection flat aria-label="配置预检与本地验证" data-dev-customer-view="本地验证">
          {view === 'checks' && (
            <section>
              <h3>配置校验明细 · 工作区结构检查 {checks.length} 项 · 阻塞 {blocked} 项</h3>
              <PackageValidationChecks consoleSummary={packageConsoleSummary} />
            </section>
          )}
          {view === 'sample' && (
            <section aria-label="样本试跑" className="erp-dev-customer-validation-item">
              <div className="erp-dev-customer-validation-row">
                <div>
                  <h3>样本试跑</h3>
                  <p>现有报告仅说明样本匹配情况，正式导入和配置生效单独核验。</p>
                </div>
              </div>
              {dryRunState.status === 'idle' ? <p>暂无样本试跑回执</p> : <DryRunSummary dryRunState={dryRunState} />}
            </section>
          )}
          {view === 'checks' && (
            <section aria-label="配置生效核对" className="erp-dev-customer-validation-item">
              <h3>配置生效核对</h3>
              <p>在流程与策略查看当前登录环境的配置版本。工作区预检和样本报告不能证明已生效。</p>
            </section>
          )}
        </WorkbenchSection>
      </WorkbenchSurface>
    </div>
  )
}
