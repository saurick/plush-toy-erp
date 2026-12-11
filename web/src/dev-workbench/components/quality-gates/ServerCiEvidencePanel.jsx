import { useState } from 'react'
import { Button, Space, Tag, Typography } from 'antd'
import SearchInput from '@/common/components/SearchInput'
import Table from '@/common/components/table/AppTable'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import DevTimestamp from '../DevTimestamp.jsx'
import { WorkbenchEvidenceMeter, WorkbenchFacts, WorkbenchNotice, WorkbenchSection, WorkbenchToolbar, useWorkbenchDrawerFocus } from '../WorkbenchPattern.jsx'
import { serverHistoryJobStatusLabel, serverJobFlowGroup, SERVER_JOB_GROUP, SERVER_JOB_ROLE, shortCommit } from '../../config/qualityGatePresentation.mjs'
import { formatQualityGateDuration } from '../../config/devQualityGates.mjs'
import { ServerJobGuideDrawer } from './ServerCiJobGuideDrawer.jsx'
import CiDependencyEvidence from './CiDependencyEvidence.jsx'

const { Link, Text } = Typography
export const SERVER_CI_STATUS = { passed: '完整 CI 通过', docs_passed: '文档检查通过', running: 'CI 运行中', failed: 'CI 未通过', missing: '当前提交尚无 CI', unavailable: 'CI 读取失败' }
const SERVER_CI_STATUS_COLORS = { passed: 'success', failed: 'error' }
const JOB_CONCLUSION_COLORS = { success: 'success', failure: 'error' }

const HISTORY_TITLE = '历史流水线记录（GitLab）'
const HISTORY_BOUNDARY = '历史状态来自 GitLab。打开对应流水线查看其作业、时间和耗时。'
const PIPELINE_RESULTS = {
  success: { label: '成功', color: 'success' },
  failed: { label: '失败', color: 'error' },
  running: { label: '运行中', color: 'processing' },
  queued: { label: '等待运行', color: 'default' },
  cancelled: { label: '已取消', color: 'default' },
  skipped: { label: '已跳过', color: 'default' },
}
const HISTORY_COLUMNS = [
  {
    title: '流水线',
    dataIndex: 'id',
    width: 132,
    align: 'left',
    render: (id, run) => <Link href={run.url} target="_blank" rel="noopener noreferrer">#{id}</Link>,
  },
  { title: '提交版本', dataIndex: 'gitSha', width: 180, render: (sha) => <code>{shortCommit(sha)}</code> },
  {
    title: 'GitLab 状态',
    dataIndex: 'result',
    render: (result) => <Tag color={PIPELINE_RESULTS[result].color}>{PIPELINE_RESULTS[result].label}</Tag>,
  },
]

function ciJobStatusLabel(job, stale) {
  const label = serverHistoryJobStatusLabel(job)
  return stale ? `上次：${label}` : label
}

function CiJobStatus({ job, stale }) {
  const color = JOB_CONCLUSION_COLORS[job.conclusion] ?? (job.status === 'in_progress' ? 'processing' : undefined)
  return <Tag color={stale ? undefined : color}>{ciJobStatusLabel(job, stale)}</Tag>
}

