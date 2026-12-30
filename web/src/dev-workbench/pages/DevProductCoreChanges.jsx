import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowRightOutlined, PlusOutlined } from '@ant-design/icons'
import { Button, Form, Input, Tag, Typography } from 'antd'
import { createBusinessTablePagination, DEFAULT_BUSINESS_PAGE_SIZE } from '@/common/utils/pagination.mjs'
import { useDevReadingHistory } from '../components/useDevReadingHistory.js'
import DevPageHeader, { DevPageRefresh } from '../components/DevPageHeader.jsx'
import { BusinessDataTable, ToolbarButton, BusinessOperationPanel, BusinessSearchInput, SelectFilter } from '@/erp/components/business-list/BusinessListLayout.jsx'
import { BusinessListToolbarActions } from '@/erp/components/business-list/BusinessListToolbarActions.jsx'
import { ColumnOrderModal } from '@/erp/components/business-list/ColumnOrderModal.jsx'
import { applyModuleColumnOrder, applyModuleColumnVisibility } from '@/erp/utils/moduleTableColumns.mjs'
import BusinessFormPage from '@/erp/components/business-list/BusinessFormPage.jsx'
import BusinessTextArea from '@/erp/components/business-list/BusinessTextArea.jsx'
import BusinessFormSection from '@/erp/components/business-list/BusinessFormSection.jsx'
import RecordDetailLayout, { recordDetailRow, useRecordDetailLayout } from '@/erp/components/business-list/RecordDetailLayout.jsx'
import BusinessDetailsModal from '@/erp/components/business-list/BusinessDetailsModal.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import FixedFilterPicker from '@/common/components/select/FixedFilterPicker.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import { DateInput, DateRangeFilter } from '@/erp/components/business-list/BusinessDateInputs.jsx'
import { ProductChangeReference } from '../components/DevProductCoreDecisionDiff.jsx'
import { ChangeFileGroups, ChangeFiles, useChangeUploads } from '../components/DevChangeFiles.jsx'
import DecisionVersions, { DECISION_FIELDS, changeContent } from '../components/DevDecisionVersions.jsx'
import DevProductCoreTrace, { ChangeEvidence } from '../components/DevProductCoreTrace.jsx'
import DevProductChangeImpact from '../components/DevProductChangeImpact.jsx'
import DevTimestamp from '../components/DevTimestamp.jsx'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchSection, WorkbenchToolbar, workbenchListGroups } from '../components/WorkbenchPattern.jsx'
import {
  PRODUCT_CHANGE_AREAS,
  PRODUCT_CHANGE_FIELDS,
  PRODUCT_CHANGE_LIMITS,
  PRODUCT_CHANGE_SPEC_FIELDS,
  PRODUCT_CHANGE_STATUSES,
  PRODUCT_CHANGE_TYPES,
  ProductChangeError,
  currentProductChangeDecision,
  filterProductChangeRecords,
  isMultilineChangeField,
  productChangeDistribution,
  productChangeHistory,
  productChangeLocalDate,
  productChangeSaveMessage,
} from '../config/devProductCoreChangeRecords.mjs'
import {
  createProductChangeRequestId,
  readProductChangeRecords,
  saveProductChangeRecord,
} from '../config/devProductCoreChangeApi.mjs'

const { Text } = Typography
const DRAFT_STORAGE = 'plush.workbench.product-change-drafts.v1'
const EMPTY_FILTERS = { query: '', area: null, type: null, status: null, updatedFrom: '', updatedTo: '' }
const STATUS_COLORS = { pending: 'warning', confirmed: 'success', closed: 'default' }
const EVENT_LABELS = { created: '新增变更', corrected: '修正记录', decided: '追加决定', verified: '本地验证', acceptance: '验收反馈' }
const EDIT_TITLES = { create: '新增变更', correct: '修正记录', decide: '追加决定' }
const HISTORY_VIEWS = [
  { value: 'detail', label: '详情' },
  { value: 'impact', label: '影响关系' },
  { value: 'versions', label: '决定版本' },
  { value: 'trace', label: '交付追踪' },
  { value: 'history', label: '修改历史' },
]
const options = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }))
const AREA_OPTIONS = options(PRODUCT_CHANGE_AREAS)
const TYPE_OPTIONS = options(PRODUCT_CHANGE_TYPES)
const STATUS_OPTIONS = options(PRODUCT_CHANGE_STATUSES)
const UPDATED_DATE_OPTIONS = [{ value: 'updatedOn', label: '更新日期' }]
const UNCONFIRMED_OPTIONS = STATUS_OPTIONS.filter(({ value }) => value !== 'confirmed')
function readDrafts() {
  try {
    const drafts = JSON.parse(window.sessionStorage.getItem(DRAFT_STORAGE))
    return drafts && typeof drafts === 'object' && !Array.isArray(drafts) ? drafts : {}
  } catch {
    return {}
  }
}

const draftKey = (action, id) => id === undefined ? action : `${action}:${id}`

