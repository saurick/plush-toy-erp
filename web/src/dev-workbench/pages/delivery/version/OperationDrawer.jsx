import { Alert, Card, List, Space, Tag, Typography } from 'antd'
import { useId, useMemo, useRef } from 'react'
import Drawer from '@/common/components/drawer/AppDrawer.jsx'
import Directory, { DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import {
  StatusTag,
  OperationMetricItem,
  issueDescription,
  operationActionLabel,
  deliveryTargetLabel,
  operationUpdateAction,
} from './shared.jsx'
import DevTimestamp from '../../../components/DevTimestamp.jsx'
import { OperationEvidence } from './OperationEvidence.jsx'
import { DevTimingBars } from '../../../components/DevPipelineTimingPanel.jsx'
import useDirectoryReading from '../../../hooks/useDirectoryReading.js'
import {
  deliveryOperationMessagePresentation,
  deliveryRetryPresentation,
  formatDeliveryDuration,
  shortGitSha,
} from '../../../config/devDelivery.mjs'

const { Text } = Typography

export function OperationDrawer({
  clearOperationDetailFocusRestoreTimer,
  closeOperationDetail,
  operationDetail,
  operationDetailView,
  restoreOperationDetailTriggerFocus,
  ...contentProps
}) {
  return (
    <Drawer
      title={operationDetailView.title}
      open={Boolean(operationDetail)}
      width={640}
      styles={{ body: { padding: 0, overflow: 'hidden' } }}
      onClose={closeOperationDetail}
      afterOpenChange={(open) => {
        if (open) return
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            if (restoreOperationDetailTriggerFocus()) {
              clearOperationDetailFocusRestoreTimer()
            }
          })
        })
      }}
      destroyOnHidden
    >
      {operationDetail ? (
        <OperationDetailContent
          key={operationDetail.id}
          {...contentProps}
          operationDetail={operationDetail}
          operationDetailView={operationDetailView}
        />
      ) : null}
    </Drawer>
  )
}