function CiJobsTable({ jobs, title, description, onJob, tools, groupFilter, onGroupFilter, stale, search }) {
  const [localFilter, setLocalFilter] = useState('all')
  const groups = [...new Set(jobs.map(serverJobFlowGroup))]
  const requested = groupFilter || localFilter
  const filter = groups.includes(requested) ? requested : 'all'
  const groupJobs = jobs.filter((job) => filter === 'all' || serverJobFlowGroup(job) === filter)
  const query = search?.value.trim().toLocaleLowerCase()
  const filtered = query ? groupJobs.filter((job) => (
    job.name.toLocaleLowerCase().includes(query) || ciJobStatusLabel(job, stale).toLocaleLowerCase().includes(query)
  )) : groupJobs
  if (!jobs.length && !description) return null
  const groupControl = !onGroupFilter && groups.length > 1 ? (
    <FilterChipGroup
      aria-label="筛选作业分组"
      label="作业分组"
      value={filter}
      onChange={setLocalFilter}
      options={[{ value: 'all', label: '全部作业' }, ...groups.map((group) => ({ value: group, label: SERVER_JOB_GROUP[group] }))]}
    />
  ) : null
  const searchActions = search && jobs.length ? (
    <>
      <SearchInput
        className="erp-dev-testing-ci-job-search"
        allowClear
        maxLength={160}
        aria-label="搜索浏览器作业名或状态"
        placeholder="搜作业名或状态"
        value={search.value}
        onFilter={search.onChange}
      />
      <Text type="secondary" role="status">{filtered.length} / {groupJobs.length} 项</Text>
    </>
  ) : null
  return (
    <WorkbenchSection flat title={title} headingLevel={3} actions={searchActions} tools={tools}>
      {groupControl}
      {jobs.length ? (
        <Table
          key={search ? JSON.stringify([filter, query]) : undefined}
          size="small"
          rowKey="id"
          dataSource={filtered}
          locale={query ? { emptyText: '没有匹配的浏览器作业' } : undefined}
          pagination={{ pageSize: 8, showSizeChanger: false, hideOnSinglePage: true }}
          columns={[
            { title: '作业', key: 'job', render: (_, job) => <Link href={job.url} target="_blank" rel="noopener noreferrer">{job.name}</Link> },
            { title: '分组与职责', key: 'group', render: (_, job) => `${SERVER_JOB_GROUP[serverJobFlowGroup(job)]} · ${SERVER_JOB_ROLE[job.role].label}` },
            {
              title: '状态',
              key: 'status',
              render: (_, job) => <CiJobStatus job={job} stale={stale} />,
            },
            { title: '耗时', key: 'duration', render: (_, job) => formatQualityGateDuration(job.durationMs) },
            {
              title: '依据',
              key: 'guide',
              render: (_, job) => (
                <Button size="small" type="link" aria-label={`查看 ${job.name} 作业说明`} onClick={(event) => onJob(job.name, event.currentTarget)}>作业说明</Button>
              ),
            },
          ]}
        />
      ) : <Text type="secondary">{description}</Text>}
    </WorkbenchSection>
  )
}

