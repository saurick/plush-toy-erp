import { createPortal } from 'react-dom'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Checkbox,
  Grid,
  Spin,
  Tag,
  Typography,
} from 'antd'
import { useLocation, useOutletContext } from 'react-router-dom'
import { ArrowRightOutlined, CheckCircleFilled, CodeOutlined, WarningOutlined } from '@ant-design/icons'
import TraceIdentifiers from '@/common/components/feedback/TraceIdentifiers.jsx'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import SectionJump from '@/common/components/navigation/SectionJump.jsx'
import { useDevTestingReading, useDevTestingReportSearch, useReportPanelFocus } from '../hooks/useDevTestingReading.mjs'
import {
  normalizePurchaseInboundRecoveryEvidence,
  normalizePurchaseInboundReplayEvidence,
  PURCHASE_INBOUND_CHAIN,
  PURCHASE_INBOUND_RECOVERY_FILE,
  PURCHASE_INBOUND_REPLAY_FILE,
  PURCHASE_INBOUND_STEP,
  purchaseInboundRecoverySteps,
  purchaseInboundReplaySteps,
} from '../../../../scripts/qa/lib/purchase-inbound-replay-evidence.mjs'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { WorkbenchStepStrip, WorkbenchFacts, WorkbenchSection, WorkbenchSurface, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import DevPageHeader, { DevPageRefresh } from '../components/DevPageHeader.jsx'
import { DEV_BUSINESS_CHAIN_AUDIT_ROUTE } from '../config/devRoutes.mjs'
import { resolveDevWorkspaceTool } from '../config/devWorkspaceTools.mjs'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import Select from '@/common/components/select/AppSelect'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import Table from '@/common/components/table/AppTable'
import SearchInput from '@/common/components/SearchInput'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { useWorkbenchPagination } from '@/dev-workbench/config/devPagination.mjs'
import DevTimestamp from '../components/DevTimestamp.jsx'
import DevChainScenarioMatrix from '../components/DevChainScenarioMatrix.jsx'
import DevRecordPlayback from '../components/DevRecordPlayback.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import { ChainCapabilityLinks } from '../components/DevProductCoreRelations.jsx'
import { EvidenceReader } from '../components/DevEvidenceReader.jsx'
import { requestResultLabel } from '../config/devEvidenceReading.mjs'
import { getBusinessDocumentTitle } from '@/erp/config/businessModules.mjs'
import DevChainAuditEvidence, {
  ChainAuditEvidenceLink,
  ChainAuditEvidenceLinks,
  ChainAuditFindings,
  ChainAuditState,
} from '../components/DevChainAuditEvidence.jsx'
import {
  CHAIN_AUDIT_STATES,
  CHAIN_DEFINITION_STATES,
  PURCHASE_INBOUND_EVIDENCE_FILES,
  buildChainAuditDiagram,
  chainAuditArtifactURL,
  filterChainAuditSteps,
  findChainAuditScenario,
  listPurchaseInboundEvidence,
  matchesChainAuditStatus,
  resolveChainAuditView,
} from '../config/devBusinessChainAudit.mjs'
import { readChainAuditReport, readChainVerificationBatches } from '../config/devBusinessChainVerification.mjs'
import { describeChainAuditRun } from '../config/devTestingOverview.mjs'
import { buildPurchaseInboundReplaySequence } from '../config/devPurchaseInboundChecks.mjs'
import '../styles/dev-business-chain-audit.css'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'

const { Title, Text } = Typography
const missingStepMessage = '所选批次没有这一步的执行记录；旧的合并步骤不能证明当前拆分后的交接。'
const formatTime = (value) =>
  new Date(value).toLocaleString('zh-CN', { hour12: false })

async function readAuditJSON(url, signal) {
  const response = await fetch(url, {
    signal,
    cache: 'no-store',
    credentials: 'same-origin',
  })
  if (!response.ok) {
    throw new Error(
      response.status === 404
        ? '报告或证据文件不存在'
        : response.status === 401 || response.status === 403
          ? '当前连接无法读取研发控制台报告'
          : '报告读取失败，请核对批次格式与证据清单'
    )
  }
  return response.json()
}

function ChainAuditDiagram({ diagram, label }) {
  const chart = useMemo(() => buildChainAuditDiagram(diagram), [diagram])
  return chart ? (
    <div className="erp-dev-chain-audit__diagram">
      <DiagramViewer
        chart={chart}
        label={label}
        detailed
        showSourceOnError={false}
        flowchartHtmlLabels={false}
      />
    </div>
  ) : null
}

function renderStepDetails(row, data, { withPath = false, inspector = false } = {}) {
  const hasPurchaseReplay = row.chainKey === PURCHASE_INBOUND_CHAIN && row.key === PURCHASE_INBOUND_STEP
    && listPurchaseInboundEvidence(data.report, data.files).includes(PURCHASE_INBOUND_REPLAY_FILE)
  return (
    <>
      {hasPurchaseReplay ? <PurchaseInboundEvidence key={data.batch} data={data} file={PURCHASE_INBOUND_REPLAY_FILE} /> : null}
      <dl className="erp-dev-chain-audit__details">
        <dt>本批结果</dt>
        <dd><ChainAuditState status={row.status} /></dd>
        <dt>{inspector ? '实际读回' : '执行读回'}</dt>
        <dd className="erp-dev-chain-audit__readback">{row.observed || '该步骤暂无执行读回。'}</dd>
        {!withPath ? <><dt>岗位</dt><dd>{row.responsibleRole}</dd></> : null}
        <dt>证据层级</dt>
        <dd>{row.level}</dd>
        {!withPath ? <><dt>交接</dt><dd>{row.fromLabel} → {row.toLabel}</dd></> : null}
        {[
          ['preconditions', '前置条件'],
          ['actions', '登记动作'],
          ['results', '预期结果'],
          ['facts', '事实边界'],
        ].filter(([key]) => !inspector || row[key].length).map(([key, label]) => (
          <React.Fragment key={key}>
            <dt>{label}</dt>
            <dd>{row[key].join('；') || '未登记'}</dd>
          </React.Fragment>
        ))}
      </dl>
      <TraceIdentifiers label="本步骤" requestID={row.request_id} traceID={row.trace_id} />
      <TraceIdentifiers label="本批报告" requestID={data.report.request_id} traceID={data.report.trace_id} />
      {!inspector && row.evidence?.length ? <ChainAuditEvidenceLinks data={data} items={row.evidence} /> : null}
    </>
  )
}

function LinkedStepEvidence({ data, chainKey, stepKey, freshness }) {
  const chain = data.report.chains.find(({ key }) => key === chainKey)
  const step = chain?.steps.find(({ key }) => key === stepKey)
  return (
    <WorkbenchSection
      flat
      aria-label="所选动作的执行证据"
      title={step ? `${step.number}. ${step.label}` : '所选动作缺少执行记录'}
      description={(
        <span className="erp-dev-chain-audit__action-source">
          {chain ? <span>{chain.label}</span> : null}
          <code>{data.batch}</code>
          {freshness && <span>{freshness}</span>}
        </span>
      )}
    >
      {step ? (
        <>
          {renderStepDetails({ ...step, chainKey }, data)}
          {!step.evidence?.length ? <Text type="secondary">该动作暂无登记附件。</Text> : null}
        </>
      ) : (
        <Alert type="warning" showIcon message={missingStepMessage} />
      )}
    </WorkbenchSection>
  )
}

function AuditSection({ title, children, headingRef }) {
  return (
    <section className="erp-dev-reading-section">
      <h3 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h3>
      {children}
    </section>
  )
}

const PURCHASE_EVIDENCE_DETAILS = {
  [PURCHASE_INBOUND_REPLAY_FILE]: {
    title: '采购入库重复确认',
    assertions: '重复确认断言',
    normalize: normalizePurchaseInboundReplayEvidence,
    buildSteps: purchaseInboundReplaySteps,
  },
  [PURCHASE_INBOUND_RECOVERY_FILE]: {
    title: '采购入库响应丢失恢复',
    assertions: '响应丢失恢复断言',
    normalize: normalizePurchaseInboundRecoveryEvidence,
    buildSteps: purchaseInboundRecoverySteps,
  },
}

function RequestLogTable({ evidence, replay, headingRef }) {
  const [identifiers, showIdentifiers] = useState(false)
  return (
    <section>
      <WorkbenchToolbar tools={<Checkbox checked={identifiers} onChange={(event) => showIdentifiers(event.target.checked)}>显示请求与追踪编号</Checkbox>}>
        <h4 ref={headingRef} tabIndex={-1}>已匹配 {evidence.logs.length} 条请求日志</h4>
      </WorkbenchToolbar>
      <AppReadTable className="erp-dev-chain-audit__replay-assertions" aria-label="匹配请求日志">
        <thead><tr><th>操作</th><th>接口结果</th>{identifiers && <th>请求编号与追踪编号</th>}</tr></thead>
        <tbody>
          {evidence.logs.map((log) => (
            <tr key={log.requestID}>
              <th scope="row">{!replay || log.requestID === evidence.firstRequestID ? '首次确认' : '再次确认'}</th>
              <td>
                {requestResultLabel(log.code)}
                {!replay && evidence.fault?.browserFailureObserved && '，浏览器未收到响应'}
                {Number.isSafeInteger(log.code) && (identifiers || log.code !== 0) && <div>业务返回码 {log.code}</div>}
              </td>
              {identifiers && <td><TraceIdentifiers requestID={log.requestID} traceID={log.traceID} /></td>}
            </tr>
          ))}
        </tbody>
      </AppReadTable>
    </section>
  )
}

function PurchaseInboundEvidence({ data, file, showBatchContext = false }) {
  const sequence = useRef(null)
  const ledger = useRef(null)
  const logs = useRef(null)
  const { batch, report } = data
  const { sourceCommit } = report.scope
  const { title, assertions, normalize, buildSteps } = PURCHASE_EVIDENCE_DETAILS[file]
  const isReplay = file === PURCHASE_INBOUND_REPLAY_FILE
  const [state, setState] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    readAuditJSON(chainAuditArtifactURL(batch, file), signal)
      .then((body) => {
        const evidence = normalize(body)
        if (evidence.repository.commit !== sourceCommit) throw new Error('采购入库回执与报告的受测版本不匹配')
        if (!signal.aborted) setState({ batch, sourceCommit, evidence })
      })
      .catch(() => {
        if (!signal.aborted) setState({ batch, sourceCommit, failed: true })
      })
    return () => controller.abort()
  }, [batch, sourceCommit, file, normalize])
  const receipt = state?.batch === batch && state.sourceCommit === sourceCommit ? state : null
  const evidence = receipt?.evidence
  return (
    <section className="erp-dev-chain-audit__stack" aria-label={`${title}回执`} aria-busy={!receipt}>
      <h3>{title}</h3>
      {showBatchContext ? (
        <WorkbenchFacts
          items={[
            { label: '实跑批次', value: <code>{batch}</code> },
            { label: '生成时间', value: <DevTimestamp value={report.generatedAt} /> },
            { label: '受测版本', value: <code>{sourceCommit}</code> },
            { label: '数据环境', value: report.scope.data },
          ]}
        />
      ) : null}
      {isReplay ? <p>{report.verdict}</p> : null}
      {!receipt ? <p role="status">正在读取原始回执…</p> : null}
      {receipt?.failed ? <p role="status">原始回执未能读取或与报告不匹配。</p> : null}
      {evidence ? (
        <>
          <WorkbenchToolbar>
            {isReplay && <SectionJump target={sequence}>执行时序</SectionJump>}
            {evidence.ledger.length ? <SectionJump target={ledger}>库存流水 · {evidence.ledger.length} 笔</SectionJump> : <span>未取得库存流水行。</span>}
            {evidence.logs.length ? <SectionJump target={logs}>请求日志 · {evidence.logs.length} 条</SectionJump> : <span>未取得匹配请求日志。</span>}
          </WorkbenchToolbar>
          <div className="erp-dev-tool-table-wrap">
            <AppReadTable className="erp-dev-chain-audit__replay-assertions" aria-label={assertions}>
              <thead><tr><th>步骤</th><th>断言</th><th>预期</th><th>实际</th></tr></thead>
              {buildSteps(evidence).map((step) => (
                <tbody key={step.key}>
                  {step.assertions.map(({ label, expected, actual }, index) => (
                    <tr key={label}>
                      {index === 0 ? <th scope="rowgroup" rowSpan={step.assertions.length}>{step.label} <ChainAuditState status={step.status} /></th> : null}
                      <th scope="row">{label}</th>
                      <td>{expected}</td>
                      <td>{actual}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </AppReadTable>
          </div>
          {isReplay ? (
            <AuditSection title="执行时序" headingRef={sequence}>
              <DiagramViewer chart={buildPurchaseInboundReplaySequence(evidence)} label="采购入库重复确认实测时序" showSourceOnError={false} />
            </AuditSection>
          ) : null}
          {evidence.ledger.length ? (
            <div className="erp-dev-tool-table-wrap" tabIndex={-1} ref={ledger}>
              <AppReadTable className="erp-dev-chain-audit__replay-assertions" aria-label="库存流水">
                <thead><tr><th>流水编号</th><th>方向</th><th>数量</th><th>来源</th></tr></thead>
                <tbody>
                  {evidence.ledger.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{row.id}</th>
                      <td>{row.direction === 1 ? '入库' : '出库'}</td>
                      <td>{row.quantity} {evidence.unitName || '件'}</td>
                      <td>{row.sourceType === 'PURCHASE_RECEIPT' ? getBusinessDocumentTitle('purchase_receipt') : row.sourceType || '来源类型未记录'}{row.sourceID != null ? ` · 记录 ${row.sourceID}` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </AppReadTable>
            </div>
          ) : null}
          {evidence.logs.length ? <RequestLogTable evidence={evidence} replay={isReplay} headingRef={logs} /> : null}
        </>
      ) : null}
    </section>
  )
}

function ChainReportContext({ data, chain, definitions }) {
  const { report } = data
  const comparison = data.definitionComparison
  return (
    <div className="erp-dev-chain-audit__stack">
      {!definitions ? (
        <>
          <p className="erp-dev-chain-audit__verdict">{report.verdict}</p>
          <RunInformation data={data} />
          {report.scope.terminal !== report.verdict ? <p>终点：{report.scope.terminal}</p> : null}
          {data.definitionDiagram || report.diagrams?.overview ? (
            <AuditSection title="本批次链路与结果">
              <ChainAuditDiagram diagram={data.definitionDiagram || report.diagrams.overview} label={data.definitionDiagram ? '执行时业务链定义与结果' : '历史报告业务路径'} />
              {data.definitionDiagram ? <Text type="secondary">执行时定义与本批次结果，连线不代表逐单流转。</Text> : null}
            </AuditSection>
          ) : null}
          {report.lineage.length ? (
            <AuditSection title="同源读回样本">
              <Table
                size="small"
                pagination={false}
                rowKey="stage"
                dataSource={report.lineage}
                columns={[
                { title: '环节', dataIndex: 'stage', width: 160 },
                { title: '对象', dataIndex: 'record', width: 280 },
                { title: '读回', dataIndex: 'proof' },
              ]}
                scroll={{ x: 820 }}
              />
            </AuditSection>
          ) : null}
        </>
      ) : (
        <>
          <section
            className="erp-dev-chain-audit__section"
            aria-label="业务链定义核对"
          >
            <h2>与当前业务链定义核对</h2>
            <p>
              <Tag color={comparison?.status === 'unchanged' ? undefined : 'gold'} className={comparison?.status === 'unchanged' ? 'erp-dev-accent-tag' : undefined}>
                {CHAIN_DEFINITION_STATES[comparison?.status] || '定义核对不可用'}
              </Tag>
              历史结果保持原样；定义一致也不代表当前工作区版本已通过实测。
            </p>
            {!comparison ? (
              <Alert
                type="warning"
                showIcon
                message="当前开发服务尚未提供定义核对结果"
                description="重新启动前端开发服务后刷新；历史报告仍按原样显示。"
              />
          ) : null}
            <div>
              <Table
                size="small"
                pagination={false}
                rowKey="key"
                dataSource={comparison?.chains || []}
                scroll={{ x: 800 }}
                columns={[
                { title: '业务链', dataIndex: 'label', width: 220 },
                {
                  title: '定义状态',
                  dataIndex: 'status',
                  width: 210,
                  render: (value) => CHAIN_DEFINITION_STATES[value],
                },
                {
                  title: '本批次覆盖',
                  key: 'coverage',
                  width: 180,
                  render: (_, row) => {
                    if (!row.currentExists) return '仅保留历史记录'
                    if (!row.recorded) return '本批次无该链记录'
                    return row.unrecordedSteps.length
                      ? `未记录 ${row.unrecordedSteps.length} 个当前步骤`
                      : '当前步骤标识均有记录'
                  },
                },
                {
                  title: '变化与待补证据',
                  key: 'changes',
                  render: (_, row) => (
                    <ul>
                      {row.stepChanges.map((step) => (
                        <li key={step.key}>
                          {
                            {
                              added: '新增',
                              removed: '移除',
                              changed: '定义变化',
                            }[step.status]
                          }
                          ：{step.label}
                        </li>
                      ))}
                      {row.unrecordedSteps.map((step) => (
                        <li key={`unrecorded:${step.key}`}>
                          本批次未记录：{step.label}
                        </li>
                      ))}
                      {!row.stepChanges.length && !row.unrecordedSteps.length ? (
                        <li>
                          {row.status === 'changed'
                            ? '节点、链间关系或验证场景已变化'
                            : row.status === 'unverified'
                              ? '缺少冻结定义，无法比较动作、责任与结果条件'
                              : '无步骤差异'}
                        </li>
                      ) : null}
                    </ul>
                  ),
                },
              ]}
              />
            </div>
          </section>
          <DevChainScenarioMatrix data={data} chainKey={chain} />
        </>
      )}
    </div>
  )
}

function RunInformation({ data }) {
  const { execution, report } = data
  const { verified, environment } = describeChainAuditRun(data)
  return (
    <section className="erp-dev-chain-audit__overview">
      <h3>批次与运行命令</h3>
      <WorkbenchFacts items={[
        { label: '批次', value: <code>{data.batch}</code> },
        { label: '执行环境', value: environment },
        { label: '客户与配置', value: report.scope.customer },
        { label: '数据环境', value: report.scope.data },
        { label: '执行方式', value: report.scope.mode },
        { label: '生成时间', value: formatTime(report.generatedAt) },
        { label: '受测版本', value: <code>{report.scope.sourceCommit}</code> },
        { label: '当前工作区版本', value: <span><code>{data.currentRepository?.commit || '未知'}</code>{data.currentRepository?.dirty ? '（有未提交改动）' : ''}</span> },
        { label: '批次开始', value: <DevTimestamp value={verified ? execution.startedAt : null} missing="待证明" /> },
        ...(verified ? [{ label: '批次结束', value: <DevTimestamp value={execution.finishedAt} /> }] : []),
        { label: '时间口径', value: '轨迹按环节顺序排列，回执未登记逐环节起止时间。' },
        {
          label: '运行命令',
          value: verified ? (
            <span className="erp-dev-chain-audit__command">
              <Text code>{execution.command}</Text>
              <Text type="secondary">项目根目录</Text>
            </span>
          ) : '未证明',
        },
      ]}
      />
    </section>
  )
}

function InspectorFiles({ data, row, rows, inspect }) {
  // 批次与步骤可能引用同一附件。固定批次顺序，另补仅在当前步骤登记的凭据。
  const files = new Map(data.report.evidence.map((file) => [file.path, file]))
  for (const file of row?.evidence || []) {
    if (!files.has(file.path)) files.set(file.path, file)
  }
  if (!files.size) return null
  const byPath = Object.groupBy(
    rows.flatMap((item) => (item.evidence || []).map(({ path }) => ({ path, item }))),
    ({ path }) => path
  )
  return (
    <section className="erp-dev-chain-audit__files" aria-label="凭据清单">
      <h3>凭据 · {files.size}</h3>
      <ul>
        {Array.from(files.values(), (file) => {
          const linked = byPath[file.path] || []
          const current = linked.some(({ item }) => item === row)
          const target = linked.length === 1 ? linked[0].item : null
          return (
            <li key={file.path} className="erp-dev-chain-audit__file" data-current={current}>
              <ChainAuditEvidenceLink data={data} file={file.path} label={file.label} />
              {target || current ? (
                <span className="erp-dev-chain-audit__match">
                  {target ? (
                    <ToolbarButton
                      size="small"
                      aria-disabled={current}
                      aria-label={`${current ? '当前环节' : '对照环节'} · ${target.label}`}
                      onClick={() => !current && inspect(target)}
                    >
                      {current ? '当前环节' : '对照环节'}
                    </ToolbarButton>
                  ) : '当前环节'}
                </span>
              ) : null}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function StepInspector({ data, row, showFiles, rows, inspect }) {
  const line = data.execution?.observations?.[row?.key]?.line
  return (
    <aside className="erp-dev-chain-audit__inspector" aria-label="批次证据">
      <WorkbenchToolbar tools={<ToolbarButton onClick={showFiles}>完整回执</ToolbarButton>}>
        <h2>批次证据</h2>
      </WorkbenchToolbar>
      {row ? (
        <div className="erp-dev-chain-audit__inspect-body" aria-live="polite">
          <Text type="secondary">{line ? `收货行 ${line}` : row.chainLabel}</Text>
          <h3>{row.label}</h3>
          {renderStepDetails(row, data, { inspector: true })}
          {!row.evidence?.length && <Text type="secondary">本环节未登记附件</Text>}
        </div>
      ) : <Text type="secondary">没有匹配的环节</Text>}
      <InspectorFiles data={data} row={row} rows={rows} inspect={inspect} />
    </aside>
  )
}

function ChainRoutes({ observations, rows, inspect, activeKey, showChainLabel }) {
  if (!rows.length) return <Empty description="没有匹配的环节" />
  return (
    <div className="erp-dev-chain-audit__routes" aria-label="链路交接图">
      {Object.entries(Object.groupBy(rows, (row) => row.chainKey)).map(([key, steps]) => (
        <section key={key} className="erp-dev-chain-audit__route" aria-label={steps[0].chainLabel}>
          {showChainLabel ? (
            <div className="erp-dev-chain-audit__branch">
              <strong>{steps[0].chainLabel}</strong>
              {observations?.[steps[0].key] ? <Text type="secondary">收货行 {observations[steps[0].key].line}</Text> : null}
            </div>
          ) : null}
          <div className="erp-dev-chain-audit__nodes" data-long={steps.length > 3}>
            {steps.map((row, index) => (
              <React.Fragment key={row.rowKey}>
                {index > 0 ? row.number === steps[index - 1].number + 1
                  ? <ArrowRightOutlined aria-label="下一环节" />
                  : <Text type="secondary">间隔</Text> : null}
                <button type="button" className="erp-dev-chain-audit__node" aria-pressed={row.rowKey === activeKey} onClick={() => inspect(row)}>
                  <span><Text type="secondary">{row.responsibleRole || '岗位未记录'}</Text>
                    {row.status === 'passed' ? <span className="erp-dev-chain-audit__passed"><CheckCircleFilled /> 通过</span> : <ChainAuditState status={row.status} />}
                  </span>
                  <strong>{row.label.startsWith(row.responsibleRole) && row.label.length > row.responsibleRole.length ? row.label.slice(row.responsibleRole.length) : row.label}</strong>
                  <span className="erp-dev-chain-audit__node-result">{observations?.[row.key]?.summary || row.observed || '暂无执行读回'}</span>
                </button>
              </React.Fragment>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

function ChainSteps({ controlsHost, headingRef, data, chain, scenario, status, keyword, stepKey, stepFocus, updateQuery, selectChain, graph, showFiles, focusChain }) {
  const reading = useDevTestingReading()
  const narrow = Grid.useBreakpoint().md === false
  const scope = useMemo(() => filterChainAuditSteps(data.report, { chain, keyword, scenarioStepKeys: scenario?.stepKeys }), [data.report, chain, keyword, scenario])
  const exceptions = scope.filter((row) => matchesChainAuditStatus(row, 'review'))
  const counts = Object.groupBy(exceptions, (row) => row.status)
  const sequence = status === 'all' ? scope : scope.filter((row) => matchesChainAuditStatus(row, status))
  const rows = stepKey ? sequence.filter((item) => item.key === stepKey) : sequence
  const pagination = useWorkbenchPagination(rows.length, JSON.stringify([data.batch, chain, scenario?.kind, status, keyword, stepKey]))
  const previousChain = new Map(rows.map((row, index) => [row.rowKey, rows[index - 1]?.chainKey]))
  const selectedChain = data.report.chains.find((item) => item.key === chain)
  const pageStart = (pagination.current - 1) * pagination.pageSize
  const visibleRows = graph ? rows : rows.slice(pageStart, pageStart + pagination.pageSize)
  const focusedStep = visibleRows.find(({ key, chainKey }) => key === stepFocus && (!focusChain || focusChain === chainKey))
    || visibleRows.find(({ status }) => status !== 'passed')
    || visibleRows.find((row, index) => row.chainKey !== visibleRows[index + 1]?.chainKey)
    || visibleRows[0]
  const inspect = (row) => {
    updateQuery({ stepFocus: row.key, focusChain: row.chainKey }, true)
  }
  const handoff = stepKey && selectedChain && rows.length === 1 ? focusedStep : null
  const showChainLabel = chain === 'all'
  const hasIdentifiers = data.report.request_id || data.report.trace_id || scope.some((row) => row.request_id || row.trace_id)
  const showSearch = !graph || keyword || data.report.scope.stepCount > 10 || exceptions.length > 0 || hasIdentifiers
  const stepLabel = (row) => `${row.number}. ${row.label}`
  const controls = (
    <>
      {!handoff ? <Segmented aria-label="结果展示方式" value={graph ? 'flow' : 'table'} options={[{ value: 'flow', label: '交接图' }, { value: 'table', label: '读回对照表' }]} onChange={(value) => updateQuery({ layout: value })} /> : null}
      {data.report.chains.length > 1 || chain !== 'all' ? (
        <FixedFilterPicker
          className="erp-dev-chain-audit__chain-picker"
          label="实测链路"
          placeholder="本批未记录所选链路"
          emptyLabel="全部链路"
          options={data.report.chains.map((item) => {
            const first = item.steps.find((step) => step.status !== 'passed')
            return { value: item.key, selectedLabel: item.label, label: first ? `${item.label} · ${CHAIN_AUDIT_STATES[first.status].label} · ${first.label}` : item.label }
          })}
          value={chain === 'all' ? undefined : chain}
          onChange={selectChain}
        />
      ) : null}
      {(!handoff && showSearch) || keyword || status !== 'all' ? (
        <>
          <SearchInput
            allowClear
            placeholder="搜链路或环节"
            searchHint={hasIdentifiers ? '可搜索链路、环节、岗位、实际读回、请求号或调用链 ID' : '可搜索链路、环节、岗位或实际读回'}
            aria-label="搜索链路、环节、岗位或实际读回"
            value={keyword}
            onSearch={(value) => updateQuery({ q: value || null, chainQuery: null })}
          />
          {exceptions.length || status !== 'all' ? (
            <FilterChipGroup
              allowClear
              emptyValue="all"
              aria-label="筛选步骤结果"
              value={status}
              options={[
                { value: 'all', label: '全部结果' },
                { value: 'review', label: `待复验 ${exceptions.length}` },
                ...Object.entries(CHAIN_AUDIT_STATES).filter(([key]) => counts[key] || status === key)
                  .map(([value, item]) => ({ value, label: `${item.label} ${value === 'passed' ? scope.length - exceptions.length : counts[value]?.length || 0}` })),
              ]}
              onChange={(value) => updateQuery({ status: value === 'all' ? null : value })}
            />
          ) : null}
        </>
      ) : null}
      {stepKey ? <ToolbarButton onClick={() => updateQuery({ step: null, stepFocus: handoff?.key })}>{handoff ? '查看同批步骤' : '取消交接定位'}</ToolbarButton> : null}
      {scenario ? <ToolbarButton onClick={() => updateQuery({ scenario: null, step: null, stepFocus: null })}>查看整条链路</ToolbarButton> : null}
    </>
  )
  return (
    <div className="erp-dev-chain-audit__deck" data-split={!handoff}>
      <div className="erp-dev-chain-audit__steps-content">
        {!reading && controlsHost && createPortal(controls, controlsHost)}
        {!handoff && (selectedChain || keyword || status !== 'all' || data.report.scope.stepCount > 10) ? <Text type="secondary">{rows.length} 个步骤</Text> : null}
        <h2 tabIndex={-1} ref={headingRef} className={selectedChain ? undefined : 'erp-dev-chain-audit__sr'}>{selectedChain ? `${selectedChain.label} · 步骤` : chain === 'all' ? '全部链路步骤' : '未匹配到链路'}</h2>
        {stepKey && !data.report.chains.some((item) => (chain === 'all' || item.key === chain) && item.steps.some((step) => step.key === stepKey)) ? (
          <Alert type="warning" showIcon message={missingStepMessage} />
      ) : null}
        {selectedChain && scenario?.unavailable ? (
          <Alert type="warning" showIcon message="所选批次没有这项场景的定义，请查看整条链路核对原始结果。" />
      ) : null}
        {selectedChain && scenario && !scenario.unavailable && !selectedChain.steps.some((step) => scenario.stepKeys.includes(step.key)) ? (
          <Alert type="warning" showIcon message="所选批次没有记录这项场景的步骤。" />
      ) : null}
        {chain !== 'all' && !selectedChain ? (
          <Alert type="warning" showIcon message="所选批次没有这条链路" />
      ) : null}
        {handoff ? (
          <section className="erp-dev-chain-audit__handoff" aria-label="本批交接路径">
            {sequence.length > 1 ? (
              <WorkbenchStepStrip
                label="本批相邻环节"
                value={handoff.key}
                items={sequence.map((item) => ({
                key: item.key,
                number: item.number,
                status: item.status,
                title: `${item.number}. ${item.label} · ${CHAIN_AUDIT_STATES[item.status]?.label || '未证明'}`,
              }))}
                onChange={(key) => updateQuery({ step: key, stepFocus: reading ? key : null }, true)}
              />
          ) : null}
            <div className="erp-dev-chain-audit__path" aria-live="polite">
              <div><Text type="secondary">来源</Text><strong>{handoff.fromLabel}</strong></div>
              <ArrowRightOutlined aria-hidden="true" />
              <div><Text type="secondary">{handoff.responsibleRole}</Text><strong>{handoff.number}. {handoff.label}</strong></div>
              <ArrowRightOutlined aria-hidden="true" />
              <div><Text type="secondary">登记去向</Text><strong>{handoff.toLabel}</strong></div>
            </div>
            {renderStepDetails(handoff, data, { withPath: true })}
          </section>
      ) : (
        graph ? <ChainRoutes observations={data.execution?.observations} rows={rows} inspect={inspect} activeKey={focusedStep?.rowKey} showChainLabel={showChainLabel} /> : <Table
          key={JSON.stringify([data.batch, chain, scenario?.kind, status, keyword, stepKey])}
          className="erp-dev-chain-audit__steps"
          rowKey="rowKey"
          dataSource={rows}
          onRow={(row) => ({
            ...recordRowAction(() => inspect(row), { popup: false, title: '查看环节读回' }),
            'aria-current': row.rowKey === focusedStep?.rowKey || undefined,
          })}
          rowClassName={(row) => row.rowKey === focusedStep?.rowKey ? 'erp-dev-chain-audit__chosen' : ''}
          pagination={pagination}
          tableLayout="fixed"
          columns={narrow ? [{
            title: '环节与实际读回',
            key: 'summary',
            render: (_, row) => (
              <div className="erp-dev-chain-audit__compact">
                <WorkbenchToolbar tools={<ChainAuditState status={row.status} />}>
                  {showChainLabel ? row.chainLabel : null}
                  <Text type="secondary">{row.responsibleRole || '岗位未记录'}</Text>
                </WorkbenchToolbar>
                {stepLabel(row)}
                <span className="erp-dev-chain-audit__readback">{row.observed || '暂无执行读回'}</span>
              </div>
            ),
          }] : [
            ...(showChainLabel ? [{
              title: '链路',
              key: 'chain',
              width: '18%',
              render: (_, row, index) => index > 0 && previousChain.get(row.rowKey) === row.chainKey
                ? <span aria-label={row.chainLabel}>↳</span>
                : row.chainLabel,
            }] : []),
            { title: '岗位', dataIndex: 'responsibleRole', width: '12%', render: (value) => value || '未记录' },
            { title: '环节', key: 'step', width: '22%', render: (_, row) => stepLabel(row) },
            { title: '实际读回', dataIndex: 'observed', render: (observed) => <span className="erp-dev-chain-audit__readback">{observed || '暂无执行读回'}</span> },
            { title: '结果', dataIndex: 'status', width: 86, render: (value) => <ChainAuditState status={value} /> },
          ]}
        />
      )}
        {selectedChain && focusedStep && !handoff && !graph ? (
          <WorkbenchSection aria-label="所选链路执行轨迹">
            <DevRecordPlayback
              label="所选链路执行轨迹"
              items={rows.map((row, index) => ({
              key: row.key,
              label: `${row.number}. ${row.label}`,
              evidence: <ChainAuditState status={row.status} />,
              disconnected: index > 0 && rows[index - 1].number + 1 !== row.number,
            }))}
              value={focusedStep.key}
              onChange={(key) => {
                const nextPage = Math.floor(rows.findIndex((row) => row.key === key) / pagination.pageSize) + 1
                if (nextPage !== pagination.current) pagination.onChange(nextPage, pagination.pageSize)
                updateQuery({ stepFocus: key, focusChain: chain }, true)
              }}
            />
          </WorkbenchSection>
      ) : null}
      </div>
      {!reading && !handoff ? <StepInspector rows={visibleRows} inspect={inspect} row={focusedStep} data={data} showFiles={showFiles} /> : null}
      {selectedChain ? <ChainAuditEvidenceLinks data={data} items={selectedChain.evidence} /> : null}
    </div>
  )
}

export default function DevBusinessChainAuditPage() {
  const { state: navigationState } = useLocation()
  const mobileMenuTrigger = useOutletContext()
  const [searchParams, setSearchParams] = useDevTestingReportSearch()
  const reading = useDevTestingReading()
  const [revision, setRevision] = useState(0)
  const [catalog, setCatalog] = useState({
    loading: true,
    batches: [],
    error: '',
  })
  const [loaded, setLoaded] = useState({
    batch: '',
    loading: true,
    data: null,
    error: '',
  })
  const requestedBatch = searchParams.get('batch') || ''
  const chain = searchParams.get('chain') || 'all'
  const scenarioKind = searchParams.get('scenario')
  const stepKey = searchParams.get('step') || ''
  const stepFocus = searchParams.get('stepFocus') || ''
  const scoped = chain !== 'all' && Boolean(stepKey || scenarioKind)
  const [requestedEvidence, ...extraEvidence] = searchParams.getAll('purchaseEvidence')
  const purchaseEvidence = chain === PURCHASE_INBOUND_CHAIN && stepKey === PURCHASE_INBOUND_STEP
    && extraEvidence.length === 0 && PURCHASE_INBOUND_EVIDENCE_FILES.includes(requestedEvidence) ? requestedEvidence : ''
  const purchaseIndexMissing = purchaseEvidence && catalog.batches.some((item) => (
    item.status === 'ready' && item.chainKeys?.includes(chain) && !Array.isArray(item.purchaseInboundEvidence)
  ))
  const batches = scoped
    ? catalog.batches.filter((item) => item.id === requestedBatch || (
      item.chainKeys?.includes(chain) && (!purchaseEvidence || item.purchaseInboundEvidence?.includes(purchaseEvidence))
    ))
    : catalog.batches
  const batch = searchParams.get('batch') === '' ? '' :
    requestedBatch ||
    batches.find((item) => item.status === 'ready')?.id ||
    batches[0]?.id ||
    ''
  const view = resolveChainAuditView(searchParams)
  const status = searchParams.get('status') === 'review' || Object.hasOwn(CHAIN_AUDIT_STATES, searchParams.get('status'))
    ? searchParams.get('status')
    : 'all'
  const keyword = searchParams.get('q') || searchParams.get('chainQuery') || ''
  const detail = searchParams.get('details')
  const graph = searchParams.get('layout') === 'flow' || (!searchParams.has('layout') &&
    loaded.batch === batch && loaded.data?.report.scope.stepCount <= 10 &&
    !loaded.data?.files.some((file) => file.path === 'test-results.json'))
  const linked = searchParams.get('view') === 'evidence' && chain !== 'all' && stepKey
  useEffect(() => {
    if (!batch || searchParams.get('batch') === batch) return
    // 异步目录读回时可能已经切换了工具，不能把新地址改回旧批次。
    if (!reading && window.location.pathname.replace(/\/+$/u, '') !== DEV_BUSINESS_CHAIN_AUDIT_ROUTE) return
    const next = new URLSearchParams(searchParams)
    next.set('batch', batch)
    setSearchParams(next, { replace: true, state: navigationState })
  }, [batch, reading, searchParams, setSearchParams, navigationState])
  const updateQuery = (patch, replace = false) => {
    // 连续操作时地址先于视图更新，按已生效的选择合并，避免带回刚取消的定位。
    if (!reading && window.location.pathname.replace(/\/+$/u, '') !== DEV_BUSINESS_CHAIN_AUDIT_ROUTE) return
    const next = new URLSearchParams(reading ? searchParams : window.location.search)
    const previous = next.toString()
    if (patch.stepFocus === null || ['status', 'q', 'scenario'].some((field) => field in patch)) next.delete('focusChain')
    if (batch && !next.has('batch')) next.set('batch', batch)
    Object.entries(patch).forEach(([key, value]) =>
      value == null ? next.delete(key) : next.set(key, value)
    )
    if (next.get('chain') !== PURCHASE_INBOUND_CHAIN || next.get('step') !== PURCHASE_INBOUND_STEP) next.delete('purchaseEvidence')
    if (next.toString() !== previous) {
      setSearchParams(next, { replace, preventScrollReset: true, state: navigationState })
    }
  }
  const batchFocus = useReportPanelFocus(Boolean(detail))
  const openDetail = (details, trigger) => {
    if (trigger && !detail) batchFocus.remember(trigger)
    updateQuery({ details }, Boolean(detail))
  }
  const closeDetail = () => {
    batchFocus.close()
    updateQuery({ details: null }, true)
  }
  // 明确从单项回执切到步骤时，原按钮会卸载。普通筛选仍留在操作区。
  const focusSteps = useRef(false)
  const showBatchSteps = () => {
    focusSteps.current = true
    updateQuery(reading ? { purchaseEvidence: null, stepFocus: stepKey }
      : linked ? { view: null, step: null, stepFocus: stepKey } : { purchaseEvidence: null })
  }
  const focusStepHeading = (node) => {
    if (node && focusSteps.current) {
      focusSteps.current = false
      node.focus({ preventScroll: true })
    }
  }
  const selectChain = (key) => {
    updateQuery({ chain: key || null, scenario: null, step: null, stepFocus: null })
  }

  useEffect(() => {
    const controller = new AbortController()
    setCatalog((previous) => ({ ...previous, loading: true, error: '' }))
    readChainVerificationBatches({ signal: controller.signal })
      .then((batches) => {
        if (!controller.signal.aborted) {
          setCatalog({ batches, loading: false, error: '' })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCatalog((previous) => ({
            ...previous,
            loading: false,
            error: '链路批次目录读取失败',
          }))
        }
      })
    return () => controller.abort()
  }, [revision])

  useEffect(() => {
    if (!batch) return undefined
    const controller = new AbortController()
    setLoaded({ batch, loading: true, data: null, error: '' })
    readChainAuditReport({ batch, signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setLoaded({ batch, loading: false, data, error: '' })
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setLoaded({ batch, loading: false, data: null, error: error.status === 404 ? '报告或证据文件不存在' : '链路报告读取失败，请核对批次与证据清单' })
        }
      })
    return () => controller.abort()
  }, [batch, revision])

  const data = loaded.batch === batch ? loaded.data : null
  const scenario = useMemo(
    () => findChainAuditScenario(data?.report, chain, scenarioKind),
    [data, chain, scenarioKind]
  )
  const error = loaded.batch === batch ? loaded.error : ''
  const report = !catalog.error ? data?.report : null
  const run = report && describeChainAuditRun(data)
  const batchPicker = batches.length > 1 || (!batch && batches.length) || (batch && !batches.some((item) => item.id === batch)) ? (
    <Select
      aria-label="实跑批次"
      value={batch || undefined}
      loading={catalog.loading}
      placeholder="选择实跑批次"
      className="erp-dev-chain-audit__batch-select"
      options={batches.map((item) => ({ value: item.id, label: `${item.generatedAt ? formatTime(item.generatedAt).slice(5, -3) : item.id}${item.title ? ` · ${item.title}` : ''}${item.status === 'invalid' ? ' · 报告不完整' : ''}`, title: item.id }))}
      onChange={(value) => updateQuery({ batch: value ?? '', ...(scoped ? {} : { chain: null }), q: null, chainQuery: null, status: null, stepFocus: null })}
    />
  ) : null
  const header = (
    <DevPageHeader
      className="erp-dev-testing-header erp-dev-chain-audit-header"
      title={(
        <div className="erp-dev-testing-header__copy">
          {mobileMenuTrigger}
          <Title level={1}>{resolveDevWorkspaceTool(DEV_BUSINESS_CHAIN_AUDIT_ROUTE).tool.label}</Title>
        </div>
      )}
    />
  )
  const relatedCapabilities = <ChainCapabilityLinks chainKey={chain} fromLabel="链路实测报告" report />
  const [controlsHost, setControlsHost] = useState(null)
  const limits = report ? [...new Set([...report.coverageLimits, ...report.scope.notIncluded].filter(Boolean))] : []
  const inspectRun = Boolean(report && ['report', 'definitions', 'files'].includes(detail))
  const batchDetails = inspectRun ? (
    <div className="erp-dev-chain-audit erp-dev-chain-audit__stack">
      <WorkbenchToolbar>
        <ToolbarButton onClick={() => openDetail('report')} aria-pressed={detail === 'report'}>运行信息</ToolbarButton>
        <ToolbarButton onClick={() => openDetail('files')} aria-pressed={detail === 'files'}>完整回执</ToolbarButton>
        <ToolbarButton onClick={() => openDetail('definitions')} aria-pressed={detail === 'definitions'}>定义与覆盖</ToolbarButton>
      </WorkbenchToolbar>
      {detail === 'files' ? <DevChainAuditEvidence data={data} /> : <ChainReportContext data={data} chain={chain} definitions={detail === 'definitions'} />}
    </div>
  ) : null
  const feedback = (
    <>
      {catalog.error ? <Alert type="error" showIcon message={catalog.error} description="目录读取失败，已停止展示上次报告。可点击重读链路实测。" /> : null}
      {!catalog.error && error ? <Alert type="error" showIcon message={error} description="未将缺失或损坏的报告判为通过。" /> : null}
      {!catalog.error && !batch && !catalog.loading ? (
        purchaseIndexMissing ? (
          <Alert type="warning" showIcon message="当前报告服务缺少采购回执索引。重载开发服务后可查阅该项回执。" />
        ) : (
          <Empty description={batches.length ? '请选择实跑批次' : purchaseEvidence ? '尚未采集所选采购入库用例的回执。' : scoped ? '尚未采集所选链路的实测报告。' : '尚未采集链路实测报告。'} />
        )
      ) : null}
      {!catalog.error && !error && ((catalog.loading && !batch) || (batch && !data)) ? <Spin aria-label="正在读取链路报告" /> : null}
    </>
  )
  const purchaseReceipt = report && purchaseEvidence ? (
    <div>
      {listPurchaseInboundEvidence(report, data.files).includes(purchaseEvidence)
        ? <PurchaseInboundEvidence key={`${batch}:${purchaseEvidence}`} data={data} file={purchaseEvidence} showBatchContext />
        : <Empty description="所选批次未登记这项采购入库回执。" />}
    </div>
  ) : null
  if (reading) {
    return (
      <EvidenceReader batch={report && batch} scope={searchParams.toString()}>
        <section className="erp-dev-chain-audit erp-dev-chain-audit--reading" aria-label="本批交接路径">
          <DevPageRefresh local label="重读链路实测" onClick={() => setRevision((value) => value + 1)} loading={catalog.loading} />
          {batchPicker}
          {feedback}
          {run && <strong>{run.scope} · {run.result} · {run.environment}</strong>}
          {purchaseReceipt && <WorkbenchToolbar><ToolbarButton onClick={showBatchSteps}>查看同批链路步骤</ToolbarButton></WorkbenchToolbar>}
          {report && (purchaseReceipt || (stepFocus && stepKey ? (
            <section aria-label="步骤明细">
              <ChainSteps headingRef={focusStepHeading} data={data} chain={chain} scenario={scenario} status={status} keyword={keyword} stepKey={stepKey} stepFocus={stepFocus} updateQuery={updateQuery} />
            </section>
          ) : <LinkedStepEvidence data={data} chainKey={chain} stepKey={stepKey} />))}
        </section>
      </EvidenceReader>
    )
  }
  const content = (
    <section className="erp-dev-chain-audit" aria-label="本批执行" data-dev-chain-audit>
      <DevPageRefresh label="重读链路实测" onClick={() => setRevision((value) => value + 1)} loading={catalog.loading} />
      {(report || batchPicker) && (
        <WorkbenchToolbar surface className="erp-dev-chain-audit__toolbar">
          <DevReadingReturn ready={!catalog.loading && (!batch || !loaded.loading)} />
          {batchPicker}
          {report && !linked && !purchaseEvidence && view !== 'findings' && <div className="erp-workbench-toolbar__controls" ref={setControlsHost} />}
          {run?.changed && <ToolbarButton aria-haspopup="dialog" onClick={(event) => openDetail('definitions', event.currentTarget)}>查看定义变化</ToolbarButton>}
          {report && (linked || purchaseEvidence) ? (
            <ToolbarButton onClick={showBatchSteps}>{linked ? '查看同批步骤' : '查看同批链路步骤'}</ToolbarButton>
          ) : null}
          {report ? <ToolbarButton icon={<CodeOutlined />} aria-haspopup="dialog" onClick={(event) => openDetail('report', event.currentTarget)}>运行信息</ToolbarButton> : null}
        </WorkbenchToolbar>
      )}
      <WorkbenchSurface
        data-workbench-empty={!report && !batchPicker ? true : undefined}
      >
        {report && (
          <div className="erp-dev-chain-audit__identity">
            <strong>{run.changed && <WarningOutlined aria-hidden="true" />} {run.scope}</strong>
            <div className="erp-dev-chain-audit__result">
              <Text type={run.failed ? 'danger' : undefined} strong={!run.passed}>本批 · {run.result}</Text>
              <Text type={run.verified ? 'secondary' : undefined} strong={!run.verified}>{run.environment}</Text>
            </div>
          </div>
        )}
        {scenario ? <Text type="secondary">验收场景：{scenario.label}</Text> : null}
        {feedback}
        <div className="erp-dev-chain-audit__content">
          <AppPanel title="批次资料" sidePanel={{ purpose: 'audit-batch' }} open={inspectRun} onClose={closeDetail} afterOpenChange={batchFocus.afterOpenChange} destroyOnHidden>
            {batchDetails}
          </AppPanel>
          {report && view !== 'findings' ? (
            <div className="erp-dev-chain-audit__stack">
              {linked ? (
                <LinkedStepEvidence data={data} chainKey={chain} stepKey={stepKey} freshness={run.version} />
              ) : purchaseEvidence ? <>{purchaseReceipt}{relatedCapabilities}</> : (
                <section aria-label="步骤明细">
                  <ChainSteps headingRef={focusStepHeading} controlsHost={controlsHost} key={batch} graph={graph} focusChain={searchParams.get('focusChain')} showFiles={(event) => openDetail('files', event.currentTarget)} selectChain={selectChain} data={data} chain={chain} scenario={scenario} status={status} keyword={keyword} stepKey={stepKey} stepFocus={stepFocus} updateQuery={updateQuery} />
                  {relatedCapabilities}
                </section>
              )}
              {report.findings.length ? (
                <section className="erp-dev-chain-audit__overview">
                  <h3>{report.findings.length} 项发现与复验依据</h3>
                  <ChainAuditFindings data={data} />
                  <AuditSection title="阻断路径图"><ChainAuditDiagram diagram={report.diagrams?.failure} label="报告记录的异常阻断路径" /></AuditSection>
                </section>
              ) : null}
            </div>
          ) : null}
          {report && view === 'findings' ? (
            <>
              <ChainAuditFindings data={data} />
              <AuditSection title="阻断路径图"><ChainAuditDiagram diagram={report.diagrams?.failure} label="报告记录的异常阻断路径" /></AuditSection>
            </>
          ) : null}
          {limits.length ? <div className="erp-dev-chain-audit__boundary">{limits.join(' · ')}</div> : null}
        </div>
      </WorkbenchSurface>
    </section>
  )

  return (
    <EvidenceReader batch={report && batch} scope={searchParams.toString()}>
      {header}
      <main className="erp-dev-testing-shell">{content}</main>
    </EvidenceReader>
  )
}
