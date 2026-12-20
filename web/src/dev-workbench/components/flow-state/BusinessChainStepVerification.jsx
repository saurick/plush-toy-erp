import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Tag } from 'antd'
import {
  ApartmentOutlined, AuditOutlined, BookOutlined, CodeOutlined, DatabaseOutlined,
  DesktopOutlined, FileSearchOutlined, ReloadOutlined, RightOutlined,
} from '@ant-design/icons'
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
import BusinessChainRuleMap from './BusinessChainRuleMap.jsx'
import BusinessChainActionContext from './BusinessChainActionContext.jsx'
import { describeBusinessChainActionContext } from '../../config/devBusinessChainActionContext.mjs'
import useDevTestingOperations from '../../hooks/useDevTestingOperations.mjs'
import { EvidenceBreakdown } from '../DevEvidenceRing.jsx'
import { BUSINESS_RULE_GATE_LABELS, BUSINESS_RULE_STATUS } from '../../config/devBusinessRules.mjs'
import {
  DEV_CHAIN_RULE_ACTION,
  isDevTestingOperationActive,
} from '../../config/devTestingOperation.mjs'
import { businessChainRuleBatch } from '../../../../../scripts/qa/lib/business-chain-rule-contract.mjs'
import { CHAIN_AUDIT_BATCH_PATTERN } from '../../config/devBusinessChainAudit.mjs'
import FlowCheckLink from './FlowCheckLink.jsx'
import { readPermissionRelationshipSnapshot } from '../../config/devPermissionRelationshipApi.mjs'
import { DEV_FLOW_EXPLORER_VERIFICATION_KEYS as queryKeys } from '../../pages/devFlowExplorerNavigation.mjs'
import { buildDevDocsLocation } from '../../pages/devDocsNavigation.mjs'
import {
  chainStepAuditURL,
  chainStepEvidenceLayers,
  chainStepRuleRows,
  chainStepVerificationBatches,
  approvalFromPermissionSnapshot,
  chainStepApprovalSetting,
  readChainVerificationBatch,
  readChainVerificationEvidence,
} from '../../config/devBusinessChainVerification.mjs'
import './businessChainStepVerification.css'

const layerIcons = { server: CodeOutlined, web: DesktopOutlined, postgres: DatabaseOutlined, chain: ApartmentOutlined }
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

const layerStatus = { ...BUSINESS_RULE_STATUS, unregistered: ['未登记', 'default'] }
const layerGroups = Object.fromEntries(Object.entries(layerStatus).map(([key, [text]]) =>
  [key, [text, key === 'blocked' ? 'attention' : key]]))

function VerificationLayers({ layers, reading }) {
  const rows = layers.map((layer) => ({
    ...layer,
    group: reading ? 'pending' : layer.count === 0 ? 'unregistered' : layer.status,
  }))
  const matrix = (visible) => (
    <table className="erp-verification-layers" data-table-lines="appearance" aria-label="当前动作的分层验证证据">
      <thead>
        <tr>
          {visible.map(({ key, label }) => {
            const Icon = layerIcons[key]
            return <th key={key} data-verification-layer={key} scope="col"><Icon />{label}</th>
          })}
        </tr>
      </thead>
      <tbody>
        <tr>
          {visible.map(({ key, group, count }) => (
            <td key={key}>
              <Tag color={layerStatus[group][1]}>
                {reading ? '读取中' : layerStatus[group][0]}
              </Tag>
              {count != null && <span>{count} 项</span>}
            </td>
          ))}
        </tr>
        <tr>
          {visible.map(({ key, count, source, time }) => (
            <td key={key}>{reading ? null : <>{source}{count !== 0 && time && <DevTimestamp value={time} missing="" />}</>}</td>
          ))}
        </tr>
      </tbody>
    </table>
  )
  // 全部缺证据时不画满格色条。只有状态不同才需要筛选。
  if (rows.every(({ group }) => group === rows[0].group)) return matrix(rows)
  return (
    <EvidenceBreakdown label="按验证层结果筛选" rows={rows} unit="个验证层" groups={layerGroups}>
      {matrix}
    </EvidenceBreakdown>
  )
}

