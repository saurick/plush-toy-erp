import { Alert, Button, Typography } from 'antd'
import { CopyOutlined } from '@ant-design/icons'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Select from '@/common/components/select/AppSelect'
import DevStaticGuidance from '../../components/DevStaticGuidance.jsx'
import { WorkbenchNotice, WorkbenchSection } from '../../components/WorkbenchPattern.jsx'
import { CustomerConfigPath } from './CustomerConfigPath.jsx'
import { ReleaseApplySummary } from './ReleaseApplySummary.jsx'
import { CommandList, FormalGateItem, copyText } from './presentation.jsx'
import { DEV_DELIVERY_TARGETS } from '../../config/devDelivery.mjs'

const { Text } = Typography

export function ReleasePanel({
  importSummary,
  releaseState,
  releaseBatchesState,
  releaseBatch,
  deploymentTarget,
  onDeploymentTargetChange,
  onReleaseBatchChange,
  onCheckReleaseReadiness,
  onRetryRead,
  onReviewConfig,
  disabled,
}) {
  const passed = releaseState.status === 'success'
  const checked = releaseState.result
  const planOutputPath = checked?.manifestPath?.replace(/[^/]+\.json$/u, 'plan')
  const plan = passed && checked?.manifestPath && checked.deploymentTarget === deploymentTarget &&
    `node scripts/deploy/customer-config-release-execute.mjs --customer ${checked.customerKey} --deployment-target ${checked.deploymentTarget} --manifest ${checked.manifestPath} --evidence-dir ${checked.evidenceDir} --out ${planOutputPath}`
  const batches = releaseBatchesState.batches || []
  const checkStatus = {
    idle: '待检查',
    historical: '历史检查，待复核',
    checking: '正在检查',
    blocked: '条件未通过',
    error: '检查失败',
    success: '本次检查通过',
  }[releaseState.status]
  const targetLabel = DEV_DELIVERY_TARGETS.find(({ key }) => key === deploymentTarget)?.label
  const path = [
    {
      title: '批次与目标',
      status: releaseBatch && targetLabel ? '已选择' : '待选择',
      detail: `${releaseBatch || '未选择证据批次'} · ${targetLabel || '未选择目标'}`,
    },
    {
      title: '发布检查',
      status: checkStatus,
      detail: '核对登记发布包与所选批次的门禁证据。',
    },
    {
      title: '配置生效交接',
      status: plan ? '可以交接' : '待取得本次检查清单',
      detail: '受控执行器按清单应用配置并读回目标版本。',
      action: plan ? (
        <Button type="link" icon={<CopyOutlined aria-hidden="true" />} disabled={disabled} onClick={() => copyText(plan)}>
          复制已检查清单的计划命令
        </Button>
      ) : null,
    },
    {
      title: '服务器版本部署',
      status: '单独核对',
      detail: '在版本与部署按固定制品核对目标和计划。',
    },
  ]
  return (
    <div
      className="erp-dev-customer-task"
      data-dev-customer-view="发布交接"
    >
      <WorkbenchSection
        title="发布交接清单"
        tools={<Button type="link" onClick={onReviewConfig} disabled={disabled}>回查配置与差异</Button>}
      >
        {batches.length > 0 ? (
          <div className="erp-dev-customer-release-input">
            <label htmlFor="customer-config-release-batch">发布证据批次</label>
            <Select
              id="customer-config-release-batch"
              aria-label="选择发布证据批次"
              disabled={disabled}
              value={releaseBatch || undefined}
              placeholder="选择已登记批次"
              loading={releaseBatchesState.status === 'loading'}
              options={batches.map((value) => ({ value, label: value }))}
              onChange={onReleaseBatchChange}
            />
            <Select
              aria-label="选择发布目标"
              label="发布目标"
              disabled={disabled}
              value={deploymentTarget || null}
              placeholder="选择已登记目标"
              options={DEV_DELIVERY_TARGETS.map(({ key, shortLabel }) => ({ value: key, label: shortLabel }))}
              onChange={(target) => onDeploymentTargetChange(target || '')}
            />
            <Button
              type="primary"
              loading={releaseState.status === 'checking'}
              disabled={
                disabled ||
                !importSummary.canCheckReleaseReadiness ||
                !releaseBatch ||
                !deploymentTarget
              }
              onClick={onCheckReleaseReadiness}
            >
              {releaseState.status === 'idle'
                ? '检查发布条件'
                : '重新检查发布条件'}
            </Button>
          </div>
        ) : null}
        {releaseBatchesState.status === 'loading' ? <Text role="status">正在读取发布证据批次</Text> : null}
        {releaseBatchesState.status === 'error' ? (
          <Alert
            type="error"
            showIcon
            message="发布批次读取失败"
            description={releaseBatchesState.error}
            action={<Button onClick={onRetryRead}>重试读取</Button>}
          />
        ) : null}
        {releaseBatchesState.status === 'success' && batches.length === 0 ? (
          <Empty description="还没有登记发布证据批次" detail="先按客户配置发布流程生成证据，再刷新本页。">
            <Button onClick={onRetryRead}>刷新批次</Button>
          </Empty>
        ) : null}
        {batches.length > 0 && !importSummary.canCheckReleaseReadiness ? (
          <WorkbenchNotice tone="warning" title="当前客户包未开放发布检查" />
        ) : null}
        <CustomerConfigPath label="发布检查与交接路径" items={path} />
        <ReleaseApplySummary
          releaseState={releaseState}
          releaseBatch={releaseBatch}
        />
        <DevStaticGuidance title="发布依据与执行要求">
          <div className="erp-dev-customer-formal-gates">
            {importSummary.formalGates.map((item) => (
              <FormalGateItem item={item} key={item.key} />
            ))}
          </div>
          <p>单独编译的流程候选在其清单目录办理交接。</p>
          <p>
            就绪检查不直接发布或激活正式配置。执行器继续校验目标端点、管理员身份、确认短语、审计报告及生效读回。
          </p>
          <p>
            配置回滚只恢复配置版本，并保留审计。库存、出货、财务与业务单据按对应业务规则处理；真实客户数据导入另行办理。
          </p>
          <Text strong>备用命令与输入模板</Text>
          <CommandList
            commands={(importSummary.tools || []).map((tool) => ({
              ...tool,
              label: tool.title,
            }))}
          />
        </DevStaticGuidance>
      </WorkbenchSection>
    </div>
  )
}
