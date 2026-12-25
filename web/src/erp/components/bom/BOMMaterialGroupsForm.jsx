import React, { useEffect, useContext, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Form, Input, Popconfirm, Popover } from 'antd'
import {
  CloseOutlined,
  DownOutlined,
  MoreOutlined,
  PlusOutlined,
  RightOutlined,
} from '@ant-design/icons'
import { BusinessHelpLabel } from '../help/BusinessContextHelp.jsx'
import SearchInput, { SEARCH_ICON } from '@/common/components/SearchInput.jsx'
import BusinessLineItemActionButton from '../business-list/BusinessLineItemActionButton.jsx'
import useBusinessLineItemGroups from '../business-list/useBusinessLineItemGroups.js'
import BusinessLineItemGroupControls from '../business-list/BusinessLineItemGroupControls.jsx'
import { BusinessFormSectionContext } from '../business-list/BusinessFormSectionContext.js'
import { BusinessTextPolicy } from '../../../common/consts/policies.generated.mjs'
import { BOMQuantityInput } from './BOMSourceValue.jsx'
import {
  bomSourceColumnLabel,
  formatBOMSourceNumber,
  sumBOMSourceNumbers,
  parseBOMSourceNumber,
} from '../../utils/bomSourceValues.mjs'
import Select from '@/common/components/select/AppSelect'
import TableScrollRegion from '@/common/components/table/TableScrollRegion.jsx'
import { BusinessLineItemsEmpty } from '../business-list/BusinessCompactFieldTable.jsx'
import { message } from '@/common/utils/antdApp'
import { useBusinessSplit } from '../business-list/BusinessSplitContext.jsx'
import { BusinessFormDraftContext } from '../business-list/BusinessFormPageContext.js'
import BOMMaterialSelect from './BOMMaterialSelect.jsx'
import {
  bomMaterialConflictText,
  buildBOMMaterialCreateDefaults,
  readBOMMaterialSource,
} from '../../utils/bomMaterialMatching.mjs'
import BusinessTextArea from '../business-list/BusinessTextArea.jsx'
import { BusinessLineItemsHeader } from '../business-list/BusinessLineItemsFooter.jsx'
import '../business-list/businessLineItemGroups.css'
import '../business-list/businessFormSections.css'
import {
  BOM_PART_FIELDS,
  groupBOMMaterials,
  bindBOMMaterialReference,
  canLeaveBOMLossBlank,
  isValidBOMDraftLoss,
  getBOMUsage,
  bomLossRateToPercent,
  bomPercentToLossRate,
} from '../../utils/bomMaterialGroups.mjs'
import { referenceLabel } from '../../utils/referenceSelectOptions.mjs'
import { getBOMImportLineIssues, MAX_BOM_IMPORT_ROWS as MAX_PARTS } from '../../utils/bomXlsxImport.mjs'
import BOMImportLineStatus from './BOMImportLineStatus.jsx'
import '../../styles/app/bom-editor.css'

const PART_LABELS = ['部位', '片数', '单位用量', '损耗 %', '加工基础', '加工方式', '备注']
const blankPart = (source = {}) => ({
  _material_group_key: source._material_group_key,
  material_id: source.material_id,
  unit_id: source.unit_id,
  quantity: '',
  loss_rate: null,
  position: '',
  piece_count: '',
  process_base: '',
  process_method: '',
  note: '',
})

function LossRateInput({ value, onChange, allowBlank, ...props }) {
  const [text, setText] = useState(() => bomLossRateToPercent(value))
  const emitted = useRef()
  useEffect(() => {
    if (value !== emitted.current) setText(bomLossRateToPercent(value))
  }, [value])
  return (
    <Input
      {...props}
      value={text}
      onChange={(event) => {
        const raw = event.target.value
        setText(raw)
        emitted.current = allowBlank && raw === ''
          ? null
          : bomPercentToLossRate(raw) ?? `invalid:${raw}`
        onChange(emitted.current)
      }}
    />
  )
}

function usageChanged(previous, current, index) {
  return (
    previous.quantity_text !== current.quantity_text ||
    previous.items?.[index]?.quantity !== current.items?.[index]?.quantity ||
    previous.items?.[index]?.loss_rate !== current.items?.[index]?.loss_rate ||
    previous.items?.[index]?.total_usage_snapshot !== current.items?.[index]?.total_usage_snapshot
  )
}

function BOMUsageCell({ index }) {
  return (
    <td className="erp-bom-number-cell">
      <Form.Item noStyle shouldUpdate={(previous, current) => usageChanged(previous, current, index)}>
        {({ getFieldValue }) => {
          const item = getFieldValue(['items', index]) || {}
          const usage = getBOMUsage(item, getFieldValue('quantity_text'))
          return <span title={usage}>{formatBOMSourceNumber(usage, item.source_snapshot?.total_format) || '—'}</span>
        }}
      </Form.Item>
    </td>
  )
}

