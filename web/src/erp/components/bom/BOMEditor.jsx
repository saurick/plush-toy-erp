import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Alert, Button, Form, Input, Popconfirm, Space, Typography } from 'antd'
import { UploadOutlined, PrinterOutlined } from '@ant-design/icons'
import { applyBusinessFormReadback } from '../../utils/businessFormReadback.mjs'
import useBusinessPageContext from '../../hooks/useBusinessPageContext.js'
import { recordActionIcons } from '../business-list/recordActionIcons.jsx'
import BusinessFormPage from '../business-list/BusinessFormPage.jsx'
import { BusinessEditorPaneContext } from '../business-list/BusinessFormPageContext.js'
import { BusinessFormSectionContext } from '../business-list/BusinessFormSectionContext.js'
import BusinessFormSection from '../business-list/BusinessFormSection.jsx'
import BusinessAttachmentPanel from '../business-list/BusinessAttachmentPanel.jsx'
import { useLineItemAppendScroll } from '../business-list/useLineItemAppendScroll.mjs'
import { ReferenceRecordsProvider } from '../RemoteReferenceSelect.jsx'
import { PermissionCode } from '../../../common/consts/permissions.generated.mjs'
import { hasActionPermission } from '../../utils/masterDataOrderView.mjs'
import { canReadReference, loadReferenceIDs, mergeReferenceRecords } from '../../utils/remoteReferences.mjs'
import { getBOMVersion, saveBOMWithItems, copyBOMVersion, activateBOMVersion } from '../../api/bomApi.mjs'
import { listAllProducts, listAllMaterials, listAllUnits } from '../../api/masterDataOrderApi.mjs'
import { productOption, materialOption, unitOption, uniqueReferenceOptions } from '../../utils/referenceSelectOptions.mjs'
import { businessFormSnapshot } from '../../utils/businessFormSnapshot.mjs'
import { isMutationResultUnknown } from '../../utils/sourceDocumentMutation.mjs'
import { invalidateBOMUsageSnapshots } from '../../utils/bomMaterialGroups.mjs'
import { MAX_BOM_XLSX_FILE_BYTES, parseBOMXlsx, buildBOMImportDraft, getBOMImportDraftIssues, describeBOMImportIssues, mergeBOMImportedValues } from '../../utils/bomXlsxImport.mjs'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { message, useModal } from '@/common/utils/antdApp'
import { BOMHeaderFormFields, BOMVersionSummary, buildHeaderParams, buildItemParams, unixToDateInputValue } from './BOMVersionForms.jsx'
import BOMMaterialGroupsForm from './BOMMaterialGroupsForm.jsx'
import BOMExcelImportPreview, { bomImportItemsSnapshot } from './BOMExcelImportPreview.jsx'
import BusinessImportActions from '../business-list/BusinessImportActions.jsx'
import BOMExcelImportFormat from './BOMExcelImportFormat.jsx'
import BOMImportReviewSummary from './BOMImportReviewSummary.jsx'
import BOMRevisionAction from './BOMRevisionAction.jsx'
import { ProductThumbnail } from '../master-data/ProductIdentity.jsx'
import { bomActivationNotice, canEditBOM } from './bomLifecycle.mjs'
import { bomStatusText } from './BOMVersionColumns.jsx'
import BusinessForm from '../business-list/BusinessForm.jsx'

function formValues(record = {}) {
  return {
    ...record,
    product_id: record.product_id || undefined,
    version: record.version || '',
    source_order_no: record.source_order_no || '',
    quantity_text: record.quantity_text || '',
    spare_text: record.spare_text || '',
    designer: record.designer || '',
    maker: record.maker || '',
    auditor: record.auditor || '',
    hair_direction: record.hair_direction || '',
    note: record.note || '',
    print_date: unixToDateInputValue(record.print_date),
    items: (record.items || []).map((item) => ({ ...item, material_id: item.material_id || undefined, unit_id: item.unit_id || undefined, quantity: item.quantity ?? '', loss_rate: item.loss_rate ?? '0' })),
  }
}

