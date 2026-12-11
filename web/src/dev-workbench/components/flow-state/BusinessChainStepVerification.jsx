import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Tag } from 'antd'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import SlidingTabs from '@/common/components/navigation/SlidingTabs'
import AppSelect from '@/common/components/select/AppSelect'
import {
  WorkbenchFacts,
  WorkbenchNotice,
  WorkbenchSection,
  WorkbenchToolbar,
} from '../WorkbenchPattern.jsx'
import DevTimestamp from '../DevTimestamp.jsx'
import { DevReadingLink } from '../DevReadingNavigation.jsx'
import BusinessChainActionContext from './BusinessChainActionContext.jsx'
import { describeBusinessChainActionContext } from '../../config/devBusinessChainActionContext.mjs'
import useDevTestingOperations from '../../hooks/useDevTestingOperations.mjs'
import { BUSINESS_RULE_STATUS } from '../../config/devBusinessRules.mjs'
import {
  DEV_CHAIN_RULE_ACTION,
  isDevTestingOperationActive,
} from '../../config/devTestingOperation.mjs'
import { businessChainRuleBatch } from '../../../../../scripts/qa/lib/business-chain-rule-contract.mjs'
import { CHAIN_AUDIT_BATCH_PATTERN } from '../../config/devBusinessChainAudit.mjs'
import { DEV_STATUS_FLOWS_ROUTE } from '../../config/devRoutes.mjs'
import { readPermissionRelationshipSnapshot } from '../../config/devPermissionRelationshipApi.mjs'
import { DEV_FLOW_EXPLORER_VERIFICATION_KEYS as queryKeys } from '../../pages/devFlowExplorerNavigation.mjs'
import { buildDevDocsLocation } from '../../pages/devDocsNavigation.mjs'
import { describeDevBusinessChainResponsibility } from '../../config/devBusinessChainProjection.mjs'
import { PermissionLabel } from '../../../common/consts/permissions.generated.mjs'
import {
  chainStepAuditURL,
  chainStepEvidenceLayers,
  chainStepRuleRows,
  chainStepSourceAccessFacts,
  chainStepVerificationBatches,
  approvalFromPermissionSnapshot,
  chainStepApprovalSetting,
  readChainVerificationBatch,
  readChainVerificationEvidence,
} from '../../config/devBusinessChainVerification.mjs'
import './businessChainStepVerification.css'

const gateLabels = {
  server: '后端规则',
  web: '前端合同',
  postgres: '真实数据库',
}
const panelTabs = [
  { key: 'rules', label: '办理规则' },
  { key: 'relations', label: '上下游与来源' },
  { key: 'evidence', label: '验证证据' },
]
const emptyBatch = { audit: null, ruleResult: null, error: '' }
const workflowRuleHeadings = {
  sales_to_production: '订单受理与工程齐套',
  purchase_to_inventory: '采购到货质检与入库',
  production_to_inventory: '生产排程异常成品质检与入库',
  outsourcing_to_inventory: '加工合同与回货',
  delivery_to_settlement: '出货与业务结算',
  finance_payment_and_reversal: '出货与业务结算',
  inventory_adjustment: '盘点调拨与库存调整',
  production_exception: '生产排程异常成品质检与入库',
  purchase_quality_disposition: '采购到货质检与入库',
  outsourcing_quality_disposition: '加工合同与回货',
  purchase_posting_corrections: '采购到货质检与入库',
}

function ApprovalReadback({ approvalKey }) {
  const [revision, setRevision] = useState(0)
  const [readback, setReadback] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    readPermissionRelationshipSnapshot({ signal: controller.signal })
      .then((snapshot) => approvalFromPermissionSnapshot(snapshot, approvalKey))
      .then(
        (value) => { if (!controller.signal.aborted) setReadback({ value }) },
        (failure) => {
          if (!controller.signal.aborted) {
            setReadback({ error: failure?.userMessage || '审批设置读取失败，请重试。' })
          }
        }
      )
    return () => controller.abort()
  }, [approvalKey, revision])
  const settings = readback?.value
  return (
    <section className="erp-dev-reading-section" aria-label="当前生效审批设置">
      <h3>登记开发库的审批设置</h3>
      {!readback ? (
        <p role="status">正在读取生效设置…</p>
      ) : !settings ? (
        <WorkbenchNotice
          tone="warning"
          title="暂无可核验的生效设置"
          description={readback.error || '可先查看通用规则，具体客户审批策略待配置读回。'}
          action={<Button onClick={() => { setReadback(null); setRevision((value) => value + 1) }}>重读审批设置</Button>}
        />
      ) : (
        <>
          <WorkbenchFacts
            items={[
              { label: '客户与版本', value: `${settings.customerKey} · ${settings.revision}` },
              { label: '新单审批策略', value: settings.policy },
              { label: '最近读取', value: <DevTimestamp value={settings.readAt} /> },
            ]}
          />
          {settings.noEligibleApprover ? <p>当前人工审批分支没有可用办理人。</p> : null}
          <p>已启动实例沿用启动时冻结的版本。可在实例跟踪按单号或任务查询已记录的办理节点与进度。</p>
        </>
      )}
    </section>
  )
}

