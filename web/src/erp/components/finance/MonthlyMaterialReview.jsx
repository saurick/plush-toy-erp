import { createPortal } from 'react-dom'
import React, { useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Checkbox,
  Input,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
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
import Grid from './CostGrid.jsx'
import ProductionBOMImpact from './ProductionBOMImpact.jsx'
import BusinessModal from '../business-list/BusinessModal.jsx'
import { BusinessHelpLabel } from '../help/BusinessContextHelp.jsx'
import ProductionCostPanel, { CostReviewTabs } from './ProductionCostPanel.jsx'
import { canReviewCosts } from '../../utils/productionCost.mjs'
import './monthlyMaterialReview.css'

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
  if (!result.groups.length) {
    return (
      <Alert
        type="info"
        showIcon
        message={`${row.material.material_name_snapshot} · ${row.material.unit_name_snapshot} 在所查版本中没有同料同单位记录`}
        description="工单换料不改写 BOM。请在用料核对中查看调整前的材料和数量。"
      />
    )
  }
  const usage = (parts) => parts.map((p) => qty(p.quantity)).join('、') || '无同料记录'
  const loss = (parts) => parts.map((p) => `${bomLossRateToPercent(p.loss_rate)}%`).join('、') || '—'
  return (
    <>
      <Typography.Text>
        第 {row.item.line_no} 行 · {row.material.material_name_snapshot}（
        {row.material.unit_name_snapshot}） · 按部位核对单耗与损耗，订单沿用发布版本。
        冻结版 {result.frozen.version}，当前版 {result.active?.version || '未启用'}。
      </Typography.Text>
      <Grid
        headings={['部位', '冻结单耗', '冻结损耗率', '当前单耗', '当前损耗率']}
        rows={result.groups.map((g) => [
          g.position || '未填部位',
          usage(g.before),
          loss(g.before),
          result.active ? usage(g.after) : '—',
          result.active ? loss(g.after) : '—',
        ])}
      />
    </>
  )
}

function Evidence({ row, note, updateNote, draft, setDraft, locked }) {
  const [entriesOpen, setEntriesOpen] = useState(false)
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState(false)
  const [saved, setSaved] = useState(false)
  const unit = row.material.unit_name_snapshot
  return (
    <div className="cost-review-evidence">
      <div className="cost-review-tools">
        <BusinessHelpLabel
          label={`${row.material.material_name_snapshot} · ${row.material.material_code_snapshot} · ${unit}`}
          description={`第 ${row.item.line_no} 行 · ${row.item.product_name_snapshot} ${row.item.sku_code_snapshot || ''} · 计划 ${qty(row.item.planned_quantity)} ${row.item.unit_name_snapshot} · 冻结 BOM ${row.item.bom_version_snapshot || '未记录'}`}
        />
        <Space wrap>
          {!writing && (
            <ToolbarButton onClick={() => setEntriesOpen(!entriesOpen)}>
              {entriesOpen ? '返回需求明细' : '领退料凭证'}
            </ToolbarButton>
          )}
          <ToolbarButton onClick={() => setWriting(!writing)}>
            {writing ? (entriesOpen ? '返回领退料凭证' : '返回需求明细') : '核对说明'}
          </ToolbarButton>
        </Space>
      </div>
      {writing ? (
        <>
          <Input.TextArea
            autoFocus
            aria-label="核对说明"
            disabled={locked}
            placeholder="记录余料、补领、返工等核对线索，保存成本核对后可回查"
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
              disabled={locked}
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
                disabled={locked}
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
            {saved && <span role="status">已加入本次试算。核对版本保存后可回查，未保存的内容刷新后清空。</span>}
          </Space>
        </>
      ) : !entriesOpen ? (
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
      ) : (
        <>
          <Typography.Text type="secondary">
            凭证按生产记录权限和仓库范围显示。正常委外发料计入已领量，不在本厂凭证中列示。
          </Typography.Text>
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
            <Typography.Text type="secondary">当前没有可见的已过账凭证。</Typography.Text>
          )}
        </>
      )}
    </div>
  )
}

