import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { RightOutlined } from '@ant-design/icons'
import { Button, Tag, Tooltip } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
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
  testingChainMatrix,
} from '../config/devTestingBusinessChains.mjs'
import { formatDevTimestamp } from '../config/devTimestamp.mjs'
import { DevReferenceLink } from './DevReadingNavigation.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'

const DETAIL_ID = 'testing-overview-chain-detail'

function ReportButton({ chain, batch, children }) {
  return (
    <DevReferenceLink buttonType="default" to={chainStepAuditURL(chain, '', batch)}>
      {children}
    </DevReferenceLink>
  )
}

function ChainStatus({ status, id }) {
  return <span id={id} className="erp-dev-testing-chain__status" data-color={status.color}>{status.label}</span>
}

const marks = {
  passed: ['✓', '当批通过'],
  changed: ['◇', '通过后定义已变'],
  omitted: ['–', '本批无记录'],
  failed: ['×', '当批阻断'],
  blocked: ['!', '受阻'],
  drift: ['≠', '口径失配'],
  not_run: ['○', '未执行'],
  not_proven: ['?', '未证明'],
}

function markKey(step) {
  return step.changed && step.state === 'passed' ? 'changed' : step.state
}

function StepMark({ state }) {
  return <span className="erp-dev-test-mark" data-state={state} aria-hidden="true">{marks[state][0]}</span>
}

function ChainRow({ entry, active, onSelect, hasAudit, selectedRef }) {
  const statusId = `testing-chain-${entry.key}-status`
  const missing = entry.steps.length - entry.recordedCount
  return (
    <button
      type="button"
      className="erp-dev-testing-chain__row"
      aria-label={entry.label}
      aria-describedby={statusId}
      aria-controls={DETAIL_ID}
      ref={active ? selectedRef : undefined}
      aria-pressed={active}
      onClick={onSelect}
    >
      <strong>{entry.label}</strong>
      {hasAudit ? (
        <span className="erp-dev-test-track">
          <span className="erp-dev-test-track__marks">
            {entry.steps.map((step, i) => (
              <Tooltip
                key={step.key}
                title={`${i + 1}. ${step.label} · ${step.status.label}${step.changed ? ' · 定义已变' : ''}`}
              >
                <span><StepMark state={markKey(step)} /></span>
              </Tooltip>
            ))}
          </span>
          <strong>{entry.recordedCount}/{entry.steps.length}</strong>
        </span>
      ) : <span>—</span>}
      <span id={statusId} className="erp-dev-test-result">
        <ChainStatus status={entry.recorded || entry.status} />
        {entry.state === 'pending' ? <ChainStatus status={entry.status} /> : null}
      </span>
      <span className="erp-dev-test-reason">
        {entry.recorded ? CHAIN_DEFINITION_STATES[entry.definitionStatus] : null}
        {entry.changedCount ? <span>{entry.changedCount} 个环节定义已变</span> : null}
        {hasAudit && missing ? <span>{missing} 个环节无记录</span> : null}
      </span>
    </button>
  )
}

