import { createPortal } from 'react-dom'
import React, { useEffect, useState } from 'react'
import { Alert, Checkbox, Input, Space, Spin, Tag, Typography } from 'antd'
import { BusinessCopyField } from '../business-list/BusinessCopyButton.jsx'
import {
  getActionErrorMessage,
  getPageLoadErrorMessage,
} from '@/common/utils/errorMessage'
import { PageViewTabs } from '../PageTabHierarchy.jsx'
import { PermissionCode as P } from '@/common/consts/permissions.generated.mjs'
import { isSourceActionPermissionDenied } from '../../utils/sourceActionAccess.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import {
  listCostReviews,
  previewProductionCost,
  saveProductionCost,
} from '../../api/productionOrderApi.mjs'
import {
  secureMutationUUID,
  isMutationResultUnknown,
} from '../../utils/mutationAttempt.mjs'
import { costInput, costStatus, isFutureCostMonth, matchingCostReceipt } from '../../utils/productionCost.mjs'
import useLatestRequestCoordinator from '../../hooks/useLatestRequestCoordinator.js'
import {
  BusinessDataTable,
  BusinessPageLayout,
  SelectionActionBar,
  SelectionClearAction,
  ToolbarButton,
} from '../business-list/BusinessListLayout.jsx'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import useBusinessSingleSelection from '../business-list/useBusinessSingleSelection.js'
import BusinessModal from '../business-list/BusinessModal.jsx'
import CostGrid from './CostGrid.jsx'

const expenses = [
  ['labor', '直接人工'],
  ['overhead', '制造费用'],
  ['closing', '期末在制'],
  ['plan', '计划成本'],
]
const value = (amount) => amount ?? '—'
const time = (record) =>
  new Date(record.saved_at * 1000).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
  })
function outcome(record, preview = false) {
  return (
    <Tag
      color={
        record.source_changed || record.problems.length || record.finished == null ? 'orange'
          : record.estimated ? 'gold' : preview ? undefined : 'green'
      }
    >
      {costStatus(record, { preview })}
    </Tag>
  )
}

export function CostReviewTabs({ includeMaterials = false, section, onChange }) {
  const options = [
    { value: 'actual', label: '实耗计价' },
    { value: 'expenses', label: '费用与在制' },
    { value: 'margin', label: '订单毛利' },
  ]
  if (includeMaterials) options.unshift({ value: 'materials', label: '用料核对' })
  return (
    <PageViewTabs
      horizontalScroll
      aria-label={includeMaterials ? '核对内容' : '成本核对明细'}
      value={section}
      onChange={onChange}
      options={options}
    />
  )
}

