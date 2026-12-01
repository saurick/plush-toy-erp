import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ReloadOutlined } from '@ant-design/icons'
import { Button, Skeleton, Tag, theme, Typography } from 'antd'
import { useLocation, useNavigate } from 'react-router-dom'
import DevTimestamp from './DevTimestamp.jsx'
import { createDevDataPreparationClient } from '../config/devDataPreparation.mjs'
import {
  createDevDeliveryClient,
} from '../config/devDelivery.mjs'
import {
  buildDevDeliveryOperationOverview,
  buildDevEnvironmentEvidence,
  devEnvironmentEvidenceStatusPresentation,
} from '../config/devEnvironmentEvidence.mjs'

const { Text } = Typography
const SUMMARY_TTL_MS = 120_000
const sharedSummaryResources = {
  data: { value: null, readAt: 0, inFlight: null },
  delivery: { value: null, readAt: 0, inFlight: null },
}

function readSharedSummary(resourceKey, readSummary, { force = false } = {}) {
  const resource = sharedSummaryResources[resourceKey]
  const currentTime = Date.now()
  if (
    !force &&
    resource.value &&
    currentTime - resource.readAt < SUMMARY_TTL_MS
  ) {
    return Promise.resolve(resource.value)
  }
  if (resource.inFlight) return resource.inFlight

  const pending = Promise.resolve()
    .then(readSummary)
    .then((value) => {
      resource.value = value
      resource.readAt = Date.now()
      return value
    })
    .finally(() => {
      if (resource.inFlight === pending) resource.inFlight = null
    })
  resource.inFlight = pending
  return pending
}

function shortIdentity(value, length = 12) {
  if (typeof value !== 'string' || value === '未证明') return '未证明'
  return value.length > length ? value.slice(0, length) : value
}

function EnvironmentRow({ card, loading, expanded, onToggle }) {
  const detailId = `dev-environment-detail-${card.key}`
  return (
    <>
      <tr data-environment={card.key}>
        <th scope="row">
          <strong>{card.label}</strong>
        </th>
        {['runtime', 'candidate', 'dataset', 'acceptance'].map((key) => {
          const dimension = card.evidenceDimensions.find(
            (item) => item.key === key
          )
          const dimensionStatus = devEnvironmentEvidenceStatusPresentation(
            dimension?.status || 'not_proven'
          )
          return (
            <td key={key}>
              <Tag color={loading ? 'processing' : dimensionStatus.color}>
                {loading ? '读取中' : dimensionStatus.label}
              </Tag>
              {!loading && ['blocked', 'failed'].includes(dimension?.status) ? (
                <small>{dimension.detail}</small>
              ) : null}
            </td>
          )
        })}
        <td>
          <p>{card.nextAction}</p>
          <Button
            size="small"
            type="link"
            aria-expanded={expanded}
            aria-controls={detailId}
            onClick={onToggle}
          >
            {expanded ? '收起' : '查看'}{card.label}证据
          </Button>
        </td>
      </tr>
      <tr id={detailId} hidden={!expanded}>
        <td colSpan={6}>
          <section className="erp-dev-environment-detail" aria-label={`${card.label}证据详情`}>
            <Text>{card.scope}</Text>
            <dl className="erp-dev-environment-detail__dimensions">
              {[
                ['runtime', '运行目标'], ['candidate', '代码候选'],
                ['dataset', '数据合同'], ['acceptance', '人工验收'],
              ].map(([key, label]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>{card.evidenceDimensions.find((item) => item.key === key)?.detail || '该维度尚无证据'}</dd>
                </div>
              ))}
            </dl>
            <dl className="erp-dev-environment-detail__identity">
              {[
                ['Release / SHA', card.releaseSha],
                ['数据库', card.databaseName],
                ['Migration', card.migrationVersion],
                ['客户配置 revision', card.customerConfigRevision],
                [
                  '数据版本 / run',
                  `${card.datasetVersion} / ${card.datasetRunId}`,
                ],
                ['Semantic digest', card.semanticDigest],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd title={value}>{shortIdentity(value, 40)}</dd>
                </div>
              ))}
            </dl>
            <p>{card.datasetEvidence}</p>
            <p>{card.health}</p>
            <p>{card.rollbackBoundary}</p>
            <DevTimestamp
              value={card.readbackAt}
              action="权威读回于"
              missing="权威读回时间未证明"
            />
          </section>
        </td>
      </tr>
    </>
  )
}

const OPERATION_OVERVIEW_PRESENTATION = Object.freeze({
  loading: Object.freeze({ label: '读取中', color: 'processing' }),
  normal: Object.freeze({ label: '已读回', color: 'success' }),
  empty: Object.freeze({ label: '暂无记录', color: 'default' }),
  failure: Object.freeze({ label: '读取失败', color: 'error' }),
  stale: Object.freeze({ label: '结果已过期', color: 'warning' }),
})

function DeliveryOperationOverview({ summary, error, loading }) {
  const overview = buildDevDeliveryOperationOverview({
    summary,
    error,
    loading,
  })
  const presentation =
    OPERATION_OVERVIEW_PRESENTATION[overview.state] ||
    OPERATION_OVERVIEW_PRESENTATION.failure
  return (
    <section
      className="erp-dev-delivery-operation-overview"
      aria-labelledby="dev-delivery-operation-overview-title"
    >
      <header>
        <div>
          <strong id="dev-delivery-operation-overview-title">
            最近工作台操作
          </strong>
        </div>
        <Tag color={presentation.color}>{presentation.label}</Tag>
      </header>
      {overview.state === 'loading' ? (
        <Skeleton active paragraph={{ rows: 2 }} title={false} />
      ) : (
        <div className="erp-dev-delivery-operation-overview__facts">
          <article>
            <span>最近操作</span>
            <strong>{overview.recentOperation}</strong>
            <DevTimestamp
              value={overview.recentOperationAt}
              action="更新于"
              missing="尚无 operation 时间"
            />
          </article>
          <article>
            <span>最严重阻断</span>
            <strong>{overview.strongestBlocker}</strong>
          </article>
          <article>
            <span>最后核对</span>
            <DevTimestamp
              value={overview.lastCheckedAt}
              action="读回于"
              missing="最后核对时间未证明"
            />

          </article>
        </div>
      )}

      <section className="erp-dev-reading-section erp-dev-delivery-inline-details">
        <h3>记录范围</h3>
        <Text type="secondary">
          仅记录工作台发起的制品发布、部署、数据重建与回滚。
          GitLab Pipeline、Package 与 Release
          在“发布与部署耗时”中查看。
        </Text>
      </section>
    </section>
  )
}

