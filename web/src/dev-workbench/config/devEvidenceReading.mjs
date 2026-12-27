import { chainAuditArtifactURL } from './devBusinessChainAudit.mjs'
import { fulfillmentFields } from './devChainReadback.mjs'

// 返回码只说明这次请求，库存、质检等实际结果由对应回执单独说明。
export function requestResultLabel(code) {
  if (!Number.isSafeInteger(code)) return '未取得业务结果'
  return code === 0 ? '接口返回成功' : '接口返回异常'
}

const mediaTypes = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  pdf: 'application/pdf',
  json: 'application/json',
  md: 'text/markdown',
  log: 'text/plain',
  txt: 'text/plain',
  csv: 'text/csv',
}

export function evidenceType(file) {
  const extension = file.split('.').at(-1)
  return Object.hasOwn(mediaTypes, extension) ? mediaTypes[extension] : null
}

// 只读取受批次清单保护的附件。文档按纯文本显示，不把返回的页面当作回执执行。
export async function readEvidence(batch, file, signal, fetchImpl = fetch) {
  const type = evidenceType(file)
  if (!type) throw new Error('unsupported')
  const response = await fetchImpl(chainAuditArtifactURL(batch, file), {
    signal,
    cache: 'no-store',
    redirect: 'error',
    credentials: 'same-origin',
  })
  if (!response.ok) return { error: response.status === 404 ? '凭据不存在，请重读本批报告。' : '凭据不可用，请核对访问权限和本批记录。' }
  if (response.headers.get('content-type')?.split(';')[0] !== type) throw new Error('unexpected type')
  if (type.startsWith('image/') || type === 'application/pdf') {
    const blob = await response.blob()
    if (!blob.size || (type === 'application/pdf' && await blob.slice(0, 5).text() !== '%PDF-')) throw new Error('invalid media')
    return { blob, type }
  }
  const text = await response.text()
  if (!text.trim()) throw new Error('empty')
  if (type !== 'application/json') return { text }
  // Go 运行器将多次 go test -json 的结果按行写在同一份日志里。
  const value = file === 'go-test.json' ? text.split(/\r?\n/u).filter((line) => line.trim()).map((line) => JSON.parse(line)) : JSON.parse(text)
  if (file === 'handoff.json') {
    if (!Array.isArray(value?.stages) || !value.stages.length || !value.stages.every((stage) =>
      typeof stage?.key === 'string' && ['lines', 'tasks', 'txns', 'dispositions'].every((key) => Array.isArray(stage[key]) && stage[key].every(isRow))) ||
      ![value.entries, value.browserRPC].every((rows) => Array.isArray(rows) && rows.every(isRow))) throw new Error('invalid handoff')
    return { handoff: value }
  }
  return { value }
}

function isRow(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.values(value).every((item) => item === null || typeof item !== 'object'))
}

const names = {
  ...fulfillmentFields,
  status: '状态',
  result: '结果',
  label: '名称',
  title: '标题',
  name: '名称',
  description: '说明',
  method: '调用方法',
  role: '岗位',
  action: '操作',
  requestID: '请求编号',
  requestIDs: '请求编号',
  code: '返回码',
  message: '说明',
  unit: '单位',
  receiptNo: '收货单号',
  counts: '统计',
  passed: '通过',
  failed: '失败',
  skipped: '跳过',
  tests: '测试项',
  steps: '步骤',
  generatedAt: '生成时间',
  verdict: '结论',
  scope: '范围',
  evidence: '依据',
  observed: '实际读回',
  stages: '数据库读回',
  tasks: '任务',
  lines: '收货行',
  txns: '库存流水',
  dispositions: '拒收处置',
  task_status_key: '任务状态',
  owner_role_key: '责任岗位',
  entries: '任务入口',
  browserRPC: '页面请求',
  fixtureRPC: '模拟数据请求',
  readback: '读回',
  chains: '链路',
  before: '操作前',
  after: '操作后',
  transactions: '流水笔数',
  simulatedOnly: '仅模拟数据',
}

// 不把运行机路径、连接凭证或仓库私有定位信息带到控制台。
const privateField = /^(?:git|sourceWorkspace|frozenCopy|identity|frontendIdentity|databaseName|env|environmentVariables|headers|cookies?|authorization|dsn)$|password|secret|token$|api[_-]?key|private[_-]?key/iu

export function receiptRows(value) {
  const rows = []
  function visit(item, path, field) {
    if (item !== null && typeof item === 'object') {
      const array = Array.isArray(item)
      const entries = Object.entries(item)
      if (entries.length) {
        for (const [key, child] of entries) {
          if (privateField.test(key)) continue
          const name = array ? `第 ${Number(key) + 1} 项` : Object.hasOwn(names, key) ? names[key] : key
          visit(child, path ? `${path} / ${name}` : name, array ? `${field}[${key}]` : field ? `${field}.${key}` : key)
        }
        return
      }
      rows.push({ path: path || '回执', field, value: array ? '无记录' : '无字段' })
      return
    }
    const text = item == null ? '未记录' : item === '' ? '空字符串' : typeof item === 'boolean' ? (item ? '是' : '否') : String(item)
    rows.push({ path: path || '回执', field, value: text })
  }
  visit(value, '', '')
  return rows
}