function BOMMaterialTotals({ indexes, unit }) {
  return (
    <Form.Item
      noStyle
      shouldUpdate={(previous, current) => indexes.some((index) => usageChanged(previous, current, index))}
    >
      {({ getFieldValue }) => {
        const items = indexes.map((index) => getFieldValue(['items', index]))
        const usages = items.map((item) => getBOMUsage(item, getFieldValue('quantity_text')))
        return (
          <span
            className="erp-bom-subtotal"
            title={`单位用量合计 ${sumBOMSourceNumbers(items.map((item) => item?.quantity)) || '—'}`}
          >
            组计{' '}
            {usages.every(Boolean)
              ? `${formatBOMSourceNumber(sumBOMSourceNumbers(usages), items[0]?.source_snapshot?.total_format)} ${unit}`
              : '待计算'}{' '}
            · {indexes.length} 部位
          </span>
        )
      }}
    </Form.Item>
  )
}

function BOMImportRowStatus({ index }) {
  return (
    <Form.Item
      noStyle
      shouldUpdate={(previous, current) => {
        const prev = previous.items?.[index]
        const next = current.items?.[index]
        return prev !== next && (
          prev?.quantity !== next?.quantity || prev?.loss_rate !== next?.loss_rate ||
          prev?.material_id !== next?.material_id || prev?.unit_id !== next?.unit_id ||
          prev?._import_source !== next?._import_source
        )
      }}
    >
      {({ getFieldValue }) => {
        const item = getFieldValue(['items', index])
        const issues = getBOMImportLineIssues(item)
        return (
          <small
            className="erp-bom-import-line-status"
            data-bom-import-row-status={issues.length ? 'unresolved' : 'matched'}
          >
            <span className="erp-bom-import-line-status__source">Excel 第 {item?._import_source?.rowNumber} 行</span>
            <BOMImportLineStatus issues={issues} rowNumber={item?._import_source?.rowNumber} />
          </small>
        )
      }}
    </Form.Item>
  )
}

// 选择跟随当前 Form.List 的生命周期；重置或换单后不保留旧操作对象。
function BOMSelectionScope({ children }) {
  const [selection, setSelection] = useState(null)
  return children({ selection, setSelection })
}

// 选中对象变化只刷新前后两组。
function BOMGroupRows({ renderGroup, ...props }) {
  return renderGroup(props)
}

const BOMGroup = React.memo(BOMGroupRows)

function BOMSelectionActions({
  selection,
  target,
  onClear,
  onCopy,
  onRemovePart,
  onAddPart,
  onRemoveMaterial,
  onAdd,
  onSelect,
  limitReached,
}) {
  useLayoutEffect(() => {
    if (selection && !target) onClear()
  }, [selection, target, onClear])
  const materialSelected = target?.type === 'material'
  return (
    <div className="erp-bom-selection-actions" role="group" aria-label="BOM 选中对象操作">
      <Form.Item
        noStyle
        shouldUpdate={(previous, current) =>
          previous.items?.[target?.index]?.position !== current.items?.[target?.index]?.position
        }
      >
        {({ getFieldValue }) => {
          const description = target
            ? materialSelected
              ? `物料：${target.name} · ${target.group.indexes.length} 个部位`
              : `部位：${target.name} · ${getFieldValue(['items', target.index, 'position']) || `第 ${target.index + 1} 个部位`}`
            : '点击物料或部位后操作'
          return (
            <span className="erp-bom-selection-actions__identity" title={description}>
              <span role="status">{description}</span>
              <span aria-hidden="true">{target ? (materialSelected ? '物料' : '部位') : '未选'}</span>
              {target ? (
                <Button
                  type="text"
                  aria-label="清空 BOM 选择"
                  icon={<CloseOutlined />}
                  onClick={onClear}
                />
              ) : null}
            </span>
          )
        }}
      </Form.Item>
      <Button icon={SEARCH_ICON} disabled={!target} onClick={onSelect}>
        选料
      </Button>
      <Button
        type="primary"
        icon={<PlusOutlined aria-hidden="true" />}
        disabled={limitReached}
        onClick={onAdd}
      >
        添加物料
      </Button>
      <Button
        disabled={!target || limitReached}
        icon={<PlusOutlined aria-hidden="true" />}
        onClick={onAddPart}
      >
        添加部位
      </Button>
      {materialSelected ? (
        <Popconfirm
          key={`material:${target.key}:${target.group.key}`}
          title="移除这组物料？"
          description={`将从当前 BOM 移除 ${target.name} 及其 ${target.group.indexes.length} 个部位。`}
          okText="移除整组"
          cancelText="保留"
          okButtonProps={{ danger: true }}
          onConfirm={onRemoveMaterial}
        >
          <BusinessLineItemActionButton action="remove">
            移除物料
          </BusinessLineItemActionButton>
        </Popconfirm>
      ) : (
        <>
          <BusinessLineItemActionButton
            action="copy"
            disabled={!target || limitReached}
            onClick={onCopy}
          >
            复制部位
          </BusinessLineItemActionButton>
          <BusinessLineItemActionButton
            action="remove"
            disabled={!target || target.group.indexes.length === 1}
            title={target?.group.indexes.length === 1 ? '仅剩一个部位，请选择物料后移除整组' : undefined}
            onClick={onRemovePart}
          >
            移除部位
          </BusinessLineItemActionButton>
        </>
      )}
    </div>
  )
}

