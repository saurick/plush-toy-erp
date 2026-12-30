import { lazy, Suspense, useLayoutEffect, useMemo, useState } from 'react'
import { Space, Tag, Typography } from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import AppModal from '@/common/components/modal/AppModal'
import AppSelect from '@/common/components/select/AppSelect'
import DevTaskNav from '../../components/DevTaskNav.jsx'
import { WorkbenchNotice, WorkbenchSection, WorkbenchSectionHeading, WorkbenchSurface, WorkbenchToolbar } from '../../components/WorkbenchPattern.jsx'
import { AssetsPanel } from './AssetsPanel.jsx'
import CustomerConfigDeclarationPanel from './CustomerConfigDeclarationPanel.jsx'
import { CustomerExtensionRegistry } from './CustomerExtensionRegistry.jsx'
import { CustomerConfigRelations } from './CustomerConfigRelations.jsx'
import { CustomerPackageContents } from './CustomerPackageContents.jsx'
import { DiffPanel } from './DiffPanel.jsx'
import { ReviewEvidence } from './ReviewEvidence.jsx'
import { guardItemLabel, RegistryCheckItem, StatusTag } from './presentation.jsx'
import { buildCustomerConfigDevOverview } from '../../config/devCustomerConfig.mjs'
import { buildCustomerConfigFieldRows } from './customerConfigFieldRows.mjs'
import {
  CUSTOMER_CONFIG_REVIEW_TABS,
  DETAIL_EVIDENCE,
  DETAIL_PREVIEW,
  DETAIL_RELATIONS,
  DETAIL_STRATEGY,
  REVIEW_DECLARATIONS,
  REVIEW_EXTENSIONS,
  REVIEW_IMPACT,
  RELEASE_TASK,
  VALIDATION_TASK,
  REVIEW_FIELDS,
  REVIEW_FLOW,
} from './navigation.mjs'

const { Text } = Typography
const Impact = lazy(() => import('../model-review/Impact.jsx'))
const CustomerStrategyReview = lazy(() => import('./CustomerStrategyReview.jsx'))
const CustomerApprovalPolicy = lazy(() => import('./CustomerApprovalPolicy.jsx'))
const detailTitles = {
  [DETAIL_PREVIEW]: '界面预览',
  [DETAIL_RELATIONS]: '配置关系与岗位',
  [DETAIL_EVIDENCE]: '校验与来源',
  [DETAIL_STRATEGY]: '其他流程草案与审批规则',
}

function OtherProcessDrafts({ summary, registryChecks }) {
  const drafts = [
    ...summary.workflows.map((item) => ({ ...item, type: '工作流', scope: [`${item.nodeCount} 个节点`, item.ownerPoolLabels.join('、'), item.factBoundaryLabel].filter(Boolean).join(' · ') })),
    ...summary.businessFlows.map((item) => ({ ...item, type: '业务流转', scope: item.moduleRouteLabel })),
    ...summary.stateMachines.map((item) => ({ ...item, type: '状态机', scope: `${item.stateCountLabel} / ${item.transitionCountLabel}` })),
  ]
  return (
    <>
      <WorkbenchSection flat title="其他流程草案" description="仅供评审">
        {drafts.length ? (
          <div className="erp-dev-tool-table-wrap">
            <AppReadTable className="erp-dev-tool-table" aria-label="其他流程草案">
              <thead><tr><th scope="col">声明</th><th scope="col">范围</th><th scope="col">边界</th></tr></thead>
              <tbody>
                {drafts.map((item) => (
                  <tr key={`${item.type}:${item.key}`}>
                    <th scope="row">{item.label}<br /><Text type="secondary">{item.type}</Text></th>
                    <td>{item.scope}</td>
                    <td>{item.status !== 'preview_only' ? <StatusTag status={item.status} /> : null}{item.guardrail}</td>
                  </tr>
                ))}
              </tbody>
            </AppReadTable>
          </div>
        ) : <Text type="secondary">暂无其他流程草案</Text>}
      </WorkbenchSection>
      {registryChecks.length > 0 ? (
        <WorkbenchSection flat title="候选策略与命令声明">
          <div className="erp-dev-customer-formal-gates">
            {registryChecks.map((item) => <RegistryCheckItem item={item} key={item.key} />)}
          </div>
        </WorkbenchSection>
      ) : null}
      <Suspense fallback={<p role="status">正在读取通用审批规则</p>}>
        <CustomerApprovalPolicy />
      </Suspense>
    </>
  )
}

