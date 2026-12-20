import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Grid,
  Spin,
  Tag,
  Typography,
} from 'antd'
import { useLocation, useOutletContext } from 'react-router-dom'
import { ArrowRightOutlined, ReloadOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import { useDevTestingReading, useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'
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
import { WorkbenchStepStrip, WorkbenchFacts, WorkbenchReading, WorkbenchSection, WorkbenchSurface, WorkbenchToolbar, useWorkbenchDrawerFocus } from '../components/WorkbenchPattern.jsx'
import WorkbenchRecordList from '../components/WorkbenchRecordList.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import { DEV_BUSINESS_CHAIN_AUDIT_ROUTE } from '../config/devRoutes.mjs'
import { resolveDevWorkspaceTool } from '../config/devWorkspaceTools.mjs'
import Select from '@/common/components/select/AppSelect'
import Drawer from '@/common/components/drawer/AppDrawer.jsx'
import { DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import Table from '@/common/components/table/AppTable'
import SearchInput from '@/common/components/SearchInput'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { DEV_PAGINATION } from '../config/devPagination.mjs'
import DevTaskNav from '../components/DevTaskNav.jsx'
import DevTimestamp from '../components/DevTimestamp.jsx'
import DevChainScenarioMatrix from '../components/DevChainScenarioMatrix.jsx'
import DevRecordPlayback from '../components/DevRecordPlayback.jsx'
import { DevReadingReturn } from '../components/DevReadingNavigation.jsx'
import { ChainCapabilityLinks } from '../components/DevProductCoreRelations.jsx'
import DevChainAuditEvidence, {
  ChainAuditEvidenceLink,
  ChainAuditEvidenceLinks,
  ChainAuditFindings,
  ChainAuditState,
} from '../components/DevChainAuditEvidence.jsx'
import {
  CHAIN_AUDIT_STATES,
  CHAIN_DEFINITION_STATES,
  CHAIN_AUDIT_TABS,
  PURCHASE_INBOUND_EVIDENCE_FILES,
  buildChainAuditDiagram,
  chainAuditArtifactURL,
  describeChainAuditResult,
  filterChainAuditSteps,
  findChainAuditScenario,
  listPurchaseInboundEvidence,
  resolveChainAuditView,
} from '../config/devBusinessChainAudit.mjs'
import { readChainAuditReport, readChainVerificationBatches } from '../config/devBusinessChainVerification.mjs'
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
          ? '当前连接无法读取开发工作台报告'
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

function renderStepDetails(row, data) {
  const hasPurchaseReplay = row.chainKey === PURCHASE_INBOUND_CHAIN && row.key === PURCHASE_INBOUND_STEP
    && listPurchaseInboundEvidence(data.report, data.files).includes(PURCHASE_INBOUND_REPLAY_FILE)
  return (
    <>
      {hasPurchaseReplay ? <PurchaseInboundEvidence key={data.batch} data={data} file={PURCHASE_INBOUND_REPLAY_FILE} /> : null}
      <dl className="erp-dev-chain-audit__details">
        <dt>本批结果</dt>
        <dd><ChainAuditState status={row.status} /></dd>
        <dt>执行读回</dt>
        <dd>{row.observed || '该步骤暂无执行读回。'}</dd>
        <dt>岗位</dt>
        <dd>{row.responsibleRole}</dd>
        <dt>证据层级</dt>
        <dd>{row.level}</dd>
        <dt>交接</dt>
        <dd>{row.fromLabel} → {row.toLabel}</dd>
        {[
          ['preconditions', '前置条件'],
          ['actions', '登记动作'],
          ['results', '预期结果'],
          ['facts', '事实边界'],
        ].map(([key, label]) => (
          <React.Fragment key={key}>
            <dt>{label}</dt>
            <dd>{row[key].join('；')}</dd>
          </React.Fragment>
        ))}
      </dl>
      {row.evidence?.length ? <ChainAuditEvidenceLinks data={data} items={row.evidence} /> : null}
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
          <span>{freshness}</span>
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

function AuditSection({ title, children }) {
  return (
    <section className="erp-dev-reading-section">
      <h3>{title}</h3>
      {children}
    </section>
  )
}

const PURCHASE_EVIDENCE_DETAILS = {
  [PURCHASE_INBOUND_REPLAY_FILE]: {
    title: '采购入库重复确认',
    assertions: '重复确认断言',
    download: '下载重复确认原始回执',
    normalize: normalizePurchaseInboundReplayEvidence,
    buildSteps: purchaseInboundReplaySteps,
  },
  [PURCHASE_INBOUND_RECOVERY_FILE]: {
    title: '采购入库响应丢失恢复',
    assertions: '响应丢失恢复断言',
    download: '下载响应丢失恢复原始回执',
    normalize: normalizePurchaseInboundRecoveryEvidence,
    buildSteps: purchaseInboundRecoverySteps,
  },
}

function PurchaseInboundEvidence({ data, file, showBatchContext = false }) {
  const { batch, report } = data
  const { sourceCommit } = report.scope
  const { title, assertions, download, normalize, buildSteps } = PURCHASE_EVIDENCE_DETAILS[file]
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
          <div className="erp-dev-tool-table-wrap">
            <table className="erp-dev-chain-audit__replay-assertions" data-table-lines="appearance" aria-label={assertions}>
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
            </table>
          </div>
          {isReplay ? (
            <AuditSection title="执行时序">
              <DiagramViewer chart={buildPurchaseInboundReplaySequence(evidence)} label="采购入库重复确认实测时序" showSourceOnError={false} />
            </AuditSection>
          ) : null}
          {evidence.ledger.length ? (
            <div className="erp-dev-tool-table-wrap">
              <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="库存流水">
                <thead><tr><th>流水编号</th><th>方向</th><th>数量</th><th>来源</th></tr></thead>
                <tbody>
                  {evidence.ledger.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{row.id}</th>
                      <td>{row.direction === 1 ? '入库' : '出库'}</td>
                      <td>{row.quantity} {evidence.unitName || '件'}</td>
                      <td>{row.sourceType || '未记录'}{row.sourceID != null ? ` #${row.sourceID}` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p>未取得库存流水行。</p>}
          {evidence.logs.length ? (
            <div className="erp-dev-tool-table-wrap">
              <table className="erp-dev-tool-table" data-table-lines="appearance" aria-label="匹配请求日志">
                <thead><tr><th>操作</th><th>请求编号</th><th>业务返回码</th><th>Trace ID</th></tr></thead>
                <tbody>
                  {evidence.logs.map((log) => (
                    <tr key={log.requestID}>
                      <th scope="row">{!isReplay || log.requestID === evidence.firstRequestID ? '首次确认' : '再次确认'}</th>
                      <td><code>{log.requestID}</code></td>
                      <td>{log.code}</td>
                      <td><code>{log.traceID}</code></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p>未取得匹配请求日志。</p>}
        </>
      ) : null}
      <ChainAuditEvidenceLink data={data} file={file} label={download} />
    </section>
  )
}

function ChainReportContext({ data, chain }) {
  const { report } = data
  const comparison = data.definitionComparison
  return (
    <div className="erp-dev-chain-audit__stack">
      <p className="erp-dev-chain-audit__verdict">{report.verdict}</p>
      <WorkbenchFacts
        items={[
        { label: '批次', value: <code>{data.batch}</code> },
        { label: '生成时间', value: formatTime(report.generatedAt) },
        { label: '客户与配置', value: report.scope.customer },
        { label: '数据环境', value: report.scope.data },
        { label: '受测版本', value: <code>{report.scope.sourceCommit}</code> },
        { label: '当前工作区版本', value: <span><code>{data.currentRepository?.commit || '未知'}</code>{data.currentRepository?.dirty ? '（有未提交改动）' : ''}</span> },
        { label: '步骤结果', value: Object.entries(report.metrics.stepStates).map(([status, count]) => `${CHAIN_AUDIT_STATES[status]?.label || status} ${count}`).join(' · ') },
        { label: '执行方式', value: report.scope.mode },
        ]}
      />
      <Text type="secondary">结果仅反映所选批次；提交相同仍不证明完整工作区匹配，也不代表客户验收。</Text>
      <AuditSection title="执行路径与定义核对">
        <section className="erp-dev-chain-audit__section">
          <h2>本批次链路与结果</h2>
          <ChainAuditDiagram
            diagram={data.definitionDiagram || report.diagrams?.overview}
            label={
              data.definitionDiagram
                ? '执行时业务链定义与结果'
                : '历史报告业务路径'
            }
          />
          {data.definitionDiagram ? (
            <Text type="secondary">执行时定义与本批次结果；连线不代表逐单流转。</Text>
          ) : null}
          <p>
            <strong>终点：</strong>
            {report.scope.terminal}
          </p>
          <section>
            <h3>同源读回样本</h3>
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
          </section>
        </section>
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
      </AuditSection>
      <DevChainScenarioMatrix data={data} chainKey={chain} />
      <section className="erp-dev-chain-audit__limits">
        <h3>覆盖边界</h3>
        <ul>{report.coverageLimits.map((limit) => <li key={limit}>{limit}</li>)}</ul>
        <p>范围外：{report.scope.notIncluded.join('；')}</p>
      </section>
    </div>
  )
}

function ChainRun({ data, evidenceStatus, findingsAction }) {
  const { execution, report } = data
  const verified = execution?.status === 'verified'
  const gap = execution?.status === 'unverified' ? '运行回执未能核验' : '运行回执未登记'
  const runDetails = (
    <details className="erp-dev-chain-audit__overview">
      <summary>批次与运行命令</summary>
      <WorkbenchFacts items={[
        { label: '批次', value: <code>{data.batch}</code> },
        { label: '批次开始', value: <DevTimestamp value={verified ? execution.startedAt : null} missing="待证明" /> },
        { label: verified ? '批次结束' : '报告生成', value: <DevTimestamp value={verified ? execution.finishedAt : report.generatedAt} /> },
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
    </details>
  )
  return (
    <WorkbenchSection flat aria-label="本批执行">
      <WorkbenchToolbar tools={runDetails}>
        <WorkbenchFacts items={[
          { label: '结果', value: <strong>{describeChainAuditResult(data)}</strong> },
          { label: '执行环境', value: verified ? execution.environment : gap },
          { label: '证据状态', value: <span className="erp-dev-chain-audit__context" role="status"><span>{evidenceStatus}</span>{findingsAction}</span> },
        ]}
        />
      </WorkbenchToolbar>
    </WorkbenchSection>
  )
}

function ChainResults({ data, chain, keyword, onSearch, onSelect, searchRef, compact }) {
  if (compact) {
    return (
      <Select
        ref={searchRef}
        showSearch
        optionFilterProp="label"
        className="erp-dev-chain-audit__chain-picker"
        aria-label="切换实测链路"
        allowClear={false /* 不可清空：执行路径需要对应一条已登记的链路。 */}
        options={data.report.chains.map((item) => ({ value: item.key, label: item.label }))}
        value={chain}
        onChange={onSelect}
      />
    )
  }
  const query = keyword.trim().toLocaleLowerCase()
  const matches = data.report.chains.filter(({ label }) => label.toLocaleLowerCase().includes(query))
  return (
    <div className="erp-dev-chain-audit__results">
      <SearchInput
        ref={searchRef}
        allowClear
        value={keyword}
        maxLength={120}
        placeholder="搜链路名称"
        aria-label="查找链路"
        onSearch={onSearch}
      />
      <div className="erp-directory-list">
        {matches.map((row) => {
          const firstUnpassed = row.steps.find((step) => step.status !== 'passed')
          const statusID = `chain-audit-status-${row.key}`
          const firstUnpassedID = firstUnpassed ? `chain-audit-first-${row.key}` : undefined
          return (
            <DirectoryItem key={row.key} className="erp-directory-item--stacked" aria-label={row.label} aria-describedby={[statusID, firstUnpassedID].filter(Boolean).join(' ')} aria-current={chain === row.key ? 'true' : undefined} onClick={() => onSelect(row.key)}>
              <span className="erp-dev-chain-audit__chain-name"><span>{row.label}</span><span id={statusID}><ChainAuditState status={row.status} /></span></span>
              {firstUnpassed ? <small id={firstUnpassedID}>{CHAIN_AUDIT_STATES[firstUnpassed.status].label} · {firstUnpassed.label}</small> : null}
            </DirectoryItem>
          )
        })}
      </div>
      {!matches.length ? <Empty description="所选批次没有匹配的链路" /> : null}
    </div>
  )
}

function ChainSteps({ data, chain, compact, scenario, status, keyword, stepKey, stepFocus, updateQuery, headingRef }) {
  const searchRef = useRef(null)
  const drawerFocus = useWorkbenchDrawerFocus()
  const sequence = useMemo(() => filterChainAuditSteps(data.report, {
    chain, status, keyword, scenarioStepKeys: scenario?.stepKeys,
  }), [data.report, chain, scenario, status, keyword])
  const rows = stepKey ? sequence.filter((item) => item.key === stepKey) : sequence
  const [selectedStepID, setSelectedStepID] = useState(null)
  const selectedStep = rows.find(({ rowKey }) => rowKey === selectedStepID)
  const selectedChain = data.report.chains.find((item) => item.key === chain)
  const focusedStep = rows.find(({ key }) => key === stepFocus) || rows.find(({ status }) => status !== 'passed') || rows[0]
  const handoff = stepKey && selectedChain && rows.length === 1 ? focusedStep : null
  const showChainLabel = chain === 'all' && data.report.chains.length > 1
  const openStep = (rowKey, trigger) => {
    drawerFocus.remember(trigger)
    setSelectedStepID(rowKey)
  }
  const closeStep = () => {
    drawerFocus.close()
    setSelectedStepID(null)
  }
  return (
    <div className="erp-dev-chain-audit__steps-content">
      <WorkbenchSurface kind="operations">
        <WorkbenchToolbar
          className="erp-dev-chain-audit__steps-heading"
          tools={(
            <>
              {selectedChain && focusedStep && !handoff ? <a href="#chain-audit-execution-track">执行轨迹</a> : null}
              {stepKey ? <Button size="small" onClick={() => updateQuery({ step: null, stepFocus: handoff?.key })}>{handoff ? '展开步骤清单' : '取消交接定位'}</Button> : null}
              {scenario ? <Button size="small" onClick={() => updateQuery({ scenario: null, step: null, stepFocus: null })}>查看整条链路</Button> : null}
              {chain !== 'all' ? (
                <Button
                  size="small"
                  onClick={() => {
                    updateQuery({ chain: null, scenario: null, step: null, stepFocus: null })
                    if (!window.matchMedia('(max-width: 760px)').matches) searchRef.current?.focus({ preventScroll: true })
                  }}
                >
                  查看全部链路
                </Button>
              ) : null}
            </>
          )}
        >
          <h2 ref={headingRef} tabIndex={-1}>{compact ? `${sequence.length} 个步骤` : selectedChain ? `${selectedChain.label} · 步骤` : '全部链路步骤'}</h2>
          {!handoff ? <Text type="secondary">{rows.length} 个步骤</Text> : null}
        </WorkbenchToolbar>
        {!handoff || keyword || status !== 'all' ? (
          <WorkbenchToolbar className="erp-dev-chain-audit__toolbar">
            <SearchInput ref={searchRef} allowClear placeholder="搜环节、岗位或实际读回" aria-label="搜索环节、岗位或实际读回" value={keyword} onSearch={(value) => updateQuery({ q: value || null })} />
            <FilterChipGroup
              allowClear
              emptyValue="all"
              aria-label="筛选步骤结果"
              value={status}
              options={[{ value: 'all', label: '全部结果' }, { value: 'review', label: '待复验' }, ...Object.entries(CHAIN_AUDIT_STATES).map(([value, item]) => ({ value, label: item.label }))]}
              onChange={(value) => updateQuery({ status: value === 'all' ? null : value })}
            />
          </WorkbenchToolbar>
        ) : null}
      </WorkbenchSurface>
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
              onChange={(key) => updateQuery({ step: key, stepFocus: null }, true)}
            />
          ) : null}
          <div className="erp-dev-chain-audit__path" aria-live="polite">
            <div><Text type="secondary">来源</Text><strong>{handoff.fromLabel}</strong></div>
            <ArrowRightOutlined aria-hidden="true" />
            <div><Text type="secondary">{handoff.responsibleRole}</Text><strong>{handoff.number}. {handoff.label}</strong></div>
            <ArrowRightOutlined aria-hidden="true" />
            <div><Text type="secondary">登记去向</Text><strong>{handoff.toLabel}</strong></div>
          </div>
          <WorkbenchToolbar tools={<Button type="link" aria-haspopup="dialog" onClick={(event) => openStep(handoff.rowKey, event.currentTarget)}>查看步骤证据</Button>}>
            <ChainAuditState status={handoff.status} />
            <Text type="secondary">{handoff.level}</Text>
          </WorkbenchToolbar>
          {handoff.status !== 'passed' && handoff.observed ? <p>{handoff.observed}</p> : null}
        </section>
      ) : (
        <WorkbenchRecordList
          onOpen={(row, trigger) => openStep(row.rowKey, trigger)}
          recordLabel={(row) => row.label}
          actionLabel="查看步骤证据"
          key={JSON.stringify([data.batch, chain, scenario?.kind, status, keyword, stepKey])}
          className="erp-dev-chain-audit__steps"
          rowKey="rowKey"
          dataSource={rows}
          pagination={{ ...DEV_PAGINATION, pageSize: 10, hideOnSinglePage: true }}
          tableLayout="fixed"
          columns={[
            { title: '环节', key: 'step', width: '34%', render: (_, row) => <>{showChainLabel ? <Text type="secondary">{row.chainLabel}</Text> : null}<Button className="erp-dev-chain-audit__step-link" type="link" aria-haspopup="dialog" onClick={(event) => openStep(row.rowKey, event.currentTarget)}>{row.number}. {row.label}</Button></> },
            { title: '结果', dataIndex: 'status', width: 82, render: (value) => <ChainAuditState status={value} /> },
            {
              title: '实际操作与读回',
              dataIndex: 'observed',
              render: (observed, row) => row.status === 'passed' && observed && row.fromLabel && row.toLabel ? (
                <details className="erp-dev-chain-audit__readback" key={row.rowKey}>
                  <summary>{row.fromLabel} → {row.toLabel}</summary>
                  <span>{observed}</span>
                </details>
              ) : observed || '暂无执行读回',
            },
          ]}
        />
      )}
      {selectedChain && focusedStep && !handoff ? (
        <WorkbenchSection id="chain-audit-execution-track" aria-label="所选链路执行轨迹" tabIndex={-1}>
          <DevRecordPlayback
            label="所选链路执行轨迹"
            items={rows.map((row, index) => ({
              key: row.key,
              label: `${row.number}. ${row.label}`,
              evidence: <ChainAuditState status={row.status} />,
              disconnected: index > 0 && rows[index - 1].number + 1 !== row.number,
            }))}
            value={focusedStep.key}
            onChange={(key) => updateQuery({ stepFocus: key }, true)}
          />
          <WorkbenchToolbar tools={<Button type="link" aria-haspopup="dialog" onClick={(event) => openStep(focusedStep.rowKey, event.currentTarget)}>查看步骤证据</Button>}>
            {rows.length > 1 ? <span aria-live="polite">{focusedStep.number}. {focusedStep.label} · {focusedStep.responsibleRole}</span> : null}
          </WorkbenchToolbar>
        </WorkbenchSection>
      ) : null}
      <Drawer title="链路执行步骤" width={900} open={Boolean(selectedStep)} onClose={closeStep} afterOpenChange={drawerFocus.afterOpenChange} destroyOnHidden>
        {selectedStep ? renderStepDetails(selectedStep, data) : null}
      </Drawer>
      {selectedChain ? <ChainAuditEvidenceLinks data={data} items={selectedChain.evidence} /> : null}
    </div>
  )
}

export default function DevBusinessChainAuditPage() {
  const { state: navigationState } = useLocation()
  const mobileMenuTrigger = useOutletContext()
  const narrow = Grid.useBreakpoint().xs
  const [searchParams, setSearchParams] = useDevTestingReportSearch()
  const reading = useDevTestingReading()
  const stepHeading = useRef(null)
  const chainSearch = useRef(null)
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
  const previousChain = useRef(chain)
  useLayoutEffect(() => {
    if (previousChain.current !== 'all' && chain === 'all' && window.matchMedia('(max-width: 760px)').matches) {
      chainSearch.current?.focus({ preventScroll: true })
    }
    previousChain.current = chain
  }, [chain])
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
  const keyword = searchParams.get('q') || ''
  const chainQuery = searchParams.get('chainQuery') || ''
  const linkedOverview = view === 'evidence' && searchParams.get('view') !== 'evidence'
  useEffect(() => {
    if (!batch || searchParams.get('batch') === batch) return
    // 异步目录读回时可能已经切换了工具，不能把新地址改回旧批次。
    if (!reading && window.location.pathname.replace(/\/+$/u, '') !== DEV_BUSINESS_CHAIN_AUDIT_ROUTE) return
    const next = new URLSearchParams(searchParams)
    next.set('batch', batch)
    setSearchParams(next, { replace: true, state: navigationState })
  }, [batch, reading, searchParams, setSearchParams, navigationState])
  const updateQuery = (patch, replace = false) => {
    const next = new URLSearchParams(searchParams)
    if (batch) next.set('batch', batch)
    Object.entries(patch).forEach(([key, value]) =>
      value == null ? next.delete(key) : next.set(key, value)
    )
    if (next.get('chain') !== PURCHASE_INBOUND_CHAIN || next.get('step') !== PURCHASE_INBOUND_STEP) next.delete('purchaseEvidence')
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace, preventScrollReset: true, state: navigationState })
    }
  }
  const selectView = (value) => {
    if (value !== view) updateQuery({ view: value === 'chains' ? null : value, details: null })
  }
  const selectChain = (key) => {
    updateQuery({ chain: key, scenario: null, step: null, stepFocus: null })
    if (window.matchMedia('(max-width: 760px)').matches) {
      stepHeading.current?.focus({ preventScroll: true })
      stepHeading.current?.scrollIntoView({ block: 'start' })
    }
  }
  const openBatchSteps = () => {
    updateQuery({ purchaseEvidence: null })
    window.requestAnimationFrame(() => stepHeading.current?.focus())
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
  const compact = Boolean(narrow && stepKey && !chainQuery && report?.chains.some((item) => item.key === chain))
  const freshness = data?.freshness === 'historical' ? '历史报告' : data?.freshness === 'unknown' ? '受测版本未知' : '版本匹配未证明'
  const definition = data?.definitionComparison?.status === 'changed' ? '定义已变化，需复验' : data?.definitionComparison?.status !== 'unchanged' ? '定义待核对' : ''
  const batchPicker = batches.length > 1 || (!batch && batches.length) || (batch && !batches.some((item) => item.id === batch)) ? (
    <Select
      label="批次"
      aria-label="实跑批次"
      value={batch || undefined}
      loading={catalog.loading}
      placeholder="选择实跑批次"
      className="erp-dev-chain-audit__batch-select"
      options={batches.map((item) => ({ value: item.id, label: `${item.generatedAt ? formatTime(item.generatedAt) : item.id}${item.status === 'invalid' ? ' · 报告不完整' : ''}`, title: item.id }))}
      onChange={(value) => updateQuery({ batch: value ?? '', ...(scoped ? {} : { chain: null }), q: null, status: null, stepFocus: null })}
    />
  ) : null
  const header = reading ? null : (
    <DevPageHeader
      className="erp-dev-testing-header erp-dev-chain-audit-header"
      title={(
        <div className="erp-dev-testing-header__copy">
          {mobileMenuTrigger}
          <SafetyCertificateOutlined className="erp-dev-testing-header__icon" aria-hidden="true" />
          <Title level={1}>{resolveDevWorkspaceTool(DEV_BUSINESS_CHAIN_AUDIT_ROUTE).tool.label}</Title>
        </div>
      )}
    />
  )
  const relatedCapabilities = !reading ? <ChainCapabilityLinks chainKey={chain} fromLabel="链路实测报告" report /> : null
  const ReportBody = reading ? React.Fragment : WorkbenchSurface
  const content = (
    <div className={reading ? 'erp-dev-chain-audit erp-dev-chain-audit--reading' : 'erp-dev-chain-audit'} data-dev-chain-audit>
      <WorkbenchToolbar
        surface={!reading}
        tools={(
          <>
            {!reading ? <DevReadingReturn ready={!catalog.loading && (!batch || !loaded.loading)} /> : null}
            {batchPicker}
            <Button aria-label="重读链路实测" title="重读链路实测" type="text" icon={<ReloadOutlined aria-hidden="true" />} onClick={() => setRevision((value) => value + 1)} loading={catalog.loading} />
          </>
        )}
      >
        <DevTaskNav compact idPrefix="chain-audit" ariaLabel="链路实测报告视图" items={CHAIN_AUDIT_TABS.filter(({ value }) => value !== 'findings')} value={view === 'findings' ? 'chains' : view} onChange={selectView} />
      </WorkbenchToolbar>
      <ReportBody>
        {scenario ? <Text type="secondary">验收场景：{scenario.label}</Text> : null}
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
        {report ? (
          <ChainRun
            data={data}
            evidenceStatus={[freshness, definition].filter(Boolean).join(' · ')}
            findingsAction={report.findings.length && view !== 'findings' ? (
              <Button type="link" onClick={() => updateQuery({ view: null, status: 'review', step: null, stepFocus: null })}>查看待复验步骤</Button>
            ) : null}
          />
        ) : null}
        <div role="tabpanel" id={`chain-audit-panel-${view}`} aria-labelledby={`chain-audit-tab-${view}`} className="erp-dev-chain-audit__content">
          {report && view === 'chains' ? (
            <div className="erp-dev-chain-audit__stack">
              {purchaseEvidence ? (
                <div>
                  {listPurchaseInboundEvidence(report, data.files).includes(purchaseEvidence)
                    ? <PurchaseInboundEvidence key={`${batch}:${purchaseEvidence}`} data={data} file={purchaseEvidence} showBatchContext />
                    : <Empty description="所选批次未登记这项采购入库回执。" />}
                  <Button onClick={openBatchSteps}>查看同批链路步骤</Button>
                  {relatedCapabilities}
                </div>
              ) : (
                <WorkbenchReading
                  label="链路结果"
                  detailLabel="步骤明细"
                  catalog={<ChainResults compact={compact} data={data} chain={chain} keyword={chainQuery} searchRef={chainSearch} onSearch={(value) => updateQuery({ chainQuery: value || null })} onSelect={selectChain} />}
                >
                  <ChainSteps compact={compact} data={data} chain={chain} scenario={scenario} status={status} keyword={keyword} stepKey={stepKey} stepFocus={stepFocus} updateQuery={updateQuery} headingRef={stepHeading} />
                  {relatedCapabilities}
                </WorkbenchReading>
              )}
              {report.findings.length ? (
                <details className="erp-dev-chain-audit__overview">
                  <summary>{report.findings.length} 项发现与复验依据</summary>
                  <ChainAuditFindings data={data} />
                  <AuditSection title="阻断路径图"><ChainAuditDiagram diagram={report.diagrams?.failure} label="报告记录的异常阻断路径" /></AuditSection>
                </details>
              ) : null}
            </div>
          ) : null}
          {report && view === 'findings' ? (
            <>
              <ChainAuditFindings data={data} />
              <AuditSection title="阻断路径图"><ChainAuditDiagram diagram={report.diagrams?.failure} label="报告记录的异常阻断路径" /></AuditSection>
            </>
          ) : null}
          {report && view === 'evidence' ? (
            <div className="erp-dev-chain-audit__stack">
              {chain !== 'all' && stepKey ? <LinkedStepEvidence data={data} chainKey={chain} stepKey={stepKey} freshness={freshness} /> : null}
              <details className="erp-dev-chain-audit__overview" open={linkedOverview || undefined}>
                <summary>报告概况与定义核对</summary>
                <ChainReportContext data={data} chain={chain} />
              </details>
              <DevChainAuditEvidence data={data} />
            </div>
          ) : null}
        </div>
      </ReportBody>
    </div>
  )

  return reading ? content : <>{header}<main className="erp-dev-testing-shell">{content}</main></>
}
