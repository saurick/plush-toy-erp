import { Button } from 'antd'
import { WorkbenchFacts, WorkbenchSection, WorkbenchSurface, WorkbenchToolbar } from '../../components/WorkbenchPattern.jsx'
import CustomerConfigImpact from './CustomerConfigImpact.jsx'
import { DryRunSummary } from './DryRunSummary.jsx'
import { PackageValidationChecks } from './ReviewEvidence.jsx'

export function ValidationPanel({
  route,
  dryRunState,
  onReload,
}) {
  const { packageConsoleSummary } = route.overview
  const checks = packageConsoleSummary.validationChecks
  const blocked = checks.filter(({ status }) => status === 'blocked').length

  return (
    <div className="erp-dev-customer-task">
      <WorkbenchToolbar surface tools={<Button loading={dryRunState.status === 'loading'} onClick={onReload}>重读报告</Button>}>
        <span role="heading" aria-level={2}><strong>配置预检与本地验证</strong></span>
        <WorkbenchFacts items={[
          { label: '工作区结构检查', value: `${checks.length} 项 · 阻塞 ${blocked} 项` },
          { label: '样本试跑范围', value: '本机样本报告' },
        ]}
        />
      </WorkbenchToolbar>
      <WorkbenchSurface className="erp-workbench-stack">
        <WorkbenchSection flat aria-label="配置预检与本地验证" data-dev-customer-view="本地验证">
          <details open={blocked > 0 || undefined}>
            <summary>配置校验明细 · 阻塞 {blocked} 项</summary>
            <PackageValidationChecks consoleSummary={packageConsoleSummary} />
          </details>
          <section aria-label="样本试跑" className="erp-dev-customer-validation-item">
            <div className="erp-dev-customer-validation-row">
              <div>
                <h3>样本试跑</h3>
                <p>现有报告仅说明样本匹配情况，正式导入和配置生效单独核验。</p>
              </div>
            </div>
            {dryRunState.status === 'idle' ? <p>暂无样本试跑回执</p> : <DryRunSummary dryRunState={dryRunState} />}
          </section>
          <section aria-label="配置生效核对" className="erp-dev-customer-validation-item">
            <h3>配置生效核对</h3>
            <p>在流程与策略查看当前登录环境的配置版本。工作区预检和样本报告不能证明已生效。</p>
          </section>
        </WorkbenchSection>
        <CustomerConfigImpact route={route} />
      </WorkbenchSurface>
    </div>
  )
}