export function CustomerConfigReview({
  scope,
  route,
  children,
}) {
  const [tableTools, setTableTools] = useState(null)
  const { overview, activeSection, activeDetail } = route
  const [openKey, setOpenKey] = useState('')
  useLayoutEffect(() => {
    setOpenKey('')
  }, [activeSection, route.selectedField])
  const [picked, setPicked] = useState(route.selectedField)
  useLayoutEffect(() => {
    setPicked(route.selectedField)
  }, [route.selectedField])
  const baseline = useMemo(() => route.baselineKey ? buildCustomerConfigDevOverview({ customerKey: route.baselineKey }) : null, [route.baselineKey])
  const baselineReady = baseline?.status === 'ready'
  const rows = useMemo(() => buildCustomerConfigFieldRows(overview, baselineReady ? baseline : null), [overview, baseline, baselineReady])
  const baselines = [
    { value: '', label: '系统默认' },
    ...overview.registeredCustomers.filter(({ customerKey }) => customerKey !== overview.customerKey)
      .map(({ customerKey, label }) => ({ value: customerKey, label })),
  ]
  const impact = activeSection === REVIEW_IMPACT
  const extensions = activeSection === REVIEW_EXTENSIONS
  const task = [VALIDATION_TASK, RELEASE_TASK].includes(activeSection)
  const fields = activeSection === REVIEW_FIELDS
  const declarations = activeSection === REVIEW_DECLARATIONS
  const { customerPackageSummary, packageConsoleSummary, menuSummary } = overview
  const boundaryIssues = customerPackageSummary.boundaries.filter((item) => !item.ok)
  const boundaryChecks = { 'no-code-sql-secret': 'forbiddenPayload', 'runtime-loader': 'runtimeEnabled', 'unregistered-extension': 'extensionPoints' }
  const reviewIssues = packageConsoleSummary.validationChecks.filter((item) =>
    item.status === 'blocked' && !boundaryIssues.some(({ key }) => key === boundaryChecks[item.key])
  )
  const hasIssues = boundaryIssues.length + reviewIssues.length > 0
  const blockers = hasIssues ? (
    <WorkbenchNotice
      tone="error"
      title="先处理配置包问题"
      description={
        <ul className="erp-dev-customer-boundary-issues">
          {boundaryIssues.map((item) => (
            <li key={item.key}>
              <strong>{guardItemLabel(item, '客户配置包边界')}</strong>
              {'：'}{item.valueLabel}
              {item.expectedLabel ? `；要求：${item.expectedLabel}` : ''}
            </li>
          ))}
          {reviewIssues.map((item) => (
            <li key={item.key}><strong>{item.label}：</strong>{item.note}</li>
          ))}
        </ul>
      }
    />
  ) : null

  const baselineSelect = (
    <AppSelect
      label="比较基线"
      aria-label="比较基线"
      value={baselineReady ? route.baselineKey : ''}
      options={baselines}
      onChange={(value) => {
        setOpenKey('')
        route.selectBaseline(value)
      }}
    />
  )
  const tableQuery = fields || declarations
  const navigation = (
    <WorkbenchToolbar
      className="erp-dev-customer-review-tools"
      view={(
        <>
          {scope}
          {!extensions && (
            <DevTaskNav
              boxed
              horizontalScroll
              idPrefix="dev-customer-review"
              ariaLabel="配置核对内容"
              items={CUSTOMER_CONFIG_REVIEW_TABS}
              value={activeSection}
              onChange={route.selectSection}
            />
          )}
        </>
      )}
      tools={(
        <Space wrap>
          <Tag color={hasIssues ? 'error' : 'success'}>{hasIssues ? '包结构受阻' : '包结构检查通过'}</Tag>
          {activeSection === REVIEW_FLOW && (
            <ToolbarButton onClick={() => route.selectDetail(DETAIL_RELATIONS)}>配置关系图</ToolbarButton>
          )}
          {fields ? <ToolbarButton onClick={() => route.selectDetail(DETAIL_PREVIEW)}>界面预览</ToolbarButton> : null}
          <ToolbarButton onClick={() => route.selectDetail(DETAIL_EVIDENCE)}>校验与来源</ToolbarButton>
        </Space>
      )}
    >
      {!tableQuery && (
        <div
          className="erp-workbench-toolbar__controls"
          ref={setTableTools}
          role="group"
          aria-label={activeSection === REVIEW_FLOW ? '流程核对条件' : '核对条件'}
        />
      )}
    </WorkbenchToolbar>
  )
  const fieldProps = {
    rows,
    baseline: baselineReady,
    route,
    picked,
    openKey,
    onPick: (key) => {
      setPicked(key)
      setOpenKey(key)
    },
    onClose: () => setOpenKey(''),
    // 查询导航稍后才提交，不能在提交时关闭用户刚打开的另一行。
    onFilterChange: () => {
      setOpenKey('')
      setPicked('')
    },
  }
  const panelProps = extensions ? {} : {
    role: 'tabpanel',
    id: `dev-customer-review-panel-${activeSection}`,
    'aria-labelledby': `dev-customer-review-tab-${activeSection}`,
    className: 'erp-dev-customer-review-content',
  }
  return (
    <>
      <section
        aria-label={extensions ? '扩展与 SDK 边界' : '对照与证据'}
        className={impact ? 'erp-dev-customer-review erp-customer-impact' : 'erp-dev-customer-review'}
      >
        <WorkbenchSurface kind="operations">
          {navigation}
          {tableQuery && blockers}
          {declarations && <WorkbenchSectionHeading title="配置声明" titleId="dev-customer-declaration-title" description={overview.customerPackageSummary.label} />}
          {tableQuery && (
            <div
              className="erp-dev-customer-table-query"
              ref={setTableTools}
              role="region"
              aria-label={fields ? '配置字段对照' : '配置声明查询'}
            />
          )}
        </WorkbenchSurface>
        {impact || task ? (
          <div {...panelProps}>
            {blockers}
            {impact ? (
              <Suspense fallback={<p role="status">正在读取规则与验证依据…</p>}>
                <Impact route={route} controlsHost={tableTools} />
              </Suspense>
            ) : children(tableTools)}
          </div>
        ) : (
          <WorkbenchSurface as="section" flush={fields || declarations} {...panelProps}>
            {!tableQuery && blockers}
            {declarations && <CustomerConfigDeclarationPanel key={overview.customerKey} overview={overview} controlsHost={tableTools} />}
            {fields && (
              <DiffPanel {...fieldProps} controlsHost={tableTools} baselineSelect={baselineSelect} />
            )}
            {activeSection === REVIEW_FLOW ? (
              <Suspense fallback={<p role="status">正在载入客户包的流程定义</p>}>
                <CustomerStrategyReview
                  key={customerPackageSummary.customerKey}
                  route={route}
                  summary={customerPackageSummary}
                  controlsHost={tableTools}
                  onOpenReference={() => route.selectDetail(DETAIL_STRATEGY)}
                />
              </Suspense>
            ) : null}
            {activeSection === REVIEW_EXTENSIONS ? (
              <CustomerExtensionRegistry controlsHost={tableTools} summary={customerPackageSummary} />
            ) : null}
          </WorkbenchSurface>
        )}
      </section>

      <AppModal
        closable={{ 'aria-label': '关闭' }}
        open={Boolean(activeDetail)}
        title={detailTitles[activeDetail]}
        width={1080}
        rootClassName="erp-dev-tool-page erp-dev-customer-dialog"
        onCancel={() => route.selectDetail('')}
        footer={null}
        destroyOnHidden
      >
        {activeDetail === DETAIL_RELATIONS && (
          <CustomerConfigRelations route={route} rows={rows} baselineSelect={baselineSelect} />
        )}
        {activeDetail === DETAIL_PREVIEW ? <AssetsPanel {...overview} /> : null}
        {activeDetail === DETAIL_EVIDENCE ? (
          <>
            <WorkbenchSection flat title="配置来源">
              <CustomerPackageContents area="config" summary={customerPackageSummary} menu={menuSummary} />
              <CustomerPackageContents area="display" summary={customerPackageSummary} menu={menuSummary} />
            </WorkbenchSection>
            <ReviewEvidence
              consoleSummary={packageConsoleSummary}
              customerPackageSummary={customerPackageSummary}
              fieldNumberingSummary={overview.fieldNumberingSummary}
              blockers={blockers}
            />
          </>
        ) : null}
        {activeDetail === DETAIL_STRATEGY ? (
          <OtherProcessDrafts summary={customerPackageSummary} registryChecks={packageConsoleSummary.registryChecks} />
        ) : null}
      </AppModal>
    </>
  )
}
