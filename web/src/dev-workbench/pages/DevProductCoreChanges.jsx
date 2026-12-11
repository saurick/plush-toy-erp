import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { PlusOutlined } from '@ant-design/icons'
import { Button, Checkbox, Form, Input, Tag, Typography } from 'antd'
import SearchInput from '@/common/components/SearchInput'
import AppModal from '@/common/components/modal/AppModal.jsx'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import FilterChip from '@/common/components/navigation/FilterChip'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import AppTable from '@/common/components/table/AppTable.jsx'
import { DateInput, DateRangeFilter } from '@/erp/components/business-list/BusinessDateInputs.jsx'
import DevProductCoreDecisionDiff, { DecisionVersionHeading, ProductChangeReference } from '../components/DevProductCoreDecisionDiff.jsx'
import DevProductChangeImpact from '../components/DevProductChangeImpact.jsx'
import DevTimestamp from '../components/DevTimestamp.jsx'
import { WorkbenchFacts, WorkbenchNotice, WorkbenchSection, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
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
  isProductChangeReference,
  productChangeHistory,
  productChangeLocalDate,
  productChangeSaveMessage,
} from '../config/devProductCoreChangeRecords.mjs'
import {
  createProductChangeRequestId,
  readProductChangeRecords,
  saveProductChangeRecord,
} from '../config/devProductCoreChangeApi.mjs'
import '../styles/dev-product-core-changes.css'

const { Text } = Typography
const PAGE_SIZE = 12
const DRAFT_STORAGE = 'plush.workbench.product-change-drafts.v1'
const EMPTY_FILTERS = { query: '', area: null, type: null, status: null, updatedFrom: '', updatedTo: '' }
const STATUS_COLORS = { pending: 'warning', confirmed: 'success', closed: 'default' }
const EVENT_LABELS = { created: '新增变更', corrected: '修正记录', decided: '追加决定' }
const EDIT_TITLES = { create: '新增变更', correct: '修正记录', decide: '追加决定' }
const HISTORY_VIEWS = [
  { value: 'detail', label: '详情' },
  { value: 'impact', label: '影响范围' },
  { value: 'versions', label: '决定版本' },
  { value: 'history', label: '修改历史' },
]
const DECISION_COMPARISON_FIELDS = [
  { key: 'rule', label: '确认规则' },
  { key: 'scope', label: '生效范围与在途处理' },
  { key: 'reason', label: '变更原因' },
  { key: 'acceptance', label: PRODUCT_CHANGE_SPEC_FIELDS.acceptance },
  { key: 'effectiveOn', label: '生效日期' },
  { key: 'confirmation', label: '确认依据' },
  ...['boundary', 'exceptions', 'summary', 'diagram', 'attachments']
    .map((key) => ({ key, label: PRODUCT_CHANGE_SPEC_FIELDS[key] })),
]
const DECISION_FIELDS = [{ key: 'previousRule', label: '原规则或现状' }, ...DECISION_COMPARISON_FIELDS]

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

function ChangeStatus({ status }) {
  return <Tag color={STATUS_COLORS[status]}>{PRODUCT_CHANGE_STATUSES[status]}</Tag>
}

function ChangeField({ name, label, required = false, multiline = false, extra }) {
  const rules = required ? [{ required: true, whitespace: true, message: `请填写${label}。` }] : []
  const maxLength = PRODUCT_CHANGE_LIMITS[name]
  return (
    <Form.Item name={name} label={label} rules={rules} extra={extra}>
      {multiline ? <Input.TextArea rows={3} maxLength={maxLength} /> : <Input maxLength={maxLength} />}
    </Form.Item>
  )
}

function RequirementFields({ confirming }) {
  return (
    <>
      <ChangeField name="summary" label="需求说明" required multiline />
      <ChangeField name="boundary" label="范围边界" required={confirming} multiline />
      <ChangeField name="acceptance" label="验收条件" required={confirming} extra="逐行写清前提、操作和预期结果。" multiline />
      <ChangeField name="exceptions" label="特殊情况" multiline />
      <ChangeField name="diagram" label="流程图链接" />
      <ChangeField name="attachments" label="附件引用" extra="每行一条受控链接。" multiline />
    </>
  )
}

