import React, { useEffect, useState } from 'react'
import { List, Tag, Timeline } from 'antd'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { createBusinessTablePagination, DEFAULT_BUSINESS_PAGE_SIZE, normalizeBusinessPageSize } from '@/common/utils/pagination.mjs'
import { EMBEDDED_REPORTS } from '../config/devPagination.mjs'
import Pagination from '@/common/components/pagination/AppPagination'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import Select from '@/common/components/select/AppSelect.jsx'
import SearchInput from '@/common/components/SearchInput'
import { EvidenceButton, EvidenceReader } from './DevEvidenceReader.jsx'
import { chainAuditArtifactURL } from '../config/devBusinessChainAudit.mjs'
import { formatDevTimestamp } from '../config/devTimestamp.mjs'
import DevTimestamp from './DevTimestamp.jsx'
import { WorkbenchSection, WorkbenchToolbar } from './WorkbenchPattern.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { useDevTestingReportSearch, useReportPanelFocus } from '../hooks/useDevTestingReading.mjs'
import '../styles/dev-execution-records.css'
import { DEV_QA_TESTING_ROUNDS } from '../config/devVerificationRoundPaths.mjs'
import { requestWorkbenchJson } from '../config/devWorkbenchRequest.mjs'

const outcomes = {
  passed: ['通过', 'success'],
  failed: ['未通过', 'error'],
  blocked: ['受阻', 'warning'],
  missing: ['未取得回执'],
  running: ['最后记录为执行中'],
  skipped: ['跳过'],
  stale: ['版本或范围不匹配', 'warning'],
  not_proven: ['结果待核对', 'warning'],
}

function Outcome({ status }) {
  const [label, color] = outcomes[status] || outcomes.missing
  return <Tag color={color}>{label}</Tag>
}

function read(path, signal) {
  return requestWorkbenchJson(globalThis.fetch, path, { method: 'GET', signal })
}

function AttemptContents({ attempt, detail }) {
  const operationId = detail.operationId || attempt.operationId
  const hasResults = detail.batch && detail.link === chainAuditArtifactURL(detail.batch, 'test-results.json')
  const examples = detail.rpcExamples
  return (
    <>
      {detail.note ? <p>{detail.note}</p> : null}
      {attempt.observer ? <p>记录者 {attempt.role} · {attempt.observer}</p> : null}
      {attempt.reference ? <p>验收来源 {attempt.reference}</p> : null}
      {attempt.dataId ? <p>数据回执 <code>{attempt.dataId}</code></p> : null}
      {detail.counts ? <p>已执行 {detail.counts.executed ?? '未记录'} · 通过 {detail.counts.passed ?? '未记录'} · 失败 {detail.counts.failed ?? '未记录'}</p> : null}
      {detail.batch ? <p>报告批次 <code>{detail.batch}</code></p> : null}
      {operationId ? <p>操作回执 <code>{operationId}</code></p> : null}
      {examples ? (
        <section className="erp-dev-reading-section">
          <h3>接口样例明细</h3>
          {examples.diagnosis ? <p>{examples.diagnosis}</p> : null}
          <p>共 {examples.counts.total} 项 · 通过 {examples.counts.passed} · 失败 {examples.counts.failed} · 跳过 {examples.counts.skipped} · 缺少结果 {examples.counts.missing}</p>
          {examples.digest && <p>回执校验值 <code>{examples.digest}</code></p>}
        </section>
      ) : null}
      {detail.steps?.length ? (
        <section className="erp-dev-reading-section">
          <h3>断言明细</h3>
          {detail.steps.map((step) => (
            <div key={step.key}>
              <strong>{step.label}</strong> <Outcome status={step.status} />
              <ul>{step.assertions.map(({ label, expected, actual }) => <li key={label}>{label} · 预期 {expected} · 实际 {actual}</li>)}</ul>
            </div>
          ))}
        </section>
      ) : null}
      {hasResults ? (
        <EvidenceReader batch={detail.batch} scope={attempt.id}>
          <EvidenceButton file="test-results.json" label="查看测试回执" />
        </EvidenceReader>
      ) : null}
    </>
  )
}

function Attempt({ attempt, receipt, title }) {
  const detail = receipt || attempt.receipt || attempt
  const method = attempt.type === 'human' ? '岗位实际验收' : attempt.type === 'codex' ? 'Codex 走查' : attempt.type === 'runner' ? '脚本检查' : '报告引用'
  return (
    <section className="erp-dev-reading-section" id={`attempt-${attempt.id}`}>
      <h3>
        <strong>{title}</strong> · {method} <Outcome status={detail.status || detail.result} />
        <DevTimestamp value={detail.at || attempt.at} />
      </h3>
      <AttemptContents attempt={attempt} detail={detail} />
    </section>
  )
}

