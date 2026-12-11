import { useEffect, useRef, useState } from 'react'
import { Button, Space, Typography } from 'antd'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { explainProcessDefinition, getEffectiveSession } from '@/common/api/customerConfigAdminApi.mjs'
import { AUTH_SESSION_CHANGED_EVENT, getToken } from '@/common/auth/auth.js'
import { PERMISSION_CENTER_TAB_KEYS } from '@/common/consts/permissionCenterTabs.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { DevReadingLink } from '../../components/DevReadingNavigation.jsx'
import DevTimestamp from '../../components/DevTimestamp.jsx'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchSection, WorkbenchToolbar } from '../../components/WorkbenchPattern.jsx'
import { compareCustomerChainReadback, CUSTOMER_CHAIN_REVIEW_KEYS, customerChainReview } from '../../config/devCustomerChainReview.mjs'
import { DEV_FLOW_STATE_CATALOG } from '../../config/devFlowStateCatalog.mjs'
import { DEV_ERP_PERMISSION_ROUTE, DEV_FLOW_EXPLORER_ROUTE } from '../../config/devRoutes.mjs'

const options = CUSTOMER_CHAIN_REVIEW_KEYS.map((key) => ({ value: key, label: DEV_FLOW_STATE_CATALOG.businessChains.find((chain) => chain.key === key).label }))
const canOpenErp = !import.meta.env.PLUSH_STANDALONE_WORKBENCH || import.meta.env.PLUSH_LOCAL_ERP_WEB_PORT
const erpConfigurationPath = `${DEV_ERP_PERMISSION_ROUTE}?tab=${PERMISSION_CENTER_TAB_KEYS.NAVIGATION}`
const { Text } = Typography

function ChainReviewContent({ route, review, summary, candidate, checked, onOpenCandidate, disabled, onRelease }) {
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
  const expected = (candidate ? candidate.runtimeProcessSelections : summary.runtimeProcessSelections)
    .find(({ processKey }) => processKey === review.processKey)

  const checkActive = async () => {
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
  }
  const result = readback?.status === 'ready' ? compareCustomerChainReadback({
    customerKey: summary.customerKey, configuration: review, session: readback.session, active: readback.active, expected,
  }) : null
  const configuration = review.processKey ? (
    <Space wrap size={[8, 4]}>
      {expected ? <code>{expected.variantKey} · {expected.processVersion}</code> : '当前方案未选择此流程'}
      {onOpenCandidate ? <Button type="link" size="small" disabled={disabled} onClick={() => onOpenCandidate(review.processKey)}>核对本链候选</Button> : null}
    </Space>
  ) : '固定领域规则 · 按采购和库存的正式条件办理'
  const validation = review.processKey ? (
    checked?.nodeKeys?.[review.processKey]?.length
      ? <>已通过登记合同校验 · <code>{checked.previewRevision}</code></>
      : '校验所选流程后在这里核对编译回执'
  ) : '从所选动作查正式状态、权限、恢复及验证证据'
  return (
    <>
      <WorkbenchFacts
        layout="rows"
        items={[
          { label: review.processKey ? '配置来源' : '规则来源', value: configuration },
          { label: review.processKey ? '候选校验' : '规则校验', value: validation },
        ]}
      />
      <WorkbenchToolbar
        tools={(
          <DevReadingLink
            to={`${DEV_FLOW_EXPLORER_ROUTE}?${new URLSearchParams({ chain: review.key, step: step.key })}`}
            fromLabel="流程配置与核对"
            returnFocusLabel="查看本动作的校验依据"
          >
            查看本动作的校验依据
          </DevReadingLink>
        )}
      >
        <AppSelect
          label="分支预演"
          aria-label="分支预演"
          allowClear={false /* 不可清空：分支预演需要一个已登记动作。 */}
          options={review.cases.map(({ key, label }) => ({ value: key, label }))}
          value={step.key}
          onChange={(key) => {
            if (!route.reviewChain) route.selectReviewChain(review.key, key)
            else route.selectReviewStep(key)
          }}
        />
      </WorkbenchToolbar>
      <WorkbenchFacts
        layout="rows"
        aria-label="所选分支的登记结果"
        items={[
          { label: '输入', value: step.input },
          { label: '判断', value: step.conditions.join('；') || '查看动作登记的校验依据' },
          { label: '办理', value: step.responsibility },
          { label: '预期结果', value: <>{step.output}{step.results.length ? ` · ${step.results.join('；')}` : null}</> },
          ...(step.continuation.length ? [{ label: '后续路径', value: step.continuation.join('、') }] : []),
        ]}
      />
      <WorkbenchToolbar tools={<Button disabled={disabled} loading={readback?.status === 'loading'} onClick={checkActive}>核对当前环境生效配置</Button>}>
        <Text type="secondary">从当前连接的 ERP 只读核对配置版本。</Text>
        {review.processKey ? <Button type="link" onClick={onRelease}>查发布交接</Button> : null}
      </WorkbenchToolbar>
      {readback?.status === 'sign-in' ? (
        <WorkbenchNotice
          tone="warning"
          title="当前入口没有 ERP 登录会话"
          description="可在目标 ERP 的「权限管理 → 岗位导航 → 页面访问 → 查看配置版本」核对当前版本。"
          action={canOpenErp ? <Button href={erpConfigurationPath} target="_blank" rel="noopener noreferrer">去 ERP 核对配置版本</Button> : null}
        />
      ) : null}
      {readback?.status === 'failed' ? <WorkbenchNotice tone="error" title="生效配置读取失败" description={readback.error} /> : null}
      {result?.status === 'unproven' ? <WorkbenchNotice tone="warning" title="目标或同版本结果尚未核实" description="请刷新后核对两个回执对应的客户与配置版本。" /> : null}
      {result?.revision ? (
        <WorkbenchFacts
          layout="rows"
          aria-label="实际生效读回"
          items={[
            { label: '目标生效配置', value: <><code>{result.revision}</code>{result.target ? ` · ${result.target}` : ''}</> },
            { label: '读回时间', value: <DevTimestamp value={readback.checkedAt} /> },
            ...(result.status === 'configuration' ? [{ label: '核对范围', value: '已读取当前环境的客户配置版本；领域动作按所选单据的正式状态和权限校验。' }] : []),
            ...(result.status === 'active-process' ? [
              { label: '同版本流程', value: <code>{result.variant} · {result.version}</code> },
              { label: '运行条件', value: `${result.canStart ? '流程符合启动条件' : '启动条件未满足'} · ${result.canExecute ? '已登记可执行命令' : '命令执行条件未满足'}` },
              ...(result.matches === null ? [] : [{ label: '走法对照', value: result.matches ? '已生效走法与所选流程相同' : '已生效走法与所选流程不同' }]),
            ] : []),
          ]}
        />
      ) : null}
    </>
  )
}

export default function CustomerChainReview({ route, summary, ...props }) {
  const review = customerChainReview(DEV_FLOW_STATE_CATALOG, route.reviewChain || CUSTOMER_CHAIN_REVIEW_KEYS[0])
  return (
    <WorkbenchSection flat title="链路配置与核对" description={review.summary}>
      <WorkbenchToolbar>
        <AppSelect label="业务链路" aria-label="核对的业务链路" allowClear={false /* 不可清空：核对范围需要一条已登记链路。 */} value={review.key} options={options} onChange={(key) => route.selectReviewChain(key)} />
      </WorkbenchToolbar>
      <ChainReviewContent key={`${summary.customerKey}/${review.key}`} route={route} review={review} summary={summary} {...props} />
    </WorkbenchSection>
  )
}
