import React, { useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Input,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd'
import { LeftOutlined, ReloadOutlined } from '@ant-design/icons'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import { PermissionCode } from '@/common/consts/permissions.generated.mjs'
import { getPageLoadErrorMessage } from '@/common/utils/errorMessage'
import { getMonthlyMaterialReview } from '../../api/productionOrderApi.mjs'
import { getBOMVersion, listBOMVersions } from '../../api/bomApi.mjs'
import { compareMaterialVersions } from '../../utils/monthlyMaterialReview.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { PRODUCTION_MATERIAL_REQUIREMENTS_STATE } from '../../utils/productionOrderModel.mjs'
import { unixSecondsToBusinessDate } from '../../utils/businessDate.mjs'
import { formatMaterialQuantity as qty } from '../../utils/engineeringMaterialSummary.mjs'
import { bomLossRateToPercent } from '../../utils/bomMaterialGroups.mjs'
import {
  MONTHLY_COST_FIELDS,
  formatTrialAmount,
} from '../../utils/monthlyCostTrial.mjs'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import { ToolbarButton } from '../business-list/BusinessListLayout.jsx'
import './monthlyMaterialReview.css'

function Grid({ headings, rows }) {
  return (
    <div className="cost-review-grid">
      <table data-table-lines="appearance">
        <thead>
          <tr>
            {headings.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, i) => (
            <tr key={i}>
              {cells.map((cell, k) => (
                <td key={headings[k]}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Versions({ row }) {
  const [result, setResult] = useState(null)
  const [refresh, setRefresh] = useState(0)
  const begin = useLatestRequestCoordinator()
  useEffect(() => {
    const request = begin('versions')
    const options = { signal: request.signal }
    const { bom_header_id: id, product_id: product } = row.item
    async function load() {
      const [frozen, list] = await Promise.all([
        getBOMVersion({ id }, options),
        listBOMVersions(
          { product_id: product, status: 'ACTIVE', limit: 2, offset: 0 },
          options
        ),
      ])
      if (!request.isCurrent()) return
      if (
        !Array.isArray(list.bom_versions) ||
        list.total !== list.bom_versions.length ||
        list.total > 1
      ) {
        throw new Error()
      }
      const current = list.bom_versions[0]
      const active = !current
        ? null
        : current.id === id
          ? frozen
          : await getBOMVersion({ id: current.id }, options)
      if (current && active?.id !== current.id) throw new Error()
      const groups = compareMaterialVersions(row, frozen, active)
      if (request.isCurrent()) setResult({ groups, frozen, active })
    }
    load()
      .catch((err) => {
        if (request.isCurrent()) {
          setResult({ error: getPageLoadErrorMessage(err, '核对物料清单版本') })
        }
      })
      .finally(request.finish)
  }, [begin, row, refresh])
  if (!result) return <Spin />
  if (result.error) {
    return (
      <Alert
        type="warning"
        message={result.error}
        action={
          <Button
            onClick={() => {
              setResult(null)
              setRefresh(refresh + 1)
            }}
          >
            重试
          </Button>
        }
      />
    )
  }
  const describe = (parts) =>
    parts
      .map((p) => `${qty(p.quantity)} / ${bomLossRateToPercent(p.loss_rate)}%`)
      .join('、') || '无同料记录'
  return (
    <>
      <Typography.Text>
        第 {row.item.line_no} 行 · {row.material.material_name_snapshot}（
        {row.material.unit_name_snapshot}） · 按部位列单件用量 /
        损耗。订单沿用发布版本。
      </Typography.Text>
      <Grid
        headings={[
          '部位',
          `冻结版 ${result.frozen.version}`,
          `当前版 ${result.active?.version || '未启用'}`,
        ]}
        rows={result.groups.map((g) => [
          g.position || '未填部位',
          describe(g.before),
          result.active ? describe(g.after) : '—',
        ])}
      />
    </>
  )
}

function Evidence({ row, note, updateNote, draft, setDraft }) {
  const [error, setError] = useState(false)
  const [saved, setSaved] = useState(false)
  const unit = row.material.unit_name_snapshot
  return (
    <div className="cost-review-evidence">
      <strong>
        {row.material.material_name_snapshot} ·{' '}
        {row.material.material_code_snapshot} · {unit}
      </strong>
      <div>
        第 {row.item.line_no} 行 · {row.item.product_name_snapshot}{' '}
        {row.item.sku_code_snapshot} · 计划 {qty(row.item.planned_quantity)}{' '}
        {row.item.unit_name_snapshot} · 冻结 BOM{' '}
        {row.item.bom_version_snapshot || '未记录'}
      </div>
      <Grid
        headings={['需求明细', '单件用量', '损耗', '标准量', '批准超领']}
        rows={row.parts.map((r, i) => [
          r.original_planned_quantity != null || r.original_material_id != null
            ? `调整前 ${r.original_material_name || ''} ${qty(
                r.original_planned_quantity ?? r.planned_quantity
              )}`
            : `第 ${i + 1} 项`,
          qty(r.unit_quantity_snapshot),
          `${bomLossRateToPercent(r.loss_rate_snapshot)}%`,
          qty(r.planned_quantity),
          qty(r.approved_over_issue_quantity),
        ])}
      />
      <strong>可见领退料凭证</strong>
      {row.entries.length ? (
        <Grid
          headings={['业务日期', '单号', '业务', '数量']}
          rows={row.entries.map((entry) => [
            unixSecondsToBusinessDate(entry.occurred_at),
            entry.fact_no,
            entry.fact_type === 'MATERIAL_RETURN' ? '退仓' : '领料',
            qty(entry.quantity),
          ])}
        />
      ) : (
        <Typography.Text type="secondary">
          当前没有可见的已过账凭证。
        </Typography.Text>
      )}
      <Typography.Text type="secondary">
        凭证按生产记录权限和仓库范围显示。正常委外发料计入已领量，不在本厂凭证中列示。
      </Typography.Text>
      <Input.TextArea
        aria-label="核对说明"
        placeholder="记录余料、补领、返工等核对线索，仅本次试算保留"
        value={draft}
        maxLength={240}
        autoSize={{ minRows: 2, maxRows: 5 }}
        onChange={(event) => {
          setDraft(event.target.value)
          setError(false)
          setSaved(false)
        }}
      />
      <Space wrap>
        <ToolbarButton
          type="primary"
          onClick={() => {
            if (!draft.trim()) {
              setError(true)
              return
            }
            updateNote(draft.trim())
            setDraft(draft.trim())
            setSaved(true)
          }}
        >
          保存核对说明
        </ToolbarButton>
        {note && (
          <Button
            onClick={() => {
              updateNote('')
              setDraft('')
              setError(false)
              setSaved(false)
            }}
          >
            清空说明
          </Button>
        )}
        {error && (
          <Typography.Text role="alert" type="danger">
            请填写核对说明
          </Typography.Text>
        )}
        {saved && <span role="status">已保留在本次试算，刷新后清空</span>}
      </Space>
    </div>
  )
}

function MaterialTable({ materials, selected, choose, split }) {
  const headers = [
    '材料 / 工单行',
    '单位',
    ...(!split ? ['净用基准', '损耗率'] : []),
    '标准量',
    '领料',
    '退仓',
    '净领量',
    '净领差异',
    '偏差率',
  ]
  return (
    <Grid
      headings={headers}
      rows={materials.map((r) => {
        const { material: m, delta: d } = r
        return [
          <Button
            type={r === selected ? 'primary' : 'link'}
            aria-pressed={r === selected}
            onClick={() => choose(r.key)}
          >
            {m.material_name_snapshot} · 第 {r.item.line_no} 行
          </Button>,
          m.unit_name_snapshot,
          ...(!split
            ? [
                qty(r.base),
                [
                  ...new Set(
                    r.parts.map(
                      (p) => `${bomLossRateToPercent(p.loss_rate_snapshot)}%`
                    )
                  ),
                ].join('、'),
              ]
            : []),
          qty(r.standard),
          qty(r.issued),
          qty(r.returned),
          <strong>{qty(r.net)}</strong>,
          d ? (
            <Tag
              color={d.sign === '+' ? 'orange' : d.sign ? 'blue' : 'default'}
            >
              {d.sign ? d.sign + qty(d.amount) : '相符'}
            </Tag>
          ) : (
            '待核'
          ),
          d?.percent ?? '—',
        ]
      })}
    />
  )
}

export default function MonthlyMaterialReview({
  trial,
  month,
  adminProfile,
  onClose,
  onEdit,
  onNote,
}) {
  const [data, setData] = useState(null)
  const [failure, setFailure] = useState('')
  const [reload, setReload] = useState(0)
  const [tab, setTab] = useState('materials')
  const [key, choose] = useState('')
  const [only, setOnly] = useState(false)
  const [split, setSplit] = useState(false)
  const [drafts, setDrafts] = useState({})
  const begin = useLatestRequestCoordinator()
  const { id, orderNo } = trial
  useEffect(() => {
    const request = begin('review')
    getMonthlyMaterialReview(id, { signal: request.signal })
      .then((next) => {
        if (next.order.order_no !== orderNo) throw new Error()
        if (request.isCurrent()) setData(next)
      })
      .catch((err) => {
        if (request.isCurrent()) {
          setFailure(getPageLoadErrorMessage(err, '读取工单用料'))
        }
      })
      .finally(request.finish)
  }, [id, orderNo, begin, reload])
  const rows = data?.materials || []
  const more = rows.filter((r) => r.delta?.sign === '+')
  const displayed = only ? more : rows
  const selected = displayed.find((r) => r.key === key) || displayed[0]
  const canReadBOM = hasActionPermission(adminProfile, PermissionCode.BOM_READ)
  const options = [
    { value: 'materials', label: '用料核对' },
    ...(canReadBOM ? [{ value: 'versions', label: 'BOM 变更' }] : []),
    { value: 'cost', label: '成本试算' },
  ]
  return (
    <Card size="small" className="cost-review" aria-label="工单用料核对">
      <div className="cost-review-tools">
        <Space wrap>
          <strong>{orderNo}</strong>
          {trial.product}
          <Typography.Text type="secondary">
            {month} 试算 · 用料按整单累计
          </Typography.Text>
        </Space>
        <Space wrap>
          <ToolbarButton
            icon={<ReloadOutlined />}
            onClick={() => {
              setData(null)
              setOnly(false)
              choose('')
              setFailure('')
              setReload(reload + 1)
            }}
          >
            刷新用料
          </ToolbarButton>
          <ToolbarButton icon={<LeftOutlined />} onClick={onClose}>
            返回工单列表
          </ToolbarButton>
        </Space>
      </div>
      <SlidingTabList
        block
        fitLabels
        aria-label="核对内容"
        options={options}
        value={tab}
        onChange={setTab}
      />
      {tab === 'cost' ? (
        <>
          <div className="cost-review-tools">
            <strong>
              完工成本 {formatTrialAmount(trial.result.finished)} 元 ·
              与计划差额 {formatTrialAmount(trial.result.variance)} 元
            </strong>
            <ToolbarButton type="primary" onClick={onEdit}>
              调整试算
            </ToolbarButton>
          </div>
          <Grid
            headings={['成本项目', '试算金额（元）', '核对依据']}
            rows={MONTHLY_COST_FIELDS.map(({ key: field, label }) => [
              label,
              trial.amounts[field] || '—',
              trial.references[field] || '—',
            ])}
          />
        </>
      ) : failure ? (
        <Alert type="warning" showIcon message={failure} />
      ) : !data ? (
        <Spin />
      ) : !rows.length ? (
        <Alert
          type="info"
          message={
            data.materialRequirementsState ===
            PRODUCTION_MATERIAL_REQUIREMENTS_STATE.NOT_REQUIRED
              ? '该工单没有材料需求。'
              : '冻结用料不完整，请在生产订单核对来源。'
          }
        />
      ) : (
        <>
          <div className="cost-review-tools">
            <Space wrap>
              <strong>材料明细 {rows.length} 项</strong>
              <Tag color="orange">多领 {more.length}</Tag>
              <Tag color="blue">
                少领 {rows.filter((r) => r.delta?.sign === '−').length}
              </Tag>
              相符 {rows.filter((r) => r.delta?.sign === '').length}
              <span>待核 {rows.filter((r) => !r.delta).length}</span>
            </Space>
            <Space wrap>
              <Checkbox
                checked={only}
                disabled={!more.length}
                onChange={(e) => setOnly(e.target.checked)}
              >
                只看多领
              </Checkbox>
              <ToolbarButton onClick={() => setSplit(!split)}>
                {split ? '整表对账' : '逐料复核'}
              </ToolbarButton>
            </Space>
          </div>
          <div
            className={
              split
                ? 'cost-review-panels cost-review-panels--split'
                : 'cost-review-panels'
            }
          >
            <div>
              <MaterialTable
                materials={displayed}
                selected={selected}
                choose={choose}
                split={split}
              />
              <Typography.Text type="secondary">
                净领差异 = 已过账领料 − 已过账退仓 −
                当前标准量。整单累计不代表本月实耗。手工未完或仍需用料时暂不判差。
              </Typography.Text>
            </div>
            {selected &&
              (tab === 'versions' && canReadBOM ? (
                <div key={selected.key}>
                  <Versions row={selected} />
                </div>
              ) : (
                <Evidence
                  key={selected.key}
                  row={selected}
                  draft={drafts[selected.key] ?? trial.materialNotes?.[selected.key] ?? ''}
                  setDraft={(value) => setDrafts((old) => ({ ...old, [selected.key]: value }))}
                  note={trial.materialNotes?.[selected.key] || ''}
                  updateNote={(value) => onNote(selected.key, value)}
                />
              ))}
          </div>
        </>
      )}
    </Card>
  )
}
