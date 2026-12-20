import { useState } from 'react'
import { Button, Descriptions, Space, Tag, Typography } from 'antd'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { WorkbenchStepStrip } from '../WorkbenchPattern.jsx'
import DevTimestamp from '../DevTimestamp.jsx'
import { formatQualityGateDuration } from '../../config/devQualityGates.mjs'
import {
  STAGE_STATUS,
  MANAGED_DATABASE_STEPS,
  MANAGED_DATABASE_FLOW,
  flowStageStatus,
  flowGroups,
  longestStageId,
  operationUpdateAction,
} from '../../config/qualityGatePresentation.mjs'

import Drawer from '@/common/components/drawer/AppDrawer.jsx'

const { Text } = Typography

export function TechnicalDetails({ operation }) {
  if (!operation) return null
  return (
    <div className="erp-dev-quality-technical">
      <Descriptions
        size="small"
        column={1}
        bordered
        items={[
          operation.proofOnly
            ? {
                key: 'evidence-source',
                label: '证据来源',
                children: '当前版本正式回执（无单独运行记录）',
              }
            : {
                key: 'operation-id',
                label: 'Operation ID',
                children: (
                  <Text code copyable>
                    {operation.id}
                  </Text>
                ),
              },
          {
            key: 'commit',
            label: '完整 SHA',
            children: (
              <Text code copyable>
                {operation.repository.commit}
              </Text>
            ),
          },
          {
            key: 'fingerprint',
            label: '工作区指纹',
            children: <Text code>{operation.repository.fingerprint}</Text>,
          },
          {
            key: 'stage',
            label: '当前 stage id',
            children: <Text code>{operation.stage}</Text>,
          },
          {
            key: 'receipt',
            label: '验证记录',
            children: operation.receipt
              ? `${operation.receipt.executed} 项执行 · ${operation.receipt.passed} 项通过 · ${operation.receipt.failed} 项失败 · ${operation.receipt.skipped} 项跳过`
              : '尚未取得正式回执',
          },
          {
            key: 'cache',
            label: '缓存信息',
            children: '当前正式回执未登记独立缓存指标',
          },
          {
            key: 'cleanup',
            label: '清理读回',
            children: operation.cleanup.message,
          },
          {
            key: 'created-at',
            label: '操作开始',
            children: (
              <DevTimestamp
                value={operation.createdAt}
                missing="开始时间未证明"
              />
            ),
          },
          {
            key: 'updated-at',
            label: '最近状态时间',
            children: (
              <DevTimestamp
                value={operation.finishedAt || operation.updatedAt}
                action={operationUpdateAction(operation)}
                missing="更新时间未证明"
              />
            ),
          },
          ...(operation.cancelRequestedAt
            ? [
                {
                  key: 'cancel-requested-at',
                  label: '取消请求',
                  children: (
                    <DevTimestamp
                      value={operation.cancelRequestedAt}
                      missing="取消请求时间未证明"
                    />
                  ),
                },
              ]
            : []),
        ]}
      />
    </div>
  )
}

function StageDetails({ stage, operation }) {
  const hasSubsteps = stage.substeps.length > 0
  return (
    <div className="erp-dev-quality-flow__details">
      {hasSubsteps ? (
        <>
          <ol className="erp-dev-quality-flow__substeps">
            {stage.substeps.map((substep) => (
              <li key={substep.id}>{substep.label}</li>
            ))}
          </ol>
          <Text type="secondary">
            来自正式 runner 的固定结构；这里不推测子步骤实时状态。
          </Text>
        </>
      ) : null}
      <div className="erp-dev-quality-flow__technical-detail">
        <Text code>{stage.id}</Text>
        <Space direction="vertical" size={2}>
          <DevTimestamp
            value={stage.startedAt}
            action="开始于"
            missing="开始时间未证明"
          />
          <DevTimestamp
            value={stage.finishedAt}
            action="完成于"
            missing="完成时间未证明"
          />
        </Space>
        <Text type="secondary">
          来源：正式 {operation.profile} runner · 验证记录：
          {operation.proofOnly ? '当前版本正式回执' : '诊断运行记录'}
        </Text>
      </div>
    </div>
  )
}