function BOMSearch({ find }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const input = (
    <SearchInput
      className="erp-bom-search"
      allowClear
      requireKeyword
      aria-label="查找料号、部位或备注"
      placeholder="料号/部位/备注"
      value={query}
      onSearch={setQuery}
      onSubmitted={(keyword) => {
        setOpen(false)
        find(keyword)
      }}
    />
  )
  return (
    <>
      {input}
      <Popover trigger="click" open={open} onOpenChange={setOpen} content={input}>
        <Button
          disabled={false}
          className="erp-bom-search-trigger"
          aria-label="查找物料和部位"
          icon={SEARCH_ICON}
        />
      </Popover>
    </>
  )
}

function BOMStats({ groups, count, host, onLocate, canEdit }) {
  const missing = groups.filter((group) => !group.materialID)
  const matched = new Set(groups.filter((group) => group.materialID).map((group) => group.materialID))
  const content = (
    <div className="erp-bom-stats">
      <span>
        已匹配 {matched.size} 种 · {groups.length} 组 · {count} 部位
      </span>
      {missing.length && canEdit ? (
        <Button type="link" size="small" onClick={() => onLocate(missing[0].indexes[0])}>
          待选物料 {missing.length}
        </Button>
      ) : null}
    </div>
  )
  return host ? createPortal(content, host) : content
}

function BOMPartInfo({ index, form, material, unit }) {
  const item = form.getFieldValue(['items', index]) || {}
  return (
    <dl className="erp-bom-part-info">
      {[
        ['物料', material?.name || readBOMMaterialSource(item)?.materialName],
        ['厂商料号', material?.supplier_item_no || readBOMMaterialSource(item)?.supplierItemNo],
        ['规格', material?.spec || readBOMMaterialSource(item)?.materialSpec],
        ['单位', unit],
        ['部位', item.position],
        ['加工基础', item.process_base],
        ['加工方式', item.process_method],
        ['备注', item.note],
        ['来源行', item._import_source && `Excel 第 ${item._import_source.rowNumber} 行`],
      ].map(([label, value]) => (
        <React.Fragment key={label}>
          <dt>{label}</dt>
          <dd>{value || '—'}</dd>
        </React.Fragment>
      ))}
    </dl>
  )
}

