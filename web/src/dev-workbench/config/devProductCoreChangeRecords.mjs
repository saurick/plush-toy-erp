import { attachmentSizeError } from '../../common/utils/attachmentUpload.mjs'

export const PRODUCT_CHANGE_API = '/__dev/api/product-change-records'

export const PRODUCT_CHANGE_TRACE_API = `${PRODUCT_CHANGE_API}/trace`

export const PRODUCT_CHANGE_FILE_API = `${PRODUCT_CHANGE_API}/file`
export const PRODUCT_CHANGE_UPLOAD_API = `${PRODUCT_CHANGE_API}/upload`
export const CHANGE_FILE_NOTE_LENGTH = 160
// 需求留档只开放支持内容核验的格式。大小与 MIME 仍来自普通附件契约。
export const CHANGE_FILE_EXTENSIONS = Object.freeze(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.xlsx', '.docx'])
export const changeFileFormats = CHANGE_FILE_EXTENSIONS.map((ext) => ext.slice(1).toUpperCase()).join('、')

export function changeFileExtension(name) {
  if (typeof name !== 'string' || name.length > 150 || name !== name.trim() ||
      /[\p{Cc}\p{Cf}\p{Cs}\\/:*?"<>|]/u.test(name)) return ''
  return CHANGE_FILE_EXTENSIONS.find((ext) => name.length > ext.length && name.toLowerCase().endsWith(ext)) || ''
}

export const PRODUCT_CHANGE_AREAS = Object.freeze({
  sales: '销售',
  purchase: '采购',
  inventory: '库存',
  production: '生产',
  outsourcing: '委外',
  quality: '品质',
  shipping: '出货',
  finance: '财务',
  masterData: '主数据',
  general: '通用',
})

export const PRODUCT_CHANGE_TYPES = Object.freeze({
  rule: '规则变更',
  request: '新需求',
  defect: '缺陷修复',
  usability: '易用性',
})

export const PRODUCT_CHANGE_STATUSES = Object.freeze({
  pending: '待确认',
  confirmed: '已确认',
  closed: '已关闭',
})

export const PRODUCT_CHANGE_SPEC_FIELDS = Object.freeze({
  summary: '需求说明',
  boundary: '范围边界',
  exceptions: '特殊情况',
  acceptance: '验收条件',
  diagram: '流程图链接',
  attachments: '附件引用',
})

export const PRODUCT_CHANGE_FIELDS = Object.freeze({
  title: '事项',
  area: '模块',
  feature: '功能点',
  type: '类型',
  status: '处理状态',
  receivedOn: '收到日期',
  source: '来源引用',
  ...PRODUCT_CHANGE_SPEC_FIELDS,
})

const MULTILINE_LIMITS = Object.freeze({
  summary: 1200,
  boundary: 1200,
  exceptions: 1200,
  acceptance: 1200,
  attachments: 4800,
  previousRule: 1200,
  rule: 1200,
  scope: 1200,
})

export const PRODUCT_CHANGE_LIMITS = Object.freeze({
  ...MULTILINE_LIMITS,
  title: 120,
  feature: 120,
  diagram: 600,
  source: 240,
  note: 400,
  confirmation: 240,
  reason: 400,
})

export function isMultilineChangeField(field) {
  return Object.hasOwn(MULTILINE_LIMITS, field)
}

// 多行输入与 BusinessTextArea 同按 Unicode 码点计数，单行输入沿用原生 maxLength。
function exceedsFieldLimit(field, text) {
  const limit = PRODUCT_CHANGE_LIMITS[field]
  if (text.length <= limit) return false
  return !isMultilineChangeField(field) || text.length > 2 * limit || [...text].length > limit
}

const SAVE_MESSAGES = {
  fileLimit: attachmentSizeError(),
  uploadFailed: '文件传输未完成，表单已保留，请重新保存。',
  invalidFile: `请核对文件名、格式和说明。支持 ${changeFileFormats}，文件内容须与扩展名一致。`,
  fileStore: '附件存储尚未就绪，请检查控制台专用库迁移。文件仍在当前表单中。',
  invalid: '有字段缺失或格式不正确，请核对后重试。',
  unchanged: '记录内容没有变化。',
  unchangedDecision: '规则、范围或验收内容没有变化。可以在「修正记录」中补充说明。',
  conflict: '这条记录已在别处更新。请关闭编辑，查看最新内容后再修改。',
  requestConflict: '该保存请求已有结果。请回到列表核对记录。',
  forbidden: '请通过已授权的控制台会话访问需求变更。',
  unavailable: '需求变更数据库暂未就绪，请检查专用数据库的连接和迁移状态。',
  legacyRead: '暂时无法读取此浏览器的旧记录。请保留原站点数据后重试。',
  legacyImport: '旧记录尚未迁入控制台数据库。原记录仍可在此浏览器保留。',
}

export class ProductChangeError extends Error {
  constructor(code) {
    super(Object.hasOwn(SAVE_MESSAGES, code) ? SAVE_MESSAGES[code] : '请求未完成')
    this.code = code
  }
}

export function productChangeSaveMessage(error) {
  return error instanceof ProductChangeError && Object.hasOwn(SAVE_MESSAGES, error.code)
    ? SAVE_MESSAGES[error.code]
    : '暂时无法保存变更记录。输入已保留，请重试。'
}

export function currentProductChangeDecision(record) {
  return record?.events.findLast(({ type }) => type === 'decided')?.decision
}

export function productChangeHistory(record) {
  let decisionVersion = 0
  return record.events.map((event, index) => {
    const sequence = index + 1
    if (event.type !== 'decided') return { ...event, sequence }
    decisionVersion += 1
    return { ...event, sequence, decisionVersion }
  }).reverse()
}

const updatedAt = (record) => record.events.at(-1).at
const localDate = new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit' })

export function productChangeLocalDate(value = new Date()) {
  return localDate.format(new Date(value))
}

export function productChangeDistribution(rows, field, labels, selected) {
  const counts = new Map()
  for (const row of rows) counts.set(row[field], (counts.get(row[field]) || 0) + 1)
  return Object.entries(labels).flatMap(([value, label]) => {
    const count = counts.get(value) || 0
    if (!count && selected !== value) return []
    return [{ value, label, count, percent: rows.length ? count * 100 / rows.length : 0 }]
  })
}

export function filterProductChangeRecords(records, { query = '', area, type, status, updatedFrom, updatedTo } = {}) {
  const terms = query.toLowerCase().split(/\s+/u).filter(Boolean)
  return records.filter((record) => {
    if (area && record.area !== area || type && record.type !== type || status && record.status !== status) return false
    if (updatedFrom || updatedTo) {
      const day = productChangeLocalDate(updatedAt(record))
      if (updatedFrom && day < updatedFrom || updatedTo && day > updatedTo) return false
    }
    if (!terms.length) return true
    const searchable = [
      record.title, record.feature, record.source, record.receivedOn,
      ...Object.keys(PRODUCT_CHANGE_SPEC_FIELDS).map((key) => record[key]),
      PRODUCT_CHANGE_AREAS[record.area], PRODUCT_CHANGE_TYPES[record.type], PRODUCT_CHANGE_STATUSES[record.status],
      ...record.events.flatMap((event) => Object.values(event.decision || {}).filter((value) => typeof value === 'string')),
      ...record.events.flatMap((event) => (event.addedFiles || []).flatMap((file) => [file.name, file.note])),
    ].join(' ').toLowerCase()
    return terms.every((term) => searchable.includes(term))
  }).sort((left, right) => updatedAt(right).localeCompare(updatedAt(left)) || right.id - left.id)
}

function fieldText(values, field, required = false) {
  const value = values[field]
  if (value == null && !required) return ''
  if (typeof value !== 'string') throw new ProductChangeError('invalid')
  const text = value.trim()
  if (exceedsFieldLimit(field, text) || required && !text) throw new ProductChangeError('invalid')
  return text
}

export function isProductChangeReference(value) {
  try {
    const url = new URL(value, 'http://localhost')
    const remote = /^https?:\/\//iu.test(value) && ['https:', 'http:'].includes(url.protocol)
    return Boolean((remote || value.startsWith('/__dev/') && url.pathname.startsWith('/__dev/')) &&
      !url.username && !url.password && !/[\s\\]/u.test(value))
  } catch {
    return false
  }
}

function optionalDate(value) {
  if (value == null || value === '') return ''
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) throw new ProductChangeError('invalid')
  const date = new Date(value)
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) throw new ProductChangeError('invalid')
  return value
}

function specFields(values) {
  const fields = Object.fromEntries(Object.keys(PRODUCT_CHANGE_SPEC_FIELDS).map((key) =>
    [key, fieldText(values, key, key === 'summary')]
  ))
  const links = [...new Set(fields.attachments.split('\n').map((line) => line.trim()).filter(Boolean))]
  if (fields.diagram && !isProductChangeReference(fields.diagram) || links.some((value) => !isProductChangeReference(value))) {
    throw new ProductChangeError('invalid')
  }
  return { ...fields, attachments: links.join('\n') }
}

function recordFields(values, record) {
  const status = record ? values.status : 'pending'
  if (!Object.hasOwn(PRODUCT_CHANGE_AREAS, values.area) ||
      !Object.hasOwn(PRODUCT_CHANGE_TYPES, values.type) ||
      !Object.hasOwn(PRODUCT_CHANGE_STATUSES, status) ||
      status === 'confirmed' && record?.status !== 'confirmed') throw new ProductChangeError('invalid')
  return {
    title: fieldText(values, 'title', true),
    area: values.area,
    feature: fieldText(values, 'feature'),
    type: values.type,
    status,
    receivedOn: optionalDate(values.receivedOn),
    ...specFields(values),
    source: fieldText(values, 'source'),
  }
}

// 按确认时的决定序号归档。后续修正和证据事件不能改变决定版本。
export function appendChangeEvidence(record, { action, revision, values }, at) {
  if (!record || record.events.length !== revision) throw new ProductChangeError('conflict')
  const { version, sha } = values
  const decisions = productChangeHistory(record).filter((event) => event.type === 'decided')
  if (!decisions.some((item) => item.decisionVersion === version) || !/^[a-f0-9]{40}$/u.test(sha)) {
    throw new ProductChangeError('invalid')
  }
  let event
  if (action === 'verify') {
    const { tests, passed, fingerprint, dirty, label } = values
    if (record.status !== 'confirmed' || decisions[0].decisionVersion !== version) throw new ProductChangeError('conflict')
    if (!Number.isSafeInteger(tests) || tests < 1 || typeof passed !== 'boolean' || !/^[a-f0-9]{64}$/u.test(fingerprint) ||
        typeof dirty !== 'boolean' || typeof label !== 'string' || !label.trim() || label.length > 120) throw new ProductChangeError('invalid')
    event = { type: 'verified', at, version, sha, tests, passed, dirty, fingerprint, label }
  } else if (action === 'accept') {
    const { target, release, operation, result, reference, role, implementation } = values
    if (!['passed', 'failed'].includes(result) || !/^[a-f0-9]{40}$/u.test(implementation) ||
        [target, release, operation, reference, role].some((v) => typeof v !== 'string' || !v.trim() || v.length > 240)) {
      throw new ProductChangeError('invalid')
    }
    event = { type: 'acceptance', at, version, sha, target, release, operation, result, reference, role, implementation }
  } else throw new ProductChangeError('invalid')
  return { ...record, events: [...record.events, event] }
}

export function applyProductChange(record, { action, revision, values, removeBasis = [], filePatch = false }, at, addedFiles = []) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new ProductChangeError('invalid')
  if (action !== 'create' && (!record || revision !== record.events.length)) throw new ProductChangeError('conflict')
  const prior = record?.basisFiles || []
  if (!Array.isArray(removeBasis) || removeBasis.length > prior.length ||
      new Set(removeBasis).size !== removeBasis.length || removeBasis.some((id) => !prior.some((file) => file.id === id))) {
    throw new ProductChangeError('invalidFile')
  }
  const basis = addedFiles.filter((file) => file.kind === 'basis')
  const basisChanged = Boolean(basis.length || removeBasis.length)
  const basisFiles = [...prior.filter((file) => !removeBasis.includes(file.id)), ...basis]
  const fileEvent = addedFiles.length ? { addedFiles } : {}
  const currentFiles = basisChanged ? { basisFiles } : {}
  if (action === 'create') {
    return { ...recordFields(values), ...currentFiles, events: [{ type: 'created', at, ...fileEvent }] }
  }

  if (action === 'correct') {
    const fields = recordFields(filePatch ? { ...record, ...values } : values, record)
    const draftChanged = ['boundary', 'exceptions', 'acceptance', 'diagram', 'attachments']
      .some((field) => (record[field] ?? '') !== fields[field])
    if (fields.status === 'confirmed' && (draftChanged || basisChanged)) fields.status = 'pending'
    const changes = Object.entries(fields)
      .filter(([field, after]) => (record[field] ?? '') !== after)
      .map(([field, after]) => ({ field, before: record[field] ?? '', after }))
    if (removeBasis.length) changes.push({ field: 'basisFiles', before: prior.filter((file) => removeBasis.includes(file.id)), after: [] })
    if (!changes.length && !addedFiles.length) throw new ProductChangeError('unchanged')
    const event = { type: 'corrected', at, changes, ...fileEvent, note: fieldText(values, 'note') }
    return { ...record, ...fields, ...currentFiles, events: [...record.events, event] }
  }

  if (action === 'decide') {
    const previous = currentProductChangeDecision(record)
    const spec = specFields({ ...record, ...values })
    fieldText(spec, 'boundary', true)
    fieldText(spec, 'acceptance', true)
    const decision = {
      previousRule: previous?.rule ?? fieldText(values, 'previousRule', true),
      rule: fieldText(values, 'rule', true),
      scope: fieldText(values, 'scope', true),
      confirmation: fieldText(values, 'confirmation', true),
      reason: fieldText(values, 'reason', true),
      effectiveOn: optionalDate(values.effectiveOn),
      ...spec,
      ...(basisFiles.length ? { basisFiles } : {}),
    }
    const compared = ['rule', 'scope', 'effectiveOn', ...Object.keys(PRODUCT_CHANGE_SPEC_FIELDS)]
    if (record.status === 'confirmed' && previous &&
        (previous.basisFiles || []).map(({ id }) => id).join() === basisFiles.map(({ id }) => id).join() &&
        compared.every((key) => (previous[key] ?? '') === decision[key])) {
      throw new ProductChangeError('unchangedDecision')
    }
    return { ...record, ...spec, ...currentFiles, status: 'confirmed', events: [...record.events, { type: 'decided', at, decision, ...fileEvent }] }
  }

  throw new ProductChangeError('invalid')
}