function OperationDetailContent({
  operationCachePresentation,
  operationDetail,
  operationDetailIdempotency,
  operationDetailLoading,
  operationDetailNeedsRetryCard,
  operationDetailView,
  operationReleaseMetricItems,
  operationServerDigest,
  operationTargetMetricItems,
  operationWebDigest,
  renderOperationActions,
}) {
  const prefix = useId()
  const contentRef = useRef(null)
  const scrollRef = useRef(null)
  const { metricsKind, metricsTitle } = operationDetailView
  const isRelease = metricsKind === 'release'
  const metricItems = isRelease ? operationReleaseMetricItems : operationTargetMetricItems
  const hasMetrics = isRelease || metricItems.length > 0
  const sections = useMemo(() => {
    const titles = {
      overview: '操作概况',
      evidence: '检查结果与追溯',
      timing: '操作耗时',
      ...(hasMetrics ? { metrics: metricsTitle } : {}),
      technical: '技术详情与状态事件',
    }
    return Object.fromEntries(Object.entries(titles).map(([key, title]) => [key, {
      id: `${prefix}-${key}`,
      title,
    }]))
  }, [hasMetrics, metricsTitle, prefix])
  const sectionIds = useMemo(() => Object.values(sections).map(({ id }) => id), [sections])
  const { currentId, jumpTo } = useDirectoryReading(sectionIds, contentRef, scrollRef)

  const openSection = (id) => {
    const section = document.getElementById(id)
    if (section instanceof HTMLDetailsElement) section.open = true
    jumpTo(id)
    const focusTarget = section?.querySelector(':scope > summary') || section
    focusTarget?.focus({ preventScroll: true })
  }

  return (
    <div className="erp-dev-operation-detail">
      <Directory
        className="erp-directory-list--inline erp-dev-operation-detail__directory"
        aria-label="操作详情目录"
      >
        {Object.values(sections).map(({ id, title }) => (
          <DirectoryItem
            key={id}
            aria-controls={id}
            aria-current={id === currentId ? 'location' : undefined}
            onClick={() => openSection(id)}
          >
            {title}
          </DirectoryItem>
        ))}
      </Directory>
      <div className="erp-dev-operation-detail__scroll" ref={scrollRef}>
        <div className="erp-dev-operation-detail__sections" ref={contentRef}>
          <Space
            id={sections.overview.id}
            role="region"
            aria-label={sections.overview.title}
            tabIndex={-1}
            direction="vertical"
            size={16}
          >
            <Space wrap>
              <StatusTag status={operationDetail.status} />
              <Text strong>
                {operationActionLabel(
                  operationDetail.action,
                  operationDetail.promotionMode,
                  operationDetail.target
                )}{' '}
                · {operationDetail.version}
              </Text>
              <Tag>{deliveryTargetLabel(operationDetail.target)}</Tag>
              <Text code>{shortGitSha(operationDetail.gitSha)}</Text>
            </Space>
            {renderOperationActions(operationDetail, { detail: true })}
            <Space wrap size={[12, 4]}>
              <DevTimestamp
                value={operationDetail.createdAt}
                action="开始于"
                missing="开始时间未证明"
                className="erp-dev-operation-detail-time"
              />
              <DevTimestamp
                value={operationDetail.updatedAt}
                action={operationUpdateAction(operationDetail)}
                missing="更新时间未证明"
                className="erp-dev-operation-detail-time"
              />
            </Space>
            {operationDetailNeedsRetryCard ? (
              <Card size="small" title="执行与重试">
                <Space direction="vertical" size={4} style={{ width: '100%' }}>
                  <Text strong>{operationDetailIdempotency.label}</Text>
                  <Text type="secondary">
                    {deliveryRetryPresentation(operationDetail.retry)}
                  </Text>
                  {operationDetail.idempotency.retryOfOperationId ? (
                    <Text type="secondary">
                      关联上一次操作：
                      {operationDetail.idempotency.retryOfOperationId.slice(0, 8)}
                    </Text>
                  ) : null}
                </Space>
              </Card>
            ) : null}
          </Space>
          <OperationEvidence
            id={sections.evidence.id}
            title={sections.evidence.title}
            operation={operationDetail}
            loading={operationDetailLoading}
          />
          <Card
            id={sections.timing.id}
            role="region"
            aria-label={sections.timing.title}
            tabIndex={-1}
            size="small"
            title={sections.timing.title}
          >
            <Space direction="vertical" size={8} style={{ width: '100%' }}>
              <Text strong>
                {operationDetailView.timingLabel}{' '}
                {formatDeliveryDuration(operationDetail.durationMs)}
              </Text>
              <DevTimingBars
                stages={operationDetail.stages}
                totalDurationMs={operationDetail.durationMs}
                limit={100}
                presentStage={deliveryOperationMessagePresentation}
              />
            </Space>
          </Card>
          {sections.metrics ? (
            <Card
              id={sections.metrics.id}
              role="region"
              aria-label={metricsTitle}
              tabIndex={-1}
              size="small"
              title={metricsTitle}
            >
              {isRelease ? (
                <Text type="secondary" className="erp-dev-operation-scope-note">
                  {operationDetailView.scopeNote}
                </Text>
              ) : null}
              {metricItems.length > 0 ? (
                <div className="erp-dev-operation-metrics">
                  {metricItems.map((item) => (
                    <OperationMetricItem
                      key={item.key}
                      label={item.label}
                      value={item.value}
                    />
                  ))}
                </div>
              ) : (
                <Text type="secondary">制品清单尚未读回</Text>
              )}
              {!isRelease && operationDetail.metrics.targetCacheHit != null ? (
                <Space direction="vertical" size={4} style={{ width: '100%' }}>
                  <Text type="secondary">
                    命中来源：{operationCachePresentation.source}
                  </Text>
                  <Text type="secondary">
                    命中依据：
                    {operationCachePresentation.basis.length > 0
                      ? operationCachePresentation.basis.join('、')
                      : '无（已执行冷路径）'}
                  </Text>
                  <Text type="secondary">
                    缓存命中后仍执行：
                    {operationCachePresentation.stillExecuted.join('、')}
                  </Text>
                </Space>
              ) : null}
            </Card>
          ) : null}
          {operationDetail.issues.length > 0 ? (
            <Alert
              type={operationDetail.status === 'abandoned' ? 'info' : operationDetail.status === 'invalidated' ? 'warning' : 'error'}
              showIcon
              message={['abandoned', 'invalidated'].includes(operationDetail.status) ? '计划收口记录' : '已记录问题'}
              description={issueDescription(operationDetail.issues)}
            />
          ) : null}
          <section id={sections.technical.id} className="erp-dev-reading-section erp-dev-operation-technical-details">
            <h3>{sections.technical.title}</h3>
            <div className="erp-dev-operation-technical-details__content">
              <Space direction="vertical" size={4} style={{ width: '100%' }}>
                <Text type="secondary" copyable={{ text: operationDetail.id }}>
                  操作 ID：{operationDetail.id}
                </Text>
                <Text
                  type="secondary"
                  copyable={{ text: operationDetail.gitSha }}
                >
                  提交：{operationDetail.gitSha}
                </Text>
                {operationDetail.evidence ? (
                  <>
                    <Text type="secondary" copyable>
                      回执 SHA256：{operationDetail.evidence.receiptSha256}
                    </Text>
                    {operationDetail.evidence.backup?.sha256 ? (
                      <>
                        <Text type="secondary" copyable>
                          备份标识：{operationDetail.evidence.backup.alias}
                        </Text>
                        <Text type="secondary" copyable>
                          备份 SHA256：{operationDetail.evidence.backup.sha256}
                        </Text>
                      </>
                    ) : null}
                  </>
                ) : null}
                <Text type="secondary">
                  重复请求识别依据：
                  {operationDetailIdempotency.basis.join('、')}
                </Text>
                <Text type="secondary">
                  重试状态：{deliveryRetryPresentation(operationDetail.retry)}
                </Text>
                {operationServerDigest && operationWebDigest ? (
                  <>
                    <Text
                      type="secondary"
                      code
                      copyable={{ text: operationServerDigest }}
                    >
                      Server {operationServerDigest}
                    </Text>
                    <Text
                      type="secondary"
                      code
                      copyable={{ text: operationWebDigest }}
                    >
                      Web {operationWebDigest}
                    </Text>
                  </>
                ) : null}
              </Space>
              <List
                loading={operationDetailLoading}
                header="状态事件（最多 100 条，按需读取）"
                dataSource={operationDetail.events}
                locale={{ emptyText: '暂无状态事件' }}
                renderItem={(event) => (
                  <List.Item>
                    <Space direction="vertical" size={4}>
                      <Space wrap>
                        <StatusTag status={event.status} />
                        <DevTimestamp
                          value={event.at}
                          action=""
                          missing="事件时间未证明"
                          className="erp-dev-operation-event-time"
                        />
                      </Space>
                      <Text
                        title={
                          deliveryOperationMessagePresentation(event.message)
                            .title
                        }
                      >
                        {
                          deliveryOperationMessagePresentation(event.message)
                            .label
                        }
                      </Text>
                    </Space>
                  </List.Item>
                )}
              />
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
