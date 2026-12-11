import { useEffect, useRef } from 'react'
import { Button } from 'antd'
import { WorkbenchFacts, WorkbenchSection } from '../../components/WorkbenchPattern.jsx'
import CustomerConfigImpact from './CustomerConfigImpact.jsx'
import { DryRunSummary } from './DryRunSummary.jsx'
import { PackageValidationChecks } from './ReviewEvidence.jsx'
import { TestApplySummary } from './TestApplySummary.jsx'

export function ValidationPanel({
  route,
  dryRunState,
  applyState,
  focusApply,
  onRunDryRun,
  onApplyTestConfig,
  disabled,
}) {
  const { importSummary, packageConsoleSummary } = route.overview
  const checks = packageConsoleSummary.validationChecks
  const blocked = checks.filter(({ status }) => status === 'blocked').length
  const applyRef = useRef(null)
  useEffect(() => {
    if (!focusApply) return
    const section = applyRef.current
    section?.scrollIntoView({ block: 'start' })
    section?.focus({ preventScroll: true })
  }, [focusApply])

  return (
    <div className="erp-dev-customer-task">
      <WorkbenchSection
        title="配置预检与本地验证"
        data-dev-customer-view="本地验证"
      >
        <WorkbenchFacts items={[
          { label: '工作区结构检查', value: `${checks.length} 项 · 阻塞 ${blocked} 项` },
          { label: '样本试跑范围', value: '本机样本报告' },
          { label: '应用与读回范围', value: '登记的本地开发库' },
        ]}
        />
        <details open={blocked > 0 || undefined}>
          <summary>配置校验明细 · 阻塞 {blocked} 项</summary>
          <PackageValidationChecks consoleSummary={packageConsoleSummary} />
        </details>
        <section aria-label="样本试跑" className="erp-dev-customer-validation-item">
          <div className="erp-dev-customer-validation-row">
            <div>
              <h3>样本试跑</h3>
              <p>{importSummary.canRunUiDryRun ? '用固定样本生成本机评审报告。' : '当前客户包未开放样本试跑。'}</p>
            </div>
            <Button
              loading={dryRunState.status === 'running'}
              disabled={disabled || !importSummary.canRunUiDryRun}
              onClick={onRunDryRun}
            >
              {dryRunState.status === 'success' ? '重新运行样本试跑' : '运行样本试跑'}
            </Button>
          </div>
          {dryRunState.status === 'idle' ? (
            <p className="erp-dev-delivery-muted">尚未读取样本试跑报告</p>
          ) : <DryRunSummary dryRunState={dryRunState} />}
        </section>
        <section ref={applyRef} tabIndex={-1} aria-label="应用本地配置" className="erp-dev-customer-validation-item">
          <div className="erp-dev-customer-validation-row">
            <div>
              <h3>应用到本地开发库</h3>
              <p>写入登记的本地开发库并读回有效配置。</p>
            </div>
            <Button
              loading={applyState.status === 'running'}
              disabled={disabled || !importSummary.canApplyTestConfig}
              onClick={onApplyTestConfig}
            >
              {applyState.status === 'success' ? '重新应用本地配置' : '应用本地配置'}
            </Button>
          </div>
          {applyState.status === 'idle' && importSummary.canApplyTestConfig ? (
            <p className="erp-dev-delivery-muted">本页尚无本地配置读回</p>
          ) : <TestApplySummary
            applyState={applyState}
            canApplyTestConfig={importSummary.canApplyTestConfig}
            unavailableReason={importSummary.testApply.note}
          />}
        </section>
      </WorkbenchSection>
      <CustomerConfigImpact route={route} applyState={applyState} />
    </div>
  )
}
