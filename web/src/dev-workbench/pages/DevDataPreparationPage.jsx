import React, { useEffect, useRef, useState } from 'react'
import { DatabaseOutlined, ReloadOutlined, RightOutlined } from '@ant-design/icons'
import {
  Alert,
  Button,
  Descriptions,
  List,
  Badge,
  Space,
  Tag,
  Typography,
} from 'antd'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import Modal from '@/common/components/modal/AppModal'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import Select from '@/common/components/select/AppSelect.jsx'
import AppTable from '@/common/components/table/AppTable.jsx'
import DevCustomerScopeSelector from '../components/DevCustomerScopeSelector.jsx'
import DevPageHeader from '../components/DevPageHeader.jsx'
import DevPageNav from '../components/DevPageNav.jsx'
import { useDevTestingMobileNavigation } from '../components/DevTestingMobileNavigation.jsx'
import DevTaskNav from '../components/DevTaskNav.jsx'
import DevTimestamp from '../components/DevTimestamp.jsx'
import DevRecordPlayback from '../components/DevRecordPlayback.jsx'
import { DevDocumentReferenceLink, DevReadingLink } from '../components/DevReadingNavigation.jsx'
import { DEV_TESTING_NAV_ITEMS } from '../config/devRoutes.mjs'
import {
  DEV_DATA_PREPARATION_PROFILE_COPY,
  DEV_DATA_PREPARATION_PROFILE_KEYS,
  DEV_DATA_PREPARATION_TARGET_KEYS,
  createDevDataPreparationClient,
  dataPreparationStatusPresentation,
} from '../config/devDataPreparation.mjs'
import AcceptanceBranchMap from './data-preparation/AcceptanceBranchMap.jsx'
import { FullAcceptanceCurrentStatus, FullAcceptanceReceiptFacts, FullAcceptanceReceiptList } from './data-preparation/FullAcceptanceReceipts.jsx'
import { DATA_VIEW_ITEMS, useDataPreparation } from './data-preparation/useDataPreparation.jsx'
import { WorkbenchEmpty, WorkbenchExecutionTrack, WorkbenchFacts, WorkbenchNotice, WorkbenchReading, WorkbenchSection, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import { useDevTestingReportSearch } from '../hooks/useDevTestingReading.mjs'

const { Text, Title } = Typography
const dailyProfile = DEV_DATA_PREPARATION_PROFILE_KEYS.scenarioDemo
const dailyCopy = DEV_DATA_PREPARATION_PROFILE_COPY[dailyProfile]
const targetOptions = [
  { value: DEV_DATA_PREPARATION_TARGET_KEYS.localDevelopment, label: '本地开发' },
  { value: DEV_DATA_PREPARATION_TARGET_KEYS.customerTrial133, label: '服务器 Demo' },
]
const guideTitles = { accounts: '岗位与测试账号', environment: '环境说明', cleanup: '重置与清理' }

function operationTargetLabel(targetKey) {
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
  const [pathOpen, setPathOpen] = useState(false)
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
          <details className="erp-dev-data-disclosure">
            <summary>准备阶段清单（{plan.dataStages.length} 项）</summary>
            <ol className="erp-dev-data-stages">
              {plan.dataStages.map(({ key, label }) => <li key={key}>{label}</li>)}
            </ol>
          </details>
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
            {regression ? (
              <Text type="secondary">覆盖场景：{chainScenarioLabels.join('、')}</Text>
            ) : (
              <details className="erp-dev-data-disclosure" onToggle={(event) => setPathOpen(event.currentTarget.open)}>
                <summary>查看办理路径与步骤</summary>
                {pathOpen ? <AcceptanceBranchMap key={selectedChain.key} chain={selectedChain} scenarioLabelByKey={scenarioLabelByKey} /> : null}
              </details>
            )}
            {regression ? (
              <AcceptanceBranchMap key={selectedChain.key} chain={selectedChain} regression scenarioLabelByKey={scenarioLabelByKey} />
            ) : (
              <details className="erp-dev-data-disclosure">
                <summary>验证登记与关键分支</summary>
                <WorkbenchFacts items={[{
                  label: '登记场景类型',
                  value: <Space wrap size={[4, 4]}>{plan.scenarioKinds.map(({ key, label }) => <Tag key={key}>{label}</Tag>)}</Space>,
                }, {
                  label: '本链覆盖',
                  value: chainScenarioLabels.join('、'),
                }]}
                />
              </details>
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
      '原始批次回执未能读取时，工作台只显示执行操作记录和登记计划。',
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
      column={dailyReceipt || fullAcceptance ? 1 : { xs: 1, md: 2 }}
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
          <details className="erp-dev-data-disclosure">
            <summary>执行步骤</summary>
            <OperationEventTrack operation={operation} />
            {evidence}
          </details>
          <details className="erp-dev-data-disclosure">
            <summary>排查信息</summary>
            {diagnostics}
          </details>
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

function DataPreparationHistory({ summary, profileKey, stale, scope }) {
  const daily = profileKey === DEV_DATA_PREPARATION_PROFILE_KEYS.scenarioDemo
  const belongs = (operation) => daily
    ? operation.profileKey !== DEV_DATA_PREPARATION_PROFILE_KEYS.fullAcceptance
    : operation.profileKey === profileKey
  const operations = summary.currentOperations.filter(belongs)
  const references = [...summary.unresolvedOperations, ...summary.historicalOperations].filter(belongs)
  const acceptance = daily ? null : summary.fullAcceptance
  const independentReceipts = acceptance?.receipts.filter(({ operationId }) => operationId === null) || []
  const operationReceipts = new Map(acceptance?.receipts.map((receipt) => [receipt.operationId, receipt]))
  const [params, setParams] = useDevTestingReportSearch()
  const operationId = params.get('dataReceipt')
  const setOperationId = (id) => setParams((current) => {
    const next = new URLSearchParams(current)
    if (id) next.set('dataReceipt', id)
    else next.delete('dataReceipt')
    next.delete('dataEvent')
    return next
  }, { preventScrollReset: true })
  const selected = operations.find(({ id }) => id === operationId) || operations[0]
  return (
    <WorkbenchSection flat title={scope ? '验证范围' : '执行记录'} description={stale ? '显示上次读取的记录。' : undefined}>
      {!scope && acceptance ? <FullAcceptanceCurrentStatus report={acceptance} repository={summary.repository} /> : null}
      {operations.length > 1 ? (
        <Select
          aria-label="选择执行记录"
          value={selected.id}
          options={operations.map((operation) => ({ value: operation.id, label: `${DEV_DATA_PREPARATION_PROFILE_COPY[operation.profileKey].title} · ${operationTargetLabel(operation.targetSummary.targetKey)} · ${operation.id}` }))}
          onChange={setOperationId}
        />
      ) : null}
      {scope ? (
        <>
          {selected ? <OperationSummary operation={selected} /> : null}
          {scope}
        </>
      ) : (
        <>
          {selected ? <OperationDetail key={selected.id} operation={selected} acceptancePlan={summary.acceptancePlan} lifecycleReceipt={operationReceipts.get(selected.id)} /> : null}
          <FullAcceptanceReceiptList receipts={independentReceipts} />
          {references.length ? (
            <WorkbenchSection flat headingLevel={3} title="历史记录" description="标记为结果未证明的记录需按原目标和日志核对。">
              <List
                size="small"
                dataSource={references}
                pagination={references.length > 8 ? { pageSize: 8 } : false}
                renderItem={(operation) => {
                  const lifecycleReceipt = operationReceipts.get(operation.id)
                  const identity = (
                    <Space wrap size={[8, 4]}>
                      {daily ? <span>{DEV_DATA_PREPARATION_PROFILE_COPY[operation.profileKey].title}</span> : null}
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
          {!operations.length && !references.length && !independentReceipts.length ? <WorkbenchEmpty title="暂无执行记录" description={daily ? '补齐手测数据后，可在这里查看结果。' : undefined} /> : null}
        </>
      )}
    </WorkbenchSection>
  )
}

function operationLabel(operation) {
  const copy = DEV_DATA_PREPARATION_PROFILE_COPY[operation.profileKey]
  return copy.prepareButtonLabel || copy.title
}

function operationTarget(operation) {
  return operation.targetSummary?.targetKey ?? operation.targetKey
}

function operationOutcome(operation) {
  if (operation.status === 'passed' && operation.profileKey === dailyProfile && operation.contract.classification === 'current') return dailyCopy.successDescription
  if (operation.status === 'passed') return '原记录显示已完成。'
  if (operation.status === 'ready') return '已生成计划，等待确认补齐。'
  if (operation.issues?.length) return issueText(operation.issues)
  return dataPreparationStatusPresentation(operation.status).label
}

function operationNextStep(operation) {
  if (operation.contract.classification !== 'current') return '按原目标和记录核对。'
  if (operation.status === 'passed') return '按岗位开始手测。'
  if (operation.status === 'launching' || operation.status === 'running') return '等待执行结果。'
  if (operation.status === 'ready') return '返回准备数据确认计划。'
  return '重新检查并核对原记录。'
}

function dailyOperations(summary) {
  if (!summary) return []
  return [...summary.currentOperations, ...summary.unresolvedOperations, ...summary.historicalOperations]
    .filter(({ profileKey }) => profileKey !== DEV_DATA_PREPARATION_PROFILE_KEYS.fullAcceptance)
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

function DataExecutionRecords({
  operations, selection, recordTarget, onRecordTarget, onOpen, onBack, onPrepare, onAccounts, onRecheck,
  summary, loading, loadError, reload,
}) {
  const [page, setPage] = useState(1)
  const record = operations.find(({ id }) => id === selection)
  const recheck = record && ['failed', 'blocked', 'not_proven'].includes(record.status) &&
    targetOptions.some(({ value }) => value === operationTarget(record))
  if (selection) {
    return (
      <WorkbenchSection className="erp-dev-data-card erp-dev-data-card--reading erp-dev-data-receipt" id="dev-data-record-detail" tabIndex={-1} aria-label="执行记录详情">
        <Space wrap size={[12, 4]}>
          <Button type="link" onClick={onBack}>返回执行记录</Button>
          <Button type="link" onClick={onPrepare}>返回准备数据</Button>
        </Space>
        {record ? (
          <>
            <h2 className="erp-dev-data-receipt__title">{operationLabel(record)} · {operationTargetLabel(operationTarget(record))} <ReceiptStatus operation={record} /></h2>
            <WorkbenchFacts
              layout="rows"
              items={[
              { label: record.timing?.startedAt ? '执行时间' : '记录时间', value: <ReceiptTime operation={record} /> },
              { label: '执行结果', value: operationOutcome(record) },
              { label: '下一步',
value: (
  <Space wrap size={[12, 2]}>
    {operationNextStep(record)}
    {record.status === 'passed' && record.contract.classification === 'current' ? <Button type="link" onClick={onAccounts}>查看岗位与测试账号</Button> : null}
    {recheck ? <Button type="link" onClick={() => onRecheck(operationTarget(record))}>重新检查此目标</Button> : null}
  </Space>
              ) },
            ]}
            />
            {record.timing ? (
              <OperationDetail key={record.id} operation={record} acceptancePlan={summary?.acceptancePlan} dailyReceipt />
            ) : (
              <details className="erp-dev-data-disclosure">
                <summary>排查信息</summary>
                <WorkbenchFacts
                  layout="rows"
                  items={[
                  { label: '操作回执 ID', value: <Text code copyable>{record.id}</Text> },
                  { label: '记录依据', value: record.contract.classification === 'historical' ? '旧数据合同，保留原记录。' : '该记录的数据合同未能确认。' },
                ]}
                />
              </details>
            )}
          </>
        ) : loading ? <WorkbenchNotice tone="loading" title="正在读取执行记录" /> : (
          <WorkbenchEmpty title="未能查到这条记录" action={reload} />
        )}
      </WorkbenchSection>
    )
  }

  const targetFilters = [{ value: '', label: '全部目标' }, ...targetOptions, { value: 'unknown', label: '目标未确认' }]
  const selectedFilter = targetFilters.find(({ value }) => value === recordTarget)?.value || ''
  const records = operations.filter((operation) => operation.status !== 'ready' &&
    (!selectedFilter || selectedFilter === (operationTarget(operation) || 'unknown')))
  const columns = [
    { title: '时间', key: 'time', minWidth: 194, render: (_, row) => <ReceiptTime operation={row} /> },
    { title: '数据目标', key: 'target', minWidth: 106, render: (_, row) => operationTargetLabel(operationTarget(row)) },
    { title: '操作', key: 'operation', minWidth: 126, render: (_, row) => operationLabel(row) },
    { title: '结果', key: 'status', minWidth: 116, render: (_, row) => <ReceiptStatus operation={row} /> },
    { title: '下一步', key: 'next', minWidth: 92, render: (_, row) => operationNextStep(row) },
    { title: '记录',
key: 'record',
minWidth: 104,
render: (_, row) => (
  <Button type="link" id={`dev-data-record-${row.id}`} onClick={() => onOpen(row.id)}>查看详情</Button>
    ) },
  ]
  return (
    <WorkbenchSection
      className="erp-dev-data-card erp-dev-data-records"
      title="执行记录"
      description={summary && (loading || loadError) ? '显示上次读取的记录。' : undefined}
      tools={<span id="dev-data-reload-records">{reload}</span>}
    >
      {loadError ? <WorkbenchNotice tone="error" title="无法读取执行记录" description={loadError} /> : null}
      <FilterChipGroup
        aria-label="记录数据目标"
        options={targetFilters}
        value={selectedFilter}
        onChange={(target) => {
        setPage(1)
        onRecordTarget(target)
      }}
      />
      <AppTable
        size="small"
        rowKey="id"
        columns={columns}
        dataSource={records}
        loading={loading && !summary}
        tableLayout="auto"
        scroll={{ x: 738 }}
        pagination={records.length > 8 ? {
          current: Math.min(page, Math.ceil(records.length / 8)),
          pageSize: 8,
          showSizeChanger: false,
          onChange: setPage,
        } : false}
        locale={{ emptyText: selectedFilter ? '该目标暂无执行记录' : '暂无执行记录' }}
      />
    </WorkbenchSection>
  )
}

export default function DevDataPreparationPage() {
  const { menuTrigger, menuDrawer } = useDevTestingMobileNavigation()
  const {
    actionError, availability, canPrepare, canExecute, confirmOpen, currentOperation,
    customerScope, dataView, dataGuide, executing, executionConfirmation,
    handleExecute, handlePrepare, hasActiveOperation, loading, loadError, needsCheck,
    operationId, pollError, preparing, recordTarget, refresh, selectedChainKey,
    selectedTargetKey, summary, closeConfirm, selectTarget, recheckTarget, selectDataView, selectDataGuide,
    selectReceipt, selectRecordTarget, setSelectedChainKey,
  } = useDataPreparation()
  const focusTarget = useRef('')
  const prepareButton = useRef(null)
  const recheckButton = useRef(null)
  useEffect(() => {
    const id = focusTarget.current
    if (!id) return
    focusTarget.current = ''
    const focus = document.getElementById(id) || document.querySelector('#dev-data-reload-records button')
    focus?.focus({ preventScroll: true })
  }, [dataView, dataGuide, operationId])

  const busy = preparing || executing
  const targetLabel = operationTargetLabel(selectedTargetKey)
  const preparationPanel = { id: 'dev-data-panel-scope', role: 'tabpanel', 'aria-labelledby': 'dev-data-tab-scope' }
  const operations = dailyOperations(summary)
  const latest = operations.find((operation) =>
    operation.terminal && operation.timing?.startedAt && operation.contract.classification === 'current' && operationTarget(operation) === selectedTargetKey
  )
  const historical = operations.find((operation) =>
    operation.contract.classification === 'historical' && operation.terminal && operationTarget(operation) === selectedTargetKey
  )
  const readyIssues = currentOperation?.status === 'ready' ? currentOperation.issues : []
  const running = currentOperation?.status === 'launching' || currentOperation?.status === 'running'
  const reload = (ref) => (
    <Button ref={ref} icon={<ReloadOutlined aria-hidden="true" />} loading={loading} disabled={busy} onClick={() => refresh({ force: true, targetKey: selectedTargetKey })}>
      重新检查
    </Button>
  )
  const readiness = loading ? { status: 'processing', label: '正在检查运行条件' }
    : loadError ? { status: 'error', label: '目标检查失败' }
    : customerScope.status !== 'ready' ? { status: 'warning', label: '需核对客户范围' }
    : needsCheck ? { status: 'warning', label: '需重新检查' }
    : availability.status === 'available' ? { status: 'success', label: '运行条件已满足' }
    : { status: 'warning', label: availability.label }

  const openGuide = (value) => {
    focusTarget.current = value ? 'dev-data-guide' : `dev-data-guide-${dataGuide}`
    selectDataGuide(value)
  }

  const openReceipt = (id) => {
    focusTarget.current = 'dev-data-record-detail'
    selectReceipt(id)
  }

  const returnToRecords = () => {
    focusTarget.current = `dev-data-record-${operationId}`
    selectReceipt('')
  }

  const returnToPreparation = () => {
    focusTarget.current = 'dev-data-prepare-card'
    selectDataGuide('')
  }

  const recheckReceiptTarget = (targetKey) => {
    focusTarget.current = 'dev-data-prepare-card'
    recheckTarget(targetKey)
  }

  return (
    <div className="erp-dev-hub-page erp-dev-workspace-page erp-dev-tool-page erp-dev-data-page erp-dev-testing-page--local">
      <DevPageNav />
      <DevPageHeader
        className="erp-dev-hub-header"
        title={(
          <div className="erp-dev-hub-header__copy">
            {menuTrigger}
            <span className="erp-dev-hub-header__icon"><DatabaseOutlined aria-hidden="true" /></span>
            <Title level={1} className="erp-dev-hub-title">测试数据</Title>
          </div>
        )}
        primaryNavigation
        navigation={(
          <DevTaskNav
            compact
            className="erp-dev-quality-primary-tabs"
            idPrefix="dev-data"
            ariaLabel="测试数据视图"
            items={DATA_VIEW_ITEMS}
            value={dataView === 'coverage' ? 'scope' : dataView}
            onChange={selectDataView}
          />
        )}
      />

      <main className="erp-dev-data-shell">
        <div {...(dataView === 'scope' ? preparationPanel : null)} hidden={dataView !== 'scope'}>
          {dataGuide ? (
            <WorkbenchSection className="erp-dev-data-card erp-dev-data-card--reading" id="dev-data-guide" tabIndex={-1} aria-label={guideTitles[dataGuide]}>
              <Button type="link" className="erp-dev-data-guide-back" onClick={() => openGuide('')}>返回准备数据</Button>
              {dataGuide === 'accounts' ? <DataPreparationAccounts /> : null}
              {dataGuide === 'environment' ? <DataPreparationEnvironment /> : null}
              {dataGuide === 'cleanup' ? <DataPreparationCleanup /> : null}
            </WorkbenchSection>
          ) : (
            <WorkbenchSection className="erp-dev-data-card erp-dev-data-card--reading" id="dev-data-prepare-card" title="准备手测数据" description="按所选环境补齐登记样本。" tabIndex={-1}>
              {(customerScope.status !== 'ready' || customerScope.registeredCustomers.length > 1) ? (
                <DevCustomerScopeSelector compact scope={customerScope} onChange={customerScope.selectCustomer} disabled={busy} label="客户" note="" />
              ) : null}
              <WorkbenchToolbar className="erp-dev-data-prepare-controls">
                <div className="erp-dev-data-target">
                  <label htmlFor="dev-data-target">数据目标</label>
                  <Select
                    id="dev-data-target"
                    aria-label="数据目标"
                    value={selectedTargetKey}
                    disabled={busy}
                    allowClear={false /* 不可清空：补齐手测数据须选择一个登记目标。 */}
                    options={targetOptions}
                    onChange={selectTarget}
                  />
                </div>
                <Button
                  ref={prepareButton}
                  type="primary"
                  aria-label={dailyCopy.prepareButtonLabel}
                  disabled={!canPrepare}
                  loading={preparing}
                  onClick={handlePrepare}
                >
                  {dailyCopy.prepareButtonLabel}
                </Button>
                {reload(recheckButton)}
                <Badge role="status" status={readiness.status} text={readiness.label} />
              </WorkbenchToolbar>
              <WorkbenchFacts
                layout="rows"
                aria-label="手测数据准备条件与影响"
                items={[
                { label: '将准备',
value: (
  <Space wrap size={[12, 2]}>
    {dailyCopy.scope}
    <Button type="link" icon={<RightOutlined aria-hidden="true" />} iconPosition="end" onClick={() => { focusTarget.current = 'dev-data-coverage'; selectDataView('coverage') }}>查看覆盖范围</Button>
  </Space>
                ) },
                { label: '写入影响',
value: (
  <Space wrap size={[12, 2]}>
    {dailyCopy.purpose}
    <Button id="dev-data-guide-cleanup" type="link" icon={<RightOutlined aria-hidden="true" />} iconPosition="end" onClick={() => openGuide('cleanup')}>重置与清理</Button>
  </Space>
                ) },
                { label: '准备条件',
value: (
  <Space wrap size={[12, 2]}>
    {selectedTargetKey === DEV_DATA_PREPARATION_TARGET_KEYS.localDevelopment ? '使用登记的本地开发环境。' : '准备时核对登记目标和服务器部署。'}
    <Button id="dev-data-guide-environment" type="link" icon={<RightOutlined aria-hidden="true" />} iconPosition="end" onClick={() => openGuide('environment')}>环境说明</Button>
  </Space>
                ) },
              ]}
              />
              {loadError ? <WorkbenchNotice tone="error" title="无法检查数据环境" description={loadError} /> : null}
              {summary && !loading && !loadError && availability.blockers.length ? (
                <WorkbenchNotice
                  tone="warning"
                  title="所选环境暂不能执行"
                  description={availability.blockers.map(({ code, message, nextAction }) => (
                    <div key={code}>{message}{nextAction ? ` ${nextAction}` : ''}</div>
                  ))}
                />
              ) : null}
              {hasActiveOperation ? (
                <WorkbenchNotice
                  tone="loading"
                  title={running ? '正在补齐手测数据' : '已有操作正在执行'}
                  description="执行完成后会更新结果。"
                  action={running ? <Button type="link" onClick={() => openReceipt(currentOperation.id)}>查看当前记录</Button> : null}
                />
              ) : null}
              {pollError ? <WorkbenchNotice tone="warning" title="暂时无法刷新结果" description={pollError} /> : null}
              {actionError ? <WorkbenchNotice tone="error" title="本次操作未完成" description={actionError} /> : null}
              {readyIssues.length ? <OperationIssues issues={readyIssues} /> : null}
              <div className="erp-dev-data-recent" aria-label="最近一次执行" role="region">
                {latest ? (
                  <>
                    <Space wrap size={[12, 4]}>
                      <Text type="secondary">最近一次</Text>
                      <ReceiptTime operation={latest} />
                      <StatusTag status={latest.status} />
                      <Button type="link" icon={<RightOutlined aria-hidden="true" />} iconPosition="end" onClick={() => openReceipt(latest.id)}>查看本次记录</Button>
                    </Space>
                    <Text type="secondary">{loadError ? '上次检查。' : ''}{operationOutcome(latest)}</Text>
                  </>
                ) : (
                  <Space wrap size={[12, 2]}>
                    <Text type="secondary">{loading ? '正在读取最近一次执行' : '所选环境的当前合同暂无已执行回执。'}</Text>
                    {historical ? <Button type="link" onClick={() => openReceipt(historical.id)}>查看此目标的历史记录</Button> : null}
                  </Space>
                )}
                <Space wrap size={[12, 2]}>
                  <Text type="secondary">准备完成后，按实际岗位登录开始手测。</Text>
                  <Button id="dev-data-guide-accounts" type="link" icon={<RightOutlined aria-hidden="true" />} iconPosition="end" onClick={() => openGuide('accounts')}>岗位与测试账号</Button>
                </Space>
              </div>
            </WorkbenchSection>
          )}
        </div>
        <div {...(dataView === 'coverage' ? preparationPanel : null)} hidden={dataView !== 'coverage'}>
          <WorkbenchSection
            className="erp-dev-data-card erp-dev-data-coverage"
            id="dev-data-coverage"
            title="手测数据覆盖范围"
            description="两端共用配方；选择链路只改变查看内容。"
            tools={<Button type="link" onClick={() => { focusTarget.current = 'dev-data-prepare-card'; selectDataView('scope') }}>返回准备数据</Button>}
            tabIndex={-1}
          >
            {summary?.acceptancePlan && (loading || loadError) ? <WorkbenchNotice tone="warning" title="显示上次读取的覆盖范围" /> : null}
            {summary?.acceptancePlan ? <AcceptancePlanReview plan={summary.acceptancePlan} selectedChainKey={selectedChainKey} onSelectChain={setSelectedChainKey} /> : (
                loading ? <WorkbenchNotice tone="loading" title="正在读取覆盖范围" /> : <WorkbenchEmpty title="未能读取覆盖范围" action={reload()} />
              )}
          </WorkbenchSection>
        </div>
        <div id="dev-data-panel-receipts" role="tabpanel" aria-labelledby="dev-data-tab-receipts" hidden={dataView !== 'receipts'}>
          <DataExecutionRecords
            operations={operations}
            selection={operationId}
            recordTarget={recordTarget}
            onRecordTarget={selectRecordTarget}
            onOpen={openReceipt}
            onBack={returnToRecords}
            onPrepare={returnToPreparation}
            onAccounts={() => openGuide('accounts')}
            onRecheck={recheckReceiptTarget}
            summary={summary}
            loading={loading}
            loadError={loadError}
            reload={reload()}
          />
        </div>
      </main>

      {menuDrawer}
      <Modal
        title={`补齐手测数据 · ${targetLabel}`}
        open={confirmOpen}
        okText="确认补齐"
        cancelText="取消"
        confirmLoading={executing}
        cancelButtonProps={{ disabled: executing }}
        closable={!executing}
        maskClosable={!executing}
        keyboard={!executing}
        okButtonProps={{ disabled: !canExecute || executionConfirmation !== currentOperation?.confirmationRequired }}
        onOk={handleExecute}
        onCancel={() => { if (!executing) closeConfirm() }}
        afterOpenChange={(open) => {
          if (open || dataView !== 'scope' || dataGuide) return
          const trigger = canPrepare ? prepareButton : recheckButton
          trigger.current?.focus({ preventScroll: true })
        }}
        destroyOnHidden
        focusTriggerAfterClose={false}
      >
        <Text>{dailyCopy.confirmationDescription}</Text>
      </Modal>
    </div>
  )
}

const ACCEPTANCE_DATA_DOC = 'docs/engineering/testing/全页面试用验收数据.md'
const fullAcceptance = DEV_TESTING_NAV_ITEMS.find(({ key }) => key === 'full-acceptance')
const fullAcceptanceURL = fullAcceptance.route + fullAcceptance.search

function DataPreparationAccounts() {
  return (
    <WorkbenchSection flat title="按目标核对模拟账号">
      <WorkbenchFacts
        items={[
          { label: '本地开发', value: '使用登记的 demo_* 岗位演示账号。' },
          { label: '服务器 Demo', value: '使用独立登记的 uat_* 岗位模拟账号。' },
        ]}
      />
      <p>手测按业务、采购、仓库、质检等实际责任选择账号。准备数据后，从执行记录核对本批岗位和任务。</p>
      <Space wrap>
        <DevDocumentReferenceLink path="scripts/qa/README.md" headingId="角色演示账号与登录核验" fromLabel="模拟账号">角色演示账号与登录核验</DevDocumentReferenceLink>
        <DevDocumentReferenceLink path={ACCEPTANCE_DATA_DOC} headingId="岗位分工工程资料与附件" fromLabel="模拟账号">岗位分工与验收样本</DevDocumentReferenceLink>
      </Space>
    </WorkbenchSection>
  )
}

function DataPreparationEnvironment() {
  return (
    <WorkbenchSection flat title="怎样核对数据环境">
      <WorkbenchFacts
        layout="rows"
        items={[
        { label: '本地开发', value: '使用已登记的开发库。补齐前核对数据库、迁移和后端服务可用。' },
        { label: '服务器 Demo', value: '打开确认前核对已登记目标。后端或数据库定义有未部署的改动时，先处理部署差异。' },
        { label: '两端共用', value: dailyCopy.purpose },
      ]}
      />
      <DevDocumentReferenceLink path={ACCEPTANCE_DATA_DOC} headingId="目标环境与启动前置" fromLabel="环境说明">目标环境与启动前置</DevDocumentReferenceLink>
    </WorkbenchSection>
  )
}

function DataPreparationCleanup() {
  return (
    <WorkbenchSection flat title="按环境清理与恢复">
      <ul>
        <li>共享开发与 Demo 常规补齐沿用登记批次。退出批次前先预检，再按正式流程取消或归档可编辑源单、停用主数据，保留已过账历史。</li>
        <li>完整回归使用一次性隔离库。结束后从对应回执核对是否清理完成。</li>
      </ul>
      <Space wrap>
        <DevDocumentReferenceLink path={ACCEPTANCE_DATA_DOC} headingId="退出批次与清理边界" fromLabel="清理与恢复">退出批次与清理边界</DevDocumentReferenceLink>
        <DevReadingLink to={fullAcceptanceURL} directoryDestination={(href) => href === fullAcceptanceURL} fromLabel="清理与恢复" underline={false}>查看完整回归记录</DevReadingLink>
      </Space>
    </WorkbenchSection>
  )
}

function DataPlanDetails({ children }) {
  return (
    <section className="erp-dev-reading-section">
      <h3>场景计划与范围</h3>
      <p>计划覆盖本地开发和服务器 Demo 的模拟场景。实际批次、执行环境与结果在执行记录中核对。</p>
      {children}
    </section>
  )
}

export function DataPreparationReport({ profileKey = DEV_DATA_PREPARATION_PROFILE_KEYS.fullAcceptance, section }) {
  const daily = profileKey === DEV_DATA_PREPARATION_PROFILE_KEYS.scenarioDemo
  const [params, setParams] = useDevTestingReportSearch()
  const selectedChain = params.get('planChain') || ''
  const setSelectedChain = (key) => setParams((current) => {
    const next = new URLSearchParams(current)
    next.set('planChain', key)
    return next
  }, { preventScrollReset: true, replace: true })
  const [state, setState] = React.useState(null)
  React.useEffect(() => {
    const controller = new AbortController()
    createDevDataPreparationClient().summary({ force: !daily, signal: controller.signal }).then(
      (summary) => { if (!controller.signal.aborted) setState({ summary }) },
      () => { if (!controller.signal.aborted) setState({ error: true }) }
    )
    return () => controller.abort()
  }, [daily])
  if (!state) return <WorkbenchNotice tone="loading" title="正在读取执行记录" />
  if (state.error) return <WorkbenchNotice tone="error" title={daily ? '测试数据记录读取失败' : '完整回归记录读取失败'} />
  const { summary } = state
  return (
    <>
      {daily && summary.acceptancePlan ? (
        <DataPlanDetails>
          <AcceptancePlanReview plan={summary.acceptancePlan} selectedChainKey={selectedChain} onSelectChain={setSelectedChain} />
        </DataPlanDetails>
      ) : null}
      <DataPreparationHistory
        summary={summary}
        profileKey={profileKey}
        scope={section === 'scope' ? (
          summary.acceptancePlan ? (
            <>
              <AcceptancePlanFacts plan={summary.acceptancePlan} />
              <AcceptancePlanReview plan={summary.acceptancePlan} selectedChainKey={selectedChain} onSelectChain={setSelectedChain} regression />
            </>
          ) : <WorkbenchEmpty title="暂无已登记验证范围" />
        ) : undefined}
      />
    </>
  )
}
