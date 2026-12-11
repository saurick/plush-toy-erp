import React, { useEffect, useState } from 'react'
import { Button, Checkbox, Tag, Typography } from 'antd'
import { Link, useLocation } from 'react-router-dom'
import Table from '@/common/components/table/AppTable'
import { readEmbeddedBuildIdentity } from '@/common/runtime/buildIdentity.mjs'
import { downloadBlob } from '@/common/utils/downloadBlob.mjs'
import { buildBusinessUsabilityReview, parseBusinessUsabilityReview } from '../config/devBusinessUsabilityReview.mjs'
import DevTimestamp from './DevTimestamp.jsx'
import { WorkbenchFacts, WorkbenchSection } from './WorkbenchPattern.jsx'

const { Text } = Typography
const { gitSHA, releaseVersion, local } = readEmbeddedBuildIdentity()
const REVIEW_BASELINE = gitSHA || (local ? '本地工作台清单' : releaseVersion || '当前工作台清单')
const STORAGE_KEY = `erp:dev:business-usability-review:${gitSHA || releaseVersion || 'workbench'}`
const RUNTIME_EVIDENCE = '实测证据需另行关联页面、环境和操作。'

function loadLocalReview() {
  try {
    return { record: parseBusinessUsabilityReview(window.localStorage.getItem(STORAGE_KEY)), unavailable: false }
  } catch {
    return { record: parseBusinessUsabilityReview(null), unavailable: true }
  }
}

export default function DevBusinessUsabilityReview({ view }) {
  const scope = view === 'scope'
  const { search, state } = useLocation()
  const [saved, setSaved] = useState(loadLocalReview)
  const [exportFailed, setExportFailed] = useState(false)
  const review = buildBusinessUsabilityReview(saved.record, REVIEW_BASELINE)
  const { total, checked, pending } = review.summary
  const relatedSearch = new URLSearchParams(search)
  relatedSearch.set('view', scope ? 'results' : 'scope')

  useEffect(() => {
    const refresh = (event) => {
      if (event.key === STORAGE_KEY || event.key === null) setSaved(loadLocalReview())
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])

  const setChecked = (key, marked) => {
    try {
      const storage = window.localStorage
      const record = parseBusinessUsabilityReview(storage.getItem(STORAGE_KEY))
      const checkedKeys = new Set(record.checkedKeys)
      if (marked) checkedKeys.add(key)
      else checkedKeys.delete(key)
      const next = { checkedKeys: [...checkedKeys], updatedAt: new Date().toISOString() }
      storage.setItem(STORAGE_KEY, JSON.stringify(next))
      setSaved({ record: next, unavailable: false })
    } catch {
      setSaved((current) => ({ ...current, unavailable: true }))
    }
  }

  const exportReview = () => {
    try {
      const blob = new Blob([JSON.stringify(review, null, 2)], { type: 'application/json' })
      downloadBlob(blob, '页面说明检查记录.json')
      setExportFailed(false)
    } catch {
      setExportFailed(true)
    }
  }

  const toggleView = (
    <Link className="erp-dev-reading-link" to={{ search: relatedSearch.toString() }} state={state}>
      {scope ? '查看检查结果' : '返回检查范围'}
    </Link>
  )
  const exportButton = <Button onClick={exportReview} disabled={saved.unavailable}>导出检查记录</Button>
  const columns = [
    { title: '检查项', dataIndex: 'label', rowScope: 'row' },
    {
      title: scope ? '标准' : '记录',
      key: 'review',
      render: (_, item) => scope ? item.criterion : (
        <Tag color={item.checked ? 'green' : undefined}>{item.checked ? '已人工核对' : '待核对'}</Tag>
      ),
    },
    {
      title: scope ? '状态' : '依据',
      key: 'evidence',
      render: (_, item) => scope ? (
        <Checkbox
          checked={item.checked}
          aria-label={`${item.label} 已人工核对`}
          onChange={(event) => setChecked(item.key, event.target.checked)}
        >
          已人工核对
        </Checkbox>
      ) : item.criterion,
    },
  ]

  return (
    <>
      {saved.unavailable ? (
        <Text type="danger" role="alert">浏览器存储无法读取或保存检查记录，请允许站点存储后重试。</Text>
      ) : null}
      {!scope ? (
        <WorkbenchSection aria-label="人工核对摘要" description="以下记录来自当前浏览器。尚未勾选的项目显示为待核对。">
          <WorkbenchFacts
            items={[
              { label: '核对项目', value: <strong>{total}</strong> },
              { label: '已人工核对', value: <strong>{checked}</strong> },
              { label: '待核对', value: <strong>{pending}</strong> },
            ]}
          />
        </WorkbenchSection>
      ) : null}
      <WorkbenchSection
        title={scope ? '页面说明检查范围' : '人工核对结果'}
        description={scope ? '逐项核对页面说明与可用性，勾选记录保存在当前浏览器。' : undefined}
        tools={toggleView}
        footer={scope ? exportButton : undefined}
      >
        <Table rowKey="key" size="small" columns={columns} dataSource={review.items} pagination={false} />
      </WorkbenchSection>
      {!scope ? (
        <WorkbenchSection title="记录身份" footer={exportButton}>
          <WorkbenchFacts
            items={[
              { label: '资料基线', value: review.baseline },
              { label: '记录类型', value: `${review.recordType} · 本地人工核对` },
              { label: '最近修改', value: <DevTimestamp value={review.updatedAt} missing="尚无记录" /> },
              { label: '运行证据', value: RUNTIME_EVIDENCE },
            ]}
          />
        </WorkbenchSection>
      ) : null}
      {exportFailed ? <Text type="danger" role="alert">检查记录导出失败，请重试。</Text> : null}
    </>
  )
}