export function ManagedDatabaseLifecycleGuide({ description }) {
  return (
    <div className="erp-dev-quality-managed-database">
      {description}
      <div className="erp-dev-quality-managed-database__body">
        <div className="erp-dev-quality-managed-database__copy">
          <Text strong>静态工作原理，不代表当前运行状态</Text>
          <ol>
            {MANAGED_DATABASE_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <Text type="secondary">
            本机诊断只验证当前工作区，不自动提交、推送或发布；固定提交以服务器 CI 为准。
          </Text>
        </div>
        <DiagramViewer
          chart={MANAGED_DATABASE_FLOW}
          label="本机托管数据库生命周期图"
          detailed
          showSourceOnError={false}
          flowchartHtmlLabels={false}
        />
      </div>
    </div>
  )
}

export function GateExecutionFlow({ summary, operation, profile, stages, standalone = false }) {
  const [display, setDisplay] = useState('chart')
  const [selectedStageID, setSelectedStageID] = useState('')
  const trackLabel = standalone ? '服务端诊断执行轨道' : '本机诊断执行轨道'
  const groups = flowGroups(summary, profile, stages)
  const longestId = longestStageId(stages)
  const selectedStage = stages.find(({ id }) => id === selectedStageID)

  if (stages.length === 0) return <Empty description="这条记录没有阶段明细" />
  const statuses = stages.map((stage) => flowStageStatus(stage, operation))
  const failed = statuses.filter((status) => status === 'failed').length
  const passed = statuses.filter((status) => status === 'passed').length

  return (
    <section className="erp-dev-quality-flow" aria-label={trackLabel}>
      <div className="erp-dev-quality-flow__heading">
        <Space>
          <Text strong>执行阶段</Text>
          <Text type="secondary">{stages.length} 个阶段</Text>
        </Space>
        <Segmented
          aria-label="诊断阶段视图"
          value={display}
          onChange={setDisplay}
          options={[{ label: '图表', value: 'chart' }, { label: '明细', value: 'detail' }]}
        />
      </div>
      {display === 'chart' ? (
        <WorkbenchStepStrip
          label="按阶段查看诊断结果"
          opensDialog
          onChange={setSelectedStageID}
          items={stages.map((stage, index) => {
            const status = statuses[index]
            const label = STAGE_STATUS[status]?.label || STAGE_STATUS.not_run.label
            return {
              key: stage.id,
              number: index + 1,
              status,
              title: `${index + 1}. ${stage.label} · ${label} · ${formatQualityGateDuration(stage.durationMs)}`,
            }
          })}
        />
      ) : null}
      <Text type="secondary">
        {operation.displayContext === 'history' ? '历史记录 · ' : ''}
        已通过 {passed} 项 · 未通过 {failed} 项 · 其他 {stages.length - passed - failed} 项
      </Text>
      <div className="erp-dev-quality-flow__table-wrap" hidden={display === 'chart'}>
        <table className="erp-dev-quality-flow__table" data-table-lines="appearance">
          <thead>
            <tr>
              <th scope="col">阶段</th>
              <th scope="col">结果</th>
              <th scope="col">耗时</th>
              <th scope="col"><span className="erp-dev-quality-flow__details-label">详情</span></th>
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody key={group.id}>
              <tr className="erp-dev-quality-flow__group">
                <th scope="rowgroup" colSpan={4}>{group.label}</th>
              </tr>
              {group.stages.map((stage) => {
                const index = stages.findIndex((item) => item.id === stage.id)
                const displayStatus = statuses[index]
                const status = STAGE_STATUS[displayStatus] || STAGE_STATUS.not_run
                const longest = longestId === stage.id && Number.isFinite(stage.durationMs)
                return (
                  <tr
                    key={stage.id}
                    className="erp-dev-quality-flow__step"
                    data-status={displayStatus}
                    data-emphasis={displayStatus === 'failed' ? 'failed' : displayStatus === 'running' ? 'current' : longest ? 'longest' : 'supporting'}
                    aria-current={displayStatus === 'running' ? 'step' : undefined}
                  >
                    <th scope="row">
                      <span className="erp-dev-quality-flow__number">{index + 1}</span>
                      {stage.label}
                    </th>
                    <td><Tag color={status.color}>{status.label}</Tag></td>
                    <td>
                      {Number.isFinite(stage.durationMs) ? formatQualityGateDuration(stage.durationMs) : '—'}
                      {longest ? <Text type="secondary" className="erp-dev-quality-flow__longest">最长</Text> : null}
                    </td>
                    <td>
                      <Button
                        type="link"
                        size="small"
                        aria-label={`查看${stage.label}详情`}
                        aria-haspopup="dialog"
                        onClick={() => setSelectedStageID(stage.id)}
                      >
                        查看详情
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          ))}
        </table>
      </div>
      <Drawer title={selectedStage?.label || '阶段详情'} width={760} open={Boolean(selectedStage)} onClose={() => setSelectedStageID('')} destroyOnHidden>
        {selectedStage ? <StageDetails stage={selectedStage} operation={operation} /> : null}
      </Drawer>
    </section>
  )
}