function editorDefaults(action, record) {
  if (action === 'decide') {
    const previous = currentProductChangeDecision(record)
    return {
      ...Object.fromEntries(Object.keys(PRODUCT_CHANGE_SPEC_FIELDS).map((field) => [field, record[field]])),
      rule: previous?.rule,
      scope: previous?.scope,
      effectiveOn: previous?.effectiveOn,
    }
  }
  if (!record) return { type: 'rule' }
  return Object.fromEntries(Object.keys(PRODUCT_CHANGE_FIELDS).map((field) => [field, record[field]]))
}

const distributionGroups = [
  ['area', '业务模块', PRODUCT_CHANGE_AREAS],
  ['type', '变更类型', PRODUCT_CHANGE_TYPES],
]

function ChangeDistribution({ rows, filters, onFilter }) {
  return (
    <section aria-label="变更模块与类型分布条" className="erp-dev-change-distribution" data-notation="proportion">
      {distributionGroups.map(([field, title, labels]) => (
        <div key={field} role="group" aria-label={title}>
          <strong>{title}</strong>
          {productChangeDistribution(rows, field, labels, filters[field]).map(({ value, label, count, percent }) => {
            const selected = filters[field] === value
            return (
              <button
                key={value}
                type="button"
                aria-pressed={selected}
                onClick={() => onFilter(field, selected ? null : value)}
              >
                {label} {count} · {Number(percent.toFixed(1))}%{selected && ' ×'}
                <svg width="100%" height="4" aria-hidden="true">
                  <rect width="100%" height="4" rx="2" fill="var(--erp-border)" />
                  <rect width={`${percent}%`} height="4" rx="2" fill="currentColor" />
                </svg>
              </button>
            )
          })}
        </div>
      ))}
    </section>
  )
}

function ChangeStatus({ status }) {
  return <Tag color={STATUS_COLORS[status]}>{PRODUCT_CHANGE_STATUSES[status]}</Tag>
}

function ChangeField({ name, label, required = false, extra }) {
  const rules = required ? [{ required: true, whitespace: true, message: `请填写${label}。` }] : []
  const maxLength = PRODUCT_CHANGE_LIMITS[name]
  return (
    <Form.Item name={name} label={label} rules={rules} extra={extra}>
      {isMultilineChangeField(name)
        ? <BusinessTextArea minRows={3} maxLength={maxLength} showCount />
        : <Input maxLength={maxLength} />}
    </Form.Item>
  )
}

function RequirementFields({ confirming }) {
  return (
    <>
      <ChangeField name="summary" label="需求说明" required />
      <ChangeField name="boundary" label="范围边界" required={confirming} />
      <ChangeField name="acceptance" label="验收条件" required={confirming} extra="逐行写清前提、操作和预期结果。" />
      <ChangeField name="exceptions" label="特殊情况" />
      <ChangeField name="diagram" label="流程图链接" />
    </>
  )
}