const LEGACY_FIELDS = ['title', 'area', 'type', 'status', 'summary', 'source']
const LEGACY_DECISION_FIELDS = ['previousRule', 'rule', 'scope', 'confirmation', 'reason']

function legacyField(value, field) {
  const options = { area: PRODUCT_CHANGE_AREAS, type: PRODUCT_CHANGE_TYPES, status: PRODUCT_CHANGE_STATUSES }
  if (typeof value !== 'string' || (options[field]
    ? !Object.hasOwn(options[field], value)
    : exceedsFieldLimit(field, value) || field !== 'source' && !value.trim())) {
    throw new ProductChangeError('legacyImport')
  }
  return value
}

export function normalizeLegacyProductChange(record) {
  if (!Number.isSafeInteger(record?.id) || record.id < 1 || !Array.isArray(record.events) || record.events[0]?.type !== 'created') {
    throw new ProductChangeError('legacyImport')
  }
  let previousRule
  const events = record.events.map((event, index) => {
    if (typeof event?.at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(event.at) ||
        !Number.isFinite(Date.parse(event.at))) throw new ProductChangeError('legacyImport')
    const { type, at } = event
    if (index === 0) return { type, at }
    if (type === 'corrected' && Array.isArray(event.changes) && event.changes.length > 0 &&
        typeof event.note === 'string' && event.note.length <= PRODUCT_CHANGE_LIMITS.note) {
      const fields = event.changes.map((change) => change?.field)
      if (fields.some((field) => !LEGACY_FIELDS.includes(field)) || new Set(fields).size !== fields.length) {
        throw new ProductChangeError('legacyImport')
      }
      const changes = event.changes.map(({ field, before, after }) =>
        ({ field, before: legacyField(before, field), after: legacyField(after, field) })
      )
      return { type, at, changes, note: event.note }
    }
    if (type === 'decided' && event.decision) {
      const decision = Object.fromEntries(LEGACY_DECISION_FIELDS.map((key) => [key, legacyField(event.decision[key], key)]))
      if (previousRule !== undefined && previousRule !== decision.previousRule) throw new ProductChangeError('legacyImport')
      previousRule = decision.rule
      return { type, at, decision }
    }
    throw new ProductChangeError('legacyImport')
  })
  if (record.status === 'confirmed' && previousRule === undefined) throw new ProductChangeError('legacyImport')
  return {
    id: record.id,
    ...Object.fromEntries(LEGACY_FIELDS.map((key) => [key, legacyField(record[key], key)])),
    events,
  }
}
