import { createPortal } from 'react-dom'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRightOutlined, AuditOutlined, FileTextOutlined, TeamOutlined, FlagOutlined } from '@ant-design/icons'
import { Space, Tag } from 'antd'
import SupplementalHelp from '@/common/components/help/SupplementalHelp'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import { explainProcessDefinition, getEffectiveSession } from '@/common/api/customerConfigAdminApi.mjs'
import { AUTH_SESSION_CHANGED_EVENT, getToken } from '@/common/auth/auth.js'
import { PERMISSION_CENTER_TAB_KEYS } from '@/common/consts/permissionCenterTabs.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import DevTimestamp from '../../components/DevTimestamp.jsx'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchSection, WorkbenchToolbar } from '../../components/WorkbenchPattern.jsx'
import { compareCustomerChainReadback, CUSTOMER_CHAIN_REVIEW_KEYS, customerChainReview } from '../../config/devCustomerChainReview.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../config/devFlowStateCatalog.mjs'
import { DEV_ERP_PERMISSION_ROUTE } from '../../config/devRoutes.mjs'

const options = CUSTOMER_CHAIN_REVIEW_KEYS.map((key) => ({ value: key, label: DEV_FLOW_STATE_CATALOG.businessChains.find((chain) => chain.key === key).label }))
const canOpenErp = !import.meta.env.PLUSH_STANDALONE_WORKBENCH || import.meta.env.PLUSH_LOCAL_ERP_WEB_PORT
const erpConfigurationPath = `${DEV_ERP_PERMISSION_ROUTE}?tab=${PERMISSION_CENTER_TAB_KEYS.NAVIGATION}`

function BranchPreview({ step }) {
  return (
    <div className="erp-dev-branch-preview" role="group" aria-label="所选分支的登记结果" aria-live="polite">
      <ol>
        <li>
          <strong><FileTextOutlined /> 输入</strong>
          <span>{step.input}</span>
        </li>
        <li>
          <strong><AuditOutlined /> 判断条件</strong>
          {step.conditions.length ? step.conditions.map((condition) => <span key={condition}>{condition}</span>) : <span>未登记额外条件</span>}
        </li>
        <li>
          <strong><TeamOutlined /> 办理岗位</strong>
          <span>{step.responsibility}</span>
        </li>
        <li>
          <strong><FlagOutlined /> 预期结果</strong>
          <b>{step.output}</b>
          {step.results.map((result) => <span key={result}>{result}</span>)}
          {step.continuation.length > 0 && (
            <div className="erp-dev-branch-next" aria-label="后续路径">
              {step.continuation.map((label) => <span key={label}><ArrowRightOutlined /> {label}</span>)}
            </div>
          )}
        </li>
      </ol>
    </div>
  )
}