function ChangeEditor({ action, record, draft, supportsFiles, onClose, onPark, onSaved, onConflict }) {
  const [form] = Form.useForm()
  const saving = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [unresolved, setUnresolved] = useState(draft?.command ?? null)
  const [resolvedFields, setResolvedFields] = useState([])
  const previous = currentProductChangeDecision(record)
  const isDecision = action === 'decide'
  const defaults = editorDefaults(action, record)
  const initialValues = { ...defaults, ...draft?.values }
  const revision = record?.events.length
  const conflicts = Object.entries(draft?.values ?? {}).filter(([field, value]) =>
    !resolvedFields.includes(field) && value !== (defaults[field] ?? '') &&
    draft.base?.[field] !== (defaults[field] ?? '')
  )
  const conflictFields = new Set(conflicts.map(([field]) => field))

  const disabled = pending || Boolean(unresolved) || conflicts.length > 0
  const uploads = useChangeUploads({ action, record, draft, disabled: disabled || !supportsFiles })
  const fileServiceRequired = uploads.rows.length || uploads.removeBasis.length || record?.basisFiles?.length

  function resolve(field, value) {
    form.setFieldValue(field, value)
    setResolvedFields((fields) => [...fields, field])
  }

  const park = () => {
    if (saving.current) return
    if (unresolved && unresolved === draft?.command) {
      onPark(draft)
      return
    }
    const values = Object.fromEntries(Object.entries(form.getFieldsValue())
      .filter(([field, value]) => (defaults[field] ?? '') !== (value ?? ''))
      .map(([field, value]) => [field, value ?? '']))
    const base = Object.fromEntries(Object.keys(values).map((field) => [
      field, (conflictFields.has(field) ? draft.base?.[field] : defaults[field]) ?? '',
    ]))
    onPark({ action, id: record?.id, values, base, command: unresolved, rows: uploads.rows, removeBasis: uploads.removeBasis })
  }

  async function save(input) {
    let command = input
    if (saving.current) return
    if (fileServiceRequired && !supportsFiles) {
      setError('当前服务无法保存附件，请通过新版控制台继续。')
      return
    }
    saving.current = true
    setPending(true)
    setError('')
    try {
      if (!unresolved) command = { ...input, ...uploads.selection() }
      const saved = await saveProductChangeRecord(command)
      onSaved(saved, action)
    } catch (issue) {
      // The server receipt uses the complete original command when a response is lost.
      setUnresolved(!(issue instanceof ProductChangeError) || issue.code === 'unavailable' ? command : null)
      setError(productChangeSaveMessage(issue))
      if (issue?.code === 'conflict') onConflict()
    } finally {
      saving.current = false
      setPending(false)
    }
  }

  const submit = (values) => {
    if (unresolved || conflicts.length) return
    save({ action, id: record?.id, revision, requestId: createProductChangeRequestId(), values })
  }

  const confirm = () => { if (unresolved) save(unresolved); else form.submit() }

  return (
    <BusinessFormPage
      open
      form={form}
      baselineKey={record?.id}
      hasChanges={Boolean(uploads.rows.length || uploads.removeBasis.length)}
      title={isDecision ? `${EDIT_TITLES[action]} · 第 ${decisionCount(record) + 1} 版` : EDIT_TITLES[action]}
      confirmLoading={pending}
      onCancel={unresolved ? park : onClose}
      onOk={confirm}
      validateOnSave={false}
      minimumSections={2}
      okText={unresolved ? '重试保存' : isDecision ? '保存新决定' : '保存记录'}
      okButtonProps={{ disabled: !unresolved && conflicts.length > 0 }}
      secondaryAction={<Button disabled={pending} onClick={park}>暂存草稿</Button>}
    >
      {error && <WorkbenchNotice tone="error" title={error} />}
      {unresolved && <WorkbenchNotice tone="warning" title="上次保存结果待核对，请重试保存。" />}
      {!unresolved && conflicts.length > 0 && (
        <WorkbenchSection flat title="核对同时修改的字段" description="为每一项选择采用最新版或保留草稿。">
          {conflicts.map(([field, value]) => {
            const label = PRODUCT_CHANGE_FIELDS[field] || DECISION_FIELDS.find(({ key }) => key === field)?.label || field
            return (
              <WorkbenchSection key={field} headingLevel={3} title={label}>
                <WorkbenchFacts
                  items={[
                    { label: '最新版', value: changeFieldValue(field, defaults[field]) },
                    { label: '草稿', value: changeFieldValue(field, value) },
                  ]}
                />
                <WorkbenchToolbar>
                  <ToolbarButton aria-label={`采用最新版：${label}`} onClick={() => resolve(field, defaults[field])}>采用最新版</ToolbarButton>
                  <ToolbarButton aria-label={`保留草稿：${label}`} onClick={() => resolve(field, value)}>保留草稿</ToolbarButton>
                </WorkbenchToolbar>
              </WorkbenchSection>
            )
          })}
        </WorkbenchSection>
      )}
      <Form className="erp-business-action-form" form={form} layout="vertical" initialValues={initialValues} onFinish={submit} disabled={disabled} onPaste={uploads.onPaste}>
        {isDecision ? (
          <BusinessFormSection title="决定内容" layout="content">
            {previous
              ? <WorkbenchFacts items={[{ label: '当前规则', value: previous.rule }]} />
              : <ChangeField name="previousRule" label="原规则或业务现状" required />}
            <ChangeField name="rule" label="新规则" required />
            <ChangeField name="scope" label="生效范围与在途处理" required />
            <div className="erp-dev-product-changes-form-pair">
              <Form.Item name="effectiveOn" label="生效日期">
                <DateInput />
              </Form.Item>
              <ChangeField name="confirmation" label="确认依据" required />
            </div>
            <ChangeField name="reason" label="变更原因" required />
          </BusinessFormSection>
        ) : (
          <BusinessFormSection title="基本信息" layout="content">
            <ChangeField name="title" label="事项名称" required />
            <div className="erp-dev-product-changes-form-pair">
              <Form.Item name="area" label="模块" rules={[{ required: true, message: '请选择模块。' }]}>
                <AppSelect options={AREA_OPTIONS} />
              </Form.Item>
              <Form.Item name="type" label="类型" rules={[{ required: true, message: '请选择类型。' }]}>
                <AppSelect options={TYPE_OPTIONS} />
              </Form.Item>
            </div>
            <div className="erp-dev-product-changes-form-pair">
              <ChangeField name="feature" label="功能点" />
              <Form.Item name="receivedOn" label="收到日期">
                <DateInput />
              </Form.Item>
            </div>
            {action === 'correct' && (
              <Form.Item name="status" label="处理状态" rules={[{ required: true, message: '请选择处理状态。' }]}>
                <AppSelect options={record.status === 'confirmed' ? STATUS_OPTIONS : UNCONFIRMED_OPTIONS} />
              </Form.Item>
            )}
            <ChangeField name="source" label="来源引用" />
          </BusinessFormSection>
        )}
        <BusinessFormSection title="需求与验收" layout="content">
          <RequirementFields confirming={isDecision} />
          {action === 'correct' && <ChangeField name="note" label="修正说明（可选）" />}
        </BusinessFormSection>
        <BusinessFormSection title="附件（可选）" layout="content">
          {supportsFiles ? uploads.editor : <WorkbenchNotice tone="warning" title="当前服务不支持文件上传，请使用新版控制台。" />}
          <ChangeField name="attachments" label="附件引用" extra="每行一条受控链接，随决定版本保存。" />
        </BusinessFormSection>
      </Form>
    </BusinessFormPage>
  )
}

