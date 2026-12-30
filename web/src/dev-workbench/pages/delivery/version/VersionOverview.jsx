import { useState } from 'react'
import { Space, Tag, Typography } from 'antd'
import ReleaseDocumentNotice from '../ReleaseDocumentNotice.jsx'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import WorkbenchObject from '../../../components/WorkbenchObject.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { DevReadingLink } from '../../../components/DevReadingNavigation.jsx'
import { buildDevRecoveryOverview, recoveryVerification } from '../../../config/devRecovery.mjs'
import { DEV_DRILL_RECOVERY_ROUTE } from '../../../config/devRoutes.mjs'
import { WorkbenchFacts, WorkbenchToolbar } from '../../../components/WorkbenchPattern.jsx'
import DevTimestamp from '../../../components/DevTimestamp.jsx'
import {
  deliveryReleaseEvidenceDescription,
  formatDeliveryBytes,
  formatDeliveryText,
  shortGitSha,
} from '../../../config/devDelivery.mjs'
import { formatQualityGateDuration } from '../../../config/devQualityGates.mjs'

const { Link, Paragraph, Text, Title } = Typography

function publicProbeLabel(status, reading) {
  if (status === 'passed') return '通过'
  if (status === 'failed') return '未通过'
  return reading ? '读取中' : '待证明'
}

export function deploymentChecks({ target, initializationPreflight, initializationReady, publicEntry, reading, selectedTargetDefinition, targetPassed }) {
  const targetBlocked = target?.status === 'blocked' || initializationPreflight?.status === 'blocked'
  const preflightPresentation = targetPassed
    ? { label: '运行态只读预检通过', color: 'success' }
    : initializationReady
      ? { label: '首次部署预检通过', color: 'processing' }
      : targetBlocked
        ? { label: '目标预检阻断', color: 'warning' }
        : { label: reading ? '目标预检读取中' : '尚未取得目标预检证明', color: reading ? 'processing' : 'default' }
  const entryPresentation = publicEntry?.status === 'passed'
    ? { label: formatDeliveryText(`入口与${selectedTargetDefinition.shortLabel}版本一致`), color: 'success' }
    : publicEntry?.status === 'blocked'
      ? { label: '公网入口检查阻断', color: 'warning' }
      : { label: reading ? '公网入口读取中' : '尚未取得公网入口证明', color: reading ? 'processing' : 'default' }
  return { preflightPresentation, entryPresentation }
}