function CiCoverageTable({ reports }) {
  if (!reports?.coverage?.length) {
    return <Text type="secondary">{reports?.status === 'unavailable' ? '覆盖率读取失败，暂不能判断是否有报告' : '本次流水线尚无覆盖率报告'}</Text>
  }
  return (
    <div className="erp-dev-tool-table-wrap">
      <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="GitLab 覆盖率摘要">
        <thead><tr><th scope="col">覆盖范围</th><th scope="col">覆盖读数</th><th scope="col">来源</th></tr></thead>
        <tbody>
          {reports.coverage.map((item) => {
            const label = item.job === 'quality_web_checks' ? 'Web 行覆盖' : item.job === 'quality_server_test_build' ? 'Go 语句覆盖' : item.job
            return (
              <tr key={item.job}>
                <th scope="row">{label}</th>
                <td><WorkbenchEvidenceMeter percent={item.percent}>{label} {item.percent}%</WorkbenchEvidenceMeter></td>
                <td>
                  <Space wrap size={[8, 4]}>
                    <Link href={item.url} target="_blank" rel="noopener noreferrer">查看覆盖率 Job</Link>
                    {item.artifactUrl ? <Link href={item.artifactUrl} target="_blank" rel="noopener noreferrer">查看覆盖率制品</Link> : <Text type="secondary">覆盖率制品已过期或尚未上传</Text>}
                  </Space>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function ServerCiEvidencePanel({ summary, showEmptyState = true, inlineHistory = false, stale = false, focusJob, section, jobGroup, onJobGroup, browserSearch, renderReport = (content) => content }) {
  const evidence = summary?.serverEvidence
  const [jobGuideOpen, setJobGuideOpen] = useState(false)
  const [selectedJobName, setSelectedJobName] = useState('')
  const drawerFocus = useWorkbenchDrawerFocus()
  if (!evidence) return null
  const { reports } = evidence
  const browserOnly = section === 'browser' || jobGroup === 'browser'
  const testingReport = section === 'browser' || section === 'reports'
  const docsOnly = testingReport && evidence.status === 'docs_passed' && (!reports || (reports.status === 'missing' && !reports.coverage.length))
  const statusLabel = SERVER_CI_STATUS[evidence.status] || 'CI 尚未证明'
  const statusColor = stale ? 'default' : SERVER_CI_STATUS_COLORS[evidence.status] || 'default'
  const resultTitle = stale ? '上次读取的 CI 结果' : '当前提交的 CI 结果'
  const historyBoundary = stale ? '历史状态为上次读取的 GitLab 记录；历史成功不能证明当前提交通过。' : HISTORY_BOUNDARY
  const firstFailure = evidence.jobs?.find((job) => job.conclusion === 'failure')
  const matchingJobs = focusJob ? (evidence.jobs || []).filter(({ name }) => name === focusJob) : []
  const openGuide = (jobName, element) => {
    drawerFocus.remember(element)
    setSelectedJobName(jobName)
    setJobGuideOpen(true)
  }
  const guideButton = (
    <Button size="small" aria-label="流程与原理" onClick={(event) => openGuide('', event.currentTarget)}>流程与原理</Button>
  )
  const jobScopes = [...new Set(evidence.jobs.map(serverJobFlowGroup))].filter((group) => group !== 'browser')
  const jobScope = onJobGroup ? (
    <FilterChipGroup
      aria-label="筛选作业分组"
      label="作业分组"
      value={browserOnly ? 'browser' : jobScopes.includes(jobGroup) ? jobGroup : 'all'}
      onChange={onJobGroup}
      options={[
        { value: 'all', label: '全部作业' },
        ...jobScopes.map((group) => ({ value: group, label: SERVER_JOB_GROUP[group] })),
        { value: 'browser', label: '浏览器作业' },
      ]}
    />
  ) : null
  const browserResults = browserOnly ? (
    <CiJobsTable
      key={`browser-${evidence.pipeline?.id || 'empty'}`}
      jobs={evidence.jobs.filter(({ group }) => group === 'browser')}
      title="浏览器回归作业"
      description={evidence.pipeline ?
        ({ docs_passed: '本次仅运行文档检查。', running: '流水线进行中，浏览器回归作业尚未出现。' }[evidence.status] || '本次流水线没有浏览器回归作业。')
        : evidence.status === 'missing' ? '当前提交尚无流水线，暂无作业可核对。' : '尚未取得流水线，作业证据待核对。'}
      onJob={openGuide}
      stale={stale}
      tools={guideButton}
      search={browserSearch}
    />
  ) : null
  const allHistoryLink = <Link href="https://gitlab.saurick.me/saurick/plush-toy-erp/-/pipelines?ref=main" target="_blank" rel="noopener noreferrer">查看全部历史流水线</Link>
  const historyUnavailable = evidence.historyStatus === 'unavailable'
  const workspaceNote = testingReport && summary.repository.dirty
    ? <Text type="secondary">{browserOnly ? '工作区有改动，CI 仅核对提交。' : '工作区有未提交改动。CI 仅核对已提交的版本。'}</Text>
    : null
  const pipelineFacts = evidence.pipeline ? (
    <WorkbenchFacts items={[
      { label: 'CI 对应版本', value: <Text code title={evidence.gitSha}>{shortCommit(evidence.gitSha)}</Text> },
      { label: '结果', value: <Tag color={statusColor}>{stale ? `上次结果：${statusLabel}` : statusLabel}</Tag> },
      { label: '耗时', value: formatQualityGateDuration(evidence.pipeline.durationMs) },
      ...(evidence.pipeline.finishedAt || evidence.pipeline.status === 'completed'
        ? [{ label: '完成时间', value: <DevTimestamp value={evidence.pipeline.finishedAt} missing="结束时间未记录" /> }]
        : []),
    ]}
    />
  ) : null
  const pipelineLinks = evidence.pipeline ? (
    <Space wrap>
      {evidence.pipeline.url ? <Link href={evidence.pipeline.url} target="_blank" rel="noopener noreferrer">查看 GitLab 流水线 #{evidence.pipeline.id}</Link> : null}
      {firstFailure ? <Link href={firstFailure.url} target="_blank" rel="noopener noreferrer">查看失败 Job：{firstFailure.name}</Link> : null}
    </Space>
  ) : null
  return (
    <section className={testingReport ? 'erp-dev-testing-ci-evidence' : 'erp-dev-quality-server-evidence'} aria-label="GitLab CI 质量证据">
      {focusJob ? (
        <WorkbenchSection flat title={`CI 作业 · ${focusJob}`} headingLevel={3}>
          {matchingJobs.length ? matchingJobs.map((job) => (
            <Space wrap key={job.id}>
              <Link href={job.url} target="_blank" rel="noopener noreferrer">查看 GitLab Job #{job.id}</Link>
              <CiJobStatus job={job} stale={stale} />
            </Space>
          )) : <Text type="secondary">{evidence.status === 'unavailable' ? '读取失败，当前无法核对该作业。' : '当前提交的流水线尚无该作业回执。'}</Text>}
        </WorkbenchSection>
      ) : null}
      {evidence.pipeline ? (
        <WorkbenchSection flat={!inlineHistory || testingReport} title={inlineHistory && !testingReport ? resultTitle : undefined} aria-label={testingReport ? resultTitle : undefined}>
          {testingReport ? (
            <WorkbenchToolbar tools={pipelineLinks}>{pipelineFacts}{workspaceNote}</WorkbenchToolbar>
          ) : <>{pipelineFacts}{pipelineLinks}</>}
          {renderReport(
            <>
              {inlineHistory ? <CiDependencyEvidence evidence={evidence} commit={summary.repository.commit} stale={stale} onJob={openGuide} /> : null}
              {jobScope}
              {inlineHistory && !browserOnly ? <CiJobsTable key={evidence.pipeline.id} jobs={evidence.jobs} title={stale ? '上次流水线作业' : '当前流水线作业'} onJob={openGuide} groupFilter={jobGroup} onGroupFilter={onJobGroup} stale={stale} /> : null}
              {browserResults}
              {!docsOnly && !browserOnly ? (
                <>
                  <Space wrap aria-label="GitLab 测试报告摘要">
                    {reports?.status === 'available' ? (
                      <>
                        <Text>测试 {reports.tests.count} 项 · 成功 {reports.tests.success} · 失败 {reports.tests.failed + reports.tests.error} · 跳过 {reports.tests.skipped}</Text>
                        <Link href={reports.testsUrl} target="_blank" rel="noopener noreferrer">查看 GitLab 测试报告</Link>
                      </>
                    ) : <Text type="secondary">{reports?.status === 'unavailable' ? '测试报告暂时读取失败，请重新核对' : reports?.status === 'invalid' ? 'GitLab 测试报告解析异常，请查看流水线' : '本次流水线尚无原生测试报告；历史回执仍可查看'}</Text>}
                  </Space>
                  <CiCoverageTable reports={reports} />
                  <Text type="secondary">{inlineHistory || testingReport ? '' : 'CI 不覆盖未提交改动；'}覆盖率仅代表本次执行范围，部署与客户验收分别核对。</Text>
                </>
              ) : null}
            </>
          )}
        </WorkbenchSection>
      ) : showEmptyState ? (
        <div role="status">
          {testingReport ? <div><Text>当前提交 <Text code title={summary.repository.commit}>{shortCommit(summary.repository.commit)}</Text></Text></div> : null}
          <Text strong>{stale ? '上次读取未取得流水线' : statusLabel}</Text>
          <div><Text type="secondary">{stale ? '本次状态尚未核实，可查看历史流水线。' : evidence.status === 'missing' ? '当前提交尚未产生执行结果，可查看历史流水线。' : '请刷新后重新核对；读取失败不代表没有流水线。'}</Text></div>
          {workspaceNote}
          {jobScope}
          {renderReport(browserResults)}
          {inlineHistory && evidence.topology ? <CiDependencyEvidence evidence={evidence} commit={summary.repository.commit} stale={stale} onJob={openGuide} /> : null}
        </div>
      ) : null}
      {inlineHistory ? (
        <WorkbenchSection flat title={HISTORY_TITLE} description={historyBoundary} tools={<>{allHistoryLink}{guideButton}</>}>
          {historyUnavailable ? (
            <WorkbenchNotice tone="warning" title="历史列表暂时读取失败" description="可在 GitLab 查看全部流水线。" />
          ) : evidence.history.length ? (
            <Table
              size="small"
              rowKey="id"
              columns={HISTORY_COLUMNS}
              dataSource={evidence.history}
              pagination={{ pageSize: 5, showSizeChanger: false, hideOnSinglePage: true }}
            />
          ) : <Text type="secondary">暂无历史流水线</Text>}
        </WorkbenchSection>
      ) : (
        <>
          {guideButton}
          <section className="erp-dev-reading-section">
            <h3>{HISTORY_TITLE}</h3>
            <Space direction="vertical">
              <Text type="secondary">{historyBoundary}</Text>
              {historyUnavailable ? <Text type="warning">历史列表暂时读取失败，仍可进入 GitLab 查看。</Text> : null}
              {evidence.history.map((run) => <Link key={run.id} href={run.url} target="_blank" rel="noopener noreferrer">#{run.id} · {shortCommit(run.gitSha)} · {PIPELINE_RESULTS[run.result].label}</Link>)}
              {allHistoryLink}
            </Space>
          </section>
        </>
      )}
      <ServerJobGuideDrawer repository={summary.repository} evidence={evidence} stale={stale} open={jobGuideOpen} selectedJobName={selectedJobName} onSelect={setSelectedJobName} onShowAll={() => setSelectedJobName('')} onClose={() => { drawerFocus.close(); setJobGuideOpen(false) }} onAfterOpenChange={drawerFocus.afterOpenChange} />
    </section>
  )
}
