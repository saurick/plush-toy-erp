import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { documentContract, documentProbes, probeLabels, productionDocument, routesFile } from '../docs/document-contracts.mjs'
import { DOCUMENT_INVENTORY_PATH, isWorkbenchDocumentPath, listInventoryDocuments } from '../docs/workbench-documents.mjs'
import { inspectSourceProbes, probeInspector, unknownBusinessRoutes } from './lib/source-probes.mjs'
import { extractMarkdownAnchorIds } from '../../web/src/common/components/markdown/anchors.mjs'

const read = file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8')
const inventory = listInventoryDocuments(read(DOCUMENT_INVENTORY_PATH)).filter(({ path }) => isWorkbenchDocumentPath(path))

test('准入文档只公开角色、宿主和探针登记，不携带本机来源或执行结果', () => {
  const { known } = probeInspector(read)
  for (const { path } of inventory) {
    const meta = documentContract(path)
    assert.deepEqual(Object.keys(meta).sort(), ['contractRole', 'probeCount', 'probeGroup', 'roleLabel', 'ssotHost'])
    assert.deepEqual(Object.keys(meta.ssotHost).sort(), ['docBoundary', 'label', 'to', 'truthSummary'])
    assert.ok(meta.roleLabel && meta.ssotHost.docBoundary && meta.ssotHost.truthSummary && known(meta.ssotHost.to), path)
    assert.equal(meta.probeCount, documentProbes[path]?.length ?? 0)
    assert.doesNotMatch(JSON.stringify(meta), /verified\.json|fingerprint|internal\/service|\.go\b|\.mjs\b/u)
  }
  assert.equal(documentContract('docs/business/roles/角色权限矩阵.md').ssotHost.to, '/__dev/permission-relationships?tab=menu')
  assert.equal(documentContract('server/docs/database/README.md').contractRole, 'generated-reference')
  assert.equal(documentContract('AGENTS.md').contractRole, 'boundary-contract')
  assert.throws(() => documentContract('docs/customers/example/甲方反馈记录.md'))
})

test('真实输入覆盖九类探针、所有 Skill 和生产订单方法双向核对', () => {
  const report = inspectSourceProbes()
  assert.deepEqual(report.issues, [])
  assert.equal(report.status, 'passed')
  assert.equal(report.documents, inventory.filter(d => !d.bookmark).length)
  assert.deepEqual(Object.keys(report.counts).sort(), Object.keys(probeLabels).sort())
  assert.equal(report.counts['skill.step'], inventory.filter(d => d.path.endsWith('/SKILL.md')).length)
  assert.equal(documentProbes[productionDocument].length, 21)
  assert.ok(Object.values(documentProbes).flat().length > 89)
  assert.equal(documentProbes[productionDocument].filter(p => p.kind === 'rpc.method').length, 14)
  assert.ok(report.supplements > 0)
})

test('源码改名、同名替身、注释、错误常量与失效步骤不能蒙混通过', () => {
  const fixture = {
    [routesFile]: "export const DEV_REAL_ROUTE = '/__dev/real'",
    'api.go': 'package service\n// func (d *Right) Save() {}\nfunc (d *Wrong) Save() {}\nconst (\n Table = "other"\n)',
    'api.mjs': '// export const missing = 1\nexport const existing = 2',
    'note.md': '## Existing\n\n```md\n## missing\n```',
    'empty': '',
  }
  const { check, known } = probeInspector(file => fixture[file] ?? read(file))
  assert.equal(check('note.md', { kind: 'file', file: 'empty' }), false)
  assert.equal(check('note.md', { kind: 'markdown.anchor', name: 'missing' }), false)
  assert.throws(() => check('', { kind: 'go.symbol', file: 'api.go', name: 'Right.Save' }), /Go 方法/)
  assert.equal(check('', { kind: 'js.export', file: 'api.mjs', name: 'missing' }), false)
  assert.equal(check('', { kind: 'ent.table', file: 'api.go', name: 'Table', value: 'expected' }), false)
  assert.equal(check('', { kind: 'permission', file: 'server/internal/biz/rbac.go', name: 'PermissionPMCPlanRead', value: 'production.wip.read' }), false)
  assert.equal(check('', { kind: 'route', name: '/__dev/retired' }), false)
  assert.equal(check('.agents/skills/plush-test-governance/SKILL.md', { kind: 'skill.step', topic: 'select', name: 'missing' }), false)
  assert.throws(() => check('', { kind: 'unsupported' }), /未登记/)
  assert.deepEqual(unknownBusinessRoutes('[可用](/__dev/real?view=one#part) [失效](/__dev/old) `/__dev/ghost`', known), ['/__dev/old', '/__dev/ghost'])
})

test('RPC 必须命中对应域与 handler 的 method 分发，字符串和其他分支无效', () => {
  const p = documentProbes[productionDocument].find(p => p.name === 'get_production_cost_basis')
  const { check } = probeInspector(file => file === p.file
    ? read(file).replace('"get_production_cost_basis", ', '/* "get_production_cost_basis" */ ')
    : read(file))
  assert.equal(check('', p), false)
  assert.throws(() => check('', { ...p, domain: 'workflow' }), /分发目标/)
})

test('业务汇总更名保留旧手册章节入口与导读', () => {
  const source = read('docs/manuals/业务使用手册.md')
  const ids = extractMarkdownAnchorIds(source)
  for (const id of ['handbook-work', '工作概览任务与进度', '工作概览与任务管理', '工作概览中的业务汇总']) assert.ok(ids.has(id), id)
  assert.ok(source.includes('<!-- dev-docs:overview -->'))
})