export default function BusinessChainStepVerification({
  catalog,
  chain,
  step,
  testingClient,
}) {
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const approvalKey = chainStepApprovalSetting(step)
  const requestedView = searchParams.get(queryKeys.panel)
  const view = panelTabs.some((tab) => tab.key === requestedView)
    ? requestedView : 'rules'
  const updateSelection = useCallback((patch) => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous)
      for (const [key, value] of Object.entries(patch)) {
        if (value === null) next.delete(key)
        else next.set(key, value)
      }
      return next
    }, { replace: true, state: location.state })
  }, [setSearchParams, location.state])
  const [evidence, setEvidence] = useState({})
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const [batchData, setBatchData] = useState(emptyBatch)
  const [batchLoading, setBatchLoading] = useState(false)
  const [batchError, setBatchError] = useState('')
  const completed = useRef('')
  const running = useRef('')
  const operations = useDevTestingOperations({ client: testingClient })
  const candidate = operations.testingOperations[DEV_CHAIN_RULE_ACTION.key]
  const operation = candidate?.chainKey === chain.key ? candidate : null
  const batches = chainStepVerificationBatches(evidence.batches || [], chain.key, step.key)
  const hasUnindexedBatches = evidence.batches?.some((batch) =>
    batch.status === 'ready' && batch.chainKeys.includes(chain.key) && !batch.stepKeysWithEvidence
  )
  const requestedBatch = searchParams.getAll(queryKeys.batch).length === 1
    ? searchParams.get(queryKeys.batch) : ''
  const selectedBatch = CHAIN_AUDIT_BATCH_PATTERN.test(requestedBatch || '') &&
    batches.some((batch) => batch.id === requestedBatch)
    ? requestedBatch : ''
  const currentBatch = batchData.audit?.batch === selectedBatch &&
    batchData.audit?.chainKey === chain.key && batchData.stepKey === step.key
    ? batchData : emptyBatch
  const visibleEvidence = { ...evidence, ruleResult: currentBatch.ruleResult }
  const actionContext = describeBusinessChainActionContext(catalog, chain, step)
  const { description, input, output } = actionContext
  const involvesBom = [step.preconditionStateRefs, step.resultStateRefs]
    .some((refs) => refs?.some(({ machineKey }) => machineKey === 'master.bom'))
  const rules = chainStepRuleRows(step, visibleEvidence)
  const quantityRules = rules.filter(({ id }) => step.ports.quantityRuleIds.includes(id))
  const layers = chainStepEvidenceLayers(step, visibleEvidence, currentBatch.audit)
  const from = chain.nodes.find((node) => node.key === step.fromNodeKey)
  const to = chain.nodes.find((node) => node.key === step.toNodeKey)
  const access = chainStepSourceAccessFacts(step)
  const observed = layers.find((layer) => layer.key === 'chain')?.observed
  const failed = layers.some((layer) => ['failed', 'blocked'].includes(layer.status))
  const reading = loading || batchLoading

  useEffect(() => {
    if (searchParams.has(queryKeys.panel) &&
      (searchParams.getAll(queryKeys.panel).length !== 1 ||
        !panelTabs.some(({ key }) => key === searchParams.get(queryKeys.panel)))) {
      updateSelection({ [queryKeys.panel]: null })
    }
  }, [searchParams, updateSelection])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    readChainVerificationEvidence({ signal: controller.signal }).then((value) => {
      if (!controller.signal.aborted) {
        setEvidence(value)
        setLoading(false)
      }
    })
    return () => controller.abort()
  }, [reload])

  useEffect(() => {
    if (loading || !selectedBatch) {
      setBatchLoading(false)
      if (!selectedBatch) {
        setBatchError('')
        setBatchData(emptyBatch)
      }
      return undefined
    }
    const controller = new AbortController()
    setBatchLoading(true)
    setBatchError('')
    setBatchData(emptyBatch)
    readChainVerificationBatch({ batch: selectedBatch, chain, stepKey: step.key, signal: controller.signal }).then(
      (value) => {
        if (!controller.signal.aborted) {
          setBatchData({ ...value, stepKey: step.key })
          setBatchLoading(false)
        }
      },
      () => {
        if (!controller.signal.aborted) {
          setBatchError('链路报告读取失败，可重新读取；规则关联仍可查看。')
          setBatchLoading(false)
        }
      }
    )
    return () => controller.abort()
  }, [loading, selectedBatch, chain, step.key])

  useEffect(() => {
    if (!operation) return
    if (isDevTestingOperationActive(operation)) {
      running.current = operation.id
      return
    }
    if (running.current !== operation.id) return
    const key = `${operation.id}:${operation.revision}`
    if (completed.current === key) return
    completed.current = key
    updateSelection({ [queryKeys.batch]: businessChainRuleBatch(operation.id) })
    setReload((value) => value + 1)
  }, [operation, updateSelection])

  const run = async () => {
    const result = await operations.runTestingAction(DEV_CHAIN_RULE_ACTION.key, undefined, chain.key)
    if (result && !isDevTestingOperationActive(result)) {
      completed.current = `${result.id}:${result.revision}`
      updateSelection({ [queryKeys.batch]: businessChainRuleBatch(result.id) })
      setReload((value) => value + 1)
    }
  }

  const refresh = () => {
    operations.reloadTestingSummary()
    setReload((value) => value + 1)
  }
  const errors = [...(evidence.errors || []), batchError, currentBatch.error, operations.testingSummaryError].filter(Boolean)

  const content = (
    <div className="erp-dev-chain-step-verification__body">
      {view === 'rules' ? (
        <>
          <WorkbenchFacts items={[
            { label: '办理岗位', value: describeDevBusinessChainResponsibility(step.responsibility) },
            { label: '必需输入', value: `${input.kind} · ${input.node.label}` },
            ...step.ports.requiredReferences
              .filter(({ objectKey }) => step.ports.outcomeKind !== 'requires' || objectKey !== output.node.key)
              .map(({ objectKey }) => ({ label: '还需核对', value: chain.nodes.find(({ key }) => key === objectKey).label })),
            { label: '办理条件', value: [description.condition, ...description.preconditions].filter(Boolean).join('；') || '按来源状态和下方登记规则办理' },
            { label: step.ports.outcomeKind === 'requires' ? '交接对象' : '业务产出', value: `${output.kind} · ${output.node.label}` },
            { label: '状态变化', value: description.results.join('；') || '以所属领域动作的正式结果为准' },
            ...(quantityRules.length ? [{ label: '数量或金额门禁', value: quantityRules.map(({ label }) => label).join('、') }] : []),
            ...(!access.length && step.responsibility.capabilityKeys.length ? [{
              label: '动作权限', value: step.responsibility.capabilityKeys.map((key) => PermissionLabel[key] || key).join('、'),
            }] : []),
          ]}
          />
          {approvalKey ? <ApprovalReadback key={approvalKey} approvalKey={approvalKey} /> : null}
          {access.length ? (
            <section className="erp-dev-reading-section">
              <h3>来源读取与权限</h3>
              <WorkbenchFacts items={access} />
            </section>
          ) : null}
          <section className="erp-dev-reading-section">
            <h3>通用办理规则</h3>
            <ul className="erp-dev-chain-step-verification__rules">
              {rules.map((rule) => <li key={rule.id}><strong>{rule.label}</strong><p>{rule.standard}</p></li>)}
            </ul>
          </section>
          <section className="erp-dev-reading-section">
            <h3>规则依据</h3>
            <ul className="erp-dev-chain-step-verification__sources">
              <li>
                <Link target="_blank" rel="noopener noreferrer" to={buildDevDocsLocation({ path: 'docs/business/workflow/业务与协同流程地图.md', headingId: workflowRuleHeadings[chain.key] || '总图' })}>
                  查看本链业务流程与岗位规则
                </Link>
              </li>
              {approvalKey ? (
                <li>
                  <Link target="_blank" rel="noopener noreferrer" to={buildDevDocsLocation({ path: 'docs/architecture/配置与权限策略.md', headingId: 'customer-order-approval-policy' })}>
                    查看审批设置与免审合同
                  </Link>
                </li>
              ) : null}
              {involvesBom ? (
                <li>
                  <Link target="_blank" rel="noopener noreferrer" to={buildDevDocsLocation({ path: 'docs/design/ui-design/交互设计说明.md', headingId: 'bom-material-selection' })}>
                    查看 BOM 材料选择规则
                  </Link>
                </li>
              ) : null}
            </ul>
          </section>
        </>
      ) : view === 'relations' ? (
        <BusinessChainActionContext catalog={catalog} chain={chain} step={step} context={actionContext} />
      ) : (
        <>
          <WorkbenchToolbar tools={<Button loading={reading} onClick={refresh}>重新读取</Button>}>
            <Button
              type="primary"
              loading={operations.testingActionStarting === DEV_CHAIN_RULE_ACTION.key || isDevTestingOperationActive(operation)}
              disabled={!operations.testingSummary || Boolean(operations.testingSummaryError) || operations.testingBusy.active || operations.testingHasActive}
              onClick={run}
            >
              运行本链规则检查
            </Button>
            {failed ? <Tag color="red">存在失败或阻断</Tag> : null}
          </WorkbenchToolbar>
          <p className="erp-dev-chain-step-verification__hint">各层独立核对；规则通过不代表整条链路已验收。</p>
          {operations.testingBusy.active && !operation ? <p className="erp-dev-chain-step-verification__hint">已有其他验证正在执行，结束后可检查本链。</p> : null}
          {operation ? <p className="erp-dev-chain-step-verification__operation" role="status">{operation.message}</p> : null}
          {errors.length ? <WorkbenchNotice tone="error" title={errors.join('；')} description="可重新读取，现有规则和报告保持各自的证据范围。" /> : null}
          {currentBatch.warning ? <WorkbenchNotice tone="warning" title={currentBatch.warning} /> : null}
          <table data-table-lines="appearance" aria-label="当前动作的分层验证证据">
            <thead><tr><th scope="col">验证范围</th><th scope="col">结果</th><th scope="col">来源与范围</th></tr></thead>
            <tbody>
              {layers.map((layer) => (
                <tr key={layer.key} data-verification-layer={layer.key}>
                  <th scope="row">{layer.label}</th>
                  <td><Tag color={BUSINESS_RULE_STATUS[layer.status][1]}>{reading ? '读取中' : BUSINESS_RULE_STATUS[layer.status][0]}</Tag></td>
                  <td>{layer.source}<DevTimestamp value={layer.time} missing="" /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {batches.length ? (
            <AppSelect
              label="本动作证据批次"
              aria-label="选择本动作证据批次"
              placeholder="选择批次"
              className="erp-dev-chain-step-verification__batch"
              value={selectedBatch || null}
              options={batches.map((batch) => ({ value: batch.id, label: batch.title }))}
              onChange={(batch) => updateSelection({ [queryKeys.batch]: batch || null })}
            />
          ) : null}
          {!loading && evidence.batchesLoaded && requestedBatch && !selectedBatch ? (
            <p className="erp-dev-chain-step-verification__hint">指定批次缺少本动作的证据索引，请核对原报告或另选批次。</p>
          ) : !loading && evidence.batchesLoaded && !batches.length ? (
            <p className="erp-dev-chain-step-verification__hint">
              {hasUnindexedBatches
                ? '现有链路批次缺少动作索引，无法确认本动作的执行证据。'
                : '本动作暂无可查的执行批次。'}
            </p>
          ) : null}
          {observed ? (
            <section className="erp-dev-reading-section">
              <h3>本批次的实际观察与边界</h3>
              <WorkbenchFacts
                items={[
                  { label: '执行范围', value: currentBatch.audit.report.scope.mode },
                  { label: '数据来源', value: currentBatch.audit.report.scope.data },
                  { label: '动作结果', value: `${observed.statusLabel} · ${observed.level}` },
                ]}
              />
              <p>{observed.observed}</p>
            </section>
          ) : null}
          <section className="erp-dev-reading-section">
            <h3>具名检查项与执行结果</h3>
            <ul className="erp-dev-chain-step-verification__checks">
              {rules.map((rule) => (
                <li key={rule.id} data-step-rule={rule.id}>
                  <strong>{rule.label}</strong>
                  <ul>
                    {rule.tests.map((test) => (
                      <li key={test.id}>
                        <span>{gateLabels[test.gate]}</span>
                        <Tag color={BUSINESS_RULE_STATUS[test.status][1]}>{BUSINESS_RULE_STATUS[test.status][0]}</Tag>
                        <code>{test.name}</code>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
          {currentBatch.audit ? (
            <DevReadingLink to={chainStepAuditURL(chain.key, step.key, selectedBatch)} fromLabel={step.label}>查看本动作的批次报告</DevReadingLink>
          ) : null}
        </>
      )}
    </div>
  )

  return (
    <WorkbenchSection
      flat
      className="erp-dev-chain-step-verification"
      aria-label="交接规则与验证"
      aria-busy={reading}
      data-chain-step-verification={step.key}
      title={step.label}
      headingLevel={3}
      description={`${from.label} → ${to.label}`}
      footer={(
        <DevReadingLink to={`${DEV_STATUS_FLOWS_ROUTE}?${new URLSearchParams({ view: 'tracking', chain: chain.key })}`} fromLabel={step.label}>
          按实际单号或任务查询实例
        </DevReadingLink>
      )}
    >
      <SlidingTabs
        activeKey={view}
        onChange={(key) => updateSelection({ [queryKeys.panel]: key })}
        items={panelTabs.map((tab) => ({ ...tab, children: tab.key === view ? content : null }))}
        aria-label="所选动作的核验内容"
      />

    </WorkbenchSection>
  )
}
