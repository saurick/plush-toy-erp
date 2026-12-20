import { Space, Tag, Typography } from 'antd'
import WorkbenchObject from '../../../components/WorkbenchObject.jsx'
import { WorkbenchFacts } from '../../../components/WorkbenchPattern.jsx'
import DevTimestamp from '../../../components/DevTimestamp.jsx'
import {
  deliveryReleaseEvidenceDescription,
  formatDeliveryBytes,
  shortGitSha,
} from '../../../config/devDelivery.mjs'
import { formatQualityGateDuration } from '../../../config/devQualityGates.mjs'

const { Link, Paragraph, Text, Title } = Typography

function publicProbeLabel(status, reading) {
  if (status === 'passed') return '通过'
  if (status === 'failed') return '未通过'
  return reading ? '读取中' : '待证明'
}

export function VersionOverview({
  compact = false,
  checkedAt,
  currentTargetSha,
  deliveryProviderName,
  initializationPreflight,
  initializationReady,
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
  targetPassed,
  versions,
}) {
  const targetBlocked = target?.status === 'blocked' || initializationPreflight?.status === 'blocked'
  const preflightPresentation = targetPassed
    ? { label: '运行态只读预检通过', color: 'success' }
    : initializationReady
      ? { label: '首次部署预检通过', color: 'processing' }
      : targetBlocked
        ? { label: '目标预检阻断', color: 'warning' }
        : { label: reading ? '目标预检读取中' : '尚未取得目标预检证明', color: reading ? 'processing' : 'default' }
  const entryPresentation = publicEntry?.status === 'passed'
    ? { label: `入口与${selectedTargetDefinition.shortLabel}版本一致`, color: 'success' }
    : publicEntry?.status === 'blocked'
      ? { label: '公网入口检查阻断', color: 'warning' }
      : { label: reading ? '公网入口读取中' : '尚未取得公网入口证明', color: reading ? 'processing' : 'default' }
  const capacitySummary = (
    <Text type="secondary">
      可用空间{' '}
      {formatDeliveryBytes(
        target?.remote?.capacity?.availableBytes ??
          initializationPreflight?.remote?.capacity?.availableBytes
      )}
      {' / '}最低要求{' '}
      {formatDeliveryBytes(
        target?.remote?.capacity?.minimumAvailableBytes ??
          initializationPreflight?.remote?.capacity?.minimumAvailableBytes
      )}
    </Text>
  )
  const publicCheckSummary = (
    <Text type="secondary">
      页面健康{' '}
      {publicProbeLabel(publicEntry?.health, reading)}
      {' · '}短信 Provider{' '}
      {publicProbeLabel(publicEntry?.provider, reading)}
    </Text>
  )
  const report = (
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
          <section className="erp-dev-reading-section erp-dev-delivery-inline-details">
            <h3>时间与耗时</h3>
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
          </section>

        </section>
      </aside>

      <div className="erp-dev-version-overview__main">
        <div className="erp-dev-version-facts-wrap">
          <table className="erp-dev-version-facts" data-table-lines="appearance" aria-label="发布状态摘要">
            <thead>
              <tr>
                <th scope="col">核对项</th>
                <th scope="col">当前值与证据</th>
              </tr>
            </thead>
            <tbody>
              <tr className="erp-dev-version-fact" data-kind="local">
                <th scope="row">本地候选</th>
                <td>
                  <div className="erp-dev-version-fact__primary">
                    <Text code>{shortGitSha(repository?.commit)}</Text>
                    {repository ? (
                      <Tag color={repository.dirty ? 'warning' : 'success'}>
                        {repository.dirty ? '工作树有改动' : '工作树干净'}
                      </Tag>
                    ) : (
                      <Tag color="error">身份未证明</Tag>
                    )}
                  </div>
                </td>
              </tr>
              <tr className="erp-dev-version-fact" data-kind="release">
                <th scope="row">{deliveryProviderName}不可变版本</th>
                <td>
                  <div className="erp-dev-version-fact__primary">
                    <Text strong>{versions[0]?.version || '尚无可用版本'}</Text>
                    <Text code>{shortGitSha(versions[0]?.gitSha)}</Text>
                  </div>
                  {versions[0] && !versions[0].promotionEligible ? (
                    <Text type="secondary">
                      {deliveryReleaseEvidenceDescription(versions[0])}
                    </Text>
                  ) : null}
                </td>
              </tr>
              <tr className="erp-dev-version-fact" data-kind="target">
                <th scope="row">
                  {selectedTargetDefinition.shortLabel}运行状态
                </th>
                <td>
                  <div className="erp-dev-version-fact__primary">
                    <Text code>{shortGitSha(currentTargetSha)}</Text>
                    <Tag color={preflightPresentation.color}>{preflightPresentation.label}</Tag>
                  </div>
                  {!targetPassed ? capacitySummary : null}
                </td>
              </tr>
              <tr className="erp-dev-version-fact" data-kind="public-entry">
                <th scope="row">公网入口</th>
                <td>
                  <div className="erp-dev-version-fact__primary">
                    <Text code>{shortGitSha(publicEntry?.gitSha)}</Text>
                    <Tag color={entryPresentation.color}>{entryPresentation.label}</Tag>
                  </div>
                  {publicEntry?.status !== 'passed' ? publicCheckSummary : null}
                  <Link
                    href={
                      publicEntry?.endpoint || selectedTargetDefinition.endpoint
                    }
                    rel="noreferrer"
                  >
                    打开公网页面
                  </Link>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <details className="erp-dev-delivery-inline-details">
          <summary>版本与目标详情</summary>
          <Text strong>不可变制品</Text>
          <DevTimestamp
            value={versions[0]?.publishedAt}
            action="发布于"
            missing="发布时间未证明"
            className="erp-dev-latest-version-published-at"
          />
          <Text type="secondary">
            {deliveryReleaseEvidenceDescription(versions[0])}
          </Text>
          {targetPassed ? (
            <>
              <Text strong>目标容量</Text>
              {capacitySummary}
            </>
          ) : null}
          {publicEntry?.status === 'passed' ? (
            <>
              <Text strong>公网检查</Text>
              {publicCheckSummary}
            </>
          ) : null}
        </details>
      </div>
    </div>
  )
  if (!compact) return report
  return (
    <details key={selectedTargetDefinition.key} className="erp-dev-version-review">
      <summary>
        <strong>候选版本资格</strong>
        <span className="erp-dev-version-review__verdict">{releaseDecision.title}</span>
        {showPrevious ? <Tag>上次结果待核对</Tag> : (
          <>
            <Tag color={qualityGateIdentityCurrent && strictProof?.current && strictProof.status === 'passed' ? 'success' : 'warning'}>本地严格诊断 · {strictSummaryLabel}</Tag>
            <Tag color={preflightPresentation.color}>{preflightPresentation.label}</Tag>
            <Tag color={entryPresentation.color}>{entryPresentation.label}</Tag>
          </>
        )}
      </summary>
      {report}
    </details>
  )
}