export function VersionOverview({
  summary,
  initialLoading,
  recoverySearch,
  checkedAt,
  currentTargetSha,
  deliveryProviderName,
  initializationPreflight,
  checks,
  publicEntry,
  qualityGateIdentityCurrent,
  reading,
  releaseDecision,
  repository,
  selectedTargetDefinition,
  showPrevious,
  strictProof,
  strictSummaryLabel,
  target,
  versions,
  versionsUnavailable,
}) {
  const { preflightPresentation, entryPresentation } = checks
  const [pendingOnly, setPendingOnly] = useState(false)
  const recovery = summary && buildDevRecoveryOverview(summary)
  const verification = recovery?.target.key === selectedTargetDefinition.key
    ? recoveryVerification(recovery, showPrevious)
    : null
  const recoveryNote = initialLoading ? '正在核对' : showPrevious && verification ? '上次读回，待重新核对' : verification?.steps.restore.requirement || '尚未取得此目标的隔离恢复回执'
  const recoveryLink = recoverySearch ? (
    <DevReadingLink buttonType="default" to={`${DEV_DRILL_RECOVERY_ROUTE}?${recoverySearch}`} fromLabel="候选资格">查看恢复回执</DevReadingLink>
  ) : null
  const capacity = target?.remote?.capacity ?? initializationPreflight?.remote?.capacity
  const system = capacity?.system
  const capacitySummary = capacity && (
    <Space wrap size={[16, 4]}>
      {[
        ['系统盘', system, system?.status],
        ['Docker 数据盘', capacity.docker, capacity.docker?.status],
        ['部署盘', capacity, capacity.deploymentStatus],
      ].map(([label, disk, status]) => (
        <div key={label}>
          <Text type={['blocked', 'unknown'].includes(status) ? 'danger' : 'secondary'}>
            {label} · {status === 'unknown' || !disk ? '容量未核实' : (
              <>可用 {formatDeliveryBytes(disk.availableBytes)} / 最低 {formatDeliveryBytes(disk.minimumAvailableBytes)}</>
            )}
            {status === 'blocked' && ' · 空间不足'}
          </Text>
        </div>
      ))}
    </Space>
  )
  const publicCheckSummary = (
    <Text type="secondary">
      页面健康{' '}
      {publicProbeLabel(publicEntry?.health, reading)}
      {' · '}短信 Provider{' '}
      {publicProbeLabel(publicEntry?.provider, reading)}
    </Text>
  )
  // 筛选只控制证据行的可见性。发布结论仍由 releaseDecision 给出，旧读回不能排除待核对项。
  const latest = versionsUnavailable ? null : versions[0]
  const groups = [
    {
      title: '发布状态',
      rows: [
        {
          key: 'local',
          label: '本地候选',
          evidence: <Text code>{shortGitSha(repository?.commit)}</Text>,
          status: repository ? (repository.dirty ? '工作树有改动' : '工作树干净') : '身份未证明',
          color: repository ? (repository.dirty ? 'warning' : 'success') : 'error',
          done: repository?.dirty === false && Boolean(repository.commit),
        },
        {
          key: 'release',
          label: formatDeliveryText(`${deliveryProviderName}不可变版本`),
          evidence: versionsUnavailable ? '版本目录未读回，制品待核对' : (
            <>
              <div className="erp-dev-version-fact__primary">
                <Text strong>{latest?.version || '尚无可用版本'}</Text>
                <Text code>{shortGitSha(latest?.gitSha)}</Text>
              </div>
              <Space wrap size={[12, 4]}>
                <DevTimestamp value={latest?.publishedAt} action="发布于" missing="发布时间未证明" className="erp-dev-latest-version-published-at" />
                <Text type="secondary">{deliveryReleaseEvidenceDescription(latest)}</Text>
              </Space>
            </>
          ),
          status: latest?.promotionEligible ? '发布证据已核验' : '待核验',
          done: latest?.promotionEligible,
        },
        {
          key: 'target',
          label: formatDeliveryText(`${selectedTargetDefinition.shortLabel}运行状态`),
          evidence: (
            <>
              <div className="erp-dev-version-fact__primary"><Text code>{shortGitSha(currentTargetSha)}</Text></div>
              {system?.status === 'warning' && (
                <Text type="warning" role="status">
                  系统盘可用 {formatDeliveryBytes(system.availableBytes)}，低于 {formatDeliveryBytes(system.warningAvailableBytes)} 提醒线，请安排清理。
                </Text>
              )}
              {capacitySummary}
            </>
          ),
          status: preflightPresentation.label,
          color: preflightPresentation.color,
          done: target?.status === 'passed' && system?.status !== 'warning',
        },
        {
          key: 'public-entry',
          label: '公网入口',
          evidence: (
            <>
              <div className="erp-dev-version-fact__primary"><Text code>{shortGitSha(publicEntry?.gitSha)}</Text></div>
              {publicCheckSummary}{' '}
              <Link href={publicEntry?.endpoint || selectedTargetDefinition.endpoint} rel="noreferrer">打开公网页面</Link>
            </>
          ),
          status: entryPresentation.label,
          color: entryPresentation.color,
          done: publicEntry?.status === 'passed',
        },
      ],
    },
    {
      title: '准备条件',
      rows: [
        {
          key: 'restore',
          label: '成套备份与隔离恢复',
          evidence: recoveryNote,
          status: initialLoading ? '正在核对' : verification?.steps.restore.detail || '待取证',
          done: verification?.paired,
        },
        { key: 'opening', label: '期初库存与未结账款', evidence: '承接真实存量时另行对账，当前未接入对账回执。', status: '按适用范围核对' },
        { key: 'signoff', label: '岗位验收与签收', evidence: '待取证 · 以固定版本的客户岗位实办与签收记录为准。', status: '待取证' },
      ],
    },
  ]
  const pending = (row) => showPrevious || initialLoading || !row.done
  const pendingCount = groups.flatMap(({ rows }) => rows).filter(pending).length
  return (
    <div className="erp-dev-version-overview erp-workbench-stack">
      {showPrevious ? (
        <p role="status" className="erp-dev-version-workspace__evidence-note">
          <DevTimestamp value={checkedAt} action="上次读回于" missing="上次读回时间未证明" />
          {reading ? ' · 正在重新核对' : ' · 待重新核对'}
        </p>
      ) : null}
      <aside
        className="erp-dev-version-next erp-workbench-stack"
        data-decision={releaseDecision.color}
        aria-label="当前发布结论与下一步"
      >
        <WorkbenchObject
          embedded
          label={selectedTargetDefinition.shortLabel}
          summary={<Title level={3}>{releaseDecision.title}</Title>}
          detail={(
            <WorkbenchFacts
              layout="rows"
              items={[
                { label: '候选提交', value: shortGitSha(repository?.commit) },
                { label: '本地严格诊断', value: strictSummaryLabel },
                { label: '目标预检', value: preflightPresentation.label },
                { label: '运行版本', value: shortGitSha(currentTargetSha) },
                { label: '公网入口', value: entryPresentation.label },
              ]}
            />
          )}
        />
        <Paragraph>{releaseDecision.description}</Paragraph>
        <ReleaseDocumentNotice result={showPrevious ? null : summary?.documentSync} reading={initialLoading || reading} />

        <section
          className="erp-dev-version-quality-gate-summary"
          aria-label="本地严格诊断摘要"
        >
          <Space wrap size={6}>
            <Text strong>本地严格诊断</Text>
            <Tag
              color={
                strictProof?.current && strictProof.status === 'passed' && qualityGateIdentityCurrent
                  ? 'success'
                  : 'warning'
              }
            >
              {strictSummaryLabel}
            </Tag>
          </Space>
          <Space wrap size={[12, 4]}>
            <Text type="secondary">
              实际耗时{' '}
              {formatQualityGateDuration(strictProof?.receipt?.durationMs)}
              {' · '}
              {strictProof?.reused ? '可信复用' : '本地新执行或尚未执行'}
            </Text>
            <DevTimestamp
              value={strictProof?.receipt?.finishedAt}
              action="完成于"
              missing="完成时间未证明"
              className="erp-dev-quality-gate-finished-at"
            />
          </Space>
        </section>
      </aside>

      <div className="erp-dev-version-overview__main">
        <WorkbenchToolbar tools={recoveryLink}>
          <ToolbarButton aria-pressed={pendingOnly} onClick={() => setPendingOnly(!pendingOnly)}>
            {pendingOnly ? '显示全部核对项' : `只看待核对（${pendingCount}）`}
          </ToolbarButton>
        </WorkbenchToolbar>
        <div className="erp-dev-version-facts-wrap">
          <AppReadTable className="erp-dev-version-facts" aria-label="发布状态摘要">
            <thead>
              <tr><th scope="col">核对项</th><th scope="col">当前值与证据</th><th scope="col">状态</th></tr>
            </thead>
            {groups.map(({ title, rows }) => {
              const visible = pendingOnly ? rows.filter(pending) : rows
              return (
                <tbody key={title} aria-label={title}>
                  <tr className="erp-dev-version-group">
                    <th scope="rowgroup" colSpan={3}>{title} · {visible.length} 项</th>
                  </tr>
                  {visible.map((row) => (
                    <tr className="erp-dev-version-fact" data-kind={row.key} key={row.key}>
                      <th scope="row">{row.label}</th>
                      <td>{row.evidence}</td>
                      <td><Tag color={row.color}>{row.status}</Tag></td>
                    </tr>
                  ))}
                </tbody>
              )
            })}
          </AppReadTable>
        </div>
      </div>
    </div>
  )
}