// 一次导入只允许从可撤销变为失效。仅工具栏订阅，首个按键也无需重绘整张表。
function createImportUndo(current, values, review) {
  let invalidated = false
  const listeners = new Set()
  return {
    values: { items: structuredClone(current.items || []), quantity_text: current.quantity_text ?? '' },
    review,
    appliedSnapshot: bomImportItemsSnapshot({ ...current, ...values }),
    isInvalidated: () => invalidated,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    invalidate() {
      if (invalidated) return
      invalidated = true
      listeners.forEach((listener) => listener())
    },
  }
}

function BOMImportUndoWatcher({ form, undo }) {
  const current = Form.useWatch(bomImportItemsSnapshot, { form, preserve: true })
  useEffect(() => {
    if (current === undefined || current === undo.appliedSnapshot || undo.isInvalidated()) return
    // 连续带入文件时，上一份导入的订阅值不能使新快照失效。
    if (bomImportItemsSnapshot(form.getFieldsValue(true)) !== undo.appliedSnapshot) undo.invalidate()
  }, [current, form, undo])
  return null
}

const noUndo = { subscribe: () => () => {}, isInvalidated: () => false }

function BOMImportActions({ form, undo, ...props }) {
  const source = undo || noUndo
  const changed = React.useSyncExternalStore(source.subscribe, source.isInvalidated)
  return (
    <>
      {undo && !changed && <BOMImportUndoWatcher form={form} undo={undo} />}
      <BusinessImportActions {...props} undoState={!undo ? '' : changed ? 'changed' : 'ready'} />
    </>
  )
}

// 版本页注册字段，明细页只读写同一份表单值，不重复注册或再次加算样品。
function BOMContextLine({ form, products, units, onChange, disabled }) {
  const navigation = React.useContext(BusinessFormSectionContext)
  const id = Form.useWatch('product_id', form)
  const order = Form.useWatch('source_order_no', form)
  const quantity = Form.useWatch('quantity_text', form)
  const product = products.find((item) => item.id === id)
  const unit = units.find((item) => item.id === product?.default_unit_id)
  if (!navigation?.sectionMode) return null
  return (
    <div className="erp-bom-context">
      <div className="erp-bom-context__product">
        {id ? <ProductThumbnail productId={id} name={product?.name} code={product?.code} /> : null}
        <span>产品与款号</span>
        <strong>{product?.name || (id ? '已关联产品' : '请在版本信息选择产品')}</strong>
        <span>{product?.style_no || product?.code}</span>
      </div>
      <div><span>来源订单</span><strong>{order || '—'}</strong></div>
      <label>本版计算数量
        <Form.Item className="erp-bom-context__quantity">
          <Input
            value={quantity ?? ''}
            autoComplete="off"
            aria-label="本版计算数量"
            disabled={disabled}
            onChange={(event) => {
            const { value } = event.target
            form.setFields([{ name: 'quantity_text', value, touched: true }])
            onChange({ quantity_text: value })
          }}
          />
        </Form.Item>
        {unit?.name}
      </label>
    </div>
  )
}

