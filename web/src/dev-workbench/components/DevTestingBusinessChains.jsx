import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRightOutlined, RightOutlined } from '@ant-design/icons'
import { Button, Tag } from 'antd'
import Select from '@/common/components/select/AppSelect.jsx'
import { CHAIN_DEFINITION_STATES } from '../config/devBusinessChainAudit.mjs'
import {
  chainStepAuditURL,
  readChainAuditReport,
  readChainVerificationBatches,
} from '../config/devBusinessChainVerification.mjs'
import {
  buildTestingChainOverview,
  defaultTestingBatch,
  TESTING_REPORT_FRESHNESS,
  testingBatchChainCount,
} from '../config/devTestingBusinessChains.mjs'
import { formatDevTimestamp } from '../config/devTimestamp.mjs'
import { WorkbenchSection } from './WorkbenchPattern.jsx'

const DETAIL_ID = 'testing-overview-chain-detail'

function ReportButton({ chain, step, batch, onRead, children }) {
  return (
    <Button
      type="link"
      className="erp-dev-testing-chain__report"
      aria-haspopup="dialog"
      onClick={(event) => onRead(chainStepAuditURL(chain, step, batch), children, event.currentTarget)}
    >
      {children}<ArrowRightOutlined aria-hidden="true" />
    </Button>
  )
}

function ChainStatus({ status, id }) {
  return <span id={id} className="erp-dev-testing-chain__status" data-color={status.color}>{status.label}</span>
}

