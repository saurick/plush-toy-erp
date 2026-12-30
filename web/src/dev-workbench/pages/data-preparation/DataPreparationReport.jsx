import { createPortal } from 'react-dom'
import React, { useEffect, useState } from 'react'
import {
  Alert,
  Descriptions,
  List,
  Space,
  Tag,
  Typography,
} from 'antd'
import { recordRowAction } from '@/common/components/table/recordRowAction.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { DevPageRefresh } from '../../components/DevPageHeader.jsx'
import { EMBEDDED_ROWS, useWorkbenchPagination } from '@/dev-workbench/config/devPagination.mjs'
import Table from '@/common/components/table/AppTable'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import Select from '@/common/components/select/AppSelect.jsx'
import DevTimestamp from '../../components/DevTimestamp.jsx'
import DevRecordPlayback from '../../components/DevRecordPlayback.jsx'
import {
  DEV_DATA_PREPARATION_PROFILE_COPY,
  DEV_DATA_PREPARATION_PROFILE_KEYS,
  DEV_DATA_PREPARATION_TARGET_KEYS,
  createDevDataPreparationClient,
  dataPreparationStatusPresentation,
} from '../../config/devDataPreparation.mjs'
import AcceptanceBranchMap from './AcceptanceBranchMap.jsx'
import { FullAcceptanceCurrentStatus, FullAcceptanceReceiptFacts, FullAcceptanceReceiptList } from './FullAcceptanceReceipts.jsx'
import { WorkbenchEmpty, WorkbenchExecutionTrack, WorkbenchFacts, WorkbenchNotice, WorkbenchReading, WorkbenchSection, WorkbenchSurface, WorkbenchToolbar } from '../../components/WorkbenchPattern.jsx'
import DevTestingDetails from '../../components/DevTestingDetails.jsx'
import { useDevWorkspaceNavigation } from '../../components/DevPageNav.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { useReportPanelFocus, useDevTestingReportSearch } from '../../hooks/useDevTestingReading.mjs'

const { Text } = Typography
const dailyProfile = DEV_DATA_PREPARATION_PROFILE_KEYS.scenarioDemo
const dailyCopy = DEV_DATA_PREPARATION_PROFILE_COPY[dailyProfile]
const targetOptions = [
  { value: DEV_DATA_PREPARATION_TARGET_KEYS.localDevelopment, label: '本地开发' },
  { value: DEV_DATA_PREPARATION_TARGET_KEYS.customerTrial133, label: '服务器 Demo' },
]

export function operationTargetLabel(targetKey) {
  if (targetKey === DEV_DATA_PREPARATION_TARGET_KEYS.customerTrial133) {
    return '服务器 Demo'
  }
  if (targetKey === DEV_DATA_PREPARATION_TARGET_KEYS.isolatedLocal) {
    return '本地隔离验收'
  }
  return targetKey === DEV_DATA_PREPARATION_TARGET_KEYS.localDevelopment ? '本地开发' : '目标未确认'
}

function StatusTag({ status }) {
  const presentation = dataPreparationStatusPresentation(status)
  return <Tag color={presentation.color}>{presentation.label}</Tag>
}

function operationUpdateAction(operation) {
  return operation?.terminal ? '完成于' : '更新于'
}

function issueText(issues = []) {
  return Array.isArray(issues)
    ? issues.map((issue) => issue.message).join('；')
    : ''
}

