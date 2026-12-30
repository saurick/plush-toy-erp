import React, { useEffect, useState } from 'react'
import { Alert, Checkbox, Space, Spin } from 'antd'
import { BusinessHelpLabel } from '../help/BusinessContextHelp.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { getPageLoadErrorMessage } from '@/common/utils/errorMessage'
import { listAllBOMVersions } from '../../api/bomApi.mjs'
import { getProductionBOMImpact } from '../../api/productionOrderApi.mjs'
import { bomLossRateToPercent } from '../../utils/bomMaterialGroups.mjs'
import { versionImpact } from '../../utils/productionCost.mjs'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import { ToolbarButton } from '../business-list/BusinessListLayout.jsx'
import CostGrid from './CostGrid.jsx'

function usageCells(parts) {
  return [
    parts.map((part) => part.quantity).join('、') || '—',
    parts.map((part) => `${bomLossRateToPercent(part.loss_rate)}%`).join('、') || '—',
    parts.map((part) => part.operation || '—').join('、') || '—',
    parts.map((p) => [p.piece_count && `${p.piece_count}片`, p.note].filter(Boolean).join(' · ') || '—').join('、') || '—',
  ]
}

export default function ProductionBOMImpact({ items }) {
  const [section, setSection] = useState('parts')
  const [line, setLine] = useState(items[0]?.id)
  const item = items.find((i) => i.id === line)
  const [target, setTarget] = useState(null)
  const [versions, setVersions] = useState([])
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [only, setOnly] = useState(false)
  const [retry, setRetry] = useState(0)
  const begin = useLatestRequestCoordinator()
  useEffect(() => {
    const request = begin('compare')
    const options = { signal: request.signal }
    async function load() {
      if (!item?.bom_header_id) throw new Error('该生产行缺少冻结版本')
      const list = await listAllBOMVersions(
        { product_id: item.product_id, lifecycle_scope: 'all' },
        options
      )
      if (!request.isCurrent()) return
      const choices = list.bom_versions.filter(
        (v) => v.product_id === item.product_id
      )
      const to =
        target ||
        choices.find((v) => v.status === 'ACTIVE')?.id ||
        item.bom_header_id
      setVersions(choices)
      const data = await getProductionBOMImpact(
        {
          production_order_item_id: item.id,
          from_id: item.bom_header_id,
          to_id: to,
        },
        options
      )
      if (request.isCurrent())
        { setResult({
          ...data,
          to,
          parts: versionImpact(data, item.bom_header_id, to),
        }) }
    }
    load()
      .catch((e) => {
        if (request.isCurrent())
          { setError(getPageLoadErrorMessage(e, '对照整张物料清单')) }
      })
      .finally(request.finish)
  }, [begin, item, target, retry])
  function reset() {
    setResult(null)
    setError('')
  }
  return (
    <>
      <Space wrap>
        <AppSelect
          aria-label="生产行"
          value={line}
          options={items.map((i) => ({
            value: i.id,
            label: `第 ${i.line_no} 行 · ${i.product_name_snapshot} · ${i.planned_quantity} ${i.unit_name_snapshot || ''}`,
          }))}
          onChange={(id) => {
            if (id !== line) {
              reset()
              setVersions([])
              setTarget(null)
              setLine(id)
            }
          }}
        />
        冻结版 {item?.bom_version_snapshot || '未记录'} 对照
        <AppSelect
          aria-label="对照版本"
          options={versions.map((v) => ({
            value: v.id,
            label:
              `${v.version
              } · ${
              { ACTIVE: '生效', ARCHIVED: '归档', DRAFT: '草稿' }[v.status]}`,
          }))}
          value={target || result?.to}
          onChange={(id) => {
            if (id !== target) {
              reset()
              setTarget(id)
            }
          }}
        />
        {section === 'parts' && (
          <Checkbox checked={only} onChange={(e) => setOnly(e.target.checked)}>
            仅看变动
          </Checkbox>
        )}
        {result && (
          <>
            <ToolbarButton onClick={() => setSection(section === 'parts' ? 'orders' : 'parts')}>
              {section === 'parts' ? `引用工单（${result.orders.length} 行）` : '返回材料变化'}
            </ToolbarButton>
            <span>毛向 {result.from_hair || '未填'} → {result.to_hair || '未填'}</span>
            {(result.original_note || result.note) && <span>版注 {result.original_note || '未填'} → {result.note || '未填'}</span>}
            <BusinessHelpLabel
              label="改版口径"
              description={`按本行计划量逐部位取整。换料分别列出原料移除、新料加入。已有工单保留冻结版本。版本备注 ${result.note || '未填写'}`}
            />
          </>
        )}
      </Space>
      {error ? (
        <Alert
          type="warning"
          message={error}
          action={
            <ToolbarButton
              onClick={() => {
                reset()
                setRetry(retry + 1)
              }}
            >
              重试
            </ToolbarButton>
          }
        />
      ) : !result ? (
        <Spin />
      ) : (
        section === 'parts' ? (
          <CostGrid
            headings={[
              '材料',
              '部位',
              '变动',
              '原单耗',
              '原损耗率',
              '原加工方式',
              '原片数与备注',
              '新单耗',
              '新损耗率',
              '新加工方式',
              '新片数与备注',
              '原需量',
              '新需量',
              '变化量',
              '单位',
            ]}
            rows={result.parts
              .filter((g) => !only || g.change !== '相同')
              .map((g) => [
                g.material,
                g.position || '未填',
                g.change,
                ...usageCells(g.before),
                ...usageCells(g.after),
                g.a,
                g.b,
                g.difference,
                g.unit,
              ])}
          />
      ) : (
        <>
          <strong>已发布且仍引用两版的工单 · {result.orders.length} 行</strong>
          <CostGrid
            headings={['工单', '行号', '引用版本', '计划数量', '改用对照版的用量变化']}
            rows={result.orders.map((o) => [
              o.order_no,
              o.line_no,
              o.bom_header_id === result.to ? result.to_version : result.from_version,
              o.quantity,
              o.bom_header_id === result.to ? '已引用对照版' : o.changes?.join('、') || '用量不变',
            ])}
          />
        </>
        )
      )}
    </>
  )
}