function changeFieldValue(field, value) {
  const labels = { area: PRODUCT_CHANGE_AREAS, type: PRODUCT_CHANGE_TYPES, status: PRODUCT_CHANGE_STATUSES }
  return labels[field]?.[value] || changeContent(field, value)
}

function decisionCount(record) {
  return record.events.filter(({ type }) => type === 'decided').length
}

function ChangeHistory({ events, onOpenVersion }) {
  return (
    <ol className="erp-dev-product-changes-history" aria-label="变更记录历史">
      {events.map((event) => (
        <li key={event.sequence}>
          <div className="erp-dev-product-changes-history-heading">
            <Text strong>{event.decisionVersion ? `确认第 ${event.decisionVersion} 版` : EVENT_LABELS[event.type]}</Text>
            <DevTimestamp value={event.at} />
          </div>
          {event.decision && (
            <div>
              <Text>{event.decision.reason}</Text>{' '}
              <ToolbarButton size="small" onClick={() => onOpenVersion(event.decisionVersion)}>查看这一版</ToolbarButton>
            </div>
          )}
          {['verified', 'acceptance'].includes(event.type) && <ChangeEvidence event={event} />}
          <ChangeFileGroups files={event.addedFiles} />
          {event.changes?.length > 0 && (
            <WorkbenchFacts items={event.changes.map(({ field, before, after }) => ({
              key: field,
              label: field === 'basisFiles' ? '移出的决定依据' : PRODUCT_CHANGE_FIELDS[field],
              value: field === 'basisFiles' ? <ChangeFiles files={before} /> : (
                <div className="erp-dev-product-changes-correction">
                  <div><Text type="secondary">原值</Text>{changeFieldValue(field, before)}</div>
                  <div><Text type="secondary">修正后</Text>{changeFieldValue(field, after)}</div>
                </div>
              ),
            }))}
            />
          )}
          {event.note && <Text type="secondary">{event.note}</Text>}
        </li>
      ))}
    </ol>
  )
}

function ChangeOverview({ record, latest }) {
  // 待确认的修正不能与旧版决定拼在一起。原决定和当时的附件仍可从版本页查阅。
  const decision = record.status === 'confirmed' ? latest?.decision : null
  const scope = [
    { label: '适用范围', value: decision?.scope },
    { label: '范围边界', value: record.boundary },
    { label: '特殊情况', value: record.exceptions },
    { label: '生效日期', value: decision?.effectiveOn },
    { label: '验收条件', value: record.acceptance },
  ].filter(({ value }) => value)
  const references = [
    { label: '变更原因', value: decision?.reason },
    { label: '确认依据', value: decision?.confirmation },
    { label: '收到日期', value: record.receivedOn },
    { label: '来源引用', value: record.source && record.source !== decision?.confirmation && <ProductChangeReference value={record.source} /> },
    ...['diagram', 'attachments'].filter((key) => record[key]).map((key) => ({
      key, label: PRODUCT_CHANGE_SPEC_FIELDS[key], value: changeContent(key, record[key]),
    })),
  ].filter(({ value }) => value)
  return (
    <div className="erp-dev-change-overview">
      {record.summary !== decision?.rule && <p className="erp-dev-product-changes-detail-summary">{record.summary}</p>}
      {decision ? (
        <section className="erp-dev-change-rules" aria-label="规则变化">
          <div><strong>原规则</strong><p>{decision.previousRule}</p></div>
          <ArrowRightOutlined aria-hidden />
          <div><strong>第 {latest.decisionVersion} 版确认规则</strong><p>{decision.rule}</p></div>
        </section>
      ) : latest && (
        <Text type="secondary">以下为当前记录，第 {latest.decisionVersion} 版确认内容请在「决定版本」查阅。</Text>
      )}
      {scope.length > 0 && (
        <section>
          <h3>范围与验收</h3>
          <WorkbenchFacts items={scope} />
        </section>
      )}
      <ChangeFileGroups files={[
        ...(record.basisFiles || []),
        ...record.events.flatMap((event) => (event.addedFiles || []).filter((file) => file.kind === 'supplement')),
      ]}
      />
      {references.length > 0 && (
        <section>
          <h3>来源与依据</h3>
          <WorkbenchFacts items={references} />
        </section>
      )}
    </div>
  )
}