function TestingChainSteps({ chain, batch, heading, onClose, onSelectBatch, onRead }) {
  const missingCount = chain.steps.length - chain.recordedCount
  const needsReview = chain.definitionStatus && chain.definitionStatus !== 'unchanged'
  return (
    <section className="erp-dev-testing-chain__details" aria-labelledby="testing-chain-title">
      <div className="erp-dev-testing-chain__detail-heading">
        <h3 id="testing-chain-title" ref={heading} tabIndex={-1}>{chain.label}</h3>
        <Button size="small" onClick={onClose}>收起链路</Button>
      </div>
      <div className="erp-dev-testing-chain__detail-info">
        {chain.recorded ? (
          <>
            <Tag color={chain.recorded.color}>报告结果 {chain.recorded.label}</Tag>
            <span>{chain.recordedCount} / {chain.steps.length} 个当前环节有记录</span>
            {missingCount ? <span>{missingCount} 个环节在本批无记录</span> : null}
            {needsReview ? <span>{CHAIN_DEFINITION_STATES[chain.definitionStatus]}</span> : null}
            <ReportButton chain={chain.key} batch={batch} onRead={onRead}>查看本链路报告</ReportButton>
          </>
        ) : (
          <>
            <span>{chain.status.label}</span>
            {chain.otherBatch ? (
              <Button type="link" className="erp-dev-testing-chain__report" onClick={() => onSelectBatch(chain.otherBatch.id)}>切换到该链路最近批次</Button>
            ) : null}
          </>
        )}
      </div>
      <ul className="erp-dev-testing-chain__steps" aria-label="验证环节">
        {chain.steps.map((step, index) => {
          const statusId = `${DETAIL_ID}-step-${index}`
          const feedback = (
            <span className="erp-dev-testing-chain__step-feedback">
              <ChainStatus status={step.status} />
              {step.changed ? <span>定义已变</span> : null}
            </span>
          )
          return (
            <li key={step.key}>
              {step.recorded ? (
                <Button
                  aria-label={step.label}
                  aria-describedby={statusId}
                  aria-haspopup="dialog"
                  onClick={(event) => onRead(chainStepAuditURL(chain.key, step.key, batch), step.label, event.currentTarget)}
                >
                  <span className="erp-dev-testing-chain__step-label">
                    <strong>{step.label}</strong><span id={statusId}>{feedback}</span>
                  </span>
                  <RightOutlined aria-hidden="true" />
                </Button>
              ) : (
                <div className="erp-dev-testing-chain__gap"><strong>{step.label}</strong>{feedback}</div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export default function DevTestingBusinessChains({ onRead }) {
  const [revision, setRevision] = useState(0)
  const [directory, setDirectory] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const [selectedBatch, setSelectedBatch] = useState('')
  const [selectedChain, setSelectedChain] = useState('')
  const heading = useRef(null)
  const trigger = useRef(null)
  const activeDirectory = directory?.revision === revision ? directory : null
  const batches = activeDirectory?.batches.filter(({ status }) => status === 'ready') || []
  const invalidCount = (activeDirectory?.batches.length || 0) - batches.length
  const batch = (batches.find(({ id }) => id === selectedBatch) || defaultTestingBatch(batches))?.id || ''
  const activeReceipt = receipt?.batch === batch && receipt.revision === revision ? receipt : null
  const audit = activeReceipt?.audit
  const error = activeDirectory?.error || activeReceipt?.error
  const loading = !activeDirectory || Boolean(batch && !activeReceipt)
  const lanes = buildTestingChainOverview({
    audit,
    batches,
    inactiveBatchStatus: error ? 'error' : loading ? 'loading' : null,
    hasInvalidBatches: invalidCount > 0,
  })
  const chains = lanes.flatMap((lane) => lane.chains)
  const chain = chains.find(({ key }) => key === selectedChain)
  const recordedCount = chains.filter((entry) => entry.recorded).length

  useEffect(() => {
    const controller = new AbortController()
    readChainVerificationBatches({ signal: controller.signal }).then((batches) => {
      if (!controller.signal.aborted) setDirectory({ revision, batches })
    }).catch(() => {
      if (!controller.signal.aborted) setDirectory({ revision, batches: [], error: '链路批次目录读取失败' })
    })
    return () => controller.abort()
  }, [revision])

  useEffect(() => {
    if (!batch) return undefined
    const controller = new AbortController()
    readChainAuditReport({ batch, signal: controller.signal }).then((audit) => {
      if (!controller.signal.aborted) setReceipt({ batch, revision, audit })
    }).catch(() => {
      if (!controller.signal.aborted) setReceipt({ batch, revision, error: '所选批次报告读取失败' })
    })
    return () => controller.abort()
  }, [batch, revision])

  useLayoutEffect(() => {
    if (selectedChain) {
      heading.current?.focus({ preventScroll: true })
      heading.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [selectedChain])

  const close = () => {
    setSelectedChain('')
    trigger.current?.focus({ preventScroll: true })
    trigger.current?.scrollIntoView({ block: 'nearest' })
  }
  const selectOtherBatch = (id) => {
    setSelectedBatch(id)
    heading.current?.focus({ preventScroll: true })
  }

  return (
    <WorkbenchSection
      title="业务链路验证"
      className="erp-dev-testing-chain"
      actions={<ReportButton chain="all" batch={batch} onRead={onRead}>链路实测报告</ReportButton>}
    >
      <div className="erp-dev-testing-chain__batch">
        <div className="erp-dev-testing-chain__select">
          <label htmlFor="testing-overview-batch">实测批次</label>
          <Select
            id="testing-overview-batch"
            value={batch || undefined}
            onChange={setSelectedBatch}
            disabled={!batches.length}
            allowClear={false /* 不可清空：有回执时整张链路图必须对应一个确定批次。 */}
            placeholder={loading ? '正在读取批次' : '暂无可读批次'}
            optionLabelProp="brief"
            options={batches.map((entry) => {
              const brief = `${formatDevTimestamp(entry.generatedAt)} · ${testingBatchChainCount(entry)} 条链路`
              return { value: entry.id, brief, label: [brief, entry.title].filter(Boolean).join(' · ') }
            })}
          />
        </div>
        <div className="erp-dev-testing-chain__batch-status" aria-live="polite">
          {error ? (
            <>
              <strong>{error}</strong>
              <Button size="small" onClick={() => setRevision((value) => value + 1)}>重试读取</Button>
            </>
          ) : null}
          {loading ? <span>正在核对回执</span> : null}
          {audit ? (
            <>
              <Tag>{TESTING_REPORT_FRESHNESS[audit.freshness]}</Tag>
              <span>本批 {recordedCount} / {chains.length} 条链路有记录</span>
            </>
          ) : null}
          {!error && !loading && !audit ? <span>{invalidCount ? '暂无可读链路回执' : '暂无链路实测回执'}</span> : null}
          {invalidCount ? <span>{invalidCount} 个批次无法读取</span> : null}
        </div>
      </div>
      <div className="erp-dev-testing-chain__lanes">
        {lanes.map((lane) => (
          <section key={lane.key} className="erp-dev-testing-chain__lane" aria-labelledby={`testing-chain-lane-${lane.key}`}>
            <h3 id={`testing-chain-lane-${lane.key}`}>{lane.label}</h3>
            <ul>
              {lane.chains.map((entry) => {
                const active = selectedChain === entry.key
                const statusId = `testing-chain-${entry.key}-status`
                return (
                  <li key={entry.key}>
                    <Button
                      aria-label={entry.label}
                      aria-describedby={statusId}
                      aria-controls={DETAIL_ID}
                      aria-expanded={active}
                      onClick={(event) => {
                        if (active) close()
                        else {
                          trigger.current = event.currentTarget
                          setSelectedChain(entry.key)
                        }
                      }}
                    >
                      <span className="erp-dev-testing-chain__node"><strong>{entry.label}</strong><ChainStatus id={statusId} status={entry.status} /></span>
                      <RightOutlined aria-hidden="true" />
                    </Button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
      <div
        id={DETAIL_ID}
        hidden={!chain}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.stopPropagation()
            close()
          }
        }}
      >
        {chain ? <TestingChainSteps chain={chain} batch={batch} heading={heading} onRead={onRead} onClose={close} onSelectBatch={selectOtherBatch} /> : null}
      </div>
    </WorkbenchSection>
  )
}