function MaterialTable({ materials, selected, choose, split }) {
  const headers = [
    '材料与工单行',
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
  allowCostReview,
  onCostDenied,
  controls,
  footer,
  onEdit,
  noteDrafts = {},
  onDraftNote,
  onNote,
  onSaved,
  costDraft,
  updateCostDraft,
}) {
  const [data, setData] = useState(null)
  const [failure, setFailure] = useState('')
  const [reload, setReload] = useState(0)
  const [tab, setTab] = useState('materials')
  const [key, choose] = useState('')
  const [only, setOnly] = useState(false)
  const [mode, setMode] = useState('overview')
  const [trialOpen, setTrialOpen] = useState(false)
  const [wide, setWide] = useState(false)
  const detailID = React.useId()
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
  const shortCount = rows.filter((row) => row.delta?.sign === '−').length
  const pendingCount = rows.filter((row) => !row.delta).length
  const canReadBOM = hasActionPermission(adminProfile, PermissionCode.BOM_READ)
  const canCompare = canReadBOM && hasActionPermission(adminProfile, PermissionCode.MATERIAL_READ)
  const canReview = allowCostReview && canReviewCosts(adminProfile)
  const modes = [
    { value: 'overview', label: '整表对账' },
    { value: 'detail', label: '逐料复核' },
    ...(canReadBOM ? [{ value: 'versions', label: 'BOM 变更' }] : []),
    ...(canCompare ? [{ value: 'impact', label: '整单改版' }] : []),
  ]
  const currentMode = modes.some((item) => item.value === mode) ? mode : 'overview'
  const showDetail = currentMode === 'detail' || currentMode === 'versions'
  return (
    <div className="cost-review">
      <div className="cost-review-tools">
        {canReview ? (
          <CostReviewTabs includeMaterials section={tab} onChange={setTab} />
        ) : <strong>用料核对</strong>}
        <Space wrap>
          {controls}
          <ToolbarButton onClick={() => setTrialOpen(true)}>成本试算</ToolbarButton>
        </Space>
      </div>
      {trialOpen && (
        <BusinessModal
          open
          title={`成本试算 · ${orderNo} · ${month}`}
          onCancel={() => setTrialOpen(false)}
          footer={(
            <ToolbarButton
              type="primary"
              disabled={!onEdit}
              onClick={() => { setTrialOpen(false); onEdit() }}
            >
              调整试算
            </ToolbarButton>
          )}
        >
          <strong>
            完工成本 {formatTrialAmount(trial.result.finished)} 元 ·
            与计划差额 {formatTrialAmount(trial.result.variance)} 元
          </strong>
          <Grid
            headings={['成本项目', '试算金额（元）', '核对依据']}
            rows={MONTHLY_COST_FIELDS.map(({ key: field, label }) => [
              label,
              trial.amounts[field] || '—',
              trial.references[field] || '—',
            ])}
          />
        </BusinessModal>
      )}
      {canReview && tab !== 'materials' ? (
        <ProductionCostPanel onDenied={onCostDenied} footer={footer} section={tab} trial={trial} month={month} adminProfile={adminProfile} onSaved={onSaved} draft={costDraft} updateDraft={updateCostDraft} />
      ) : (
        <>
          <div className="cost-review-tools">
            <Space wrap>
              <AppSelect
                aria-label="用料核对方式"
                allowClear={false /* 不可清空：核对区须明确当前查看的用料范围。 */}
                options={modes}
                value={currentMode}
                onChange={setMode}
              />
              {data && currentMode !== 'impact' && (
                <>
                  <BusinessHelpLabel
                    label={`整单累计 · 材料 ${rows.length} 项`}
                    renderContent={() => (
                      <>
                        <p>按整单累计，净领差异 = 已过账领料 − 已过账退仓 − 当前标准量。手工未完或仍需用料时暂不判差。</p>
                        <p>相符 {rows.filter((row) => row.delta?.sign === '').length} 项</p>
                        {data.items.map((item) => (
                          <p key={item.id}>第 {item.line_no} 行 · {item.product_name_snapshot} {item.sku_code_snapshot} · 计划 {qty(item.planned_quantity)} {item.unit_name_snapshot} · BOM {item.bom_version_snapshot || '未记录'}</p>
                        ))}
                      </>
                    )}
                  />
                  {more.length > 0 && <Tag color="orange">多领 {more.length}</Tag>}
                  {shortCount > 0 && <Tag color="blue">少领 {shortCount}</Tag>}
                  {pendingCount > 0 && <span>待核 {pendingCount}</span>}
                </>
              )}
            </Space>
            <Space wrap>
              {currentMode !== 'impact' && more.length > 0 && (
                <Checkbox checked={only} onChange={(e) => setOnly(e.target.checked)}>
                  只看多领
                </Checkbox>
              )}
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
            </Space>
          </div>
          {footer && createPortal(
            <span role="status">
              {costDraft?.pending ? '保存结果待核实' : costDraft?.unsaved ? '成本核对尚未保存' : trial.product}
            </span>,
            footer
          )}
          {failure ? (
            <Alert type="warning" showIcon message={failure} />
          ) : !data ? (
            <Spin />
          ) : currentMode === 'impact' ? (
            <ProductionBOMImpact items={data.items} />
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
            <SplitLayout
              resizable
              resizeRight
              active={showDetail}
              onCapacityChange={setWide}
              controls={detailID}
              label="调整用料依据宽度"
              storageKey="plush_erp_monthly_cost_evidence_width"
              min={390}
              minOther={630}
              initialRatio={0.42}
              stackAt={1040}
            >
              {showDetail && !wide ? (
                <AppSelect
                  aria-label="选择核对材料"
                  allowClear={false /* 不可清空：逐料复核必须对应当前工单的一种材料。 */}
                  value={selected?.key}
                  options={displayed.map((r) => ({
                    value: r.key,
                    label: `${r.material.material_name_snapshot} · 第 ${r.item.line_no} 行 · ${r.material.unit_name_snapshot}`,
                  }))}
                  onChange={choose}
                />
              ) : (
                <MaterialTable
                  materials={displayed}
                  selected={showDetail ? selected : null}
                  choose={(next) => {
                    choose(next)
                    if (!showDetail) setMode('detail')
                  }}
                  split={showDetail}
                />
              )}
              {showDetail && (
                <div id={detailID}>
                  {selected &&
                    (currentMode === 'versions' ? (
                      <div key={selected.key}>
                        <Versions row={selected} />
                      </div>
                    ) : (
                      <Evidence
                        key={selected.key}
                        row={selected}
                        draft={noteDrafts[selected.key] ?? trial.materialNotes?.[selected.key] ?? ''}
                        setDraft={(value) => onDraftNote(selected.key, value)}
                        note={trial.materialNotes?.[selected.key] || ''}
                        locked={Boolean(costDraft?.pending || costDraft?.running)}
                        updateNote={(value) => onNote(selected.key, value)}
                      />
                    ))}
                </div>
              )}
            </SplitLayout>
          )}
        </>
      )}
    </div>
  )
}