function VerificationCheck({ test, reading }) {
  const [label, color] = BUSINESS_RULE_STATUS[test.status]
  const result = test.status === 'missing' ? '缺少匹配结果' : label
  const historicalResult = test.status === 'stale' && test.executionStatus !== 'missing'
    ? BUSINESS_RULE_STATUS[test.executionStatus][0] : ''
  return (
    <li className="erp-verification-check">
      <p>{test.purpose || '尚未登记验证说明'}</p>
      <div className="erp-verification-check__context">
        <span>{test.scope || BUSINESS_RULE_GATE_LABELS[test.gate]}</span>
        <Tag color={reading ? undefined : color}>
          {reading ? '读取中' : [result, historicalResult && `当时${historicalResult}`].filter(Boolean).join(' · ')}
        </Tag>
      </div>
      {test.purpose !== test.name && (
        <details className="erp-verification-check__reference">
          <summary>用例标识</summary>
          <code>{test.name}</code>
        </details>
      )}
    </li>
  )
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
          <div className="erp-verification-links">
            <AuditOutlined /><strong>新单审批策略</strong><span>{settings.policy}</span>
          </div>
          {settings.noEligibleApprover ? <p role="alert">当前人工审批分支没有可用办理人。</p> : null}
          <details>
            <summary>当前版本与读取时间</summary>
            <WorkbenchFacts items={[
              { label: '客户与版本', value: `${settings.customerKey} · ${settings.revision}` },
              { label: '最近读取', value: <DevTimestamp value={settings.readAt} /> },
            ]}
            />
            <span>已启动实例沿用启动时冻结的版本。</span>
          </details>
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
  const involvesBom = [step.preconditionStateRefs, step.resultStateRefs]
    .some((refs) => refs?.some(({ machineKey }) => machineKey === 'master.bom'))
  const rules = chainStepRuleRows(step, visibleEvidence)
  const layers = chainStepEvidenceLayers(step, visibleEvidence, currentBatch.audit)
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

  const refresh = () => {
    operations.reloadTestingSummary()
    setReload((value) => value + 1)
  }
  const errors = [...(evidence.errors || []), batchError, currentBatch.error, operations.testingSummaryError].filter(Boolean)

  const content = (
    <div key={step.key} className="erp-dev-chain-step-verification__body">
      {view === 'rules' ? (
        <BusinessChainRuleMap chain={chain} step={step} context={actionContext} rules={rules}>
          {approvalKey ? <ApprovalReadback key={approvalKey} approvalKey={approvalKey} /> : null}
        </BusinessChainRuleMap>
      ) : view === 'relations' ? (
        <BusinessChainActionContext catalog={catalog} chain={chain} step={step} context={actionContext} />
      ) : (
        <>
          <WorkbenchToolbar
            tools={(
              <Button aria-label="重新读取" aria-busy={reading} icon={<ReloadOutlined />} loading={reading} onClick={refresh}>
                重新读取
              </Button>
            )}
          >
            <strong>分层验证</strong>
            {!reading && failed ? <Tag color="red">存在失败或阻断</Tag> : null}
          </WorkbenchToolbar>
          {operations.testingBusy.active && !operation ? <p className="erp-dev-chain-step-verification__hint">其他验证正在执行，本链仍显示已有回执。</p> : null}
          {operation ? <p className="erp-dev-chain-step-verification__operation" role="status">{operation.message}</p> : null}
          {errors.length ? <WorkbenchNotice tone="error" title={errors.join('；')} description="可重新读取，现有规则和报告保持各自的证据范围。" /> : null}
          {currentBatch.warning ? <WorkbenchNotice tone="warning" title={currentBatch.warning} /> : null}
          <VerificationLayers layers={layers} reading={reading} />
          {batches.length ? (
            <AppSelect
              label="本动作证据批次"
              aria-label="选择本动作证据批次"
              placeholder="选择批次"
              className="erp-dev-chain-step-verification__batch"
              value={selectedBatch || null}
              options={batches.map((batch) => ({
                value: batch.id,
                label: batches.some((other) => other !== batch && other.title === batch.title)
                  ? `${batch.title} · ${batch.id}` : batch.title,
              }))}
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
          ) : !loading && batches.length > 0 && !selectedBatch ? (
            <p className="erp-dev-chain-step-verification__hint">尚未选择链路批次。下方用例仅显示已读到的独立报告结果。</p>
          ) : null}
          {currentBatch.ruleResult ? (
            <p className="erp-dev-chain-step-verification__hint">所选批次的执行范围为后端规则检查。前端和 PostgreSQL 用例查各自的回执。</p>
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
          <section className="erp-verification-folds" aria-label="具名检查项与执行结果">
            <h3>具名检查项与执行结果</h3>
            {rules.map((rule) => (
              <details key={rule.id} data-step-rule={rule.id}>
                <summary>
                  <AuditOutlined />
                  <strong>{rule.label}</strong>
                  <span className="erp-verification-marks" aria-hidden="true">
                    {rule.tests.map((test) => <i key={test.id} data-status={reading ? 'pending' : test.status} />)}
                  </span>
                  <span>{rule.tests.length} 项 · {reading ? '读取中' : BUSINESS_RULE_STATUS[rule.status][0]}</span>
                  <RightOutlined />
                </summary>
                {layers.map(({ key, label }) => {
                  const tests = rule.tests.filter((test) => test.gate === key)
                  return tests.length ? (
                    <section key={key} className="erp-verification-tests">
                      <strong>{label}</strong>
                      <ul>
                        {tests.map((test) => <VerificationCheck key={test.id} test={test} reading={reading} />)}
                      </ul>
                    </section>
                  ) : null
                })}
              </details>
            ))}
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
      footer={(
        <nav className="erp-verification-links" aria-label="核对与依据">
          <FlowCheckLink chainKey={chain.key} fromLabel={step.label} reference={step.label} />
          {view === 'rules' && (
            <>
              <Link aria-label="查看本链业务流程与岗位规则" target="_blank" rel="noopener noreferrer" to={buildDevDocsLocation({ path: 'docs/business/workflow/业务与协同流程地图.md', headingId: workflowRuleHeadings[chain.key] || '总图' })}>
                <BookOutlined /> 流程与岗位
              </Link>
              {approvalKey && (
                <Link aria-label="查看审批设置与免审合同" target="_blank" rel="noopener noreferrer" to={buildDevDocsLocation({ path: 'docs/architecture/配置与权限策略.md', headingId: 'customer-order-approval-policy' })}>
                  <AuditOutlined /> 审批设置
                </Link>
              )}
              {involvesBom && (
                <Link aria-label="查看 BOM 材料选择规则" target="_blank" rel="noopener noreferrer" to={buildDevDocsLocation({ path: 'docs/design/ui-design/交互设计说明.md', headingId: 'bom-material-selection' })}>
                  <FileSearchOutlined /> BOM 选料
                </Link>
              )}
            </>
          )}
        </nav>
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