function ArchiveRecord({ round, receipts, evidenceUnavailable, selectedAttempt, selectedCandidate, onRead }) {
  const titleFor = (caseId) => round.definitions?.[caseId]?.title || caseId
  const candidate = round.versions.find(({ number }) => String(number) === selectedCandidate)
    || round.versions.find(({ number }) => round.attempts.some(({ id, version }) => id === selectedAttempt && version === number))
    || round.versions.at(-1)
  const attempts = round.attempts.filter(({ version }) => version === candidate?.number).toReversed()
  const selected = selectedAttempt ? attempts.find(({ id }) => id === selectedAttempt) : attempts[0]
  const conclusions = (round.conclusions || []).filter(({ version }) => version === candidate?.number)
  return (
    <>
      <h2>{round.title}</h2>
      {round.goal ? <p>{round.goal}</p> : null}
      <WorkbenchToolbar>
        <Tag>旧版只读</Tag>
        <DevTimestamp value={round.createdAt} />
        <span>{round.versions.length} 个候选版本 · {round.attempts.length} 次检查 · {round.conclusions?.length || 0} 份结论</span>
      </WorkbenchToolbar>
      {candidate ? (
        <WorkbenchToolbar>
          <Segmented aria-label="候选版本" options={round.versions.map(({ number }) => ({ value: number, label: `候选 ${number}` }))} value={candidate.number} onChange={(number) => onRead(number, null)} />
          <DevTimestamp value={candidate.createdAt} />
          <code>{candidate.repository?.commit?.slice(0, 12) || '候选版本未记录'}</code>
        </WorkbenchToolbar>
      ) : null}
      {evidenceUnavailable ? <p role="status">扩展回执读取失败，以下是保存记录。</p> : null}
      <div className="erp-dev-archive-compare">
        <div>
          {conclusions.length ? (
            <section>
              <h3>验证结论</h3>
              <List
                dataSource={conclusions.toReversed()}
                pagination={EMBEDDED_REPORTS}
                renderItem={({ at, version, note, batch, checks }) => (
                  <List.Item key={at}>
                    <section className="erp-dev-reading-section">
                      <h4>候选 {version} · <DevTimestamp value={at} /></h4>
                      {note ? <p>{note}</p> : null}
                      {batch ? <p>数据批次 <code>{batch}</code></p> : null}
                      <ul>
                        {checks.map(({ attemptId, caseId, status }) => (
                          <li key={caseId}>
                            {attemptId ? <ToolbarButton size="small" onClick={() => onRead(version, attemptId)}>{titleFor(caseId)}</ToolbarButton> : titleFor(caseId)} <Outcome status={status} />
                          </li>
                        ))}
                      </ul>
                    </section>
                  </List.Item>
                )}
              />
            </section>
          ) : null}
          {!conclusions.length ? <p>这个候选版本尚无验证结论。</p> : null}
        </div>
        <section className="erp-dev-reading-section" aria-label="执行回执">
          <h3>执行回执 · {attempts.length} 次</h3>
          {candidate ? (
            <>
              {candidate.repository?.fingerprint ? <p>受测指纹 <code>{candidate.repository.fingerprint}</code></p> : null}
              {candidate.data?.batch ? <p>数据批次 <code>{candidate.data.batch}</code></p> : null}
              {attempts.length ? (
                <Select aria-label="选择执行回执" placeholder="请选择执行回执" value={selected?.id} options={attempts.map((attempt) => ({ value: attempt.id, label: `${attempt.definition?.title || titleFor(attempt.caseId)} · ${formatDevTimestamp(attempt.at)} · ${attempt.id}` }))} onChange={(attemptId) => onRead(candidate.number, attemptId)} />
              ) : <p>这个候选版本没有可用的执行回执。</p>}
              {selected ? <Attempt attempt={selected} receipt={receipts?.[selected.id]} title={selected.definition?.title || titleFor(selected.caseId)} /> : null}
              {selectedAttempt && !selected ? <p role="status">没有找到所选执行回执。</p> : null}
            </>
          ) : <p>这条历史记录尚未留存执行回执。</p>}
        </section>
      </div>
    </>
  )
}

function ArchiveDirectory({ navigation, matching, pagination, hasRecords, query, onSearch, onSelect }) {
  const { current, pageSize } = pagination
  return (
    <WorkbenchSection
      aria-label="历史目录"
      controls={(
        <WorkbenchToolbar tools={<SearchInput allowClear maxLength={120} aria-label="搜索历史记录" placeholder="名称、客户或编号" value={query} onSearch={onSearch} />}>
          {navigation}
        </WorkbenchToolbar>
      )}
    >
      {matching.length ? (
        <>
          <Timeline items={matching.slice((current - 1) * pageSize, current * pageSize).map((row) => ({
            key: row.id,
            children: (
              <>
                <DevTimestamp value={row.createdAt} />
                <ToolbarButton size="small" aria-haspopup="dialog" onClick={(event) => onSelect(row.id, event.currentTarget)}>{row.title}</ToolbarButton>
                <Tag>{row.customer || '客户未记录'}</Tag>
              </>
            ),
          }))}
          />
          <Pagination {...pagination} />
        </>
      ) : <p>{hasRecords ? '没有匹配的历史验证记录' : '暂无历史验证记录'}</p>}
    </WorkbenchSection>
  )
}