export default function DevEnvironmentEvidencePanel() {
  const { token } = theme.useToken()
  const location = useLocation()
  const navigate = useNavigate()
  const selected = new URLSearchParams(location.search).get('evidenceTarget')
  const requestVersionRef = useRef(0)
  const [state, setState] = useState({
    dataSummary: sharedSummaryResources.data.value,
    deliverySummary: sharedSummaryResources.delivery.value,
    dataError: '',
    deliveryError: '',
    dataLoading: true,
    deliveryLoading: true,
  })

  const refresh = useCallback((force = false) => {
    const requestVersion = requestVersionRef.current + 1
    requestVersionRef.current = requestVersion
    const dataClient = createDevDataPreparationClient()
    const deliveryClient = createDevDeliveryClient()

    setState((current) => ({
      ...current,
      dataError: '',
      deliveryError: '',
      dataLoading: true,
      deliveryLoading: true,
    }))
    readSharedSummary('data', () => dataClient.summary({ force }), { force })
      .then((dataSummary) => {
        if (requestVersion !== requestVersionRef.current) return
        setState((current) => ({ ...current, dataSummary, dataError: '' }))
      })
      .catch(() => {
        if (requestVersion !== requestVersionRef.current) return
        setState((current) => ({
          ...current,
          dataError: '本地数据证据读取失败',
        }))
      })
      .finally(() => {
        if (requestVersion !== requestVersionRef.current) return
        setState((current) => ({ ...current, dataLoading: false }))
      })
    readSharedSummary('delivery', () => deliveryClient.summary(), { force })
      .then((deliverySummary) => {
        if (requestVersion !== requestVersionRef.current) return
        setState((current) => ({
          ...current,
          deliverySummary,
          deliveryError: '',
        }))
      })
      .catch(() => {
        if (requestVersion !== requestVersionRef.current) return
        setState((current) => ({
          ...current,
          deliveryError: '双目标交付证据读取失败',
        }))
      })
      .finally(() => {
        if (requestVersion !== requestVersionRef.current) return
        setState((current) => ({ ...current, deliveryLoading: false }))
      })
  }, [])

  useEffect(() => {
    refresh()
    return () => {
      requestVersionRef.current += 1
    }
  }, [refresh])

  const evidence = useMemo(
    () =>
      buildDevEnvironmentEvidence({
        dataSummary: state.dataSummary,
        deliverySummary: state.deliverySummary,
        dataError: state.dataError,
        deliveryError: state.deliveryError,
      }),
    [
      state.dataError,
      state.dataSummary,
      state.deliveryError,
      state.deliverySummary,
    ]
  )

  const toggle = (key) => {
    const search = new URLSearchParams(location.search)
    if (selected === key) search.delete('evidenceTarget')
    else search.set('evidenceTarget', key)
    navigate({
      pathname: location.pathname,
      search: search.toString(),
      hash: location.hash,
    }, { replace: true, state: location.state, preventScrollReset: true })
  }

  return (
    <section
      className="erp-dev-environment-evidence"
      aria-labelledby="dev-environment-evidence-title"
      aria-busy={state.dataLoading || state.deliveryLoading}
      style={{
        '--dev-env-border': token.colorBorder,
        '--dev-env-surface': token.colorBgContainer,
        '--dev-env-muted': token.colorTextSecondary,
        '--dev-env-fill': token.colorFillAlter,
      }}
    >
      <header className="erp-dev-environment-evidence__header">
        <div>
          <strong id="dev-environment-evidence-title">环境与验收事实</strong>
          <span>控制端：{evidence.controller}</span>
        </div>
        <Button
          size="small"
          icon={<ReloadOutlined />}
          loading={state.dataLoading || state.deliveryLoading}
          onClick={() => refresh(true)}
        >
          权威读回
        </Button>
      </header>
      <div className="erp-dev-environment-evidence__table-wrap">
        <table
          className="erp-dev-environment-evidence__table"
          data-table-lines="appearance"
          aria-label="环境证据对照表"
        >
          <colgroup>
            {[22, 11, 11, 11, 11, 34].map((width, index) => (
              <col key={index} style={{ width: `${width}%` }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {[
                '环境',
                '运行目标',
                '代码候选',
                '数据合同',
                '人工验收',
                '当前下一步',
              ].map((label) => (
                <th scope="col" key={label}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {evidence.cards.map((card) => (
              <EnvironmentRow
                key={card.key}
                card={card}
                expanded={selected === card.key}
                onToggle={() => toggle(card.key)}
                loading={
                  ['demo-133', 'customer-test-133'].includes(card.key)
                    ? state.dataLoading || state.deliveryLoading
                    : state.dataLoading
                }
              />
            ))}
          </tbody>
        </table>
      </div>
      <DeliveryOperationOverview
        summary={state.deliverySummary}
        error={state.deliveryError}
        loading={state.deliveryLoading}
      />
    </section>
  )
}