function ChangeEditor({ action, record, draft, onClose, onPark, onSaved, onConflict }) {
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
    onPark({ action, id: record?.id, values, base, command: unresolved })
  }

  async function save(command) {
    if (saving.current) return
    saving.current = true
    setPending(true)
    setError('')
    try {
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
    <AppModal
      open
      title={isDecision ? `${EDIT_TITLES[action]} · 第 ${decisionCount(record) + 1} 版` : EDIT_TITLES[action]}
      width={620}
      closable={!pending}
      keyboard={!pending}
      maskClosable={!pending}
      styles={{ body: { maxHeight: 'calc(100dvh - 190px)', overflowY: 'auto' } }}
      footer={(
        <>
          <Button disabled={pending || Boolean(unresolved)} onClick={() => { if (!saving.current) onClose() }}>取消</Button>
          <Button disabled={pending} onClick={park}>暂存并返回</Button>
          <Button type="primary" loading={pending} disabled={!unresolved && conflicts.length > 0} onClick={confirm}>
            {unresolved ? '重试保存' : isDecision ? '保存新决定' : '保存记录'}
          </Button>
        </>
      )}
      onCancel={park}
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
                  <Button size="small" aria-label={`采用最新版：${label}`} onClick={() => resolve(field, defaults[field])}>采用最新版</Button>
                  <Button size="small" aria-label={`保留草稿：${label}`} onClick={() => resolve(field, value)}>保留草稿</Button>
                </WorkbenchToolbar>
              </WorkbenchSection>
            )
          })}
        </WorkbenchSection>
      )}
      <Form form={form} layout="vertical" initialValues={initialValues} onFinish={submit} disabled={pending || Boolean(unresolved) || conflicts.length > 0}>
        {isDecision ? (
          <>
            {previous
              ? <WorkbenchFacts items={[{ label: '当前规则', value: previous.rule }]} />
              : <ChangeField name="previousRule" label="原规则或业务现状" required multiline />}
            <ChangeField name="rule" label="新规则" required multiline />
            <ChangeField name="scope" label="生效范围与在途处理" required multiline />
            <div className="erp-dev-product-changes-form-pair">
              <Form.Item name="effectiveOn" label="生效日期">
                <DateInput />
              </Form.Item>
              <ChangeField name="confirmation" label="确认依据" required />
            </div>
            <ChangeField name="reason" label="变更原因" required />
            <RequirementFields confirming />
          </>
        ) : (
          <>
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
            <RequirementFields />
            {action === 'correct' && <ChangeField name="note" label="修正说明（可选）" />}
          </>
        )}
      </Form>
    </AppModal>
  )
}

function changeContent(key, value) {
  if (key !== 'diagram' && key !== 'attachments') return value || '未填写'
  const links = [...new Set((value || '').split(/\r\n|\r|\n/u).filter(isProductChangeReference))]
  if (!links.length) return '未填写'
  return (
    <ul className="erp-dev-product-changes-reference-list">
      {links.map((link) => (
        <li key={link}><ProductChangeReference value={link} /></li>
      ))}
    </ul>
  )
}