function ChangeDetail({ record, side, reading, onReadingChange, detailHeading, onClose, captureSourceContext }) {
  const history = useMemo(() => productChangeHistory(record), [record])
  const versions = history.filter(({ type }) => type === 'decided')
  const latestDecision = versions[0]
  const panel = useRef(null)
  const navigation = useRef(null)
  const navigate = useNavigate()
  const openedFromImpact = useRef(false)
  const view = reading?.view ?? 'detail'
  const returnToImpact = view === 'versions' && reading?.returnToImpact === true
  const rememberImpact = useDevReadingHistory(() => ({ view, returnToImpact }), (frame) => {
    openedFromImpact.current = frame.returnToImpact
    onReadingChange(frame)
    requestAnimationFrame(() => {
      if (frame.view === 'impact') navigation.current?.querySelector('[aria-selected="true"]')?.focus()
      else detailHeading.current?.focus()
    })
  })
  const changeView = (value) => {
    const fromImpact = view === 'impact' && value === 'versions'
    if (fromImpact) rememberImpact()
    openedFromImpact.current = fromImpact
    onReadingChange({ view: value, returnToImpact: fromImpact })
  }
  const close = () => {
    if (!returnToImpact) {
      onClose()
      return
    }
    if (openedFromImpact.current) {
      navigate(-1)
      return
    }
    changeView('impact')
    requestAnimationFrame(() => navigation.current?.querySelector('[aria-selected="true"]')?.focus())
  }

  const openVersion = (viewed) => {
    onReadingChange({ view: 'versions', returnToImpact: false, versionSelection: { viewed, compared: null, onlyChanges: reading?.versionSelection?.onlyChanges } })
    requestAnimationFrame(() => panel.current?.focus())
  }

  return (
    <WorkbenchSection
      className="erp-dev-product-changes-detail"
      flat
      aria-label="变更详情"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented && event.target.getAttribute('aria-expanded') !== 'true') {
          event.stopPropagation()
          close()
        }
      }}
    >
      <div className="erp-dev-change-meta" tabIndex={-1} ref={detailHeading}>
        {!side && <strong>{record.title}</strong>}
        <ChangeStatus status={record.status} />
        <span>{[PRODUCT_CHANGE_AREAS[record.area], record.feature, PRODUCT_CHANGE_TYPES[record.type]].filter(Boolean).join(' · ')}</span>
        <DevTimestamp value={record.events.at(-1).at} action="更新" />
      </div>
      <div ref={navigation}>
        <SlidingTabList boxed horizontalScroll aria-label="记录查阅方式" options={HISTORY_VIEWS} value={view} onChange={changeView} />
      </div>
      <div className="erp-dev-product-changes-detail-body" ref={panel} role="tabpanel" aria-label={HISTORY_VIEWS.find(({ value }) => value === view)?.label} tabIndex={-1}>
        {view === 'impact' || returnToImpact ? (
          <div hidden={view !== 'impact'}>
            <DevProductChangeImpact record={record} captureSourceContext={captureSourceContext} />
          </div>
        ) : null}
        {view === 'trace' && (
          <DevProductCoreTrace
            record={record}
            versions={versions}
            selected={reading?.trace}
            captureSourceContext={captureSourceContext}
            onSelect={(trace) => onReadingChange({ trace })}
          />
        )}
        {view === 'history' && <ChangeHistory events={history} onOpenVersion={openVersion} />}
        {view === 'versions' && (
          <DecisionVersions versions={versions} selection={reading?.versionSelection} onSelectionChange={(versionSelection) => onReadingChange({ versionSelection })} />
        )}
        {view === 'detail' && <ChangeOverview record={record} latest={latestDecision} />}
      </div>
    </WorkbenchSection>
  )
}

