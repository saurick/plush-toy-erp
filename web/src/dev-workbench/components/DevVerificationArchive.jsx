import React, { useEffect, useState } from 'react'
import { Button, List, Tag } from 'antd'
import Select from '@/common/components/select/AppSelect.jsx'
import SearchInput from '@/common/components/SearchInput'
import WorkbenchRecordList from './WorkbenchRecordList.jsx'
import DevTimestamp from './DevTimestamp.jsx'
import { WorkbenchSection } from './WorkbenchPattern.jsx'
import { useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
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
  const link = typeof detail.link === 'string' && detail.link.startsWith('/__dev/api/') ? detail.link : null
  return (
    <>
      {detail.note ? <p>{detail.note}</p> : null}
      {attempt.observer ? <p>记录者 {attempt.role} · {attempt.observer}</p> : null}
      {attempt.reference ? <p>验收来源 {attempt.reference}</p> : null}
      {attempt.dataId ? <p>数据回执 <code>{attempt.dataId}</code></p> : null}
      {detail.counts ? <p>已执行 {detail.counts.executed ?? '未记录'} · 通过 {detail.counts.passed ?? '未记录'} · 失败 {detail.counts.failed ?? '未记录'}</p> : null}
      {detail.batch ? <p>报告批次 <code>{detail.batch}</code></p> : null}
      {operationId ? <p>操作回执 <code>{operationId}</code></p> : null}
      {detail.rpcExamples ? (
        <section className="erp-dev-reading-section">
          <h3>接口样例明细</h3>
          {detail.rpcExamples.diagnosis ? <p>{detail.rpcExamples.diagnosis}</p> : null}
          <pre>{JSON.stringify(detail.rpcExamples, null, 2)}</pre>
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
      {link ? <a href={link} target="_blank" rel="noreferrer">打开原始报告</a> : null}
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

function ArchiveRecord({ round, receipts, evidenceUnavailable, selectedAttempt, selectedCandidate, onSelect, onRead, section }) {
  const titleFor = (caseId) => round.definitions?.[caseId]?.title || caseId
  const candidate = round.versions.find(({ number }) => String(number) === selectedCandidate)
    || round.versions.find(({ number }) => round.attempts.some(({ id, version }) => id === selectedAttempt && version === number))
    || round.versions.at(-1)
  const attempts = round.attempts.filter(({ version }) => version === candidate?.number).toReversed()
  const selected = attempts.find(({ id }) => id === selectedAttempt)
  return (
    <>
      {!section ? <Button type="link" onClick={() => onSelect()}>所有历史记录</Button> : null}
      <h2>{round.title}</h2>
      {round.goal ? <p>{round.goal}</p> : null}
      <p>历史记录 · <DevTimestamp value={round.createdAt} /></p>
      {evidenceUnavailable ? <p role="status">扩展回执读取失败，以下是保存记录。</p> : null}
      {section !== 'receipts' && round.conclusions?.length ? (
        <section>
          <h3>保存的结论</h3>
          <List
            dataSource={round.conclusions.toReversed()}
            pagination={round.conclusions.length > 5 ? { pageSize: 5 } : false}
            renderItem={({ at, version, note, batch, checks }) => (
              <List.Item key={at}>
                <section className="erp-dev-reading-section">
                  <h4>候选 {version} · <DevTimestamp value={at} /></h4>
                  {note ? <p>{note}</p> : null}
                  {batch ? <p>数据批次 <code>{batch}</code></p> : null}
                  <ul>
                    {checks.map(({ attemptId, caseId, status }) => (
                      <li key={caseId}>
                        {attemptId ? <Button type="link" onClick={() => onRead(version, attemptId)}>{titleFor(caseId)}</Button> : titleFor(caseId)} <Outcome status={status} />
                      </li>
                    ))}
                  </ul>
                </section>
              </List.Item>
            )}
          />
        </section>
      ) : null}
      {section === 'conclusions' && !round.conclusions?.length ? <p>这条历史记录尚未保存结论。</p> : null}
      {section !== 'conclusions' ? (
        <section className="erp-dev-reading-section" aria-label="执行回执">
          <h3>执行回执</h3>
          {candidate ? (
            <>
              <Select aria-label="候选版本" value={String(candidate.number)} options={round.versions.toReversed().map(({ number }) => ({ value: String(number), label: `候选 ${number}` }))} onChange={(number) => onRead(number)} />
              <p>候选时间 <DevTimestamp value={candidate.createdAt} /> · <code>{candidate.repository?.commit?.slice(0, 12) || '候选版本未记录'}</code></p>
              {candidate.repository?.fingerprint ? <p>受测指纹 <code>{candidate.repository.fingerprint}</code></p> : null}
              {candidate.data?.batch ? <p>数据批次 <code>{candidate.data.batch}</code></p> : null}
              {attempts.length ? (
                <Select aria-label="选择执行回执" placeholder="请选择执行回执" value={selected?.id} options={attempts.map((attempt) => ({ value: attempt.id, label: `${attempt.definition?.title || titleFor(attempt.caseId)} · ${attempt.id}` }))} onChange={(attemptId) => onRead(candidate.number, attemptId)} />
            ) : <p>这个候选版本没有可用的执行回执。</p>}
              {selected ? <Attempt attempt={selected} receipt={receipts?.[selected.id]} title={selected.definition?.title || titleFor(selected.caseId)} /> : null}
              {selectedAttempt && !selected ? <p role="status">没有找到所选执行回执。</p> : null}
            </>
        ) : <p>这条历史记录尚未留存执行回执。</p>}
        </section>
      ) : null}
    </>
  )
}

function ArchiveDirectory({ navigation, rows, query, onSearch, onSelect }) {
  const keyword = query.trim().toLocaleLowerCase()
  const matching = rows.filter(({ title, customer, id }) => [title, customer, id].some((value) => value?.toLocaleLowerCase().includes(keyword)))
  return (
    <WorkbenchSection flat aria-label="历史目录">
      <WorkbenchRecordList
        scope={keyword}
        key={keyword}
        filters={<>{navigation}<SearchInput allowClear maxLength={120} aria-label="搜索历史记录" placeholder="搜记录名称、客户或编号" value={query} onSearch={onSearch} /></>}
        recordLabel={(row) => row.title}
        actionLabel="查看验证结论"
        onOpen={(row) => onSelect(row.id)}
        rowKey="id"
        dataSource={matching}
        scroll={{ x: '100%' }}
        pagination={{ pageSize: 8, showSizeChanger: false, hideOnSinglePage: true }}
        emptyDescription={rows.length ? '没有匹配的历史验证记录' : '暂无历史验证记录'}
        columns={[
          { title: '创建时间', dataIndex: 'createdAt', render: (value) => <DevTimestamp value={value} /> },
          { title: '验证记录', dataIndex: 'title', render: (title, { id }) => <Button type="link" onClick={() => onSelect(id)}>{title}</Button> },
          { title: '客户', dataIndex: 'customer', render: (value) => value || '未记录' },
        ]}
      />
    </WorkbenchSection>
  )
}

export default function DevVerificationArchive({ section, navigation }) {
  const [search, setSearch] = useDevTestingReportSearch()
  const select = (round) => {
    const next = new URLSearchParams(search)
    next.set('view', 'archive')
    next.delete('round')
    next.delete('roundAttempt')
    next.delete('candidate')
    if (round) {
      next.set('round', round)
      if (section === 'directory') next.set('section', 'conclusions')
    } else {
      next.delete('section')
    }
    setSearch(next, { preventScrollReset: true })
  }
  const readAttempt = (candidate, attempt) => {
    const next = new URLSearchParams(search)
    next.set('candidate', String(candidate))
    if (attempt) next.set('roundAttempt', attempt)
    else next.delete('roundAttempt')
    if (section) next.set('section', 'receipts')
    setSearch(next, { preventScrollReset: true })
  }
  const requestedRound = section === 'directory' ? '' : search.get('round') || ''
  const [state, setState] = useState(null)
  const current = state?.id === requestedRound && (state.round || state.rounds || state.error) ? state : null
  const selectedAttempt = search.get('roundAttempt')
  const searchDirectory = (value) => {
    const next = new URLSearchParams(search)
    if (value) next.set('archiveQuery', value)
    else next.delete('archiveQuery')
    setSearch(next, { preventScrollReset: true })
  }
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const path = requestedRound ? `${DEV_QA_TESTING_ROUNDS}/${encodeURIComponent(requestedRound)}` : DEV_QA_TESTING_ROUNDS
    read(path, signal).then(
      ({ round, rounds }) => { if (!signal.aborted) setState((value) => ({ ...(value?.id === requestedRound ? value : {}), id: requestedRound, round, rounds })) },
      (error) => {
        if (!signal.aborted) setState({ id: requestedRound, error: error.status === 404 ? '未找到这条历史记录。' : '历史记录读取失败。' })
      }
    )
    if (requestedRound) {
      read(`${path}/evidence`, signal).then(
        ({ receipts }) => { if (!signal.aborted) setState((value) => ({ ...(value?.id === requestedRound ? value : {}), id: requestedRound, receipts })) },
        () => { if (!signal.aborted) setState((value) => ({ ...(value?.id === requestedRound ? value : {}), id: requestedRound, evidenceUnavailable: true })) }
      )
    }
    return () => controller.abort()
  }, [requestedRound])

  return (
    <section className={section ? 'erp-dev-testing-archive' : 'erp-dev-testing-archive erp-dev-testing-archive--reading'} aria-label="历史验证记录" aria-busy={!current}>
      {!current?.rounds && navigation}
      {!current ? <p role="status">正在读取历史记录…</p> : null}
      {current?.error ? <p role="status">{current.error} <Button type="link" onClick={() => select()}>历史记录目录</Button></p> : null}
      {current?.round ? <ArchiveRecord {...current} section={section} selectedAttempt={selectedAttempt} selectedCandidate={search.get('candidate')} onSelect={select} onRead={readAttempt} /> : null}
      {current?.rounds?.length && section === 'conclusions' ? <p>选择历史记录以查看保存结论。</p> : null}
      {current?.rounds?.length && section === 'receipts' ? <p>选择历史记录以查看执行回执。</p> : null}
      {current?.rounds ? <ArchiveDirectory navigation={navigation} rows={current.rounds} query={search.get('archiveQuery') || ''} onSearch={searchDirectory} onSelect={select} /> : null}
    </section>
  )
}