function ChainReviewContent({ route, review, summary, onRelease, controlsHost }) {
  const [readback, setReadback] = useState(null)
  const readRequest = useRef(null)
  useEffect(() => {
    const reset = () => {
      readRequest.current?.abort()
      setReadback(null)
    }
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, reset)
    window.addEventListener('storage', reset)
    return () => {
      readRequest.current?.abort()
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, reset)
      window.removeEventListener('storage', reset)
    }
  }, [])
  const step = review.cases.find(({ key }) => key === route.reviewStep) || review.cases[0]
  const expected = summary.runtimeProcessSelections
    .find(({ processKey }) => processKey === review.processKey)

  const checkActive = useCallback(async () => {
    if (!getToken()) {
      setReadback({ status: 'sign-in' })
      return
    }
    readRequest.current?.abort()
    const controller = new AbortController()
    readRequest.current = controller
    setReadback({ status: 'loading' })
    try {
      const params = { customer_key: summary.customerKey }
      const options = { signal: controller.signal }
      const session = await getEffectiveSession(params, options)
      let active = null
      if (review.processKey && session?.customer?.key === summary.customerKey && session.source === 'active_customer_config_revision') {
        try {
          active = await explainProcessDefinition({ ...params, process_key: review.processKey }, options)
        } catch (error) {
          if (!controller.signal.aborted) setReadback({ status: 'failed', error: getActionErrorMessage(error, '读取当前生效流程') })
          return
        }
      }
      if (!controller.signal.aborted) setReadback({ status: 'ready', session, active, checkedAt: new Date().toISOString() })
    } catch (error) {
      if (!controller.signal.aborted) setReadback({ status: 'failed', error: getActionErrorMessage(error, '读取当前环境的生效配置') })
    }
  }, [review.processKey, summary.customerKey])
  useEffect(() => {
    if (getToken()) checkActive()
  }, [checkActive])
  const result = readback?.status === 'ready' ? compareCustomerChainReadback({
    customerKey: summary.customerKey, configuration: review, session: readback.session, active: readback.active, expected,
  }) : null
  const source = review.processKey ? (
    expected ? <Space wrap size={6}><Tag color="processing">发布候选</Tag><code>{expected.variantKey} · {expected.processVersion}</code></Space>
      : <Tag color="warning">当前客户包未选择此流程</Tag>
  ) : <Tag>固定领域规则</Tag>
  const controls = (
    <WorkbenchToolbar>
      <FixedFilterPicker label="业务链路" value={review.key} options={options} onChange={(key) => route.selectReviewChain(key)} />
      <FixedFilterPicker
        label="分支预演"
        options={review.cases.map(({ key, label }) => ({ value: key, label }))}
        value={step.key}
        onChange={(key) => {
          if (!route.reviewChain) route.selectReviewChain(review.key, key)
          else route.selectReviewStep(key)
        }}
      />
    </WorkbenchToolbar>
  )
  return (
    <WorkbenchSection
      flat
      title="链路配置与核对"
      description={(
        <Space wrap size={6}>
          {source}
          <SupplementalHelp toolbar label="链路" content={review.summary} />
        </Space>
      )}
      tools={(
        <Space wrap>
          {!readback && <Tag>生效配置未核对</Tag>}
          {result?.status === 'active-process' && result.matches !== null && (
            <Tag color={result.matches ? 'success' : 'warning'}>{result.matches ? '已生效走法与所选流程相同' : '已生效走法与所选流程不同'}</Tag>
          )}
          {review.processKey ? <ToolbarButton onClick={onRelease}>查发布交接</ToolbarButton> : null}
          <ToolbarButton aria-label="重新读取生效配置" loading={readback?.status === 'loading'} onClick={checkActive}>重新读取生效配置</ToolbarButton>
        </Space>
      )}
    >
      {controlsHost ? createPortal(controls, controlsHost) : controls}
      <BranchPreview step={step} />
      {readback?.status === 'sign-in' ? (
        <WorkbenchNotice
          tone="warning"
          title="当前入口没有 ERP 登录会话"
          description="可在目标 ERP 的「权限管理 → 岗位导航 → 页面访问 → 查看配置版本」核对当前版本。"
          action={canOpenErp ? <ToolbarButton href={erpConfigurationPath} target="_blank" rel="noopener noreferrer">去 ERP 核对配置版本</ToolbarButton> : null}
        />
      ) : null}
      {readback?.status === 'failed' ? <WorkbenchNotice tone="error" title="生效配置读取失败" description={readback.error} /> : null}
      {result?.status === 'unproven' ? <WorkbenchNotice tone="warning" title="目标或同版本结果尚未核实" description="请刷新后核对两个回执对应的客户与配置版本。" /> : null}
      {result?.revision ? (
        <WorkbenchFacts
          className="erp-dev-delivery-summary"
          aria-label="实际生效读回"
          items={[
            { label: '目标生效配置', value: <><code>{result.revision}</code>{result.target ? ` · ${result.target}` : ''}</> },
            { label: '读回时间', value: <DevTimestamp value={readback.checkedAt} /> },
            ...(result.status === 'configuration' ? [{ label: '核对范围', value: '仅核对配置版本，单据状态与权限另行校验。' }] : []),
            ...(result.status === 'active-process' ? [
              ...(result.matches === true ? [] : [{ label: '同版本流程', value: <code>{result.variant} · {result.version}</code> }]),
              { label: '运行条件', value: `${result.canStart ? '流程符合启动条件' : '启动条件未满足'} · ${result.canExecute ? '已登记可执行命令' : '命令执行条件未满足'}` },
            ] : []),
          ]}
        />
      ) : null}
    </WorkbenchSection>
  )
}

export default function CustomerChainReview({ route, summary, ...props }) {
  const review = customerChainReview(DEV_FLOW_STATE_CATALOG, route.reviewChain || CUSTOMER_CHAIN_REVIEW_KEYS[0])
  return (
    <ChainReviewContent key={`${summary.customerKey}/${review.key}`} route={route} review={review} summary={summary} {...props} />
  )
}