function useCompactList(ref) {
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    if (!ref.current) return undefined
    const element = ref.current
    const update = () => {
      const width = element.clientWidth
      if (width > 0) setCompact(width < 620)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return compact
}

export default function DevProductCoreChanges({ traceId }) {
  const location = useLocation()
  const previous = location.state?.flowRestoreFrame?.sourceContext?.productChange
  const [records, setRecords] = useState(null)
  const [supportsFiles, setSupportsFiles] = useState(false)
  const [loadIssue, setLoadIssue] = useState('')
  const [filters, setFilters] = useState(previous?.filters || EMPTY_FILTERS)
  const [page, setPage] = useState(previous?.page || 1)
  const [pageSize, setPageSize] = useState(previous?.pageSize || DEFAULT_BUSINESS_PAGE_SIZE)
  const [selectedId, setSelectedId] = useState(previous?.selectedId || traceId || location.state?.productChangeId || null)
  const [sorting, setSorting] = useState(previous?.sorting || { key: 'updatedAt', order: 'descend' })
  const [settings, setSettings] = useState({ order: [], hidden: [] })
  const [columnsOpen, setColumnsOpen] = useState(false)
  const [reading, setReading] = useState(previous?.reading || (traceId ? { [traceId]: { view: 'trace' } } : {}))
  const [drafts, setDrafts] = useState(readDrafts)
  const [editor, setEditor] = useState(null)
  const [feedback, setFeedback] = useState(null)
  const request = useRef(0)
  const opener = useRef(null)
  const editOpener = useRef(null)
  const search = useRef(null)
  const layout = useRef(null)
  const detailHeading = useRef(null)
  const compact = useCompactList(layout)
  const preview = useRecordDetailLayout('plush_dev_change_detail_width')
  const { wide } = preview
  const matching = useMemo(() => filterProductChangeRecords(records || [], { ...filters, status: null }), [records, filters])
  const filtered = useMemo(() => {
    const rows = filters.status ? matching.filter(({ status }) => status === filters.status) : matching.slice()
    const value = (r) => {
      switch (sorting.key) {
        case 'updatedAt': return Date.parse(r.events.at(-1).at)
        case 'version': return decisionCount(r)
        case 'status': return PRODUCT_CHANGE_STATUSES[r.status]
        case 'area': return PRODUCT_CHANGE_AREAS[r.area]
        case 'type': return PRODUCT_CHANGE_TYPES[r.type]
        default: return r[sorting.key] || ''
      }
    }
    const collator = new Intl.Collator('zh-CN', { numeric: true })
    return rows.sort((a, b) => collator.compare(value(a), value(b)) * (sorting.order === 'ascend' ? 1 : -1))
  }, [matching, filters.status, sorting])
  const selectedIndex = filtered.findIndex(({ id }) => id === selectedId)
  const selected = filtered[selectedIndex]
  const visiblePage = selected
    ? Math.floor(selectedIndex / pageSize) + 1
    : Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)))
  const side = wide && Boolean(selected)
  const pageRows = filtered.slice((visiblePage - 1) * pageSize, visiblePage * pageSize)
  const captureSourceContext = () => ({
    productChange: { filters, sorting, page: visiblePage, pageSize, selectedId, reading: selectedId ? { [selectedId]: reading[selectedId] } : {} },
  })

  const [refreshing, setRefreshing] = useState(false)
  const load = useCallback(async () => {
    setRefreshing(true)
    const current = ++request.current
    try {
      const ledger = await readProductChangeRecords()
      if (current !== request.current) return
      setLoadIssue('')
      setRecords(ledger.records)
      setSupportsFiles(ledger.supportsFiles)
    } catch (error) {
      if (current === request.current) {
        setLoadIssue(error instanceof ProductChangeError ? productChangeSaveMessage(error) : '暂时无法连接控制台服务，请重试。')
      }
    } finally {
      if (current === request.current) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    load()
    window.addEventListener('focus', load)
    return () => {
      request.current += 1
      window.removeEventListener('focus', load)
    }
  }, [load])

  const changeFilters = useCallback((nextFilters) => {
    setFilters(nextFilters)
    setPage(1)
    setSelectedId(null)
    setFeedback(null)
  }, [])

  const filter = useCallback((field, value) => {
    changeFilters({ ...filters, [field]: value })
  }, [changeFilters, filters])

  function updateReading(id, changes) {
    setReading((current) => ({ ...current, [id]: { ...current[id], ...changes } }))
  }

  function focusDetail() {
    requestAnimationFrame(() => detailHeading.current?.focus())
  }

  const rememberChange = useDevReadingHistory(() => ({ selectedId, reading, page, pageSize, filters, sorting }), (frame) => {
    setSorting(frame.sorting)
    setReading(frame.reading)
    setFilters(frame.filters)
    setPage(frame.page)
    setPageSize(frame.pageSize)
    if (frame.selectedId) {
      opener.current = document.getElementById(`change-title-${frame.selectedId}`)
      setSelectedId(frame.selectedId)
      focusDetail()
    } else closeDetail()
  })

  const openDetail = (record, trigger) => {
    if (record.id !== selectedId) rememberChange()
    opener.current = trigger
    setSelectedId(record.id)
    setFeedback(null)
    focusDetail()
  }

  const closeDetail = () => {
    setPage(visiblePage)
    setSelectedId(null)
    setFeedback(null)
    requestAnimationFrame(() => {
      const target = opener.current?.isConnected ? opener.current : document.getElementById(`change-title-${selectedId}`)
      if (target) target.focus()
      else search.current?.focus()
    })
  }

  function openEditor(action, record, event) {
    editOpener.current = event.currentTarget
    setFeedback(null)
    const key = draftKey(action, record?.id)
    setEditor({ action, record, draft: drafts[key], key })
  }

  function updateDraft(key, draft) {
    const next = { ...drafts }
    if (draft) next[key] = draft
    else delete next[key]
    setDrafts(next)
    try {
      // 文件及携带文件的原请求仅留在本页，避免将二进制内容或不完整的重试命令写入会话。
      const portable = Object.fromEntries(Object.entries(next).filter(([, item]) => !item.rows?.length && !item.command?.uploads))
      if (Object.keys(portable).length) window.sessionStorage.setItem(DRAFT_STORAGE, JSON.stringify(portable))
      else window.sessionStorage.removeItem(DRAFT_STORAGE)
      return !draft?.rows?.length
    } catch {
      return false
    }
  }

  const closeEditor = (draft) => {
    const parked = draft && (Object.keys(draft.values).length > 0 || draft.command || draft.rows?.length || draft.removeBasis?.length)
    const stored = updateDraft(editor.key, parked ? draft : undefined)
    if (parked) setFeedback({ tone: 'info', title: stored ? '草稿已暂存，可继续填写。' : '草稿已暂存在当前页面，请在刷新前处理。' })
    setEditor(null)
    requestAnimationFrame(() => {
      if (editOpener.current?.isConnected) editOpener.current.focus()
      else if (selectedId && detailHeading.current) detailHeading.current.focus()
      else search.current?.focus()
    })
  }

  const saved = (record, action) => {
    request.current += 1
    setRefreshing(false)
    if (selectedId !== record.id) opener.current = editOpener.current
    const nextFilters = { ...filters }
    for (const [field, value] of Object.entries(filters)) {
      if (value && !filterProductChangeRecords([record], { [field]: value }).length) nextFilters[field] = EMPTY_FILTERS[field]
    }
    setFilters(nextFilters)
    setRecords((current) => [...(current || []).filter(({ id }) => id !== record.id), record])
    setSelectedId(wide || action === 'decide' ? record.id : null)
    setSorting({ key: 'updatedAt', order: 'descend' })
    setPage(1)
    updateReading(record.id, action === 'decide' ? {
      view: 'versions', versionSelection: null, returnToImpact: selectedId === record.id && reading[record.id]?.view === 'impact',
    } : { view: action === 'correct' ? 'history' : 'detail', returnToImpact: false })
    updateDraft(editor.key)
    setEditor(null)
    setFeedback({ tone: 'success', title: action === 'decide' ? '新决定已保存。' : '记录已保存。' })
    requestAnimationFrame(() => {
      if (wide || action === 'decide') detailHeading.current?.focus()
      else document.getElementById(`change-title-${record.id}`)?.focus()
    })
  }

  const detailActions = selected && (
    <>
      <ToolbarButton disabled={Boolean(loadIssue)} onClick={(event) => openEditor('correct', selected, event)}>修正记录</ToolbarButton>
      <ToolbarButton disabled={Boolean(loadIssue)} type="primary" onClick={(event) => openEditor('decide', selected, event)}>追加决定</ToolbarButton>
    </>
  )
  const detail = selected && !editor && (
    <ChangeDetail
      key={selected.id}
      side={side}
      record={selected}
      reading={reading[selected.id]}
      onReadingChange={(changes) => updateReading(selected.id, changes)}
      detailHeading={detailHeading}
      captureSourceContext={captureSourceContext}
      onClose={closeDetail}
    />
  )

  const columns = [
    {
      title: '事项',
      dataIndex: 'title',
    },
    { title: '模块', dataIndex: 'area', width: 90, render: (value) => PRODUCT_CHANGE_AREAS[value] },
    { title: '功能点', dataIndex: 'feature', width: '17%', render: (value) => value || '—' },
    { title: '类型', dataIndex: 'type', width: 112, render: (value) => PRODUCT_CHANGE_TYPES[value] },
    { title: '处理状态', dataIndex: 'status', width: compact ? 96 : 116, render: (value) => <ChangeStatus status={value} /> },
    { title: '决定版本', key: 'version', width: 110, render: (_, record) => decisionCount(record) ? `第 ${decisionCount(record)} 版` : '—' },
    { title: '最近更新', key: 'updatedAt', width: 184, render: (_, record) => <DevTimestamp value={record.events.at(-1).at} /> },
  ]
  const visibleColumns = applyModuleColumnVisibility(applyModuleColumnOrder(columns, settings.order), settings.hidden)
    .filter(({ dataIndex, key }) => {
      if (compact) return ['title', 'status'].includes(dataIndex)
      if (side) return ['title', 'area', 'feature', 'status'].includes(dataIndex)
      if (!wide) return dataIndex !== 'type' && key !== 'version'
      return true
    })
  const hasFilters = Object.values(filters).some(Boolean)
  const filterCount = [filters.type, filters.area, filters.updatedFrom || filters.updatedTo].filter(Boolean).length
  const statuses = [
    { value: 'all', label: '不限状态', count: matching.length },
    ...STATUS_OPTIONS.map((option) => ({ ...option, count: matching.filter(({ status }) => status === option.value).length })),
  ]
  const changeStatus = (value) => filter('status', value && value !== 'all' ? value : null)
  const create = <ToolbarButton type="primary" icon={<PlusOutlined aria-hidden />} disabled={!records || Boolean(loadIssue)} onClick={(event) => openEditor('create', undefined, event)}>新增变更</ToolbarButton>
  const tools = <BusinessListToolbarActions showExport={false} onOpenColumnOrder={() => setColumnsOpen(true)} />

  return (
    <>
      {!editor && (
        <DevPageHeader title={<Typography.Title level={1}>需求变更</Typography.Title>}>
          <DevPageRefresh label="刷新需求变更" loading={refreshing} onClick={load} />
        </DevPageHeader>
      )}
      <main ref={layout} className="erp-dev-product-core-shell">
        {editor ? (
          <ChangeEditor
            action={editor.action}
            record={editor.record}
            draft={editor.draft}
            supportsFiles={supportsFiles}
            onClose={closeEditor}
            onPark={closeEditor}
            onSaved={saved}
            onConflict={load}
          />
        ) : (
          <>
            <BusinessOperationPanel
              toolbarProps={workbenchListGroups}
              compact
              filters={(
                <>
                  {compact ? (
                    <FixedFilterPicker
                      inline
                      label="处理状态"
                      value={filters.status || 'all'}
                      options={statuses.map(({ value, label, count }) => ({ value, label: `${label} ${count}` }))}
                      onChange={changeStatus}
                    />
                  ) : (
                    <FilterChipGroup inline aria-label="处理状态" value={filters.status || 'all'} options={statuses} onChange={changeStatus} />
                  )}
                  <BusinessSearchInput inputRef={search} value={filters.query} onSearch={(value) => filter('query', value.trim())} placeholder="搜事项、规则或来源" aria-label="搜索需求变更" />
                  <SelectFilter label="模块" aria-label="筛选模块" placeholder="全部模块" value={filters.area} options={AREA_OPTIONS} onChange={(value) => filter('area', value)} />
                  <SelectFilter label="类型" aria-label="筛选类型" placeholder="全部类型" value={filters.type} options={TYPE_OPTIONS} onChange={(value) => filter('type', value)} />
                  <DateRangeFilter options={UPDATED_DATE_OPTIONS} startValue={filters.updatedFrom} endValue={filters.updatedTo} today={productChangeLocalDate()} labelPlacement="inline" onRangeChange={(updatedFrom, updatedTo) => changeFilters({ ...filters, updatedFrom, updatedTo })} />
                </>
              )}
              activeFilterCount={filterCount}
              onClearFilters={() => changeFilters({ ...EMPTY_FILTERS, query: filters.query, status: filters.status })}
              actions={compact ? <>{tools}{create}</> : tools}
              primaryAction={!compact && create}
            >
              {Object.keys(drafts).length > 0 && (
                <WorkbenchToolbar aria-label="继续填写草稿">
                  {Object.entries(drafts).map(([key, draft]) => {
                    if (!Object.hasOwn(EDIT_TITLES, draft?.action)) return null
                    const record = records?.find(({ id }) => id === draft.id)
                    if (!record && draft.action !== 'create') return null
                    const title = record?.title || draft.values?.title
                    return (
                      <ToolbarButton key={key} onClick={(event) => openEditor(draft.action, record, event)}>
                        继续{EDIT_TITLES[draft.action]}{title ? ` · ${title}` : ''}
                      </ToolbarButton>
                    )
                  })}
                </WorkbenchToolbar>
              )}
              {feedback && <WorkbenchNotice {...feedback} />}
              {traceId && records && !records.some((row) => row.id === traceId) && <WorkbenchNotice tone="warning" title="未找到链接指定的需求，请核对控制台与记录编号。" />}
              {loadIssue && (
                <WorkbenchNotice
                  tone="error"
                  title="暂时无法读取变更记录"
                  description={loadIssue}
                  action={<Button onClick={load}>重试</Button>}
                />
              )}
              {records !== null && (filtered.length > 0 || filters.area || filters.type) && (
                <ChangeDistribution rows={filtered} filters={filters} onFilter={filter} />
              )}
            </BusinessOperationPanel>
            <WorkbenchSection flat aria-label="变更记录列表" className="erp-dev-product-changes-results">
              <RecordDetailLayout
                layout={preview}
                rows={pageRows}
                selected={selected}
                rowKey={(row) => row.id}
                onSelect={openDetail}
                onClose={closeDetail}
                title={selected?.title}
                detail={detail}
                footer={detailActions}
              >
                {() => (
                  <BusinessDataTable
                    rowKey="id"
                    columns={(visibleColumns.length ? visibleColumns : columns.slice(0, 1)).map((column) => ({
                      ...column,
                      sorter: true,
                      sortDirections: ['ascend', 'descend', 'ascend'],
                      sortOrder: sorting.key === (column.key || column.dataIndex) ? sorting.order : null,
                    }))}
                    onRow={(row) => ({
                      id: `change-title-${row.id}`,
                      ...recordDetailRow(preview, row.id === selectedId, (trigger) => openDetail(row, trigger)),
                    })}
                    rowClassName={(row) => row.id === selectedId ? 'ant-table-row-selected' : ''}
                    dataSource={filtered}
                    loading={records === null && !loadIssue}
                    emptyDescription={loadIssue ? '记录读取失败' : hasFilters ? '没有匹配的变更' : '暂无变更，可从「新增变更」登记。'}
                    tableLayout="fixed"
                    scroll={{ x: side || !wide ? '100%' : 940 }}
                    pagination={createBusinessTablePagination({
                      pagination: { current: visiblePage, pageSize },
                      total: filtered.length,
                      onChange: (next, size) => {
                        setPage(next)
                        setPageSize(size)
                      },
                    })}
                    onChange={(_pagination, _, sorter, { action }) => {
                      if (action === 'sort') setSorting({ key: sorter.columnKey, order: sorter.order })
                      setSelectedId(null)
                      if (action === 'sort') setPage(1)
                    }}
                  />
                )}
              </RecordDetailLayout>
            </WorkbenchSection>
            {!wide && detail && (
              <BusinessDetailsModal open title="需求变更详情" extraActions={detailActions} onClose={closeDetail}>
                {detail}
              </BusinessDetailsModal>
            )}
            <ColumnOrderModal open={columnsOpen} moduleTitle="需求变更" order={settings.order} hiddenColumns={settings.hidden} columns={columns} onChange={(order, hidden) => setSettings({ order, hidden })} onClose={() => setColumnsOpen(false)} />
          </>
        )}
      </main>
    </>
  )
}