export default function BOMMaterialGroupsForm({
  canEdit,
  canCreateMaterial,
  form,
  materialByID,
  materialOptions,
  unitOptions,
  onMaterialCreated,
  registerLineItemRow,
  requestLineItemScroll,
  actions,
  notice,
  onItemsChange,
  statsHost,
  sourceItemID,
  onShowFormat,
}) {
  const split = useBusinessSplit()
  const navigation = useContext(BusinessFormSectionContext)
  const [collapsed, setCollapsed] = useState(() => new Set())
  const rootRef = useRef(null)
  const formDraft = useContext(BusinessFormDraftContext)
  // Group structure changes on material/unit selection or row insertion/removal.
  Form.useWatch(
    (values) => (values.items || []).map((item) => [item?.material_id, item?.unit_id, item?._material_group_key]),
    form
  )
  const items = form.getFieldValue('items') || []
  const groups = groupBOMMaterials(items)
  const disclosure = useBusinessLineItemGroups({
    form,
    groups: groups.map((group) => ({ id: group.key, indexes: group.indexes })),
  })
  const attachDisclosure = disclosure.rootRef
  const attachRoot = React.useCallback(
    (node) => {
      rootRef.current = node
      attachDisclosure(node)
    },
    [attachDisclosure]
  )
  const { errors } = disclosure
  const multiPartGroups = groups.filter((group) => group.indexes.length > 1)
  const hasFolded = multiPartGroups.some((group) => collapsed.has(group.key))
  // 校验失败后保持部位可见，避免修正最后一个错误时输入框突然消失。
  useEffect(() => errors.subscribe(() => {
    const invalid = errors.getSnapshot()
    if (!invalid.size) return
    setCollapsed((current) => {
      if (![...current].some((key) => invalid.has(key))) return current
      return new Set([...current].filter((key) => !invalid.has(key)))
    })
  }), [errors])
  const expand = (key) =>
    setCollapsed((current) => {
      if (!current.has(key)) return current
      const next = new Set(current)
      next.delete(key)
      return next
    })
  const relatedCreateRelease = useRef(null)
  const materialCreateCurrent = useRef(null)
  const materialCreateMounted = useRef(true)
  const lineKeys = useRef([])
  useEffect(
    () => () => {
      relatedCreateRelease.current?.()
      relatedCreateRelease.current = null
    },
    [formDraft?.identity]
  )
  useEffect(() => {
    materialCreateMounted.current = true
    return () => {
      materialCreateMounted.current = false
      relatedCreateRelease.current?.()
    }
  }, [])
  const [focusRequest, setFocusRequest] = useState(null)
  const rowRefs = useRef(new Map())
  const sourceIndex = sourceItemID ? items.findIndex((item) => item?.id === sourceItemID) : -1
  useLayoutEffect(() => {
    const row = rowRefs.current.get(sourceIndex)
    if (!row || row.closest('[hidden]')) return undefined
    const frame = window.requestAnimationFrame(() => row.scrollIntoView({ block: 'center', inline: 'nearest' }))
    return () => window.cancelAnimationFrame(frame)
  }, [sourceIndex, navigation?.activeSectionID])
  const materialRefs = useRef(new Map())
  const openSelects = useRef(new Map())
  const materialGroupSequence = useRef(0)
  useEffect(() => {
    setCollapsed(new Set())
  }, [formDraft?.identity])

  const focusColumn = (row, column) => {
    const input = row?.querySelector(`[data-part-field="${column}"] :is(textarea, input:not([type="hidden"]))`)
    if (!input) return false
    // 数值控件聚焦时会同步切换到原精度，等当前布局提交后再聚焦。
    queueMicrotask(() => {
      if (!input.isConnected) return
      input.focus({ preventScroll: true })
      input.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    })
    return true
  }

  const focusAt = (index, options = {}) => {
    const section = rootRef.current?.closest('[data-form-section]')
    if (section?.hidden) navigation?.activateSection?.(section.id)
    const group = groups.find((entry) => entry.indexes.includes(index))
    // 连续回车通常只需移动焦点。跨页签、折叠组或尚未挂载时再请求布局更新。
    const row = rowRefs.current.get(index)
    if (options.column != null && row && !row.closest('[hidden]') && !collapsed.has(group?.key)) {
      if (focusColumn(row, options.column)) return
    }
    if (group) expand(group.key)
    setFocusRequest({ index, ...options })
  }
  const referenceFocusIndex =
    focusRequest && (focusRequest.material || focusRequest.unit)
      ? groups.find((group) => group.indexes.includes(focusRequest.index))?.indexes[0]
      : undefined

  useLayoutEffect(() => {
    if (!focusRequest || rootRef.current?.closest('[hidden]')) return
    const row = rowRefs.current.get(focusRequest.index)
    if (focusRequest.column != null) {
      if (focusColumn(row, focusRequest.column)) setFocusRequest(null)
      return
    }
    const selector = focusRequest.unit
      ? 'input[aria-label^="单位 "]'
      : focusRequest.material
        ? 'input[aria-label^="物料名称 "]'
        : `textarea[aria-label="部位 ${focusRequest.index + 1}"]`
    const reference = focusRequest.material || focusRequest.unit
    const target = reference ? materialRefs.current.get(referenceFocusIndex)?.parentElement : row
    const input = target?.querySelector(selector)
    input?.focus({ preventScroll: true })
    if (focusRequest.open && input) openSelects.current.get(referenceFocusIndex)?.()
    if (reference) input?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    else requestLineItemScroll?.(focusRequest.index)
    if (input) setFocusRequest(null)
  }, [focusRequest, referenceFocusIndex, items.length, requestLineItemScroll, navigation?.activeSectionID])

  const updateMaterialGroup = (indexes, changes = {}) => {
    onItemsChange?.()
    const next = [...(form.getFieldValue('items') || [])]
    // Preserve draft/source groups when adding parts or clearing material.
    const groupKey = next[indexes[0]]?._material_group_key || `draft-${++materialGroupSequence.current}`
    indexes.forEach((index) => {
      next[index] = {
        ...next[index],
        ...(typeof changes === 'function' ? changes(next[index]) : changes),
        _material_group_key: next[index]?._material_group_key || groupKey,
      }
    })
    form.setFieldsValue({ items: next })
    return next
  }

  const materialConflict = (indexes, material) =>
    indexes
      .map((index) => bomMaterialConflictText(form.getFieldValue(['items', index]), material, unitOptions))
      .find(Boolean) || ''

  const changeMaterial = (indexes, material) => {
    const conflict = materialConflict(indexes, material)
    if (conflict) {
      message.warning(`${conflict}，请先核对物料和用量。`)
      return
    }
    updateMaterialGroup(indexes, (item) => bindBOMMaterialReference(item, material))
    setFocusRequest({ index: indexes[0], material: true })
  }
  materialCreateCurrent.current = {
    canEdit,
    canCreateMaterial,
    materialConflict,
    onMaterialCreated,
    changeMaterial,
    formDraft,
  }

  const openMaterialCreate = async (indexes) => {
    if (!canEdit || !canCreateMaterial || !split?.openRelatedCreate) return
    const rows = form.getFieldValue('items') || []
    const draftIdentity = formDraft?.identity
    // 跟随 Form.List 行身份，插入或移除部位不能把结果带到另一组。
    const ownerKeys = new Set(indexes.map((index) => lineKeys.current[index]))
    const original = { materialID: rows[indexes[0]].material_id, unitID: rows[indexes[0]].unit_id }
    const targetIndexes = () => {
      const latest = form.getFieldValue('items') || []
      const targets = lineKeys.current.flatMap((key, index) => (ownerKeys.has(key) ? [index] : []))
      if (
        !targets.length ||
        !targets.every(
          (index) => latest[index]?.material_id === original.materialID && latest[index]?.unit_id === original.unitID
        )
      )
        { return [] }
      const group = groupBOMMaterials(latest).find((entry) => entry.indexes.includes(targets[0]))
      return group && targets.every((index) => group.indexes.includes(index)) ? group.indexes : []
    }
    const validate = (material) => {
      const { current } = materialCreateCurrent
      const targets = targetIndexes()
      if (
        !materialCreateMounted.current ||
        current.formDraft?.open === false ||
        current.formDraft?.identity !== draftIdentity ||
        !current.canEdit ||
        !current.canCreateMaterial ||
        !targets.length
      )
        { return '原 BOM 物料组已变化，请返回物料组重新发起新建' }
      return current.materialConflict(targets, material)
    }
    const release = await split.openRelatedCreate({
      path: '/erp/master/materials',
      initialValues: buildBOMMaterialCreateDefaults(rows[indexes[0]], unitOptions),
      validate,
      onCreated: (material) => {
        if (!materialCreateMounted.current) return false
        const { current } = materialCreateCurrent
        if (current.formDraft?.open === false || current.formDraft?.identity !== draftIdentity) return false
        current.onMaterialCreated(material)
        const targets = targetIndexes()
        if (
          !current.canEdit ||
          !current.canCreateMaterial ||
          !targets.length ||
          current.materialConflict(targets, material)
        )
          { return false }
        current.changeMaterial(targets, material)
        return true
      },
    })
    if (release === null) {
      message.info('当前账号不能打开物料档案，请选择已有物料')
      return
    }
    if (!release) return
    if (!materialCreateMounted.current) {
      release()
      return
    }
    relatedCreateRelease.current?.()
    relatedCreateRelease.current = release
  }

  const sequence = groups.flatMap((group) => group.indexes)
  const numbers = new Map(sequence.map((index, i) => [index, i + 1]))
  const find = (value, selected) => {
    const query = value.trim().toLowerCase()
    if (!query) return
    const rows = form.getFieldValue('items') || []
    const start = numbers.get(selected) || 0
    const hit = [...sequence.slice(start), ...sequence.slice(0, start)].find((index) => {
      const item = rows[index]
      const material = materialByID.get(Number(item.material_id))
      const source = readBOMMaterialSource(item)
      return [
        material?.name,
        material?.code,
        material?.supplier_item_no,
        source?.materialName,
        source?.supplierItemNo,
        item.position,
        item.note,
      ].some((text) => text?.toLowerCase().includes(query))
    })
    if (hit == null) message.info('没有找到相符的物料或部位')
    else if (canEdit) focusAt(hit, { column: 0 })
    else {
      const group = groups.find((entry) => entry.indexes.includes(hit))
      expand(group.key)
      window.requestAnimationFrame(() => rowRefs.current.get(hit)?.scrollIntoView({ block: 'center' }))
    }
  }
  const renderGroup = ({ group, fields, selection, setSelection, folded }) => {
    const index = group.indexes[0]
    const field = fields[index]
    if (!field) return null
    const material = materialByID.get(Number(group.materialID))
    const importSource = group.indexes
      .map((itemIndex) => readBOMMaterialSource(items[itemIndex]))
      .find(Boolean)
    const unit = referenceLabel(unitOptions, items[index]?.unit_id, '单位')
    const rowSpan = folded ? 1 : group.indexes.length
    return (
      <tbody
        key={field.key}
        className="erp-bom-material-group erp-editable-line-group"
        data-bom-material-selected={selection?.type === 'material' || undefined}
        data-bom-has-selected-part={selection?.type === 'part' || undefined}
        aria-label={`${material?.name || importSource?.materialName || '待选物料'}的部位`}
      >
        {group.indexes.map((itemIndex, partIndex) => {
          const partField = fields[itemIndex]
          const source = items[itemIndex]?._import_source
          const allowBlankLoss = canLeaveBOMLossBlank(items[itemIndex])
          const selectObject = (event) => {
            if (!canEdit || !event.currentTarget.contains(event.target)) return
            if (event.target.closest('[data-bom-material-create-trigger], [data-bom-parts-toggle]')) return
            const materialCell = event.target.closest?.('.erp-bom-material-cell')
            const type = materialCell ? 'material' : 'part'
            const key = materialCell ? field.key : partField.key
            setSelection((current) => current?.type === type && current.key === key ? current : { type, key })
          }
          const selectionProps = canEdit
            ? {
                tabIndex: -1,
                'aria-current':
                  selection?.type === 'part' && selection.key === partField.key ? 'true' : undefined,
                onClick: selectObject,
                onFocusCapture: (event) => {
                  if (event.target !== event.currentTarget) selectObject(event)
                },
                onKeyDown: (event) => {
                  const cell = event.target.closest('[data-part-field]')
                  if (
                    cell &&
                    event.key === 'Enter' &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing &&
                    event.nativeEvent.keyCode !== 229
                  ) {
                    event.preventDefault()
                    const next = sequence[numbers.get(itemIndex)]
                    if (next != null) focusAt(next, { column: Number(cell.dataset.partField) })
                    return
                  }
                  if (
                    event.target === event.currentTarget &&
                    ['Enter', ' '].includes(event.key)
                  ) {
                    event.preventDefault()
                    selectObject(event)
                  }
                },
              }
            : {}
          return (
            <tr
              key={partField.key}
              hidden={folded && partIndex > 0}
              data-bom-part-index={itemIndex}
              data-source-part={itemIndex === sourceIndex || undefined}
              data-line-item-index={itemIndex}
              data-bom-part-selected={
                selection?.type === 'part' && selection.key === partField.key ? 'true' : undefined
              }
              {...selectionProps}
              ref={(node) => {
                if (node) rowRefs.current.set(itemIndex, node)
                else rowRefs.current.delete(itemIndex)
                registerLineItemRow?.(itemIndex, node)
              }}
            >
              <td className="erp-bom-index">{itemIndex === sourceIndex ? '来源' : numbers.get(itemIndex)}</td>
              {partIndex === 0 ? (
                <>
                  <td
                    rowSpan={rowSpan}
                    className="erp-bom-material-cell"
                    ref={(node) => {
                      if (node) materialRefs.current.set(index, node)
                      else materialRefs.current.delete(index)
                    }}
                  >
                    {!material && importSource ? (
                      <div>{importSource.materialName || '原表未填写物料名称'}</div>
                    ) : null}
                    <div className="erp-bom-material-line">
                      <Form.Item
                        name={[field.name, 'material_id']}
                        rules={[
                          {
                            required: true,
                            message: '请选择或新建物料',
                          },
                        ]}
                      >
                        <BOMMaterialSelect
                          openRef={(open) => {
                            if (open) openSelects.current.set(index, open)
                            else openSelects.current.delete(index)
                          }}
                          aria-label={`物料名称 ${index + 1}`}
                          disabled={!canEdit}
                          canCreateMaterial={canEdit && canCreateMaterial && Boolean(split?.openRelatedCreate)}
                          onCreateMaterial={() => openMaterialCreate(group.indexes)}
                          showSearch
                          allowClear
                          optionFilterProp="label"
                          options={materialOptions}
                          materialByID={materialByID}
                          getMaterialConflict={(candidate) =>
                            materialConflict(group.indexes, candidate)
                          }
                          unitOptions={unitOptions}
                          placeholder={
                            importSource && !material ? '选择对应材料档案' : '搜索并选择物料'
                          }
                          onChange={(id, option) =>
                            changeMaterial(
                              group.indexes,
                              option?.record || materialByID.get(Number(id))
                            )
                          }
                        />
                      </Form.Item>
                    </div>
                    {group.indexes.length > 1 ? (
                      <div className="erp-bom-material-line">
                        <Button
                          type="text"
                          size="small"
                          data-bom-parts-toggle=""
                          disabled={false}
                          aria-label={`${folded ? '展开' : '收起'}第 ${numbers.get(index)} 行物料的部位`}
                          aria-expanded={!folded}
                          icon={folded ? <RightOutlined /> : <DownOutlined />}
                          onClick={() => {
                            if (folded) return expand(group.key)
                            if (errors.getSnapshot().has(group.key)) return message.warning('请先修改本组的错误')
                            if (selection?.type === 'part' && selection.key !== field.key) setSelection(null)
                            setCollapsed((current) => new Set(current).add(group.key))
                          }}
                        />
                        <BOMMaterialTotals indexes={group.indexes} unit={unit} />
                      </div>
                    ) : null}
                    {!material && importSource ? (
                      <span className="erp-bom-material-cell__context">
                        原表物料 · 待匹配
                        {importSource.color ? ` · ${importSource.color}` : ''}
                      </span>
                    ) : null}
                  </td>
                  <td rowSpan={rowSpan} className="erp-bom-material-cell">
                    {(material ? material.supplier_item_no : importSource?.supplierItemNo) ||
                      '—'}
                  </td>
                  <td rowSpan={rowSpan} className="erp-bom-material-cell erp-bom-center-cell">
                    {(material ? material.spec : importSource?.materialSpec) || '—'}
                  </td>
                  <td rowSpan={rowSpan} className="erp-bom-material-cell erp-bom-center-cell">
                    <Form.Item
                      name={[field.name, 'unit_id']}
                      rules={[
                        {
                          required: true,
                          message: '请选择单位',
                        },
                      ]}
                    >
                      <Select
                        aria-label={`单位 ${index + 1}`}
                        disabled={!canEdit}
                        options={unitOptions}
                        showSearch
                        optionFilterProp="searchText"
                        placeholder="单位"
                        allowClear
                        popupMatchSelectWidth={180}
                        onChange={(unitID) => {
                          onItemsChange?.()
                          const next = [...form.getFieldValue('items')]
                          group.indexes.forEach((i) => {
                            next[i] = {
                              ...next[i],
                              unit_id: unitID,
                              total_usage_snapshot: undefined,
                            }
                          })
                          form.setFieldsValue({ items: next })
                          setFocusRequest({ index, unit: true })
                        }}
                      />
                    </Form.Item>
                  </td>
                </>
              ) : null}
              {BOM_PART_FIELDS.map((key, column) => (
                <React.Fragment key={key}>
                  {key === 'process_base' ? <BOMUsageCell index={itemIndex} /> : null}
                  <td
                    data-part-field={column}
                    className={
                      key === 'quantity' || key === 'loss_rate' || key === 'piece_count'
                        ? 'erp-bom-number-input-cell'
                        : key === 'note'
                          ? undefined
                          : 'erp-bom-center-cell'
                    }
                  >
                    <Form.Item
                      name={[partField.name, key]}
                      noStyle={key === 'position' || column >= 4}
                      rules={
                        key === 'quantity' || key === 'loss_rate'
                          ? [
                              {
                                validator: async (_, value) => {
                                  if (key === 'quantity' && !parseBOMSourceNumber(value)?.units) {
                                    throw new Error('填写正数用量')
                                  }
                                  if (key === 'loss_rate' && !isValidBOMDraftLoss(value, allowBlankLoss)) {
                                    throw new Error('填写有效损耗')
                                  }
                                },
                              },
                            ]
                          : undefined
                      }
                    >
                      {key === 'loss_rate' ? (
                        <LossRateInput
                          allowBlank={allowBlankLoss}
                          size="small"
                          disabled={!canEdit}
                          aria-label={`${PART_LABELS[column]} ${itemIndex + 1}`}
                          inputMode="decimal"
                        />
                      ) : key === 'quantity' ? (
                        <BOMQuantityInput
                          size="small"
                          source={items[itemIndex]?.source_snapshot}
                          disabled={!canEdit}
                          aria-label={`${PART_LABELS[column]} ${itemIndex + 1}`}
                          inputMode="decimal"
                        />
                      ) : key === 'position' || column >= 4 ? (
                        <BusinessTextArea
                          size="small"
                          minRows={1}
                          nativeAutoSize
                          disabled={!canEdit}
                          aria-label={`${PART_LABELS[column]} ${itemIndex + 1}`}
                          maxLength={
                            key === 'note' ? BusinessTextPolicy.noteMaxCharacters : 128
                          }
                        />
                      ) : (
                        <Input
                          size="small"
                          disabled={!canEdit}
                          aria-label={`${PART_LABELS[column]} ${itemIndex + 1}`}
                          inputMode={key === 'quantity' ? 'decimal' : undefined}
                          maxLength={128}
                        />
                      )}
                    </Form.Item>
                    {column === 0 && source ? <BOMImportRowStatus index={itemIndex} /> : null}
                  </td>
                </React.Fragment>
              ))}

              <td className="erp-bom-more">
                <Popover
                  trigger="click"
                  destroyOnHidden
                  title={`第 ${numbers.get(itemIndex)} 行明细`}
                  content={
                    <BOMPartInfo
                      index={itemIndex}
                      form={form}
                      material={material}
                      unit={unit}
                    />
                  }
                >
                  <Button
                    type="text"
                    size="small"
                    icon={<MoreOutlined />}
                    disabled={false}
                    aria-label={`查看第 ${numbers.get(itemIndex)} 行明细`}
                  />
                </Popover>
              </td>
            </tr>
          )
        })}
      </tbody>
    )
  }

  return (
    <section className="erp-bom-material-groups" data-table-scroll-scope aria-label="材料分析明细表" ref={attachRoot}>
      {/* Form.List 提交完整部位对象，id 和同组引用无需再注册隐藏控件。 */}
      <Form.List name="items">
        {(fields, { add, remove }) => (
          <BOMSelectionScope>
            {({ selection, setSelection }) => {
              lineKeys.current = fields.map((field) => field.key)
              const selectedIndex = fields.findIndex((field) => field.key === selection?.key)
              const selectedGroup = groups.find((group) => group.indexes.includes(selectedIndex))
              const target =
                selection && selectedGroup
                  ? {
                      ...selection,
                      index: selectedIndex,
                      group: selectedGroup,
                      name:
                        materialByID.get(Number(selectedGroup.materialID))?.name ||
                        readBOMMaterialSource(items[selectedIndex])?.materialName ||
                        '待选物料',
                    }
                  : null
              const clearSelection = (event) => {
                setSelection(null)
                if (!event || !target) return
                rowRefs.current.get(target.index)?.focus({ preventScroll: true })
              }
              const removeSelected = (indexes) => {
                clearSelection()
                remove(indexes)
              }
              return (
                <>
                  <BusinessLineItemsHeader
                    title="材料分析明细表"
                    groupCount={groups.length > 1 ? groups.length : undefined}
                    groupActions={
                      groups.length > 1 ? (
                        <BusinessLineItemGroupControls controller={disclosure} form={form} label="材料分析明细表" />
                      ) : null
                    }
                    notice={notice}
                    scrollControls
                  >
                    {canEdit ? (
                      <BOMSelectionActions
                        selection={selection}
                        target={target}
                        onClear={clearSelection}
                        onSelect={() => focusAt(target.index, { material: true, open: true })}
                        onAdd={() => {
                          add(blankPart())
                          setFocusRequest({ index: fields.length, material: true })
                        }}
                        limitReached={fields.length >= MAX_PARTS}
                        onCopy={() => {
                          if (!target || target.type !== 'part') return
                          expand(target.group.key)
                          const copy = { ...updateMaterialGroup(target.group.indexes)[target.index] }
                          delete copy.id
                          delete copy._import_source
                          delete copy.source_snapshot
                          delete copy.total_usage_snapshot
                          add(copy, target.index + 1)
                          setFocusRequest({ index: target.index + 1 })
                        }}
                        onRemovePart={() => {
                          if (target?.type === 'part' && target.group.indexes.length > 1) removeSelected(target.index)
                        }}
                        onAddPart={() => {
                          if (!target) return
                          const nextIndex = target.group.indexes.at(-1) + 1
                          expand(target.group.key)
                          const source = updateMaterialGroup(target.group.indexes)[target.group.indexes[0]]
                          add(blankPart(source), nextIndex)
                          setFocusRequest({ index: nextIndex })
                        }}
                        onRemoveMaterial={() => {
                          if (target?.type === 'material') removeSelected(target.group.indexes)
                        }}
                      />
                    ) : null}
                    {actions}
                    <BOMSearch find={(query) => find(query, selectedIndex)} />
                    {multiPartGroups.length > 0 ? (
                      <Button
                        disabled={false}
                        onClick={() => {
                          if (hasFolded) return setCollapsed(new Set())
                          const keys = new Set(multiPartGroups
                            .filter((group) => !errors.getSnapshot().has(group.key))
                            .map((group) => group.key))
                          if (!keys.size) return message.warning('请先修改物料组的错误')
                          if (target?.type === 'part' && keys.has(target.group.key) && target.index !== target.group.indexes[0]) {
                            clearSelection()
                          }
                          setCollapsed(keys)
                        }}
                      >
                        {hasFolded ? '展开全部部位' : '收起多部位'}
                      </Button>
                    ) : null}
                    {onShowFormat && canEdit ? <Button onClick={onShowFormat}>查看 Excel 格式</Button> : null}
                  </BusinessLineItemsHeader>
                  {fields.length === 0 ? (
                    <BusinessLineItemsEmpty>先添加一种物料，再填写它的部位和用量</BusinessLineItemsEmpty>
                  ) : (
                    <TableScrollRegion
                      useToolbar
                      stickyHeader
                      className="erp-bom-parts-scroll"
                      role="region"
                      aria-label="物料和部位明细"
                      tabIndex={0}
                    >
                      <table
                        className={`erp-bom-parts-table${items.some((item) => item?.source_snapshot) ? ' erp-bom-parts-table--source' : ''}`}
                        data-table-lines="fixed"
                      >
                        <colgroup>
                          <col className="erp-bom-col-row" />
                          <col className="erp-bom-col-material" />
                          <col className="erp-bom-col-supplier-item" />
                          <col className="erp-bom-col-spec" />
                          <col className="erp-bom-col-unit" />
                          <col className="erp-bom-col-position" />
                          <col className="erp-bom-col-pieces" />
                          <col className="erp-bom-col-quantity" />
                          <col className="erp-bom-col-loss" />
                          <col className="erp-bom-col-total" />
                          <col className="erp-bom-col-process" />
                          <col className="erp-bom-col-process" />
                          <col className="erp-bom-col-note" />
                          <col className="erp-bom-col-row" />
                        </colgroup>
                        <thead>
                          <tr>
                            {[
                              '#',
                              '物料名称',
                              '厂商料号',
                              '规格',
                              '单位',
                              '组装部位',
                              '片数',
                              bomSourceColumnLabel(items, 'quantity', '单位用量'),
                              '损耗 %',
                              bomSourceColumnLabel(items, 'total', '总用量含损耗'),
                              '加工基础',
                              '加工方式',
                              '备注',
                              '详情',
                            ].map((label) => (
                              <th key={label} scope="col">
                                {label === '损耗 %' ? (
                                  <BusinessHelpLabel pageKey="material-bom" itemKey="loss-rate" label={label} />
                                ) : label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        {groups.map((group) => (
                          <BOMGroup
                            key={fields[group.indexes[0]]?.key ?? group.key}
                            fields={fields}
                            group={group}
                            renderGroup={renderGroup}
                            selection={target?.group === group ? selection : null}
                            setSelection={setSelection}
                            folded={group.indexes.length > 1 && collapsed.has(group.key)}
                          />
                        ))}
                      </table>
                    </TableScrollRegion>
                  )}
                  <BOMStats
                    groups={groups}
                    count={fields.length}
                    host={statsHost}
                    canEdit={canEdit}
                    onLocate={(index) => focusAt(index, { material: true })}
                  />
                </>
              )
            }}
          </BOMSelectionScope>
        )}
      </Form.List>
    </section>
  )
}