function TestingChainSteps({ chain, batch, heading, onReturn, onSelectBatch, onRead }) {
  const missingCount = chain.steps.length - chain.recordedCount
  const needsReview = chain.definitionStatus && chain.definitionStatus !== 'unchanged'
  return (
    <section className="erp-dev-testing-chain__details" aria-labelledby="testing-chain-title">
      <div className="erp-dev-testing-chain__detail-heading">
        <h3 id="testing-chain-title" ref={heading} tabIndex={-1}>{chain.label}</h3>
        <ToolbarButton onClick={onReturn}>返回链路列表</ToolbarButton>
      </div>
      <div className="erp-dev-testing-chain__detail-info">
        {chain.recorded ? (
          <>
            <Tag color={chain.recorded.color}>报告结果 {chain.recorded.label}</Tag>
            <span>{chain.recordedCount} / {chain.steps.length} 个当前环节有记录</span>
            {missingCount ? <span>{missingCount} 个环节在本批无记录</span> : null}
            {needsReview ? <span>{CHAIN_DEFINITION_STATES[chain.definitionStatus]}</span> : null}
            <ReportButton chain={chain.key} batch={batch}>查看本链路报告</ReportButton>
          </>
        ) : (
          <>
            <span>{chain.status.label}</span>
            {chain.otherBatch ? (
              <ToolbarButton onClick={() => onSelectBatch(chain.otherBatch.id)}>切换到该链路最近批次</ToolbarButton>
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
                  block
                  aria-label={step.label}
                  aria-describedby={statusId}
                  aria-haspopup="dialog"
                  onClick={(event) => onRead(chainStepAuditURL(chain.key, step.key, batch), step.label, event.currentTarget)}
                >
                  <StepMark state={markKey(step)} />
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

export default function DevTestingBusinessChains({ onRead, guide, children }) {
  const [revision, setRevision] = useState(0)
  const [directory, setDirectory] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const [localSelection, setLocalSelection] = useState({})
  const selection = guide?.choice.chainSelection || localSelection
  const { selectedBatch, selectedChain, filter = 'all' } = selection
  const select = (patch) => {
    const next = { ...selection, ...patch }
    if (guide) guide.update({ chainSelection: next })
    else setLocalSelection(next)
  }
  const heading = useRef(null)
  const selectedRef = useRef(null)
  const focusDetails = useRef(false)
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
  const matrix = testingChainMatrix(lanes, audit ? filter : 'all')
  const visibleChains = matrix.visible.flatMap((lane) => lane.chains)
  const chain = visibleChains.find(({ key }) => key === selectedChain) || visibleChains[0]
  const markTypes = new Set(lanes.flatMap((lane) => lane.chains.flatMap((item) => item.steps.map(markKey))))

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
    if (selectedChain && focusDetails.current) {
      focusDetails.current = false
      heading.current?.focus({ preventScroll: true })
      heading.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [selectedChain])

  const returnToList = () => {
    const target = selectedRef.current
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest' })
  }
  const selectOtherBatch = (id) => {
    select({ selectedBatch: id, filter: 'all' })
    heading.current?.focus({ preventScroll: true })
  }

  const controls = (
    <>
      <div className="erp-dev-testing-chain__batch">
        <div className="erp-dev-testing-chain__select">
          <label htmlFor="testing-overview-batch">实测批次</label>
          <Select
            id="testing-overview-batch"
            value={batch || undefined}
            onChange={(id) => select({ selectedBatch: id, filter: 'all' })}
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
              <strong role="alert">{error}</strong>
              <Button size="small" onClick={() => setRevision((value) => value + 1)}>重试读取</Button>
            </>
          ) : null}
          {loading ? <span>正在核对回执</span> : null}
          {audit ? (
            <>
              <Tag>{TESTING_REPORT_FRESHNESS[audit.freshness]}</Tag>
              <span>本批 {matrix.recorded} / {matrix.total} 条链路有记录</span>
              <strong>{matrix.recordedSteps} / {matrix.steps} 个当前环节有记录</strong>
            </>
          ) : null}
          {!error && !loading && !audit ? <span>{invalidCount ? '暂无可读链路回执' : '暂无链路实测回执'}</span> : null}
          {invalidCount ? <span>{invalidCount} 个批次无法读取</span> : null}
        </div>
      </div>
      {audit && (
        <FilterChipGroup
          aria-label="链路筛选"
          value={filter}
          options={matrix.options}
          onChange={(value) => select({ filter: value, selectedChain: '' })}
        />
      )}
    </>
  )
  return (
    <WorkbenchSection
      title="业务链路验证"
      className="erp-dev-testing-chain"
      controls={children ? controls : null}
      actions={<ReportButton chain="all" batch={batch}>链路实测报告</ReportButton>}
    >
      {children || controls}
      {audit ? (
        <div className="erp-dev-test-legend">
          {Object.entries(marks).filter(([key]) => markTypes.has(key)).map(([key, [, label]]) => (
            <span key={key}><StepMark state={key} /> {label}</span>
          ))}
          <span>按当前登记顺序排列，同一链路可有多种缺口。</span>
        </div>
      ) : null}
      <div className="erp-dev-testing-chain__lanes">
        <div className="erp-dev-testing-chain__columns">
          <span>链路</span><span>登记环节 · 有记录 / 总数</span><span>当批结果</span><span>当前定义与复验原因</span>
        </div>
        {!matrix.visible.length ? <span role="status">没有符合条件的链路</span> : null}
        {matrix.visible.map((lane) => (
          <section key={lane.key} className="erp-dev-testing-chain__lane" aria-labelledby={`testing-chain-lane-${lane.key}`}>
            <h3 id={`testing-chain-lane-${lane.key}`}>{lane.label}</h3>
            <ul>
              {lane.chains.map((entry) => (
                <li key={entry.key}>
                  <ChainRow
                    entry={entry}
                    active={chain.key === entry.key}
                    hasAudit={Boolean(audit)}
                    selectedRef={selectedRef}
                    onSelect={() => {
                      if (selectedChain === entry.key) {
                        heading.current?.focus()
                        return
                      }
                      focusDetails.current = true
                      select({ selectedChain: entry.key })
                    }}
                  />
                </li>
              ))}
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
            returnToList()
          }
        }}
      >
        {chain ? <TestingChainSteps chain={chain} batch={batch} heading={heading} onRead={onRead} onReturn={returnToList} onSelectBatch={selectOtherBatch} /> : null}
      </div>
    </WorkbenchSection>
  )
}