function CostReport({ record, edit, update, busy = false, dirty = false, preview = false, lastSave, section, actions, footer }) {
  const [basisOpen, setBasisOpen] = useState(false)
  const { input } = record
  const receipt = matchingCostReceipt(record, lastSave)
  const hasMargin = record.products.some((product) => product.margin != null)
  function field(label, text, change, numeric = false) {
    return edit ? (
      <Input
        aria-label={label}
        disabled={busy}
        value={text ?? ''}
        maxLength={numeric ? 21 : 240}
        inputMode={numeric ? 'decimal' : 'text'}
        placeholder={numeric ? '待填' : '填写依据'}
        onChange={(e) => change(e.target.value)}
      />
    ) : (
      text || '—'
    )
  }
  const show = (number) => (dirty ? '—' : value(number))
  const summary = (
    <div className="cost-review-tools">
      <Space wrap size={12}>
        {!actions && <strong><BusinessCopyField label="工单号" value={record.order_no} /> · {record.period}</strong>}
        {dirty ? <Tag color="orange" role="status">已修改，待试算</Tag> : outcome(record, preview)}
        {!dirty && (
          <>
            <strong>本月完工 {value(record.finished)} 元</strong>
            <span>计划差额 {value(record.variance)} 元</span>
          </>
        )}
        {!actions && receipt && <span>第 {receipt.revision} 版 · {receipt.actor} · {time(receipt)}</span>}
        <ToolbarButton onClick={() => setBasisOpen(true)}>核算依据</ToolbarButton>
      </Space>
      {actions}
    </div>
  )
  return (
    <div className="cost-report">
      {footer ? createPortal(summary, footer) : summary}
      {basisOpen && (
        <BusinessModal open title={`核算依据 · ${record.order_no} · ${record.period}`} footer={null} onCancel={() => setBasisOpen(false)}>
          <Space direction="vertical" size={12}>
            {receipt && (
              <span>{preview && '上次保存 · '}第 {receipt.revision} 版 · {receipt.actor} · {time(receipt)}</span>
            )}
            <strong>本月成本（人民币元）</strong>
            <span>期初在制 {record.opening} · 委外 {record.outsourced}
              {!dirty && ` · 材料 ${value(record.material)} · 归集 ${value(record.total)}`}
            </span>
            <span>委外加工费依据 {record.contracts.join('、') || '当月无可归集的已验收合同明细'}</span>
            {record.products.map((product) => (
              <span key={product.line}>第 {product.line} 行 · {product.product} · {product.shipments?.join('、') || '无可核实的出货明细'}</span>
            ))}
            {record.exceptions?.map((text) => <span key={text}>异常凭据 · {text}</span>)}
            <strong>材料耗用与计价</strong>
            <span>按业务日期统计。实耗 = 上月余料 + 本月领料 − 退仓 − 本月余料。报废和返工已包含在实耗中。无余料请填 0。优先取入库原价或正式补价，不自行拆税。手工价请注明取价月份、税价口径及凭证。</span>
            {Object.entries(input.notes || {}).filter(([, text]) => text).map(([key, text]) => (
              <span key={key}>{record.note_labels?.[key] || '该版未记录材料名称'} · 核对说明 · {text}</span>
            ))}
            <strong>订单毛利 · 截至所选月末</strong>
            <span>前期累计完工 {record.prior_finished} 元。按已过账净入库量算单位成本，按实际发货冻结货款核对收入。部分出货按累计完工成本乘实发比例计入成本。暂估、分配未平、币种或归属不明时不列毛利。</span>
            <Typography.Text type="secondary">保存后留存当次核对及依据，不生成库存或财务过账。</Typography.Text>
          </Space>
        </BusinessModal>
      )}
      {!dirty && record.problems.length > 0 && (
        <Alert
          type="warning"
          showIcon
          message={[...new Set(record.problems)].join('；')}
        />
      )}
      {record.removed_materials?.length > 0 && (
        <Alert type="warning" showIcon message={`来源已变动，本次试算已排除失效材料输入或核对说明：${record.removed_materials.join('、')}。请重新核实期末在制和分摊。`} />
      )}
      {record.rows.some((row) => row.prior_period) && (
        <Alert type="warning" showIcon message="已列出前期领退或补价变化，请核对差额。保存只调整本月，保留前期记录。" />
      )}
      {record.source_changed && <Alert type="warning" message="这是保存时的快照，来源已变化，请带回最新版本重新核对。" />}
      {section === 'actual' && record.missing?.map(({ key, label }) => (
        <label key={key}>
          {label} · 无耗用，先核实领退料，确实免耗时填写依据
          {field(`${label}免耗依据`, input.exemptions?.[key], (x) => {
            const exemptions = { ...input.exemptions }
            if (x) exemptions[key] = x
            else delete exemptions[key]
            update({ ...input, exemptions })
          })}
        </label>
      ))}
      {section === 'actual' ? (
        !record.rows.length ? (
          <span>本月没有关联的材料收发和结余。</span>
        ) : (
          <CostGrid
            headings={[
              '材料与批次',
              '单位',
              '来源',
              '上月余料',
              '领用',
              '退仓',
              '月末余料',
              '其中报废',
              '其中返工',
              '异常原因及责任',
              '实耗',
              '单价',
              '取价依据',
              '暂估',
              '材料金额',
              '补价差额',
            ]}
            rows={record.rows.map((r) => {
              const v = input.materials?.[r.key] || {}
              const set = (k, x) =>
                update({
                  ...input,
                  materials: { ...input.materials, [r.key]: { ...v, [k]: x } },
                })
              const text = (k, label, num = true) =>
                field(`${r.name} ${label}`, v[k], (x) => set(k, x), num)
              const manual = edit && (r.price == null || Boolean(v.price))
              return [
                <div>
                  {r.name}<br />
                  {r.lot} · 第 {r.line} 行
                  {r.prior_period && <div>前期调整 · {r.prior_period} · {r.documents?.join('、')}</div>}
                </div>,
                r.unit,
                r.channel,
                r.opening,
                r.issued,
                r.returned,
                r.prior_period ? '—' : text('remaining', '月末余料'),
                r.prior_period ? '—' : text('scrap', '报废'),
                r.prior_period ? '—' : text('rework', '返工'),
                text('reason', '异常原因', false),
                show(r.used),
                manual ? text('price', '单价') : value(r.price),
                manual ? text('price_source', '取价依据', false) : r.price_source || '—',
                manual ? (
                  <Checkbox
                    aria-label={`${r.name} 暂估`}
                    disabled={busy}
                    checked={Boolean(v.estimate)}
                    onChange={(e) => set('estimate', e.target.checked)}
                  />
                ) : r.estimated ? (
                  '暂估'
                ) : r.price == null ? (
                  '待核'
                ) : (
                  '已确认'
                ),
                show(r.amount),
                <span>
                  {show(r.adjustment)}
                  {!dirty && r.original_price != null && <div>原单价 {r.original_price}</div>}
                </span>,
              ]
            })}
          />
        )
      ) : section === 'expenses' ? (
        <CostGrid
          headings={['费用', '金额', '分配表、盘点或计划依据']}
          rows={expenses.map(([key, label]) => [
            label,
            field(label, input[key], (x) => update({ ...input, [key]: x }), true),
            field(`${label}依据`, input[`${key}_source`], (x) =>
              update({ ...input, [`${key}_source`]: x })
            ),
          ])}
        />
      ) : (
        <>
          {record.products.length > 1 && (
            <label>
              累计完工成本分配依据{' '}
              {field('分配依据', input.allocation_source, (x) =>
                update({ ...input, allocation_source: x })
              )}
            </label>
          )}
          {!dirty && !hasMargin && (
            <Typography.Text type="secondary">
              毛利待核。请核实累计净入库、销售行唯一归属及同批次出货。缺少金额或归属时不按零收入计算。
            </Typography.Text>
          )}
          <CostGrid
            headings={[
              '产品与规格',
              '销售订单',
              '本月净入库',
              '累计净入库',
              '直接材料',
              '本行实发',
              '累计分配',
              '单位成本',
              '实发货款',
              '实发成本',
              '毛利',
              '核对提示',
            ]}
            rows={record.products.map((p) => [
              `第 ${p.line} 行 · ${p.product} ${p.sku}`,
              p.sale || '未关联',
              value(p.month_quantity),
              p.quantity,
              show(p.direct),
              p.shipped,
              record.products.length > 1 && edit
                ? field(
                    `第${p.line}行分配`,
                    input.allocation?.[p.line],
                    (x) =>
                      update({
                        ...input,
                        allocation: { ...input.allocation, [p.line]: x },
                      }),
                    true
                  )
                : show(p.cost),
              show(p.unit_cost),
              value(p.revenue),
              show(p.shipped_cost),
              show(p.margin),
              p.pending || (dirty ? '待试算' : record.estimated ? '含暂估' : p.margin == null ? '待核分配或出货' : '已归属'),
            ])}
          />
          {!dirty && record.products.some((p) => p.month_quantity != null) && (
            <Typography.Text type="secondary">
              {record.products.every((p) => Number(p.month_quantity) <= 0) && Number(record.finished) !== 0
                ? '本月无新增净入库，完工金额为前期成本调整。'
                : '截至所选月末，按可归属实发量核算。'}

            </Typography.Text>
          )}
          {(Number(record.variance) > 0 || input.variance_reason) && (
            <label>
              {!dirty && Number(record.variance) > 0 && `超计划 ${record.variance} 元 · `}差异原因及依据
              {field('差异原因及依据', input.variance_reason, (text) =>
                update({ ...input, variance_reason: text })
              )}
            </label>
          )}
        </>
      )}
    </div>
  )
}