export default function DevVerificationArchive({ section, navigation }) {
  const [search, setSearch] = useDevTestingReportSearch()
  const requestedRound = search.get('round') || ''
  const panelFocus = useReportPanelFocus(Boolean(requestedRound))
  const select = (round, trigger) => {
    if (trigger) panelFocus.remember(trigger)
    else panelFocus.close()
    const next = new URLSearchParams(search)
    next.set('view', 'archive')
    next.delete('round')
    next.delete('roundAttempt')
    next.delete('candidate')
    if (round) next.set('round', round)
    next.set('section', 'directory')
    setSearch(next, { preventScrollReset: true, replace: !round || Boolean(requestedRound) })
  }
  const readAttempt = (candidate, attempt) => {
    const next = new URLSearchParams(search)
    next.set('candidate', String(candidate))
    if (attempt) next.set('roundAttempt', attempt)
    else next.delete('roundAttempt')
    setSearch(next, { preventScrollReset: true, replace: true })
  }
  const [directory, setDirectory] = useState(null)
  const [state, setState] = useState(null)
  const current = state?.id === requestedRound ? state : null
  const selectedAttempt = search.get('roundAttempt')
  const query = search.get('archiveQuery') || ''
  const keyword = query.trim().toLocaleLowerCase()
  const matching = (directory?.rounds || []).filter(({ title, customer, id }) =>
    [title, customer, id].some((value) => value?.toLocaleLowerCase().includes(keyword))
  )
  const pageSize = normalizeBusinessPageSize(search.get('archiveSize'))
  const requestedPage = search.get('archivePage') || ''
  const page = /^[1-9]\d{0,5}$/u.test(requestedPage) ? Number(requestedPage) : 1
  const pagination = createBusinessTablePagination({
    pagination: { current: Math.min(page, Math.max(1, Math.ceil(matching.length / pageSize))), pageSize },
    total: matching.length,
    onChange: (currentPage, size) => {
      const next = new URLSearchParams(search)
      if (currentPage > 1) next.set('archivePage', String(currentPage))
      else next.delete('archivePage')
      if (size !== DEFAULT_BUSINESS_PAGE_SIZE) next.set('archiveSize', String(size))
      else next.delete('archiveSize')
      setSearch(next, { preventScrollReset: true })
    },
  })
  const searchDirectory = (value) => {
    const next = new URLSearchParams(search)
    next.delete('archivePage')
    if (value) next.set('archiveQuery', value)
    else next.delete('archiveQuery')
    setSearch(next, { preventScrollReset: true })
  }
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    read(DEV_QA_TESTING_ROUNDS, signal).then(
      ({ rounds }) => { if (!signal.aborted) setDirectory({ rounds }) },
      () => { if (!signal.aborted) setDirectory({ error: '历史记录目录读取失败。' }) }
    )
    return () => controller.abort()
  }, [])
  useEffect(() => {
    setState(null)
    if (!requestedRound) return undefined
    const controller = new AbortController()
    const { signal } = controller
    const path = `${DEV_QA_TESTING_ROUNDS}/${encodeURIComponent(requestedRound)}`
    const update = (changes) => {
      if (!signal.aborted) setState((value) => ({ ...value, id: requestedRound, ...changes }))
    }
    read(path, signal).then(
      ({ round }) => update({ round }),
      (error) => update({ error: error.status === 404 ? '未找到这条历史记录。' : '历史记录读取失败。' })
    )
    read(`${path}/evidence`, signal).then(
      ({ receipts }) => update({ receipts }),
      () => update({ evidenceUnavailable: true })
    )
    return () => controller.abort()
  }, [requestedRound])

  return (
    <section className={section ? 'erp-dev-testing-archive' : 'erp-dev-testing-archive erp-dev-testing-archive--reading'} aria-label="历史验证记录" aria-busy={!directory}>
      {!directory?.rounds && navigation}
      {!directory ? <p role="status">正在读取历史记录…</p> : null}
      {directory?.error ? <p role="alert">{directory.error}</p> : null}
      {directory?.rounds ? <ArchiveDirectory navigation={navigation} matching={matching} pagination={pagination} hasRecords={directory.rounds.length > 0} query={query} onSearch={searchDirectory} onSelect={select} /> : null}
      <AppPanel title="历史验证详情" width={920} open={Boolean(requestedRound)} onClose={() => select()} afterOpenChange={panelFocus.afterOpenChange} destroyOnHidden>
        <div className="erp-dev-testing-archive erp-dev-testing-archive--reading">
          {current?.round ? (
            <ArchiveRecord {...current} selectedAttempt={selectedAttempt} selectedCandidate={search.get('candidate')} onRead={readAttempt} />
          ) : <p role="status">{current?.error || '正在读取历史记录…'}</p>}
        </div>
      </AppPanel>
    </section>
  )
}
