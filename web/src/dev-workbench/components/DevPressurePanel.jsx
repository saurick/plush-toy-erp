import React, { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  Alert,
  Skeleton,
  Tag,
  Typography,
} from 'antd'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import SectionJump from '@/common/components/navigation/SectionJump.jsx'
import { DiagramHeading } from '@/common/components/diagram/DiagramNotationHelp.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { DevPageRefresh } from './DevPageHeader.jsx'
import { useDevTestingReading, useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Select from '@/common/components/select/AppSelect'
import DevTestingDetails from './DevTestingDetails.jsx'
import DevTestingEnvironment from './DevTestingEnvironment.jsx'
import { WorkbenchExecutionTrack, WorkbenchFacts, WorkbenchSection, WorkbenchSurface, WorkbenchToolbar } from './WorkbenchPattern.jsx'
import DevTimestamp from './DevTimestamp.jsx'
import DevLineEntryPressure from './DevLineEntryPressure.jsx'
import DevPressureDataset from './DevPressureDataset.jsx'
import {
  DEV_PRESSURE_CHECKS,
  DEV_PRESSURE_FINGERPRINTS,
  DEV_PRESSURE_FRESHNESS,
  DEV_PRESSURE_LEDGER,
  DEV_PRESSURE_LEVELS,
  DEV_PRESSURE_PHASES,
  DEV_PRESSURE_STATUS,
  formatPressureNumber as format,
  pressureMainLevel,
  pressureScaleLabel,
  isDevPressureReportID,
  readDevPressureReports,
} from '../config/devPressure.mjs'
import { formatDevTimestamp } from '../config/devTimestamp.mjs'

const { Paragraph, Title } = Typography

function durationLabel(durationMs) {
  if (!Number.isFinite(durationMs)) return '耗时未记录'
  if (durationMs > 0 && durationMs < 1) return '不足 1 毫秒'
  return durationMs < 1000 ? `${format(durationMs, 1)} 毫秒` : `${format(durationMs / 1000, 1)} 秒`
}
function Metric({ label, value, unit, note }) {
  return (
    <article className="erp-dev-pressure-metric">
      <span>{label}</span>
      <strong>
        {value} <small>{unit}</small>
      </strong>
      {note ? <small>{note}</small> : null}
    </article>
  )
}
function Verdict({ value }) {
  return (
    <Tag color={value === true ? 'green' : value === false ? 'red' : 'default'}>
      {value === true ? '通过' : value === false ? '未通过' : '未采集'}
    </Tag>
  )
}
function StageChart({ levels }) {
  const [reading, setReading] = useState(null)
  const maximum = Math.max(
    1,
    ...levels.flatMap((level) => [
      level.operations.successfulRps || 0,
      level.rpc.successfulRps || 0,
    ])
  )
  return (
    <section className="erp-dev-pressure-section" aria-label="各阶段有效吞吐">
      <DiagramHeading title="各阶段有效吞吐" notation="bars" section />
      <p className="erp-dev-pressure-note">
        蓝色为混合操作，绿色为实际 API；两种计数分别比较，单位为成功次数 / 秒。
      </p>
      <div
        className="erp-dev-pressure-chart"
        role="group"
        aria-label="升压、主段与恢复的混合操作和 API 有效吞吐对比"
      >
        {levels.map((level) => (
          <div key={level.key} className="erp-dev-pressure-chart-row">
            <strong>
              {DEV_PRESSURE_LEVELS[level.key]}
              <small>{level.concurrency} workers</small>
            </strong>
            <div className="erp-dev-pressure-bars">
              {[
                ['混合操作', 'operations'],
                ['实际 API', 'rpc'],
              ].map(([label, key]) => (
                <button
                  key={key}
                  type="button"
                  className="erp-dev-pressure-bar-line"
                  aria-label={`${DEV_PRESSURE_LEVELS[level.key]} ${label} ${format(level[key].successfulRps, 2)} 次每秒`}
                  onMouseEnter={() => setReading({ level, key, label })}
                  onFocus={() => setReading({ level, key, label })}
                  onClick={() => setReading({ level, key, label })}
                  onKeyDown={(event) => {
                    if (reading && event.key === 'Escape') {
                      event.stopPropagation()
                      setReading(null)
                    }
                  }}
                >
                  <span>{label}</span>
                  <div className="erp-dev-pressure-track">
                    <span
                      className={`erp-dev-pressure-bar erp-dev-pressure-bar--${key}`}
                      style={{
                        width: `${((level[key].successfulRps || 0) / maximum) * 100}%`,
                      }}
                    />
                  </div>
                  <b>{format(level[key].successfulRps, 2)}</b>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {reading ? (
        <WorkbenchToolbar tools={<ToolbarButton onClick={() => setReading(null)}>关闭阶段读数</ToolbarButton>}>
          <p role="status">
            {DEV_PRESSURE_LEVELS[reading.level.key]} · {reading.label} · {format(reading.level[reading.key].successfulRps, 2)} 次 / 秒，
            p95 {format(reading.level[reading.key].p95Ms, 1)} ms，p99 {format(reading.level[reading.key].p99Ms, 1)} ms
          </p>
        </WorkbenchToolbar>
      ) : null}
      <p className="erp-dev-pressure-note">报告提供阶段聚合、方法延迟和对账。当前没有逐时延迟采样。</p>
      <div className="erp-dev-tool-table-wrap">
        <AppReadTable className="erp-dev-tool-table" aria-label="业务负载阶段明细">
          <thead>
            <tr>
              <th>阶段</th>
              <th>时长</th>
              <th>混合成功 / 失败</th>
              <th>API 成功 / 失败</th>
              <th>完整流程</th>
              <th>阶段判定</th>
            </tr>
          </thead>
          <tbody>
            {levels.map((level) => (
              <tr key={level.key}>
                <th scope="row">{DEV_PRESSURE_LEVELS[level.key]}</th>
                <td>
                  {format(
                    level.elapsedMs === null ? null : level.elapsedMs / 1000,
                    1
                  )}{' '}
                  秒
                </td>
                <td>
                  {format(level.operations.successes)} /{' '}
                  {format(level.operations.failures)}
                </td>
                <td>
                  {format(level.rpc.successes)} / {format(level.rpc.failures)}
                </td>
                <td>{format(level.completedBusinessFlows)}</td>
                <td>
                  <Verdict value={level.accepted} />
                </td>
              </tr>
            ))}
          </tbody>
        </AppReadTable>
      </div>
    </section>
  )
}
function MethodLatency({ level }) {
  if (!level) return null
  const scale = Math.max(
    level.limits.p99Ms || 1,
    ...level.methods.map((method) => method.p99Ms || 0)
  )
  return (
    <section className="erp-dev-pressure-section" aria-label="主段方法延迟">
      <DiagramHeading title="主段方法延迟" notation="bars" section />
      <p className="erp-dev-pressure-note">
        按 p95 从高到低。单次 API：p95 ≤ {format(level.limits.p95Ms)} ms，p99 ≤{' '}
        {format(level.limits.p99Ms)} ms，每方法至少{' '}
        {format(level.limits.minMethodSamples)} 个成功样本。蓝色 p95，绿色 p99。
      </p>
      <div className="erp-dev-tool-table-wrap">
        <AppReadTable
          className="erp-dev-tool-table erp-dev-pressure-methods"
          aria-label="每方法延迟与样本"
        >
          <thead>
            <tr>
              <th>API 方法</th>
              <th>成功 / 失败</th>
              <th>延迟分布</th>
              <th>p95</th>
              <th>p99</th>
            </tr>
          </thead>
          <tbody>
            {level.methods.toSorted((a, b) => (b.p95Ms ?? -1) - (a.p95Ms ?? -1)).map((method) => (
              <tr key={method.name}>
                <th scope="row">
                  <code>{method.name}</code>
                  {method.successes < level.limits.minMethodSamples ? (
                    <Tag color="orange">样本不足</Tag>
                  ) : null}
                </th>
                <td>
                  {format(method.successes)} / {format(method.failures)}
                </td>
                <td>
                  <div
                    className="erp-dev-pressure-latency-bars"
                    role="img"
                    aria-label={`${method.name} p95 ${format(method.p95Ms)} ms，p99 ${format(method.p99Ms)} ms`}
                  >
                    <span
                      className="erp-dev-pressure-bar erp-dev-pressure-bar--operations"
                      style={{
                        width: `${((method.p95Ms || 0) / scale) * 100}%`,
                      }}
                    />
                    <span
                      className="erp-dev-pressure-bar erp-dev-pressure-bar--rpc"
                      style={{
                        width: `${((method.p99Ms || 0) / scale) * 100}%`,
                      }}
                    />
                  </div>
                </td>
                <td
                  className={
                    method.p95Ms > level.limits.p95Ms
                      ? 'erp-dev-pressure-over-limit'
                      : ''
                  }
                >
                  {format(method.p95Ms, 1)} ms
                </td>
                <td
                  className={
                    method.p99Ms > level.limits.p99Ms
                      ? 'erp-dev-pressure-over-limit'
                      : ''
                  }
                >
                  {format(method.p99Ms, 1)} ms
                </td>
              </tr>
            ))}
          </tbody>
        </AppReadTable>
      </div>
    </section>
  )
}
function PressureReportDetails({ report, reports, part }) {
  const baseline = useRef(null)
  const main = pressureMainLevel(report)
  const readMain = pressureMainLevel(report, 'reads')
  const p95Values =
    main?.methods.map((method) => method.p95Ms).filter(Number.isFinite) || []
  const p99Values =
    main?.methods.map((method) => method.p99Ms).filter(Number.isFinite) || []
  const maxP95 = p95Values.length ? Math.max(...p95Values) : null
  const maxP99 = p99Values.length ? Math.max(...p99Values) : null
  const status = DEV_PRESSURE_STATUS[report.status]
  const freshness = DEV_PRESSURE_FRESHNESS[report.freshness]
  const identity = !part || part === 'identity'
  const performance = !part || part === 'performance'
  const recovery = !part || part === 'recovery'
  return (
    <div className="erp-dev-pressure-report" aria-label="压力测试详细结果">
      {identity ? (
        <>
          <section className="erp-dev-pressure-identity">
            <div>
              <p>结果：{status.label} · {freshness.label} · {report.profile === 'capacity' ? '10 分钟容量' : '短档回归'}</p>

              <p>
                候选{' '}
                <code>{report.candidate.commit?.slice(0, 12) || '未记录'}</code> ·{' '}
                {report.candidate.treeState || '候选状态未记录'} ·{' '}
                <DevTimestamp value={report.completedAt} action="完成于" />
              </p>
            </div>
            <section className="erp-dev-reading-section">
              <h3>代码身份与运行环境</h3>
              <dl>
                <dt>完整提交</dt>
                <dd>
                  <code>{report.candidate.commit || '未记录'}</code>
                </dd>
                <dt>迁移</dt>
                <dd>{report.candidate.migration || '未记录'}</dd>
                <dt>二进制摘要</dt>
                <dd>
                  <code>{report.candidate.binarySHA256 || '未记录'}</code>
                </dd>
                {Object.entries(report.candidate.fingerprints).map(
                  ([key, value]) => (
                    <React.Fragment key={key}>
                      <dt>{DEV_PRESSURE_FINGERPRINTS[key]}</dt>
                      <dd>
                        <code>{value || '未记录'}</code>
                      </dd>
                    </React.Fragment>
                  )
                )}
              </dl>
              <p>
                已变化：
                {report.changed
                  .map((key) => DEV_PRESSURE_FINGERPRINTS[key])
                  .join('、') || '无已识别变化'}
                ；缺少核对证据：
                {report.unknown
                  .map((key) => DEV_PRESSURE_FINGERPRINTS[key])
                  .join('、') || '无'}
                。
              </p>
              <p>
                后端 GOMAXPROCS {format(report.environment.backend.gomaxprocs)}
                ，连接池 {format(report.environment.backend.maxOpenConnections)}
                ，使用宿主机 CPU 与内存。
              </p>
              {report.environment.containers.map((item) => (
                <p key={item.service}>
                  {item.service}：
                  {format(item.nanoCPUs === null ? null : item.nanoCPUs / 1e9)} CPU
                  /{' '}
                  {format(
                    item.memoryLimitBytes === null
                      ? null
                      : item.memoryLimitBytes / 1048576
                  )}{' '}
                  MiB；
                  <code>{item.imageID || '镜像身份未记录'}</code>
                </p>
              ))}
            </section>
          </section>
          {report.freshness !== 'matched' ? (
            <p className="erp-dev-pressure-note">
              这是历史候选的运行证据；当前候选的容量结论需要重新运行对应档位。
            </p>
          ) : null}
          <DevPressureDataset report={report} reports={reports} />
        </>
      ) : null}
      {performance ? (
        <>
          {report.engineering?.levels.length ? (
            <StageChart key={report.id} levels={report.engineering.levels} />
          ) : (
            <Empty description="该次尚无业务负载读数" />
          )}
          {main ? (
            <div className="erp-dev-pressure-metrics">
              <Metric
                label="主段混合操作吞吐"
                value={format(main?.operations.successfulRps, 2)}
                unit="次 / 秒"
                note="查询或一次完整办理各算一次操作"
              />
              <Metric
                label="主段实际 API 吞吐"
                value={format(main?.rpc.successfulRps, 2)}
                unit="次 / 秒"
                note="一次完整办理会发出多次 API"
              />
              <Metric
                label="主段完整业务流程"
                value={format(main?.completedBusinessFlows)}
                unit="条"
                note={`流程 p95 ${format(main?.flows.successes ? main.flows.p95Ms : null)} ms / p99 ${format(main?.flows.successes ? main.flows.p99Ms : null)} ms`}
              />
              <Metric
                label="各方法最高 API 延迟"
                value={format(maxP95)}
                unit="ms · p95"
                note={`最高 p99 ${format(maxP99)} ms；门限针对单次 API`}
              />
            </div>
          ) : null}
          <MethodLatency level={main} />
        </>
      ) : null}
      {recovery ? (
        <>
          <section
            className="erp-dev-pressure-section"
            aria-label="业务正确性与恢复"
          >
            <WorkbenchToolbar tools={<SectionJump target={baseline}>查询基线与生命周期</SectionJump>}>
              <Title level={3}>业务正确性与恢复</Title>
            </WorkbenchToolbar>
            <div className="erp-dev-pressure-checks">
              {Object.entries(DEV_PRESSURE_CHECKS).map(([key, label]) => (
                <div key={key}>
                  <span>
                    {label}
                    {key === 'competition'
                      ? `（${format(report.checks.concurrency)} 路）`
                      : ''}
                  </span>
                  <Verdict value={report.checks[key]} />
                </div>
              ))}
            </div>
            <section className="erp-dev-reading-section">
              <h3>数据库对账与资源采样</h3>
              <p>
                数据库采样 {format(report.database.samples)} 次，采样错误{' '}
                {format(report.database.sampleErrors)}，死锁{' '}
                {format(report.database.deadlocks)}，冲突{' '}
                {format(report.database.conflicts)}，最大连接{' '}
                {format(report.database.maxConnections)}，最大等待锁{' '}
                {format(report.database.maxLockWaiters)}；临时文件 {format(report.database.tempFiles)} 个 / {format(report.database.tempBytes)} 字节。
              </p>
              <p>
                运行采样 {format(report.runtime.samples)} 次，采样错误{' '}
                {format(report.runtime.sampleErrors)}，堆内存峰值{' '}
                {report.runtime.maxHeapBytes === null
                  ? '—'
                  : format(report.runtime.maxHeapBytes / 1048576, 1)}{' '}
                MiB，连接峰值 {format(report.runtime.maxConnections)}，goroutine
                峰值 {format(report.runtime.maxGoroutines)}。
              </p>
              <div className="erp-dev-tool-table-wrap">
                <AppReadTable className="erp-dev-tool-table" aria-label="数据库前后对账">
                  <thead>
                    <tr>
                      <th>核对项</th>
                      <th>负载前</th>
                      <th>负载后</th>
                      <th>净变化</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(DEV_PRESSURE_LEDGER).map(([key, label]) => (
                      <tr key={key}>
                        <th scope="row">{label}</th>
                        <td>{format(report.database.before[key])}</td>
                        <td>{format(report.database.after[key])}</td>
                        <td>{Number.isFinite(report.database.before[key]) && Number.isFinite(report.database.after[key]) ? format(report.database.after[key] - report.database.before[key]) : '未采集'}</td>
                      </tr>
                    ))}
                  </tbody>
                </AppReadTable>
              </div>
            </section>
          </section>
          <section className="erp-dev-reading-section erp-dev-pressure-section">
            <h3 ref={baseline} tabIndex={-1}>查询基线与生命周期明细</h3>
            {readMain ? (
              <p>
                独立查询基线：{format(readMain.operations.successes)} 次成功，
                {format(readMain.operations.failures)} 次失败，
                {format(readMain.rpc.successfulRps, 2)} API / 秒，p95{' '}
                {format(readMain.rpc.p95Ms)} ms，p99 {format(readMain.rpc.p99Ms)}{' '}
                ms。
              </p>
            ) : (
              <p>该次没有可读查询基线。</p>
            )}
            <ol className="erp-dev-pressure-lifecycle">
              {report.steps.map((step) => (
                <li key={step.key}>
                  <span>{DEV_PRESSURE_PHASES[step.key]}</span>
                  <span>{durationLabel(step.durationMs)}</span>
                  <Verdict value={step.passed} />
                </li>
              ))}
            </ol>
          </section>
        </>
      ) : null}
    </div>
  )
}

function PressureRunTrack({ report, flat, requestedPhase, onPhaseChange }) {
  const cleanup = report.steps.find(({ key }) => key === 'cleanup')
  const work = report.steps.filter(({ key }) => key !== 'cleanup')
  if (report.failureStage && Object.hasOwn(DEV_PRESSURE_PHASES, report.failureStage) &&
    report.failureStage !== 'cleanup' && !work.some(({ key }) => key === report.failureStage)) {
    work.push({ key: report.failureStage, passed: false, durationMs: null })
  }
  const stoppedAtBuild = work.length === 1 && work[0].key === 'build' && work[0].passed === false && !report.engineering?.levels.length
  const selected = work.find(({ key }) => key === requestedPhase) || work.find(({ passed }) => passed === false) || work.at(-1)
  return (
    <WorkbenchSection
      flat={flat}
      title="执行轨迹"
      tools={!stoppedAtBuild ? <WorkbenchFacts items={[{ label: '隔离资源清理', value: <Verdict value={report.checks.cleanup} /> }]} /> : null}
    >
      {selected ? (
        <>
          {stoppedAtBuild ? (
            <ol className="erp-dev-pressure-stopped" aria-label="构建失败后的执行范围">
              {[
                ['构建候选', false], ['业务负载', null], ['业务对账', null], ['资源清理', report.checks.cleanup],
              ].map(([name, passed]) => <li key={name}><strong>{name}</strong><Verdict value={passed} /></li>)}
            </ol>
          ) : (
            <WorkbenchExecutionTrack
              label="本次压力测试已记录的阶段"
              items={work.map(({ key, passed }) => ({ key, label: DEV_PRESSURE_PHASES[key], evidence: <Verdict value={passed} /> }))}
              value={selected.key}
              onChange={onPhaseChange}
            />
          )}
          <WorkbenchFacts items={[
            ...(work.length > 1 ? [{ label: '当前阶段', value: DEV_PRESSURE_PHASES[selected.key] }] : []),
            { label: '耗时', value: durationLabel(selected.durationMs) },
            ...(cleanup ? [{ label: '清理耗时', value: durationLabel(cleanup.durationMs) }] : []),
          ]}
          />
        </>
      ) : <p className="erp-dev-pressure-note">该次没有可读的执行阶段回执。</p>}
    </WorkbenchSection>
  )
}

function PressureCharts({ report, main }) {
  const [metric, setMetric] = useState('operations')
  const [stage, setStage] = useState(main)
  const methods = main.methods.filter((method) => Number.isFinite(method.p95Ms)).toSorted((a, b) => b.p95Ms - a.p95Ms)
  const [method, setMethod] = useState(methods[0])
  const { levels } = report.engineering
  const throughput = Math.max(1, ...levels.map((level) => level[metric].successfulRps || 0))
  const latency = Math.max(1, methods[0]?.p95Ms || 0)
  const bar = (label, value, maximum, selected, choose) => (
    <button key={label} type="button" className="erp-dev-pressure-reading" aria-pressed={selected} onClick={choose} onFocus={choose} onMouseEnter={choose}>
      <span>{label}</span>
      <span className="erp-dev-pressure-track">
        {Number.isFinite(value) ? <span className="erp-dev-pressure-bar" style={{ width: `${value / maximum * 100}%` }} /> : null}
      </span>
      <b>{format(value, 2)}</b>
    </button>
  )
  return (
    <>
      <div className="erp-dev-pressure-metrics" aria-label="压力测试关键结果">
        <Metric label="混合操作吞吐" value={format(main.operations.successfulRps, 2)} unit="次 / 秒" />
        <Metric label="实际 API 吞吐" value={format(main.rpc.successfulRps, 2)} unit="次 / 秒" />
        <Metric label="完整业务流程" value={format(main.completedBusinessFlows)} unit="条" />
        <Metric label="最高 API p95" value={format(methods[0]?.p95Ms)} unit="ms" />
      </div>
      <div className="erp-dev-pressure-comparison">
        <section>
          <WorkbenchToolbar tools={<Segmented aria-label="吞吐口径" options={[{ value: 'operations', label: '操作' }, { value: 'rpc', label: 'API' }]} value={metric} onChange={setMetric} />}>
            <DiagramHeading title="阶段吞吐 · 次/秒" notation="bars" section />
          </WorkbenchToolbar>
          {levels.map((level) => bar(DEV_PRESSURE_LEVELS[level.key], level[metric].successfulRps, throughput, level === stage, () => setStage(level)))}
          <p aria-live="polite">{DEV_PRESSURE_LEVELS[stage.key]} · p95 {format(stage[metric].p95Ms)} ms · p99 {format(stage[metric].p99Ms)} ms</p>
        </section>
        <section>
          <DiagramHeading title="接口耗时排名 · p95 毫秒" notation="bars" section />
          {methods.map((row) => bar(row.name, row.p95Ms, latency, row === method, () => setMethod(row)))}
          <p aria-live="polite">{method ? `${method.name} · p99 ${format(method.p99Ms)} ms · ${format(method.successes)} 个成功样本` : '未采集接口延迟'}</p>
        </section>
      </div>
    </>
  )
}

function PressureReport({ report, requestedPhase, onPhaseChange }) {
  const main = pressureMainLevel(report)
  return (
    <section className="erp-dev-pressure-report erp-dev-pressure-report--summary" aria-label="压力测试报告">
      {report.status !== 'passed' ? <Alert type="error" showIcon message={report.failureStage ? `${DEV_PRESSURE_PHASES[report.failureStage] || '未识别阶段'}未通过` : '该次压力测试未形成完整通过证据'} /> : null}
      {main ? (
        <WorkbenchSection flat title="关键读数">
          <PressureCharts key={report.id} report={report} main={main} />
        </WorkbenchSection>
      ) : null}
      <PressureRunTrack report={report} flat requestedPhase={requestedPhase} onPhaseChange={onPhaseChange} />
      {!main ? <p className="erp-dev-pressure-note">所选报告没有业务负载主段读数。</p> : null}
    </section>
  )
}

export default function DevPressurePanel({ section }) {
  const [state, setState] = useState(null)
  const [searchParams, setSearchParams] = useDevTestingReportSearch()
  const location = useLocation()
  const inDrawer = useDevTestingReading()
  const [revision, setRevision] = useState(0)
  const reportQuery = searchParams.get('report')
  // 未指定才使用最近批次。错误的定位仍允许重新选择，但不得借用最近一批的结果。
  const invalidSelection = searchParams.getAll('report').length > 1 ||
    (Boolean(reportQuery) && !isDevPressureReportID(reportQuery))
  const requested = !invalidSelection && reportQuery ? reportQuery : ''
  const requestedPhase = searchParams.get('pressurePhase')
  const reportCleared = reportQuery === ''
  const current = state?.requested === requested && state?.revision === revision ? state : null
  const loading = !current
  const updateSearch = (patch) => {
    if (!inDrawer && window.location.pathname !== location.pathname) return
    const next = new URLSearchParams(inDrawer ? searchParams : window.location.search)
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key)
      else next.set(key, value)
    }
    setSearchParams(next, { state: location.state, preventScrollReset: true })
  }
  const selectReport = (id) => updateSearch({ report: isDevPressureReportID(id) ? id : '', pressurePhase: null, section: null, testingDetail: null })
  const updateReportView = (field, value) => updateSearch({ [field]: value })
  useEffect(() => {
    const controller = new AbortController()
    readDevPressureReports({ id: requested, signal: controller.signal }).then(
      ({ reports: directory, report, invalidCount, progress }) => {
        if (!controller.signal.aborted) setState({ requested, revision, directory, report, invalidCount, progress })
      },
      (error) => {
        if (!controller.signal.aborted) {
          setState((previous) => ({ requested, revision, error: true, directory: error.reports || previous?.directory || [] }))
        }
      }
    )
    return () => controller.abort()
  }, [requested, revision])

  const report = reportCleared || invalidSelection ? null : current?.report
  const progress = requested && !report && current?.progress
  const directory = state?.directory || []
  const reportListed = directory.some(({ id }) => id === report?.id)
  const options = (report && !reportListed ? [report, ...directory] : directory).map((item) => ({
    value: item.id,
    label: `${formatDevTimestamp(item.completedAt)} · ${item.profile === 'capacity' ? '容量' : '短档'} · ${pressureScaleLabel(item.dataScale ?? item.dataset?.dataScale)} · ${DEV_PRESSURE_STATUS[item.status].label}`,
  }))
  const reportStatus = report && DEV_PRESSURE_STATUS[report.status]
  const freshness = report && DEV_PRESSURE_FRESHNESS[report.freshness]
  const Body = inDrawer ? 'div' : WorkbenchSurface
  return (
    <div className="erp-dev-pressure-panel" aria-label="核心业务压力测试" aria-busy={loading}>
      <WorkbenchToolbar
        surface={!inDrawer}
        className="erp-dev-pressure-report-select"
        tools={(
          <>
            <DevTestingEnvironment view="pressure" compact />
            <DevPageRefresh local={Boolean(inDrawer)} label="重新读取报告" loading={loading} onClick={() => setRevision((value) => value + 1)} />
          </>
        )}
      >
        {options.length ? (
          <Select
            label="报告"
            id="dev-pressure-report"
            aria-label="选择运行报告"
            value={report?.id}
            options={options}
            onChange={selectReport}
            placeholder="选择运行报告"
          />
        ) : null}
        {report ? (
          <div className="erp-dev-pressure-summary-status">
            {!reportListed ? (
              <>
                <Tag color={reportStatus.color}>{reportStatus.label}</Tag>
                <span>{report.profile === 'capacity' ? '10 分钟容量' : '短档回归'}</span>
                <DevTimestamp value={report.completedAt} action="完成于" />
              </>
            ) : null}
            <Tag color={freshness.color}>{freshness.label}</Tag>
            <code title={report.candidate.commit || undefined}>{report.candidate.commit?.slice(0, 12) || '候选版本未记录'}</code>
          </div>
        ) : null}
        {report ? (
          <>
            {pressureMainLevel(report) || section === 'performance' ? (
              <DevTestingDetails sectionKey id="performance" label="性能明细">
                <PressureReportDetails report={report} reports={directory} part="performance" />
              </DevTestingDetails>
            ) : null}
            <DevTestingDetails sectionKey id="recovery" label="对账与恢复">
              <PressureReportDetails report={report} reports={directory} part="recovery" />
            </DevTestingDetails>
            <DevTestingDetails id="pressure-report" label={section ? '报告环境与数据集' : '报告详情'} title="压力测试报告详情">
              <PressureReportDetails report={report} reports={directory} part="identity" />
            </DevTestingDetails>
          </>
        ) : null}
        <DevTestingDetails id="pressure-guide" label="档位、指标与维护规则" title="压测说明">
          <Paragraph>用料计算 → 提交 → 老板审批 → 财务审批 → 采购读回。每次新建隔离 PostgreSQL、S3、后端及模拟订单池。</Paragraph>
          <ol>
            <li>
              数据规模与负载档位独立选择。逻辑改动后先跑基础规模短档；比较规模时保持负载不变，候选版本稳定后按需要跑 10 分钟容量档。
            </li>
            <li>
              主段采用等待上次操作完成后再发起的 worker 模型，约 90% 查询 / 10%
              完整办理；20 路同单竞争独立验证。
            </li>
            <li>
              成功检查 JSON-RPC 业务结果、用量和来源关联。p95 / p99 门限针对单次
              API；混合操作、API 请求和完整流程分别计数。
            </li>
            <li>
              默认单次 API p95 ≤ 1000 ms、p99 ≤ 2000 ms，每方法至少 5
              个成功样本，混合成功吞吐 ≥ 1 次 /
              秒，并要求零操作失败、对账、采样、恢复和清理通过。
            </li>
            <li>
              三档是有界模拟回归数据，不代表客户年业务量。历史背景与当轮订单池分别对账，并核对背景内容未变化。数据、断言、负载和生命周期分别登记依赖摘要。改业务规则时维护对应配方、断言和依赖清单；审批订单池每次新建。
            </li>
            <li>
              当前范围不含库存抵扣、打印、生产硬件容量、固定到达率、数小时稳定性和客户验收。
            </li>
          </ol>
        </DevTestingDetails>
      </WorkbenchToolbar>
      <Body className="erp-workbench-stack">
        {current?.invalidCount ? (
          <p className="erp-dev-pressure-note">{current.invalidCount} 份记录无效，原始文件保留在执行端。</p>
        ) : null}
        {invalidSelection && <Alert showIcon type="warning" message="报告链接无效，请重新选择运行报告" />}
        {loading ? <Skeleton active paragraph={{ rows: 2 }} /> : current.error ? (
          <Alert showIcon type="error" message="压力报告读取失败" description="请重新读取或选择其他批次，当前未展示上次结果。" />
        ) : invalidSelection ? null : report ? (
          <PressureReport
            report={report}
            requestedPhase={requestedPhase}
            onPhaseChange={(key) => updateReportView('pressurePhase', key)}
          />
        ) : progress ? (
          <p className="erp-dev-pressure-note" role="status">
            {DEV_PRESSURE_PHASES[progress.phase]} · {{ running: '最近记录为执行中', completed: '已结束，等待报告', failed: '运行失败，尚无完整报告' }[progress.status]}
            {' · '}<DevTimestamp value={progress.updatedAt} action="更新于" />。可重新读取核对结果。
          </p>
        ) : (
          <p className="erp-dev-pressure-note" role="status">
            {reportCleared && options.length ? '请选择运行报告' : requested ? '未找到指定的压力报告' : '暂无压力报告'}
          </p>
        )}
        {searchParams.get('testingDetail') === 'line-entry' ? (
          <DevTestingDetails id="line-entry" label="明细录入压测" title="明细录入压测">
            <DevLineEntryPressure />
          </DevTestingDetails>
        ) : null}
      </Body>
    </div>
  )
}