const historyColumns = [
  { title: '工单', dataIndex: 'order_no', copyable: true, width: 180, widthGrow: 2 },
  { align: 'center', title: '版本', dataIndex: 'revision', width: 88 },
  { title: '核对人', dataIndex: 'actor', width: 115, widthGrow: 1 },
  { align: 'center', title: '时间', key: 'time', width: 186, render: (_, row) => time(row) },
  { align: 'center', title: '状态', key: 'status', width: 116, render: (_, row) => outcome(row) },
  { title: '归集', dataIndex: 'total', align: 'right', width: 120, widthGrow: 1, render: value },
  { title: '完工', dataIndex: 'finished', align: 'right', width: 120, widthGrow: 1, render: value },
]

export function CostHistory({ month, onClose, onRestore, onDenied }) {
  const [section, setSection] = useState('actual')
  const [records, setRecords] = useState([])
  const [selected, select] = useState(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [pageRequest, setPageRequest] = useState({ before: null })
  const { before } = pageRequest
  const [more, setMore] = useState(false)
  const { record, clear, rowSelection } = useBusinessSingleSelection(records, 'cursor')
  const begin = useLatestRequestCoordinator()
  useEffect(() => {
    const req = begin('history')
    listCostReviews(
      { period: month, ...(before ? { before } : {}) },
      { signal: req.signal }
    )
      .then((rows) => {
        if (!req.isCurrent()) return
        setError('')
        setRecords((old) => {
          if (!before) return rows
          const known = new Set(old.map((row) => row.cursor))
          return [...old, ...rows.filter((row) => !known.has(row.cursor))]
        })
        setMore(rows.length === 25)
      })
      .catch((err) => {
        if (!req.isCurrent()) return
        if (isSourceActionPermissionDenied(err)) {
          onDenied()
          return
        }
        setError(getPageLoadErrorMessage(err, '查询成本核对记录'))
      })
      .finally(() => {
        if (req.isCurrent()) setBusy(false)
        req.finish()
      })
  }, [month, pageRequest, before, begin, onDenied])
  return (
    <BusinessModal
      open
      title={`${month} 成本核对记录`}
      width={1260}
      footer={null}
      onCancel={onClose}
    >
      {error && <Alert type="warning" message={error} action={!records.length && <ToolbarButton disabled={busy} onClick={() => { setBusy(true); setPageRequest({ before: null }) }}>重新读取</ToolbarButton>} />}
      {busy && <Spin />}
      {!busy && !records.length && !error && <p>本月暂无已保存核对。</p>}
      {selected ? (
        <>
          <div className="cost-review-tools">
            <ToolbarButton onClick={() => { select(null); setSection('actual') }}>
              返回版本列表
            </ToolbarButton>
            <CostReviewTabs section={section} onChange={setSection} />
            {records.find(
              (r) => r.production_order_id === selected.production_order_id
            ) === selected && (
              <ToolbarButton type="primary" onClick={() => onRestore(selected)}>
                带回最新版本继续核对
              </ToolbarButton>
            )}
          </div>
          <CostReport record={selected} section={section} />
        </>
      ) : (
        records.length > 0 && (
          <BusinessPageLayout>
            {more && (
              <ToolbarButton
                disabled={busy}
                onClick={() => {
                  setBusy(true)
                  setPageRequest({ before: records.at(-1).cursor })
                }}
              >
                {error ? '重试加载下一页' : '继续查看历史'}
              </ToolbarButton>
            )}
            <SelectionActionBar
              selectedCount={record ? 1 : 0}
              selectedLabel={record ? `${record.order_no} · 第 ${record.revision} 版` : ''}
            >
              <SelectionClearAction selectedCount={record ? 1 : 0} onClear={clear} />
              <ToolbarButton
                icon={recordActionIcons.view}
                data-business-action-role="view"
                data-business-action-key="view-cost-snapshot"
                disabled={!record}
                onClick={() => select(record)}
              >
                查看快照
              </ToolbarButton>
            </SelectionActionBar>
            <BusinessDataTable
              columns={historyColumns}
              dataSource={records}
              rowKey="cursor"
              rowSelection={rowSelection}
              onOpenRecord={select}
              pagination={false}
            />
          </BusinessPageLayout>
        )
      )}
    </BusinessModal>
  )
}

export default function ProductionCostPanel({
  footer,
  section,
  trial,
  month,
  adminProfile,
  onSaved,
  onDenied,
  draft,
  updateDraft,
}) {
  const { pending, saved, error, running } = draft || {}
  const changed = draft?.record && !pending && !running && (
    draft.record.revision !== (trial.costReceipt?.revision || 0) ||
    (trial.sourceChanged && draft.receipt !== trial.costReceipt)
  )
  const record = changed && !draft.unsaved ? null : draft?.record
  const dirty = draft?.dirty || Boolean(changed)
  const [loading, setLoading] = useState(!record)
  const [readError, setReadError] = useState('')
  const [reload, refresh] = useState(0)
  const busy = loading || running
  const future = !pending && isFutureCostMonth(month)
  const needsRemoval = record?.removed_materials?.length > 0
  const begin = useLatestRequestCoordinator()
  const writable = hasActionPermission(adminProfile, P.FINANCE_COST_CONFIRM)
  const { id } = trial
  const needsPreview = !record
  useEffect(() => {
    if (!needsPreview) return
    const input = trial.costInput
      ? { ...trial.costInput, notes: trial.materialNotes ?? trial.costInput.notes }
      : costInput(trial)
    setReadError('')
    setLoading(true)
    const req = begin('cost')
    previewProductionCost(
      { production_order_id: id, period: month, input },
      { signal: req.signal }
    )
      .then((r) => {
        if (!req.isCurrent()) return
        if (r.revision !== (trial.costReceipt?.revision || 0)) {
          setReadError('已有其他核对版本，请从成本核对记录带回最新版，避免覆盖已有依据。')
          return
        }
        updateDraft({ record: r, receipt: trial.costReceipt, unsaved: Boolean(draft?.unsaved) })
      })
      .catch((e) => {
        if (!req.isCurrent()) return
        if (isSourceActionPermissionDenied(e)) onDenied()
        else setReadError(getPageLoadErrorMessage(e, '读取成本依据'))
      })
      .finally(() => {
        if (req.isCurrent()) setLoading(false)
        req.finish()
      })
  }, [begin, id, month, reload, needsPreview, trial, updateDraft, draft?.unsaved, onDenied])
  async function run(save) {
    if (busy || !record || (pending && !save) || (save && (!writable || dirty || future || needsRemoval))) return
    const params = { period: month, production_order_id: id, input: record.input }
    let request = pending
    try {
      if (save && !request) {
        request = { ...params, basis: record.basis, expected_revision: record.revision, idempotency_key: secureMutationUUID() }
      }
      updateDraft({ ...draft, running: true, pending: request, error: '' })
      const result = save ? await saveProductionCost(request) : await previewProductionCost(params)
      if (!save && result.revision !== record.revision) {
        updateDraft({ ...draft, error: '已有更新版本，请从成本核对记录重新打开' })
        return
      }
      updateDraft({ record: result, receipt: trial.costReceipt, saved: save, unsaved: !save && writable && (needsRemoval || Boolean(draft.unsaved)) })
      if (save) onSaved(result)
    } catch (e) {
      if (!save && isSourceActionPermissionDenied(e)) { onDenied(); return }
      const unknown = request && (isMutationResultUnknown(e) || e.isInvalidResponse)
      updateDraft({
        ...draft,
        pending: unknown ? request : null,
        error: unknown ? '保存结果待核对，请用同一请求重试或查阅成本核对记录。'
          : getActionErrorMessage(e, save ? '保存成本核对' : '试算成本'),
      })
    }
  }
  return (
    <>
      {(error || readError) && (
        <Alert
          type="warning"
          showIcon
          message={error || readError}
          action={
            !record && (
              <ToolbarButton
                onClick={() => {
                  setReadError('')
                  setLoading(true)
                  refresh(reload + 1)
                }}
              >
                重试
              </ToolbarButton>
            )
          }
        />
      )}
      {changed && draft.unsaved && <Alert type="warning" message="来源或版本已变，已保留编辑。请重新试算，版本冲突时从历史带回最新版本。" />}
      {record ? (
        <CostReport
          section={section}
          footer={footer}
          actions={(
            <Space wrap>
              {!writable && <span>仅试算，无保存权限</span>}
              {draft.unsaved && !dirty && !pending && <span role="status">尚未保存</span>}
              {saved && <span role="status">已保存第 {record.revision} 版</span>}
              <ToolbarButton disabled={busy || Boolean(pending)} onClick={() => run(false)}>
                {needsRemoval && writable ? '确认移除并试算' : '重新试算'}
              </ToolbarButton>
              {writable && future && <span>未来月份仅可试算，请到当月再保存。</span>}
              {writable && !future && !pending && !record.revision && (
                <span>如已结转上月成本，首次保存（含待核、暂估）后将锁定上月核对。</span>
              )}
              {writable && !future && (
                <ToolbarButton
                  type="primary"
                  disabled={busy || dirty || saved || needsRemoval}
                  onClick={() => run(true)}
                >
                  {pending ? '重试原保存' : record.problems.length ? '保存待核记录' : '保存成本核对'}
                </ToolbarButton>
              )}
            </Space>
          )}
          record={record}
          lastSave={trial.costReceipt}
          preview={!saved}
          edit={writable}
          busy={busy || Boolean(pending)}
          dirty={dirty}
          update={(input) => {
            // 清空手工价后，旧试算单价不能变成只读的采购价。
            const rows = input.materials === record.input.materials ? record.rows : record.rows.map((row) =>
              record.input.materials?.[row.key]?.price && !input.materials?.[row.key]?.price
                ? { ...row, price: null }
                : row
            )
            updateDraft({ receipt: draft.receipt, dirty: true, unsaved: true, record: { ...record, rows, input } })
          }}
        />
      ) : (
        busy && <Spin />
      )}
    </>
  )
}