function formatDuration(durationMs) {
  if (!Number.isFinite(durationMs)) return '尚未记录'
  if (durationMs < 1000) return `${Math.round(durationMs)} 毫秒`
  const seconds = durationMs / 1000
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} 秒`
  const minutes = Math.floor(seconds / 60)
  const remainder = Math.round(seconds % 60)
  return `${minutes} 分 ${remainder} 秒`
}

function AcceptancePlanFacts({ plan }) {
  return (
    <WorkbenchFacts
      aria-label="业务场景覆盖摘要"
      items={[
        { label: '业务链', value: plan.chainCount },
        { label: '场景', value: plan.scenarioCount },
        { label: '链路步骤', value: plan.stepCount },
        { label: '造数阶段', value: plan.dataStageCount },
        { label: '页面目标', value: plan.catalogTargetCount },
      ]}
    />
  )
}

function AcceptancePlanReview({ plan, selectedChainKey, onSelectChain, regression }) {
  const selectedChain = plan.chains.find(
    (chain) => chain.key === selectedChainKey
  ) || plan.chains[0]
  const scenarioLabelByKey = new Map(
    plan.scenarioKinds.map((scenario) => [scenario.key, scenario.label])
  )
  const chainScenarioLabels = (selectedChain?.scenarioKinds || []).map((kind) => scenarioLabelByKey.get(kind) || kind)

  return (
    <div className="erp-dev-data-acceptance-plan">
      {regression ? null : (
        <>
          <AcceptancePlanFacts plan={plan} />
          <section className="erp-dev-reading-section">
            <h3>准备阶段清单（{plan.dataStages.length} 项）</h3>
            <ol className="erp-dev-data-stages">
              {plan.dataStages.map(({ key, label }) => <li key={key}>{label}</li>)}
            </ol>
          </section>
        </>
      )}
      <WorkbenchReading
        label="业务链范围目录"
        detailLabel="业务链详情"
        items={plan.chains.map((chain) => ({ value: chain.key, label: chain.label }))}
        value={selectedChain?.key}
        onChange={onSelectChain}
      >
        {selectedChain ? (
          <WorkbenchSection flat headingLevel={3} title={selectedChain.label} description={`${selectedChain.stepCount} 个步骤`}>
            <Text>{selectedChain.summary}</Text>
            {regression ? <Text type="secondary">覆盖场景：{chainScenarioLabels.join('、')}</Text> : null}
            <AcceptanceBranchMap key={selectedChain.key} chain={selectedChain} regression={regression} scenarioLabelByKey={scenarioLabelByKey} />
            {!regression && (
              <section className="erp-dev-reading-section">
                <h3>验证登记与关键分支</h3>
                <WorkbenchFacts items={[{
                  label: '登记场景类型',
                  value: <Space wrap size={[4, 4]}>{plan.scenarioKinds.map(({ key, label }) => <Tag key={key}>{label}</Tag>)}</Space>,
                }, {
                  label: '本链覆盖',
                  value: chainScenarioLabels.join('、'),
                }]}
                />
              </section>
            )}
          </WorkbenchSection>
        ) : <WorkbenchEmpty title="尚无业务链范围" />}
      </WorkbenchReading>
    </div>
  )
}

const READBACK_PRESENTATIONS = Object.freeze({
  [DEV_DATA_PREPARATION_PROFILE_KEYS.coreDemo]: (readback) => ({
    column: { xs: 1, sm: 2, lg: 3 },
    items: [
      {
        key: 'accounts',
        label: '岗位账号',
        children: readback.roleAccounts,
      },
      {
        key: 'units',
        label: '单位',
        children: readback.core.units,
      },
      {
        key: 'materials',
        label: '材料',
        children: readback.core.materials,
      },
      {
        key: 'products',
        label: '产品',
        children: readback.core.products,
      },
      {
        key: 'warehouses',
        label: '仓库',
        children: readback.core.warehouses,
      },
      {
        key: 'processes',
        label: '工艺',
        children: readback.core.processes,
      },
      {
        key: 'bomHeaders',
        label: 'BOM',
        children: readback.core.bomHeaders,
      },
      {
        key: 'retention',
        label: '数据策略',
        children: '稳定 upsert，按正常生命周期退出',
      },
    ],
  }),
  [DEV_DATA_PREPARATION_PROFILE_KEYS.scenarioDemo]: (readback) => ({
    column: { xs: 1, sm: 2, lg: 3 },
    notice:
      '这是数据核对结果，仍需按岗位手测页面和业务操作。',
    items: [
      {
        key: 'targetKey',
        label: '目标环境',
        children: operationTargetLabel(readback.targetKey),
      },
      {
        key: 'sourceDocumentCount',
        label: '来源单据',
        children: readback.sourceDocumentCount,
      },
      {
        key: 'processRuntimeCount',
        label: '已验证流程实例',
        children: readback.processRuntimeCount,
      },
      {
        key: 'factCount',
        label: '业务事实',
        children: readback.factCount,
      },
      {
        key: 'catalog',
        label: '目录数据已证明',
        children: `${readback.catalogReadyCount} / ${readback.catalogTargetCount}`,
      },
      {
        key: 'browserChecks',
        label: '仅浏览器可证明项',
        children: `${readback.browserChecksPending} 项`,
      },
      {
        key: 'manualAcceptance',
        label: '人工验收',
        children: readback.manualAcceptanceCompleted ? '已完成' : '未完成',
      },
    ],
  }),
  [DEV_DATA_PREPARATION_PROFILE_KEYS.fullAcceptance]: (readback) => ({
    column: 1,
    notice:
      '原始批次回执未能读取时，控制台只显示执行操作记录和登记计划。',
    items: [
      {
        key: 'report',
        label: '操作记录结果',
        children: readback.reportStatus === 'passed' ? '通过' : '失败',
      },
      {
        key: 'chains',
        label: '计划业务链 / 步骤 / 场景',
        children: `${readback.chainCount} / ${readback.stepCount} / ${readback.scenarioCount}`,
      },
      {
        key: 'duration',
        label: '造数总耗时',
        children: formatDuration(readback.datasetDurationMs),
      },
      {
        key: 'cleanup',
        label: '自动清理',
        children: readback.cleanupComplete ? '完成' : '未完成',
      },
      {
        key: 'residual',
        label: '残留隔离库',
        children: readback.residualDatabaseCount,
      },
    ],
  }),
})

function OperationIssues({ issues = [] }) {
  if (!issues.length) return null
  return (
    <Alert
      type="warning"
      showIcon
      message="当前计划存在阻断或风险"
      description={issueText(issues)}
    />
  )
}

function OperationReadback({ operation, acceptancePlan, lifecycleReceipt }) {
  const [stageKey, setStageKey] = useState('')
  const { readback } = operation
  if (!readback) {
    return lifecycleReceipt ? <FullAcceptanceReceiptFacts receipt={lifecycleReceipt} /> : <Empty description="终态读回尚未生成" />
  }

  const presentation = READBACK_PRESENTATIONS[readback.profileKey](readback)
  const stages = readback.profileKey === DEV_DATA_PREPARATION_PROFILE_KEYS.fullAcceptance ? readback.stageTimings : []
  const activeStage = stages.find(({ key }) => key === stageKey) || stages[0]

  return (
    <Space direction="vertical" size={12} className="erp-dev-data-readback">
      {lifecycleReceipt ? <FullAcceptanceReceiptFacts receipt={lifecycleReceipt} /> : (
        <>
          <Descriptions size="small" bordered column={presentation.column} items={presentation.items} />
          {presentation.notice ? <Alert type="info" showIcon message={presentation.notice} /> : null}
        </>
      )}
      {activeStage ? (
        <section
          className="erp-dev-data-stage-timings"
          aria-label="造数阶段耗时"
        >
          <div className="erp-dev-data-stage-timings__head">
            <Text strong>{stages.length} 个造数阶段</Text>
            <Text type="secondary">
              总耗时是墙钟时间；各阶段按唯一串行 runner 的真实开始和结束记录。
            </Text>
          </div>
          <DevRecordPlayback
            label="造数阶段执行回放"
            items={stages.map((stage) => ({
              key: stage.key,
              label: acceptancePlan?.dataStages.find(({ key }) => key === stage.key)?.label || stage.key,
              evidence: formatDuration(stage.durationMs),
            }))}
            value={activeStage.key}
            onChange={setStageKey}
          />
          <WorkbenchFacts items={[
            { label: '阶段开始', value: <DevTimestamp value={activeStage.startedAt} missing="未记录" /> },
            { label: '阶段结束', value: <DevTimestamp value={activeStage.completedAt} missing="未记录" /> },
          ]}
          />
          <List
            size="small"
            dataSource={stages}
            renderItem={(stage) => {
              const definition = acceptancePlan?.dataStages.find(
                (candidate) => candidate.key === stage.key
              )
              return (
                <List.Item>
                  <Space wrap>
                    <Tag
                      color={
                        stage.status === 'completed'
                          ? 'success'
                          : stage.status === 'failed'
                            ? 'error'
                            : 'default'
                      }
                    >
                      {stage.status === 'completed'
                        ? '完成'
                        : stage.status === 'failed'
                          ? '失败'
                          : '未开始'}
                    </Tag>
                    <Text>{definition?.label || stage.key}</Text>
                    <Text type="secondary">
                      {formatDuration(stage.durationMs)}
                    </Text>
                  </Space>
                </List.Item>
              )
            }}
          />
        </section>
      ) : null}
    </Space>
  )
}

function OperationSummary({ operation }) {
  const profileCopy = DEV_DATA_PREPARATION_PROFILE_COPY[operation.profileKey]
  return (
    <>
      <div className="erp-dev-data-operation-overview">
        <div>
          <Text strong>{profileCopy.title}</Text>
          <Tag>{operationTargetLabel(operation.targetSummary.targetKey)}</Tag>
          <StatusTag status={operation.status} />
        </div>
        <Text>{operation.targetSummary.safeTarget}</Text>
        <Space wrap size={[12, 4]}>
          <DevTimestamp
            value={operation.createdAt}
            action="开始于"
            missing="开始时间未证明"
          />
          <Text type="secondary">
            实际执行：{formatDuration(operation.timing.durationMs)}
          </Text>
          <DevTimestamp
            value={operation.updatedAt}
            action={operationUpdateAction(operation)}
            missing="更新时间未证明"
          />
        </Space>
      </div>
      <OperationIssues issues={operation.issues} />
    </>
  )
}

function OperationEventTrack({ operation }) {
  const [params, setParams] = useDevTestingReportSearch()
  const events = operation.events.map((event, index) => ({ ...event, key: `${operation.id}:${index}` }))
  const selected = events.find(({ key }) => key === params.get('dataEvent')) || events.at(-1)
  if (!selected) return null
  const selectEvent = (key) => setParams((current) => {
    const next = new URLSearchParams(current)
    next.set('dataEvent', key)
    return next
  }, { preventScrollReset: true, replace: true })

  return (
    <WorkbenchSection flat title="执行轨迹" headingLevel={3}>
      <WorkbenchExecutionTrack
        label="执行状态事件"
        items={events.map(({ key, status, at }) => ({ key, label: dataPreparationStatusPresentation(status).label, evidence: <DevTimestamp value={at} /> }))}
        value={selected.key}
        onChange={selectEvent}
      />
      <WorkbenchFacts items={[{ label: '当前事件', value: selected.message }]} />
    </WorkbenchSection>
  )
}

function OperationDetail({ operation, acceptancePlan, lifecycleReceipt, dailyReceipt = false }) {
  const fullAcceptance = operation.profileKey === DEV_DATA_PREPARATION_PROFILE_KEYS.fullAcceptance
  const snapshotStatus = operation.generation
    ? '已保存'
    : operation.issues.some(({ code }) => code === 'generation_snapshot_unverified')
      ? '校验未通过'
      : '本记录未保存快照'
  const diagnostics = (
    <Descriptions
      size="small"
      column={1}
      items={[
            ...(!fullAcceptance ? [{
              key: 'sourceState',
              label: '造数代码',
              children: operation.repository.dirty ? '本地工作区，包含未提交修改' : '本地工作区，已提交',
            }, {
              key: 'snapshot',
              label: '代码与参数快照',
              children: snapshotStatus,
            }] : []),
            ...(operation.generation ? [{
              key: 'batch',
              label: '造数批次',
              children: <Text code copyable>{operation.generation.batchId}</Text>,
            }, {
              key: 'sourceFingerprint',
              label: '内容指纹',
              children: <Text code copyable>{operation.generation.sourceFingerprint}</Text>,
            }, {
              key: 'snapshotId',
              label: '快照编号',
              children: <Text code copyable>{operation.generation.id}</Text>,
            }] : []),
            ...(operation.targetSummary.targetKey === DEV_DATA_PREPARATION_TARGET_KEYS.customerTrial133 ? [{
              key: 'serverRelease',
              label: '服务器版本',
              children: <Text code copyable>{operation.targetSummary.releaseSha}</Text>,
            }] : []),
            {
              key: 'planHash',
              label: '不可变计划',
              children: (
                <Text code copyable>
                  {operation.planHash}
                </Text>
              ),
            },
            {
              key: 'runId',
              label: '执行编号',
              children: (
                <Text code copyable>
                  {operation.runId}
                </Text>
              ),
            },
            ...(operation.profileKey === 'full-acceptance' ? [{
              key: 'operationId',
              label: '操作回执 ID',
              children: <Text code copyable>{operation.id}</Text>,
            }] : []),
            ...(fullAcceptance && !lifecycleReceipt ? [{
              key: 'commit',
              label: '操作记录代码版本',
              children: <Text code copyable>{operation.repository.commit}</Text>,
            }] : []),
            {
              key: 'datasetIdentity',
              label: '数据合同标识',
              children: (
                <Text code copyable>
                  {`${operation.contract.dataVersion} / ${operation.contract.datasetRunId}`}
                </Text>
              ),
            },
            {
              key: 'preflightFingerprint',
              label: '预检指纹',
              children: (
                <Text code copyable>
                  {operation.targetSummary.preflightFingerprint}
                </Text>
              ),
            },
            ...(operation.readback?.backupReceipt ? [{
              key: 'backup',
              label: '执行前备份',
              children: operation.readback.backupReceipt.backupAlias,
            }] : []),
          ]}
    />
  )
  const evidence = operation.terminal || lifecycleReceipt
    ? <OperationReadback operation={operation} acceptancePlan={acceptancePlan} lifecycleReceipt={lifecycleReceipt} />
    : null
  return (
    <div className="erp-dev-data-operation-detail">
      {dailyReceipt ? (
        <>
          <OperationIssues issues={operation.issues} />
          <section className="erp-dev-reading-section">
            <h3>执行步骤</h3>
            <OperationEventTrack operation={operation} />
            {evidence}
          </section>
          <section className="erp-dev-reading-section">
            <h3>排查信息</h3>
            {diagnostics}
          </section>
        </>
      ) : (
        <>
          <OperationSummary operation={operation} />
          <OperationEventTrack operation={operation} />
          {evidence}
          <section className="erp-dev-reading-section erp-dev-data-operation-technical">
            <h3>排查信息</h3>
            {diagnostics}
          </section>
        </>
      )}
    </div>
  )
}

function FullAcceptanceHistory({ summary, scope, local }) {
  const belongs = (operation) => operation.profileKey === DEV_DATA_PREPARATION_PROFILE_KEYS.fullAcceptance
  const operations = summary.currentOperations.filter(belongs)
  const references = [...summary.unresolvedOperations, ...summary.historicalOperations].filter(belongs)
  const acceptance = summary.fullAcceptance
  const independentReceipts = acceptance?.receipts.filter(({ operationId }) => operationId === null) || []
  const operationReceipts = new Map(acceptance?.receipts.map((receipt) => [receipt.operationId, receipt]))
  const [params, setParams] = useDevTestingReportSearch()
  const operationId = params.get('dataReceipt')
  const runId = params.get('receiptRun')
  const inReader = useDevWorkspaceNavigation()?.reading
  const setOperationId = (id) => setParams((current) => {
    const next = new URLSearchParams(current)
    if (id) next.set('dataReceipt', id)
    else next.delete('dataReceipt')
    next.delete('dataEvent')
    return next
  }, { preventScrollReset: true })
  const selected = operations.find(({ id }) => id === operationId) || operations[0]
  const range = <DevTestingDetails sectionKey id="scope" label="验证范围">{scope}</DevTestingDetails>
  if (runId) {
    const receipt = acceptance?.receipts.find((item) => item.runId === runId)
    const back = !inReader && (
      <ToolbarButton onClick={() => setParams((current) => {
        const next = new URLSearchParams(current)
        next.delete('receiptRun')
        return next
      })}
      >
        全部回归记录
      </ToolbarButton>
    )
    return (
      <WorkbenchSection aria-label="指定回归回执" flat={local} controls={local ? null : <WorkbenchToolbar tools={range}>{back}</WorkbenchToolbar>}>
        {local && <WorkbenchToolbar tools={range}>{back}</WorkbenchToolbar>}
        {receipt ? <FullAcceptanceReceiptFacts receipt={receipt} /> : <WorkbenchEmpty title="未找到指定回归回执" />}
      </WorkbenchSection>
    )
  }
  const controls = (
    <WorkbenchToolbar tools={range}>
      {operations.length > 1 ? (
        <Select
          aria-label="选择执行记录"
          value={selected.id}
          options={operations.map((operation) => ({ value: operation.id, label: `${DEV_DATA_PREPARATION_PROFILE_COPY[operation.profileKey].title} · ${operationTargetLabel(operation.targetSummary.targetKey)} · ${operation.id}` }))}
          onChange={setOperationId}
        />
      ) : null}
    </WorkbenchToolbar>
  )
  return (
    <WorkbenchSection flat={local} controls={local ? null : controls} aria-label="回归结果">
      {local && controls}
      {acceptance ? <FullAcceptanceCurrentStatus report={acceptance} repository={summary.repository} /> : null}
      {selected ? <OperationDetail key={selected.id} operation={selected} acceptancePlan={summary.acceptancePlan} lifecycleReceipt={operationReceipts.get(selected.id)} /> : null}
      <FullAcceptanceReceiptList receipts={independentReceipts} />
      {references.length ? (
        <WorkbenchSection flat headingLevel={3} title="历史记录" description="标记为结果未证明的记录需按原目标和日志核对。">
          <List
            size="small"
            dataSource={references}
            pagination={EMBEDDED_ROWS}
            renderItem={(operation) => {
              const lifecycleReceipt = operationReceipts.get(operation.id)
              const identity = (
                <Space wrap size={[8, 4]}>
                  <Tag>{operationTargetLabel(operation.targetKey)}</Tag>
                  <StatusTag status={operation.status} />
                  <DevTimestamp value={operation.updatedAt} />
                  <Text code copyable>{operation.id}</Text>
                </Space>
              )
              return (
                <List.Item key={operation.id}>
                  {lifecycleReceipt ? (
                    <Space direction="vertical" size={4}>
                      {identity}
                      <FullAcceptanceReceiptFacts receipt={lifecycleReceipt} />
                    </Space>
                  ) : identity}
                </List.Item>
              )
            }}
          />
        </WorkbenchSection>
      ) : null}
      {!operations.length && !references.length && !independentReceipts.length ? <WorkbenchEmpty title="暂无执行记录" /> : null}
    </WorkbenchSection>
  )
}

export function operationLabel(operation) {
  return DEV_DATA_PREPARATION_PROFILE_COPY[operation.profileKey].title
}

export function operationTarget(operation) {
  return operation.targetSummary?.targetKey ?? operation.targetKey
}

function operationOutcome(operation) {
  if (operation.status === 'passed' && operation.profileKey === dailyProfile && operation.contract.classification === 'current') return dailyCopy.successDescription
  if (operation.status === 'passed') return '原记录显示已完成。'
  if (operation.issues?.length) return issueText(operation.issues)
  return dataPreparationStatusPresentation(operation.status).label
}

export function dailyOperations(summary) {
  return [...summary.currentOperations, ...summary.unresolvedOperations, ...summary.historicalOperations]
    .filter(({ profileKey, status }) => profileKey !== DEV_DATA_PREPARATION_PROFILE_KEYS.fullAcceptance && status !== 'ready')
    .sort((left, right) => Date.parse(right.timing?.startedAt || right.updatedAt) - Date.parse(left.timing?.startedAt || left.updatedAt))
}

function ReceiptTime({ operation }) {
  const started = operation.timing?.startedAt
  return <DevTimestamp value={started || operation.updatedAt} action={started ? undefined : '更新于'} missing="时间未证明" />
}

function ReceiptStatus({ operation }) {
  return (
    <Space wrap size={4}>
      <StatusTag status={operation.status} />
      {operation.contract.classification === 'historical' ? <Text type="secondary">历史</Text> : null}
      {operation.contract.classification === 'unresolved' ? <Text type="secondary">合同未确认</Text> : null}
    </Space>
  )
}

function DataExecutionRecords({ summary, reload, recordTools }) {
  const [params, setParams] = useDevTestingReportSearch()
  const selection = params.get('dataReceipt')
  const recordTarget = params.get('dataRecordTarget')
  const targetFilters = [{ value: '', label: '全部目标' }, ...targetOptions, { value: 'unknown', label: '目标未确认' }]
  const selectedFilter = targetFilters.find(({ value }) => value === recordTarget)?.value || ''
  const records = dailyOperations(summary).filter((operation) => !selectedFilter || selectedFilter === (operationTarget(operation) || 'unknown'))
  const pagination = useWorkbenchPagination(records.length, selectedFilter)
  const record = records.find(({ id }) => id === selection)
  const inReader = useDevWorkspaceNavigation()?.reading
  const panelFocus = useReportPanelFocus(Boolean(selection))
  const select = (id, target = recordTarget) => {
    const next = new URLSearchParams(params)
    if (id) next.set('dataReceipt', id)
    else next.delete('dataReceipt')
    if (target) next.set('dataRecordTarget', target)
    else next.delete('dataRecordTarget')
    next.delete('dataEvent')
    setParams(next, { preventScrollReset: true, replace: !id })
  }
  const details = selection ? (
    <WorkbenchSection className="erp-dev-data-card erp-dev-data-card--reading erp-dev-data-receipt" id="dev-data-record-detail" tabIndex={-1} aria-label="执行记录详情">
      {record ? (
        <>
          <h2 className="erp-dev-data-receipt__title">{operationLabel(record)} · {operationTargetLabel(operationTarget(record))} <ReceiptStatus operation={record} /></h2>
          <WorkbenchFacts
            layout="rows"
            items={[
              { label: record.timing?.startedAt ? '执行时间' : '记录时间', value: <ReceiptTime operation={record} /> },
              { label: '执行结果', value: operationOutcome(record) },
            ]}
          />
          {record.timing ? (
            <OperationDetail key={record.id} operation={record} acceptancePlan={summary?.acceptancePlan} dailyReceipt />
          ) : (
            <section className="erp-dev-reading-section">
              <h3>排查信息</h3>
              <WorkbenchFacts
                layout="rows"
                items={[
                  { label: '操作回执 ID', value: <Text code copyable>{record.id}</Text> },
                  { label: '记录依据', value: record.contract.classification === 'historical' ? '旧数据合同，保留原记录。' : '该记录的数据合同未能确认。' },
                ]}
              />
            </section>
          )}
        </>
      ) : (
        <WorkbenchEmpty title="未能查到这条记录" action={reload} />
      )}
    </WorkbenchSection>
  ) : null
  // 从查记录打开时，外层已经保留了筛选与列表。
  if (inReader && selection) return details

  const columns = [
    { title: '时间', key: 'time', minWidth: 194, render: (_, row) => <ReceiptTime operation={row} /> },
    { title: '数据目标', key: 'target', minWidth: 106, render: (_, row) => operationTargetLabel(operationTarget(row)) },
    {
      title: '执行内容',
      key: 'operation',
      minWidth: 150,
      render: (_, row) => operationLabel(row),
    },
    { title: '结果', key: 'status', minWidth: 116, render: (_, row) => <ReceiptStatus operation={row} /> },
  ]
  const filters = (
    <WorkbenchToolbar tools={reload}>
      <FilterChipGroup
        aria-label="记录数据目标"
        options={targetFilters}
        value={selectedFilter}
        onChange={(target) => select(null, target)}
      />
    </WorkbenchToolbar>
  )
  return (
    <WorkbenchSection className="erp-dev-data-records" aria-label="数据准备记录">
      {recordTools ? createPortal(filters, recordTools) : filters}
      <Table
        rowKey="id"
        columns={columns}
        onRow={(row) => ({
          id: `dev-data-record-${row.id}`,
          ...recordRowAction((trigger) => { panelFocus.remember(trigger); select(row.id) }),
        })}
        dataSource={records}
        tableLayout="auto"
        scroll={{ x: 646 }}
        pagination={pagination}
        locale={{ emptyText: <Empty description={selectedFilter ? '该目标暂无执行记录' : '暂无执行记录'} /> }}
      />
      <AppPanel
        title="数据准备回执"
        width={920}
        open={Boolean(selection)}
        onClose={() => { panelFocus.close(); select(null) }}
        afterOpenChange={panelFocus.afterOpenChange}
        destroyOnHidden
      >
        {details}
      </AppPanel>
    </WorkbenchSection>
  )
}

export default function DataPreparationReport({ view, local, recordTools }) {
  const [params, setParams] = useDevTestingReportSearch()
  const [state, setState] = useState(null)
  const [revision, setRevision] = useState(0)
  const selectChain = (key) => setParams((current) => {
    const next = new URLSearchParams(current)
    next.set('planChain', key)
    return next
  }, { preventScrollReset: true, replace: true })

  useEffect(() => {
    const controller = new AbortController()
    createDevDataPreparationClient().summary({ recordsOnly: view === 'full-acceptance' || view === 'data-records', force: revision > 0, signal: controller.signal }).then(
      (summary) => { if (!controller.signal.aborted) setState({ summary }) },
      () => { if (!controller.signal.aborted) setState({ error: true }) }
    )
    return () => controller.abort()
  }, [view, revision])
  const reload = (
    <DevPageRefresh
      local={local || Boolean(state?.error)}
      label="重新读取"
      loading={!state}
      onClick={() => { setState(null); setRevision((value) => value + 1) }}
    />
  )
  const Pending = !local && view === 'full-acceptance' ? WorkbenchSurface : React.Fragment
  if (!state) {
    return (
      <Pending>
        {!local && view !== 'full-acceptance' && reload}
        <WorkbenchNotice tone="loading" title="正在读取验证资料" />
      </Pending>
    )
  }
  if (state.error) return <Pending><WorkbenchNotice tone="error" title="验证资料读取失败" action={reload} /></Pending>
  const { summary } = state
  if (view === 'data-records') return <DataExecutionRecords summary={summary} reload={reload} recordTools={recordTools} />

  const plan = summary.acceptancePlan
  const review = plan ? (
    <AcceptancePlanReview plan={plan} selectedChainKey={params.get('planChain')} onSelectChain={selectChain} regression={view === 'full-acceptance'} />
  ) : <WorkbenchEmpty title="暂无已登记验证范围" />
  if (view === 'data-coverage') {
    return (
      <WorkbenchSection className="erp-dev-data-coverage" title="样本覆盖" description="按业务链查看登记的测试场景。实际执行结果见「执行与证据」。" tools={reload}>
        {review}
      </WorkbenchSection>
    )
  }
  return (
    <FullAcceptanceHistory
      local={local}
      summary={summary}
      scope={<>{plan ? <AcceptancePlanFacts plan={plan} /> : null}{review}</>}
    />
  )
}