function decisionFacts(decision, ruleLabel = '新规则') {
  return DECISION_FIELDS.filter(({ key }) => decision[key]).map(({ key, label }) => ({
    key,
    label: key === 'rule' ? ruleLabel : label,
    value: changeContent(key, decision[key]),
  }))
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
              <Button type="link" size="small" onClick={() => onOpenVersion(event.decisionVersion)}>查看这一版</Button>
            </div>
          )}
          {event.changes && (
            <WorkbenchFacts items={event.changes.map(({ field, before, after }) => ({
              key: field,
              label: PRODUCT_CHANGE_FIELDS[field],
              value: (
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

function DecisionVersions({ versions, selection, onSelectionChange }) {
  const latest = versions[0]
  if (!latest) return <Text type="secondary">暂无决定版本。追加决定后可在这里查看。</Text>

  const viewed = versions.find(({ decisionVersion }) => decisionVersion === selection?.viewed) || latest
  const compared = selection ? selection.compared : versions[1]?.decisionVersion
  const comparison = versions.find(({ decisionVersion }) => decisionVersion === compared && decisionVersion !== viewed.decisionVersion)
  const onlyChanges = selection?.onlyChanges ?? true
  const current = { viewed: viewed.decisionVersion, compared: comparison?.decisionVersion ?? null, onlyChanges }
  const versionOptions = versions.slice().reverse().map(({ decisionVersion }) => ({
    value: decisionVersion,
    label: `第 ${decisionVersion} 版`,
  }))

  return (
    <div className="erp-dev-product-changes-versions">
      {versions.length > 1 && (
        <div className="erp-dev-product-changes-version-tools">
          <div role="group" aria-label="查看决定版本" className="erp-dev-product-changes-viewed">
            <Text type="secondary">查看</Text>
            {versionOptions.map(({ value, label }) => (
              <Button
                key={value}
                size="small"
                type={value === current.viewed ? 'primary' : 'default'}
                aria-pressed={value === current.viewed}
                onClick={() => onSelectionChange({ ...current, viewed: value, compared: current.compared === value ? current.viewed : current.compared })}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="erp-dev-product-changes-compare-tools">
            <AppSelect
              className="erp-dev-product-changes-version-select"
              label="对比"
              aria-label="对比版本"
              options={[{ value: 'single', label: '单版查看' }, ...versionOptions.filter(({ value }) => value !== current.viewed)]}
              value={current.compared ?? 'single'}
              allowClear={false /* 不可清空：比较模式使用明确的对比版本或单版查看。 */}
              onChange={(value) => onSelectionChange({ ...current, compared: value === 'single' ? null : value })}
            />
            {comparison && (
              <Checkbox checked={onlyChanges} onChange={(event) => onSelectionChange({ ...current, onlyChanges: event.target.checked })}>只看变化</Checkbox>
            )}
          </div>
        </div>
      )}
      {comparison ? (
        <DevProductCoreDecisionDiff
          comparison={comparison}
          viewed={viewed}
          fields={DECISION_COMPARISON_FIELDS.filter(({ key }) => comparison.decision[key] || viewed.decision[key])}
          onlyChanges={onlyChanges}
        />
      ) : (
        <>
          <DecisionVersionHeading version={viewed} />
          <WorkbenchFacts items={decisionFacts(viewed.decision, '当时确认的规则')} />
        </>
      )}
    </div>
  )
}

function ChangeDetail({ record, reading, onReadingChange, returnButton, onClose, onEdit, captureSourceContext }) {
  const history = useMemo(() => productChangeHistory(record), [record])
  const versions = history.filter(({ type }) => type === 'decided')
  const latestDecision = versions[0]
  const decision = latestDecision?.decision
  const panel = useRef(null)
  const impactDecisionButton = useRef(null)
  const view = reading?.view ?? 'detail'
  const returnToImpact = view === 'versions' && reading?.returnToImpact === true
  const changeView = (value) => onReadingChange({ view: value, returnToImpact: view === 'impact' && value === 'versions' })
  const close = () => {
    if (!returnToImpact) {
      onClose()
      return
    }
    changeView('impact')
    requestAnimationFrame(() => impactDecisionButton.current?.focus())
  }

  const openVersion = (viewed) => {
    onReadingChange({ view: 'versions', returnToImpact: false, versionSelection: { viewed, compared: null, onlyChanges: reading?.versionSelection?.onlyChanges } })
    requestAnimationFrame(() => panel.current?.focus())
  }

  return (
    <WorkbenchSection
      className="erp-dev-product-changes-detail"
      title={<>{record.title} <ChangeStatus status={record.status} /></>}
      aria-label="变更详情"
      description={[PRODUCT_CHANGE_AREAS[record.area], record.feature, PRODUCT_CHANGE_TYPES[record.type], latestDecision && `${latestDecision.decisionVersion} 版决定`].filter(Boolean).join(' · ')}
      actions={<Button ref={returnButton} type="link" size="small" onClick={close}>{returnToImpact ? '返回影响关系' : '返回列表'}</Button>}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented && event.target.getAttribute('aria-expanded') !== 'true') {
          event.stopPropagation()
          close()
        }
      }}
    >
      <p className="erp-dev-product-changes-detail-summary">{record.summary}</p>
      <div className="erp-dev-product-changes-detail-navigation">
        <SlidingTabList aria-label="记录查阅方式" options={HISTORY_VIEWS} value={view} onChange={changeView} />
        <div className="erp-dev-product-changes-detail-actions">
          <Button size="small" onClick={(event) => onEdit('correct', event)}>修正记录</Button>
          <Button size="small" type="primary" onClick={(event) => onEdit('decide', event)}>追加决定</Button>
        </div>
      </div>
      <div className="erp-dev-product-changes-detail-body" ref={panel} role="tabpanel" aria-label={HISTORY_VIEWS.find(({ value }) => value === view)?.label} tabIndex={-1}>
        {view === 'impact' || returnToImpact ? (
          <div hidden={view !== 'impact'}>
            {versions.length > 0 ? (
              <Button
                ref={impactDecisionButton}
                size="small"
                onClick={() => {
                  changeView('versions')
                  requestAnimationFrame(() => returnButton.current?.focus())
                }}
              >
                查看决定版本
              </Button>
            ) : null}
            <DevProductChangeImpact record={record} captureSourceContext={captureSourceContext} />
          </div>
        ) : null}
        {view === 'history' && <ChangeHistory events={history} onOpenVersion={openVersion} />}
        {view === 'versions' && (
          <DecisionVersions versions={versions} selection={reading?.versionSelection} onSelectionChange={(versionSelection) => onReadingChange({ versionSelection })} />
        )}
        {view === 'detail' && (
          <WorkbenchFacts items={[
            ...(decision ? decisionFacts(decision, '最近确认的规则').filter(({ key }) => !Object.hasOwn(PRODUCT_CHANGE_SPEC_FIELDS, key)) : []),
            { label: '收到日期', value: record.receivedOn || '未填写' },
            { label: '最近更新', value: <DevTimestamp value={record.events.at(-1).at} /> },
            { label: '来源引用', value: isProductChangeReference(record.source) ? <ProductChangeReference value={record.source} /> : record.source || '未填写' },
            ...Object.entries(PRODUCT_CHANGE_SPEC_FIELDS).filter(([key]) => key !== 'summary')
              .map(([key, label]) => ({ key, label, value: changeContent(key, record[key]) })),
          ]}
          />
        )}
      </div>
    </WorkbenchSection>
  )
}

function useLedgerLayout(ref, active) {
  const [mode, setMode] = useState('inline')
  useLayoutEffect(() => {
    if (!active || !ref.current) return undefined
    const element = ref.current
    const update = () => {
      const width = element.clientWidth
      if (width > 0) setMode(width >= 1160 ? 'split' : width >= 620 ? 'inline' : 'compact')
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref, active])
  return mode
}

export default function DevProductCoreChanges({ active }) {
  const location = useLocation()
  const previous = location.state?.flowRestoreFrame?.sourceContext?.productChange
  const [records, setRecords] = useState(null)
  const [loadIssue, setLoadIssue] = useState('')
  const [filters, setFilters] = useState(previous?.filters || EMPTY_FILTERS)
  const [page, setPage] = useState(previous?.page || 1)
  const [selectedId, setSelectedId] = useState(previous?.selectedId || null)
  const [reading, setReading] = useState(previous?.reading || {})
  const [drafts, setDrafts] = useState(readDrafts)
  const [editor, setEditor] = useState(null)
  const [feedback, setFeedback] = useState(null)
  const request = useRef(0)
  const opener = useRef(null)
  const editOpener = useRef(null)
  const search = useRef(null)
  const layout = useRef(null)
  const returnButton = useRef(null)
  const mode = useLedgerLayout(layout, active)
  const matching = useMemo(() => filterProductChangeRecords(records || [], { ...filters, status: null }), [records, filters])
  const filtered = filters.status ? matching.filter(({ status }) => status === filters.status) : matching
  const selectedIndex = filtered.findIndex(({ id }) => id === selectedId)
  const selected = filtered[selectedIndex]
  const visiblePage = selected
    ? Math.floor(selectedIndex / PAGE_SIZE) + 1
    : Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)))
  const inline = mode !== 'split' && Boolean(selected)
  const captureSourceContext = () => ({
    productChange: { filters, page: visiblePage, selectedId, reading: selectedId ? { [selectedId]: reading[selectedId] } : {} },
  })

  const load = useCallback(async () => {
    const current = ++request.current
    try {
      const rows = await readProductChangeRecords()
      if (current !== request.current) return
      setLoadIssue('')
      setRecords(rows)
    } catch (error) {
      if (current === request.current) {
        setLoadIssue(error instanceof ProductChangeError ? productChangeSaveMessage(error) : '暂时无法连接工作台服务，请重试。')
      }
    }
  }, [])

  useEffect(() => {
    if (!active) return undefined
    load()
    window.addEventListener('focus', load)
    return () => {
      request.current += 1
      window.removeEventListener('focus', load)
    }
  }, [active, load])

  function changeFilters(nextFilters) {
    setFilters(nextFilters)
    setPage(1)
    setFeedback(null)
    if (selected && !filterProductChangeRecords(records, nextFilters).some(({ id }) => id === selectedId)) setSelectedId(null)
  }

  function filter(field, value) {
    changeFilters({ ...filters, [field]: value })
  }

  function updateReading(id, changes) {
    setReading((current) => ({ ...current, [id]: { ...current[id], ...changes } }))
  }

  function focusDetail() {
    requestAnimationFrame(() => returnButton.current?.focus())
  }

  function openDetail(record, event, view) {
    opener.current = event.currentTarget
    setSelectedId(record.id)
    updateReading(record.id, { view: view ?? reading[record.id]?.view ?? 'detail', returnToImpact: false })
    setFeedback(null)
    focusDetail()
  }

  const closeDetail = () => {
    setPage(visiblePage)
    setSelectedId(null)
    setFeedback(null)
    requestAnimationFrame(() => {
      if (opener.current?.isConnected) opener.current.focus()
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
      if (Object.keys(next).length) window.sessionStorage.setItem(DRAFT_STORAGE, JSON.stringify(next))
      else window.sessionStorage.removeItem(DRAFT_STORAGE)
      return true
    } catch {
      return false
    }
  }

  const closeEditor = (draft) => {
    const parked = draft && (Object.keys(draft.values).length > 0 || draft.command)
    const stored = updateDraft(editor.key, parked ? draft : undefined)
    if (parked) setFeedback({ tone: 'info', title: stored ? '草稿已暂存，可继续填写。' : '草稿已暂存在当前页面，请在刷新前处理。' })
    setEditor(null)
    requestAnimationFrame(() => {
      if (editOpener.current?.isConnected) editOpener.current.focus()
      else search.current?.focus()
    })
  }

  const saved = (record, action) => {
    request.current += 1
    if (selectedId !== record.id) opener.current = editOpener.current
    const nextFilters = { ...filters }
    for (const [field, value] of Object.entries(filters)) {
      if (value && !filterProductChangeRecords([record], { [field]: value }).length) nextFilters[field] = EMPTY_FILTERS[field]
    }
    setFilters(nextFilters)
    setRecords((current) => [...(current || []).filter(({ id }) => id !== record.id), record])
    setSelectedId(record.id)
    updateReading(record.id, action === 'decide' ? {
      view: 'versions', versionSelection: null, returnToImpact: selectedId === record.id && reading[record.id]?.view === 'impact',
    } : { view: action === 'correct' ? 'history' : 'detail', returnToImpact: false })
    updateDraft(editor.key)
    setEditor(null)
    setFeedback({ tone: 'success', title: action === 'decide' ? '新决定已保存。' : '记录已保存。' })
    focusDetail()
  }

  const compact = mode === 'compact'
  const detail = selected && (
    <ChangeDetail
      key={selected.id}
      record={selected}
      reading={reading[selected.id]}
      onReadingChange={(changes) => updateReading(selected.id, changes)}
      returnButton={returnButton}
      captureSourceContext={captureSourceContext}
      onClose={closeDetail}
      onEdit={(action, event) => openEditor(action, selected, event)}
    />
  )

  const columns = [
    {
      title: '事项',
      dataIndex: 'title',
      render: (title, record) => {
        const count = decisionCount(record)
        return (
          <div className="erp-dev-product-changes-record-content">
            <div className="erp-dev-product-changes-record-heading">
              <Button type="link" size="small" className="erp-dev-product-changes-record-link" aria-current={record.id === selectedId ? 'true' : undefined} onClick={(event) => openDetail(record, event)}><strong>{title}</strong></Button>
              <Button type="link" size="small" aria-label={`查看${title}的影响`} onClick={(event) => openDetail(record, event, 'impact')}>查看影响</Button>
              {count > 0 && (
                <Button type="link" size="small" aria-label={`查看${title}的决定版本`} onClick={(event) => openDetail(record, event, 'versions')}>第 {count} 版</Button>
              )}
            </div>
            <Text type="secondary" className="erp-dev-product-changes-record-summary">{record.summary}</Text>
          </div>
        )
      },
    },
    { title: '模块', dataIndex: 'area', width: compact ? 51 : 'calc(20px + 5cqw)', render: (value) => PRODUCT_CHANGE_AREAS[value] },
    ...(compact ? [] : [
      { title: '功能点', dataIndex: 'feature', width: 'calc(23px + 7cqw)', render: (value) => value || '—' },
      { title: '类型', dataIndex: 'type', width: 'calc(72px + 2cqw)', render: (value) => PRODUCT_CHANGE_TYPES[value] },
    ]),
    { title: '处理状态', dataIndex: 'status', width: compact ? 86 : 'calc(73px + 2cqw)', render: (value) => <ChangeStatus status={value} /> },
    ...(compact ? [] : [
      { title: '最近更新', key: 'updatedAt', width: 'calc(45px + 8cqw)', render: (_, record) => <DevTimestamp value={record.events.at(-1).at} /> },
    ]),
    {
      title: '操作',
      key: 'actions',
      width: compact ? 54 : 'calc(21px + 5cqw)',
      align: 'center',
      render: (_, record) => (
        <Button type="link" size="small" className="erp-dev-product-changes-row-action" aria-label={`修改 ${record.title}`} onClick={(event) => openEditor('correct', record, event)}>
          修改
        </Button>
      ),
    },
  ]
  const hasFilters = Object.values(filters).some(Boolean)

  return (
    <>
      <WorkbenchToolbar
        className="erp-dev-product-changes-toolbar"
        aria-label="变更记录筛选"
        tools={
          <Button type="primary" icon={<PlusOutlined aria-hidden="true" />} disabled={records === null || Boolean(loadIssue)} onClick={(event) => openEditor('create', undefined, event)}>
            新增变更
          </Button>
        }
      >
        <SearchInput
          ref={search}
          value={filters.query}
          onSearch={(value) => filter('query', value.trim())}
          placeholder={compact ? '搜索事项、规则或来源' : '搜索事项、功能点、规则或来源'}
          aria-label="搜索需求变更"
          allowClear
        />
        <AppSelect className="erp-dev-product-changes-filter" aria-label="筛选模块" placeholder="全部模块" value={filters.area} options={AREA_OPTIONS} onChange={(value) => filter('area', value)} />
        <AppSelect className="erp-dev-product-changes-filter" aria-label="筛选类型" placeholder="全部类型" value={filters.type} options={TYPE_OPTIONS} onChange={(value) => filter('type', value)} />
        <Text type="secondary" className="erp-dev-product-changes-count" aria-live="polite">{filtered.length} 项</Text>
        <Button disabled={!hasFilters} onClick={() => changeFilters(EMPTY_FILTERS)}>清除筛选</Button>
      </WorkbenchToolbar>
      <WorkbenchToolbar aria-label="按状态和更新日期筛选">
        <div className="erp-dev-product-changes-filter-group">
          <FilterChip selected={!filters.status} count={matching.length} onClick={() => filter('status', null)}>全部</FilterChip>
          {STATUS_OPTIONS.map(({ value, label }) => (
            <FilterChip key={value} selected={filters.status === value} count={matching.filter(({ status }) => status === value).length} onClick={() => filter('status', value)}>
              {label}
            </FilterChip>
          ))}
        </div>
        <DateRangeFilter
          options={UPDATED_DATE_OPTIONS}
          startValue={filters.updatedFrom}
          endValue={filters.updatedTo}
          today={productChangeLocalDate()}
          labelPlacement="inline"
          onRangeChange={(updatedFrom, updatedTo) => changeFilters({ ...filters, updatedFrom, updatedTo })}
        />
      </WorkbenchToolbar>
      {Object.keys(drafts).length > 0 && (
        <WorkbenchToolbar aria-label="继续填写草稿">
          {Object.entries(drafts).map(([key, draft]) => {
            if (!Object.hasOwn(EDIT_TITLES, draft?.action)) return null
            const record = records?.find(({ id }) => id === draft.id)
            if (!record && draft.action !== 'create') return null
            const title = record?.title || draft.values?.title
            return (
              <Button type="link" className="erp-dev-product-changes-record-link" key={key} onClick={(event) => openEditor(draft.action, record, event)}>
                继续{EDIT_TITLES[draft.action]}{title ? ` · ${title}` : ''}
              </Button>
            )
          })}
        </WorkbenchToolbar>
      )}
      {feedback && <WorkbenchNotice {...feedback} />}
      {loadIssue && (
        <WorkbenchNotice
          tone="error"
          title="暂时无法读取变更记录"
          description={loadIssue}
          action={<Button onClick={load}>重试</Button>}
        />
      )}
      <div ref={layout} className="erp-dev-product-changes-layout" data-layout={mode} data-detail-open={Boolean(selected)}>
        <WorkbenchSection flat aria-label="变更记录列表" className="erp-dev-product-changes-results">
          <AppTable
            rowKey="id"
            size="small"
            columns={columns}
            dataSource={filtered}
            loading={records === null && !loadIssue}
            locale={{ emptyText: loadIssue ? '记录读取失败' : hasFilters ? '没有匹配的变更' : '暂无变更，可从「新增变更」登记。' }}
            rowClassName={(record) => record.id === selectedId ? 'erp-dev-product-changes-selected' : ''}
            tableLayout="fixed"
            scroll={compact ? undefined : { x: 560 }}
            pagination={filtered.length > PAGE_SIZE ? {
              current: visiblePage,
              pageSize: PAGE_SIZE,
              showSizeChanger: false,
              onChange: (value) => {
                setPage(value)
                setSelectedId(null)
              },
            } : false}
          />
          <Text type="secondary">记录保存在工作台专用数据库。</Text>
          {inline ? detail : null}
        </WorkbenchSection>
        {!inline && detail}
      </div>
      {editor && (
        <ChangeEditor
          action={editor.action}
          record={editor.record}
          draft={editor.draft}
          onClose={closeEditor}
          onPark={closeEditor}
          onSaved={saved}
          onConflict={load}
        />
      )}
    </>
  )
}