// The business list and engineering task use this complete editor and write path.
export default function BOMEditor({ open, mode = 'view', record, initialValues, importDraft, onSaved, onComplete, onClose, continuous = false, actions, sourceItemID, onPrint, printing, readOnly = false, renderProductActions }) {
  const context = useBusinessPageContext()
  const profile = context?.adminProfile || {}
  const taskReadOnly = readOnly || context?.taskBusiness?.readOnly === true
  const [form] = Form.useForm()
  const formID = useId()
  const inWorkspace = Boolean(React.useContext(BusinessEditorPaneContext))
  const modal = useModal()
  const [detail, setDetail] = useState(null)
  const [editorMode, setEditorMode] = useState(mode)
  const [reading, setLoading] = useState(false)
  const [readyScope, setReadyScope] = useState('')
  const [editorRevision, setEditorRevision] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [creationUnknown, setCreationUnknown] = useState(false)
  const [pendingResult, setPendingResult] = useState(null)
  const [products, setProducts] = useState([])
  const [materials, setMaterials] = useState([])
  const [units, setUnits] = useState([])
  const [referencesReady, setReferencesReady] = useState(false)
  const [statsHost, setStatsHost] = useState(null)
  const [review, setReview] = useState(null)
  const [pendingImport, setPendingImport] = useState(null)
  const [undo, setUndo] = useState(null)
  const [importing, setImporting] = useState(false)
  const [formatOpen, setFormatOpen] = useState(false)
  const [retry, setRetry] = useState(0)
  const attachment = useRef(null)
  const importInput = useRef(null)
  const importButton = useRef(null)
  const savedSnapshot = useRef(null)
  const pendingReadback = useRef(null)
  const active = useRef(false)
  const busy = useRef(false)
  const importingRef = useRef(null)
  const { registerLineItemRow, requestLineItemScroll } = useLineItemAppendScroll()
  const canRead = hasActionPermission(profile, PermissionCode.BOM_READ)
  const canReadProducts = canReadReference(profile, 'products')
  const canReadMaterials = canReadReference(profile, 'materials')
  const canCreate = !taskReadOnly && hasActionPermission(profile, PermissionCode.BOM_CREATE)
  const canUpdate = !taskReadOnly && hasActionPermission(profile, PermissionCode.BOM_UPDATE)
  const writable = editorMode !== 'view' && !taskReadOnly && (editorMode === 'edit' ? canUpdate && canEditBOM(detail) : canCreate)
  useEffect(() => {
    if (!open || !writable || !canReadMaterials || !canReadProducts) {
      setUndo(null)
    }
  }, [open, writable, canReadMaterials, canReadProducts])
  const canActivate = !taskReadOnly && hasActionPermission(profile, PermissionCode.BOM_ACTIVATE)
  const productOptions = useMemo(() => uniqueReferenceOptions(products, productOption), [products])
  const materialOptions = useMemo(() => uniqueReferenceOptions(materials, materialOption), [materials])
  const unitOptions = useMemo(() => uniqueReferenceOptions(units, unitOption), [units])
  const materialByID = useMemo(() => new Map(materials.map((item) => [item.id, item])), [materials])
  const initial = useRef(initialValues)
  initial.current = initialValues
  const imported = useRef(importDraft)
  imported.current = importDraft
  const recordID = record?.id
  const readScope = `${profile.id}:${recordID || ''}:${mode}:${retry}`
  const loading = reading || Boolean(open && readyScope !== readScope)
  useEffect(() => {
    active.current = open
    const controller = new AbortController()
    if (!open) { setReadyScope(''); return () => controller.abort() }
    setLoading(true)
    setError('')
    setCreationUnknown(false)
    setPendingResult(null)
    setReferencesReady(false)
    setPendingImport(null)
    setUndo(null)
    savedSnapshot.current = null
    pendingReadback.current = null
    attachment.current?.clearPendingAttachments()
    const read = async () => {
      if (!canRead) throw new Error('当前账号没有查看 BOM 的权限')
      const next = recordID ? await getBOMVersion({ id: recordID }, { signal: controller.signal }) : null
      if (recordID && (!next || !Array.isArray(next.items))) throw new Error('BOM 材料明细未完整读取，请重新读取后再编辑')
      const values = next
        ? formValues(next)
        : { ...formValues(initial.current || {}), ...imported.current?.values }
      if (!next) values.version = ''
      if (mode === 'copy') Object.assign(values, { version: '', note: '', items: [] })
      const [unitData, productData, materialData] = await Promise.all([
        listAllUnits({}, { signal: controller.signal }),
        canReadProducts ? loadReferenceIDs('products', [values.product_id].filter(Boolean), { signal: controller.signal }) : { products: [] },
        canReadMaterials ? loadReferenceIDs('materials', (values.items || []).map((item) => item.material_id).filter(Boolean), { signal: controller.signal }) : { materials: [] },
      ])
      if (controller.signal.aborted) return
      setProducts(productData.products || [])
      setMaterials(materialData.materials || [])
      setUnits(unitData.units || [])
      setDetail(next)
      setEditorMode(mode === 'edit' && !canEditBOM(next) ? 'view' : mode)
      setReview(imported.current?.review || null)
      applyBusinessFormReadback(form, values)
      setReferencesReady(true)
      setReadyScope(readScope)
    }
    read().catch((err) => { if (!controller.signal.aborted) { setError(getActionErrorMessage(err, '读取 BOM 编辑资料')); setReadyScope(readScope) } }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => { active.current = false; controller.abort(); importingRef.current?.abort() }
  }, [open, recordID, mode, profile.id, canRead, canReadProducts, canReadMaterials, form, retry, readScope])
  const save = async ({ completing = false } = {}) => {
    if (!writable || loading || busy.current || importing || pendingImport || creationUnknown) return false
    const issues = review ? getBOMImportDraftIssues(form.getFieldsValue(true)) : []
    if (issues.length) {
      form.setFields(issues.map((issue) => ({ name: issue.scope === 'item' ? ['items', issue.itemIndex, issue.field] : [issue.field], errors: [issue.message] })))
      const first = issues[0]
      form.scrollToField(first.scope === 'item' ? ['items', first.itemIndex, first.field] : [first.field], { focus: true, block: 'nearest' })
      message.warning(`暂未保存：请先${describeBOMImportIssues(issues)}`)
      return false
    }
    busy.current = true
    setError('')
    let creating = false
    try {
      const values = await form.validateFields()
      setSaving(true)
      const snapshot = businessFormSnapshot(values)
      let saved = detail
      if (pendingReadback.current) {
        saved = await getBOMVersion({ id: pendingReadback.current.id })
        if (!saved?.id || !Array.isArray(saved.items)) throw new Error('BOM 草稿尚未完整读回')
        if (!active.current) return false
        setDetail(saved)
        const sourceMatches = pendingReadback.current.sources === businessFormSnapshot(saved.items.map((item) => item.source_snapshot || null))
        pendingReadback.current = null
        if (!sourceMatches) {
          savedSnapshot.current = null
          setError('草稿已保存，但原表数据尚未完整读回，请保留当前内容并重试。')
          return false
        }
      }
      if (savedSnapshot.current !== snapshot || !saved?.id) {
        creating = editorMode === 'copy' || !saved?.id
        saved = editorMode === 'copy'
          ? await copyBOMVersion(buildHeaderParams(values, { source_id: detail?.id }))
          : await saveBOMWithItems({
            ...buildHeaderParams(values, saved?.id && editorMode === 'edit' ? { id: saved.id, product_id: saved.product_id, expected_version: saved.edit_version } : {}),
            items: (values.items || []).map((item) => ({ ...buildItemParams(item), ...(editorMode === 'edit' && item.id ? { id: item.id } : {}) })),
          })
        setUndo(null)
        if (!saved?.id || !saved.version || !Array.isArray(saved.items)) throw Object.assign(new Error('BOM 保存结果不完整'), { isInvalidResponse: true })
        creating = false
        if (!active.current) return false
        const sources = businessFormSnapshot((editorMode === 'copy' ? saved.items : values.items || []).map((item) => item.source_snapshot || null))
        pendingReadback.current = { id: saved.id, sources }
        if (editorMode === 'copy') applyBusinessFormReadback(form, formValues(saved))
        else applyBusinessFormReadback(form, { version: saved.version })
        savedSnapshot.current = businessFormSnapshot(form.getFieldsValue(true))
        setDetail(saved)
        setEditorMode('edit')
        saved = await getBOMVersion({ id: saved.id })
        if (!saved?.id || !Array.isArray(saved.items)) throw new Error('BOM 草稿尚未完整读回')
        pendingReadback.current = null
        if (!active.current) return false
        setDetail(saved)
        setEditorMode('edit')
        if (sources !== businessFormSnapshot(saved.items.map((item) => item.source_snapshot || null))) {
          savedSnapshot.current = null
          setError('草稿已保存，但原表数据尚未完整读回，请保留当前内容并重试。')
          return false
        }
      }
      const attachmentsSaved = (await attachment.current?.flushPendingAttachments(saved.id)) !== false
      if (!attachmentsSaved) {
        setError('BOM 草稿已保存，请在「备注与附件」核对未完成项。')
        return false
      }
      attachment.current?.clearPendingAttachments()
      setReview(null)
      setUndo(null)
      applyBusinessFormReadback(form, formValues(saved))
      savedSnapshot.current = businessFormSnapshot(form.getFieldsValue(true))
      setEditorRevision((value) => value + 1)
      const result = { record: saved, meta: { action: 'save', mode, attachmentsSaved: true } }
      setPendingResult(result)
      await onSaved?.(result.record, result.meta)
      setPendingResult(null)
      if (!continuous) onClose?.()
      if (!completing) message.success('BOM 草稿已保存，尚未启用')
      return saved
    } catch (err) {
      if (Array.isArray(err?.errorFields)) {
        if (err.errorFields[0]) form.scrollToField(err.errorFields[0].name, { focus: true, block: 'nearest' })
        return false
      }
      if (isMutationResultUnknown(err)) setUndo(null)
      if (creating && isMutationResultUnknown(err)) {
        setCreationUnknown(true)
        setError('新建结果尚未确认，请返回列表核对是否已有草稿，再继续编辑。')
        return false
      }
      if (active.current) setError(getActionErrorMessage(err, '保存 BOM 草稿'))
      return false
    } finally { busy.current = false; if (active.current) setSaving(false) }
  }
  const complete = async () => {
    if (!onComplete || !canActivate || loading || busy.current || importing || pendingImport) return
    const saved = writable ? await save({ completing: true }) : detail
    if (!saved) return
    busy.current = true
    setSaving(true)
    setError('')
    try {
      await onComplete(saved)
      const fresh = await getBOMVersion({ id: saved.id })
      if (!active.current) return
      setDetail(fresh)
      setEditorMode('view')
      applyBusinessFormReadback(form, formValues(fresh))
      savedSnapshot.current = businessFormSnapshot(form.getFieldsValue(true))
      setEditorRevision((value) => value + 1)
    } catch (err) {
      if (active.current) setError(getActionErrorMessage(err, '完成工程资料'))
    } finally { busy.current = false; if (active.current) setSaving(false) }
  }
  const confirmCompletion = () => {
    modal.confirm({
      maskClosable: true,
      title: '确认完成工程资料并启用 BOM？',
      content: bomActivationNotice({ saveFirst: writable, completeOrder: true }),
      okText: '确认完成并启用',
      cancelText: '返回核对',
      onOk: () => active.current && complete(),
    })
  }
  const activate = async () => {
    if (!canActivate || !detail?.id || !canEditBOM(detail) || busy.current) return
    if (writable && businessFormSnapshot(form.getFieldsValue(true)) !== savedSnapshot.current && !(await save())) return
    busy.current = true
    setSaving(true)
    try {
      const next = await activateBOMVersion({ id: detail.id })
      const fresh = await getBOMVersion({ id: next.id })
      if (!active.current) return
      setDetail(fresh)
      setEditorMode('view')
      applyBusinessFormReadback(form, formValues(fresh))
      savedSnapshot.current = businessFormSnapshot(form.getFieldsValue(true))
      setEditorRevision((value) => value + 1)
      const result = { record: fresh, meta: { action: 'activate' } }
      setPendingResult(result)
      await onSaved?.(result.record, result.meta)
      setPendingResult(null)
    } catch (err) { if (active.current) setError(getActionErrorMessage(err, '启用 BOM 版本')) }
    finally { busy.current = false; if (active.current) setSaving(false) }
  }
  const retrySavedResult = async () => {
    if (!pendingResult || busy.current) return
    busy.current = true
    setSaving(true)
    try {
      await onSaved?.(pendingResult.record, pendingResult.meta)
      if (active.current) { setPendingResult(null); setError('') }
    } catch (err) {
      if (active.current) setError(getActionErrorMessage(err, '确认 BOM 保存结果'))
    } finally { busy.current = false; if (active.current) setSaving(false) }
  }
  const importFile = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !writable || busy.current) return
    if (!/\.xlsx$/iu.test(file.name) || file.size > MAX_BOM_XLSX_FILE_BYTES) { message.warning(`请选择不超过 ${MAX_BOM_XLSX_FILE_BYTES / 1024 / 1024}MB 的 .xlsx 文件`); return }
    importingRef.current?.abort()
    const controller = new AbortController()
    importingRef.current = controller
    setImporting(true)
    try {
      const parsed = await parseBOMXlsx(await file.arrayBuffer(), { fileName: file.name })
      const [productData, materialData] = await Promise.all([listAllProducts({ active_only: false }, { signal: controller.signal }), listAllMaterials({ active_only: false }, { signal: controller.signal })])
      if (controller.signal.aborted || !active.current) return
      setProducts(productData.products || [])
      setMaterials(materialData.materials || [])
      setPendingImport(buildBOMImportDraft(parsed, { products: productData.products, materials: materialData.materials, units }))
    } catch (err) { if (!controller.signal.aborted && active.current) message.error(getActionErrorMessage(err, '解析 BOM Excel')) }
    finally { if (!controller.signal.aborted && active.current) setImporting(false) }
  }
  const applyImport = (kind) => {
    if (!pendingImport || !writable || busy.current) return
    const current = form.getFieldsValue(true)
    const values = mergeBOMImportedValues(current, pendingImport, kind)
    setUndo(createImportUndo(current, values, review))
    form.setFieldsValue(values)
    setReview({ ...pendingImport.review, detailsOnly: true })
    setPendingImport(null)
  }
  const changeValues = (changed) => {
    if (!changed.items && !Object.hasOwn(changed, 'quantity_text')) return
    undo?.invalidate()
    // Material/unit changes are handled for every grouped part by their own controls.
    if (!Object.hasOwn(changed, 'quantity_text') && !(changed.items || []).some((item) => item && (Object.hasOwn(item, 'quantity') || Object.hasOwn(item, 'loss_rate')))) return
    const items = form.getFieldValue('items') || []
    const next = invalidateBOMUsageSnapshots(items, changed)
    // 整单换量一次清除原表总量，逐格录入只通知改动行。
    if (Object.hasOwn(changed, 'quantity_text')) {
      if (items.some((item) => item.total_usage_snapshot !== undefined)) form.setFieldValue('items', next)
      return
    }
    next.forEach((item, index) => {
      if (item.total_usage_snapshot !== items[index].total_usage_snapshot) {
        form.setFieldValue(['items', index, 'total_usage_snapshot'], item.total_usage_snapshot)
      }
    })
  }
  const title = editorMode === 'view' || (!writable && !loading) ? `查看物料清单（BOM）版本 · ${bomStatusText(detail?.status)} · 只读` : editorMode === 'edit' ? '编辑物料清单（BOM）草稿 · 未生效' : editorMode === 'copy' ? '复制物料清单（BOM）新版本' : mode === 'import' ? '检查并保存导入草稿' : '新建物料清单（BOM）草稿'
  const importActions = writable && editorMode !== 'copy' ? (
    <Space wrap>
      {!referencesReady ? <Typography.Text type="secondary" role="status">{error ? '资料加载失败，请先重新读取' : '基础资料加载中，请稍候'}</Typography.Text> : saving ? <Typography.Text type="secondary" role="status">正在保存，请稍候</Typography.Text> : null}
      <BOMImportActions
        form={form}
        undo={undo}
        disabled={saving || importing || !referencesReady}
        onUndo={() => {
          if (!undo || undo.isInvalidated() || !writable || saving || importing || !referencesReady || bomImportItemsSnapshot(form.getFieldsValue(true)) !== undo.appliedSnapshot) return
          form.setFieldsValue(undo.values)
          setReview(undo.review)
          setUndo(null)
          importButton.current?.focus()
        }}
      >
        <Button ref={importButton} aria-label="从 Excel 导入" icon={<UploadOutlined aria-hidden="true" />} disabled={saving || !referencesReady} loading={importing} onClick={() => importInput.current?.click()}>Excel 导入</Button>
      </BOMImportActions>
    </Space>
  ) : null
  return (
    <ReferenceRecordsProvider component={React.Fragment} adminProfile={profile} handlers={{ products: (rows) => setProducts((current) => mergeReferenceRecords(current, rows)), materials: (rows) => setMaterials((current) => mergeReferenceRecords(current, rows)) }}>
      <BusinessFormPage
        open={open}
        form={form}
        baselineKey={`${readyScope}:${editorRevision}`}
        className="erp-bom-editor"
        inlineSections
        initialSection={sourceItemID || (editorMode === 'edit' && !inWorkspace) ? '材料分析明细表' : undefined}
        footerSummary={editorMode !== 'copy' ? <div className="erp-bom-stats-host" ref={setStatsHost} /> : null}
        renderSavedHeaderActions={onPrint && referencesReady && detail?.id && editorMode !== 'copy' ? ({ disabled, disabledReason }) => (
          <Button
            size="small"
            aria-label="打印"
            icon={<PrinterOutlined aria-hidden="true" />}
            disabled={disabled || Boolean(printing)}
            title={disabled ? disabledReason : '打印已保存的物料分析明细表'}
            loading={printing}
            onClick={() => onPrint(detail.id)}
          >打印
          </Button>
        ) : null}
        title={title}
        readOnly={!writable}
        initialDirty={mode === 'import'}
        hasChanges={Boolean(pendingResult)}
        loading={loading}
        confirmLoading={saving}
        processing={importing}
        onOk={onComplete && canActivate ? confirmCompletion : save}
        okText={onComplete && canActivate ? '完成工程资料' : '保存草稿'}
        okButtonProps={{ disabled: creationUnknown || Boolean(pendingImport) || !referencesReady }}
        onCancel={onClose}
        headerActions={<Space wrap><BOMVersionSummary form={form} readState={loading ? 'loading' : referencesReady ? 'ready' : 'unavailable'} />{actions}{editorMode === 'view' && canUpdate ? <BOMRevisionAction record={detail} canCreate={canCreate} disabled={saving} onEdit={(next) => { setDetail(next); setEditorMode('edit'); applyBusinessFormReadback(form, formValues(next)); savedSnapshot.current = null; setEditorRevision((value) => value + 1) }} /> : null}</Space>}
        secondaryAction={onComplete ? (writable && canActivate ? <Button className="erp-icon-action" icon={recordActionIcons.save} disabled={saving || importing || creationUnknown || Boolean(pendingImport) || !referencesReady} onClick={() => save()}>保存草稿</Button> : !writable && canActivate ? <Button className="erp-icon-action" icon={recordActionIcons.confirm} type="primary" loading={saving} disabled={importing || loading} onClick={confirmCompletion}>完成工程资料</Button> : null) : !pendingResult && continuous && canActivate && detail?.status === 'DRAFT' ? <Popconfirm title="确认启用此 BOM 版本？" description={bomActivationNotice({ saveFirst: writable })} onConfirm={activate} disabled={saving}><Button className="erp-icon-action" icon={recordActionIcons.enable} disabled={saving || importing}>启用 BOM</Button></Popconfirm> : null}
      >
        {error ? <Alert type="warning" showIcon message={error} action={pendingResult ? <Button className="erp-icon-action" icon={recordActionIcons.reload} loading={saving} onClick={retrySavedResult}>重试保存</Button> : !referencesReady ? <Button className="erp-icon-action" icon={recordActionIcons.reload} onClick={() => setRetry((value) => value + 1)}>重新读取</Button> : undefined} /> : null}
        {sourceItemID && !loading && referencesReady && !detail?.items?.some((item) => item.id === sourceItemID) ? (
          <Alert type="warning" showIcon message="当前版本已找不到该部位，请返回用料汇总查看提交时的资料。" />
        ) : null}
        <BusinessForm name={inWorkspace ? `bom-${formID}` : undefined} form={form} layout="vertical" className="erp-business-action-form" disabled={!writable || saving} onValuesChange={changeValues}>
          <BOMHeaderFormFields
            form={form}
            disabled={!writable}
            productDisabled={['edit', 'copy'].includes(editorMode) || (inWorkspace && Boolean(initialValues?.product_id))}
            productActions={writable && !['edit', 'copy'].includes(editorMode) ? renderProductActions?.({ onSelect: (product) => { setProducts((current) => mergeReferenceRecords(current, [product])); applyBusinessFormReadback(form, { product_id: product.id }) } }) : null}
            productOptions={productOptions}
            attachmentPanel={
              <BusinessAttachmentPanel
                ref={attachment}
                savedNotice={saving ? '草稿已保存' : undefined}
                ownerType="bom_header"
                ownerId={!loading && referencesReady ? detail?.id : undefined}
                title="物料清单（BOM）附件"
                description="色卡、工艺图、作业说明和原始材料清单"
                canUpload={writable}
                canWithdraw={writable && canUpdate}
                variant="inline"
                compact
              />
            }
          >
            {review ? <BOMImportReviewSummary form={form} review={review} productOptions={productOptions} /> : null}
            <BusinessFormSection title="材料分析明细表" className="erp-bom-sheet" showHeading={editorMode === 'copy'}>
              {editorMode !== 'copy' ? <BOMContextLine form={form} products={products} units={units} onChange={changeValues} disabled={!writable || saving} /> : null}
              {editorMode === 'copy' ? <p>保存后会复制原版本的全部材料和部位，可在新草稿继续编辑。</p> : (
                <BOMMaterialGroupsForm
                  form={form}
                  canEdit={writable && editorMode !== 'copy'}
                  materialByID={materialByID}
                  materialOptions={materialOptions}
                  unitOptions={unitOptions}
                  canCreateMaterial={writable && hasActionPermission(profile, PermissionCode.MATERIAL_CREATE)}
                  onMaterialCreated={(item) => setMaterials((current) => mergeReferenceRecords(current, [item]))}
                  onItemsChange={undo?.invalidate}
                  registerLineItemRow={registerLineItemRow}
                  requestLineItemScroll={requestLineItemScroll}
                  sourceItemID={sourceItemID}
                  statsHost={statsHost}
                  onShowFormat={() => setFormatOpen(true)}
                  actions={importActions}
                />
            )}
            </BusinessFormSection>
          </BOMHeaderFormFields>
        </BusinessForm>
      </BusinessFormPage>
      <input ref={importInput} hidden type="file" aria-label="选择 BOM Excel 文件" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={importFile} />
      <BOMExcelImportPreview pending={pendingImport ? { draft: pendingImport, target: 'items' } : null} currentQuantity={open && pendingImport ? form.getFieldValue('quantity_text') : undefined} existingCount={open && pendingImport ? (form.getFieldValue('items') || []).length : 0} materialOptions={materialOptions} unitOptions={unitOptions} onCancel={() => setPendingImport(null)} onConfirm={applyImport} />
      <BOMExcelImportFormat open={formatOpen} onClose={() => setFormatOpen(false)} />
    </ReferenceRecordsProvider>
  )
}
