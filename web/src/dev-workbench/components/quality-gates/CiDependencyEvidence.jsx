import { useMemo, useState } from 'react'
import { Button } from 'antd'
import { buildBusinessFlowMermaid } from '@/common/components/diagram/mermaidGraph.mjs'
import { ciCriticalPath } from '../../config/devCiCriticalPath.mjs'
import { formatQualityGateDuration as duration } from '../../config/devQualityGates.mjs'
import { serverHistoryJobStatusLabel, serverJobFlowGroup, SERVER_JOB_GROUP } from '../../config/qualityGatePresentation.mjs'
import DevVisualizationMermaid from '../DevVisualizationMermaid.jsx'
import DevTimestamp from '../DevTimestamp.jsx'
import DevTaskNav from '../DevTaskNav.jsx'
import { WorkbenchEvidenceMeter, WorkbenchFacts, WorkbenchSection } from '../WorkbenchPattern.jsx'

const VIEWS = [
  { value: 'critical', label: '关键路径' },
  { value: 'topology', label: '作业依赖图' },
  { value: 'timing', label: '等待与执行耗时' },
]

export default function CiDependencyEvidence({ evidence, commit, stale, onJob }) {
  const { topology, jobs, jobGuides, pipeline } = evidence
  const [view, setView] = useState('critical')
  const [selected, setSelected] = useState('CI Gate')
  const critical = useMemo(() => stale ? null : ciCriticalPath(topology, jobs), [stale, topology, jobs])
  const labels = useMemo(() => new Map(jobGuides.map(({ name, label }) => [name, label])), [jobGuides])
  const graph = useMemo(() => {
    if (view !== 'topology' || !topology?.jobs.length) return null
    const criticalJobs = new Set(critical?.chain)
    return buildBusinessFlowMermaid({
      direction: 'LR',
      nodes: topology.jobs.map(({ name, known }) => ({
        key: name,
        label: `${labels.get(name) || name}${known ? '' : ' · 依赖待核对'}`,
        accessibleLabel: name,
        summary: known ? '来源为所选提交的 GitLab needs' : '当前流水线未能确认全部依赖',
        diagramEmphasis: !known ? 'muted' : criticalJobs.has(name) ? 'focus' : undefined,
      })),
      edges: topology.jobs.flatMap(({ name, needs }) => needs.map((from) => ({ from, to: name }))),
    })
  }, [critical, labels, topology, view])
  const entry = topology?.jobs.find(({ name }) => name === selected && graph?.ids.has(name)) ||
    topology?.jobs.find(({ name }) => graph?.ids.has(name))
  const active = jobs.find(({ name }) => name === entry?.name)
  const configured = topology?.scope === 'configuration'
  const timings = jobs.filter(({ queueMs, durationMs }) => Number.isFinite(queueMs) || Number.isFinite(durationMs))
  const maximum = Math.max(1, ...timings.map(({ durationMs }) => durationMs || 0))
  const jobsByName = new Map(jobs.map((job) => [job.name, job]))
  const groups = jobs.reduce((counts, job) => {
    const group = serverJobFlowGroup(job)
    counts[group] = (counts[group] || 0) + 1
    return counts
  }, {})
  const proofMissing = '关键路径未证明，需要同一流水线完整的依赖和作业持续时间。'
  return (
    <WorkbenchSection
      flat
      title="流水线依赖与耗时"
      actions={<DevTaskNav compact idPrefix="ci-dependency" ariaLabel="流水线图表" items={VIEWS} value={view} onChange={setView} />}
    >
      <section role="tabpanel" id={`ci-dependency-panel-${view}`} aria-labelledby={`ci-dependency-tab-${view}`}>
        <p>
          {configured ? '完整 CI 编排的源码定义' : '所选流水线与同提交的编排定义'} · <code>{(evidence.gitSha || commit).slice(0, 12)}</code>
          {stale ? ' · 上次读取' : null}
        </p>
        {view === 'critical' ? (
          <div className="erp-dev-ci-critical">
            {critical ? (
              <>
                <p><strong>关键路径执行 {duration(critical.durationMs)}</strong> · {critical.chain.length} 个依赖作业，按执行依赖排列</p>
                <ol className="erp-dev-ci-critical__path" aria-label="GitLab CI 关键路径作业">
                  {critical.chain.map((name) => {
                    const job = jobsByName.get(name)
                    return (
                      <li key={name}>
                        <Button type="text" title={name} onClick={(event) => onJob(name, event.currentTarget)}>
                          <strong>{labels.get(name) || name}</strong>
                          <span>{duration(job.durationMs)} · {serverHistoryJobStatusLabel(job)}</span>
                        </Button>
                      </li>
                    )
                  })}
                </ol>
              </>
            ) : <p role="status">{proofMissing}</p>}
            {jobs.length ? (
              <WorkbenchFacts
                items={Object.entries(groups).map(([group, count]) => ({ label: SERVER_JOB_GROUP[group], value: `${count} 项` }))}
                aria-label="流水线作业分组"
              />
            ) : null}
          </div>
        ) : view === 'topology' ? (
          <>
            {graph ? (
              <>
                {critical ? <p>蓝色边框标出已核对的关键路径作业。</p> : null}
                <DevVisualizationMermaid
                  chart={graph.chart}
                  label="GitLab CI 作业依赖图"
                  interactiveNodes={graph.nodes}
                  interactiveEdges={graph.edges}
                  selectedNodeId={graph.ids.get(entry.name)}
                  onNodeSelect={(id) => setSelected(graph.nodes.find((node) => node.id === id)?.key)}
                />
              </>
            ) : <p>当前没有读到可核对的 GitLab 作业依赖。</p>}
            {entry ? (
              <WorkbenchFacts items={[
                { label: '作业', value: entry.name },
                { label: '依赖', value: entry.known ? entry.needs.join('、') || '无直接依赖' : '待证明' },
                { label: '执行耗时', value: duration(active?.durationMs) },
                ...(active ? [{ label: '执行证据', value: <Button size="small" onClick={(event) => onJob(entry.name, event.currentTarget)}>查看作业依据</Button> }] : []),
              ]}
              />
            ) : null}
          </>
        ) : (
          <>
            <p>流水线墙钟耗时 {duration(pipeline?.durationMs)}。并行作业分别记录等待、开始、结束和执行耗时。</p>
            {timings.length ? (
              <div className="erp-dev-tool-table-wrap">
                <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="CI 作业等待与耗时">
                  <thead><tr><th scope="col">作业</th><th scope="col">等待</th><th scope="col">执行</th><th scope="col">开始</th><th scope="col">结束</th></tr></thead>
                  <tbody>{timings.map((job) => (
                    <tr key={job.name}>
                      <th scope="row"><Button type="link" size="small" onClick={(event) => onJob(job.name, event.currentTarget)}>{job.name}</Button></th>
                      <td>{duration(job.queueMs)}</td>
                      <td><WorkbenchEvidenceMeter percent={Number.isFinite(job.durationMs) ? job.durationMs / maximum * 100 : null}>{duration(job.durationMs)}</WorkbenchEvidenceMeter></td>
                      <td><DevTimestamp value={job.startedAt} /></td>
                      <td><DevTimestamp value={job.finishedAt} /></td>
                    </tr>
                  ))}
                  </tbody>
                </table>
              </div>
            ) : <p>当前尚无作业耗时与等待回执。</p>}
          </>
        )}
      </section>
    </WorkbenchSection>
  )
}
