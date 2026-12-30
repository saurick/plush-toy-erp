import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer as createHTTPServer } from 'node:http'
import test from 'node:test'
import { build, createServer } from 'vite'
import { createDevDocsMetadataPlugin } from '../../../vite.docs.mjs'
import { extractMarkdownHeadings } from '../../common/components/markdown/anchors.mjs'
import { DOCUMENT_INVENTORY_PATH, isBusinessWorkbenchDocumentPath, listInventoryMarkdownPaths } from '../../../../scripts/docs/workbench-documents.mjs'

import {
  DEV_DOCS_HOME_PATH,
  DEV_DOCS_ROUTE,
  DEV_DOCS_SEARCH_SCOPE_ALL,
  DEV_DOCS_SEARCH_SCOPE_TITLE,
  DEV_DOCS_SELECTED_PATH_STORAGE_KEY,
  applyDevDocsPinnedState,
  applyDevDocsSourceState,
  buildDevDocsItems,
  buildDevDocsTree,
  buildDevDocsDirectoryGraph,
  documentSyncOptions,
  documentSyncSummary,
  filterDevDocsItems,
  matchesDocumentSync,
  inDevDocsLibrary,
  libraryForDevDoc,
  getDevDocsDisplayTitle,
  resolveDevDocsDirectory,
  getDefaultDevDocsPinnedPaths,
  isDevDocsEnabled,
  normalizeDevDocsPinnedPaths,
  normalizeDevDocsSelectedPath,
  sortDevDocsItemsByPinned,
} from './devDocs.mjs'
import {
  DEV_DOCS_VIEW_ATLAS,
  DEV_DOCS_VIEW_SOURCE,
  analyzeDevDocsVisualAssets,
  resolveDevDocsReadingMode,
} from '../components/devDocsAtlas.mjs'

const repoRoot = path.resolve(import.meta.dirname, '../../../..')
const devDocsPageSource = readFileSync(
  path.join(repoRoot, 'web/src/dev-workbench/pages/DevDocsPage.jsx'),
  'utf8'
)

test('devDocs: 新访客先读任务入口，目录保留路径且完整标题仍可搜索', () => {
  const docs = buildDevDocsItems({
    '../../../../README.md': '# 项目总览 / Project Overview',
    '../../../../docs/README.md': '# 文档入口与治理 / docs Guide',
    '../../../../docs/engineering/模块实施治理.md': '# 工程说明 / Engineering Guide',
  })
  assert.equal(docs[0].path, DEV_DOCS_HOME_PATH)
  assert.equal(getDevDocsDisplayTitle(docs[0].title), '文档入口与治理')
  assert.equal(filterDevDocsItems(docs, 'Engineering Guide', DEV_DOCS_SEARCH_SCOPE_TITLE)[0].path, 'docs/engineering/模块实施治理.md')
  assert.equal(getDevDocsDisplayTitle('产品 / SKU / BOM 边界'), '产品 / SKU / BOM 边界')
  assert.equal(getDevDocsDisplayTitle('API / RPC'), 'API / RPC')
  const folder = buildDevDocsTree(docs).find((node) => node.path === 'docs')
  assert.equal(folder.label, 'docs/ · 项目文档')
  assert.equal(folder.children[0].path, DEV_DOCS_HOME_PATH)
  assert.equal(folder.children.find((node) => node.path === 'docs/engineering').label, 'engineering/ · 开发与交付')
  assert.equal(normalizeDevDocsSelectedPath('README.md', docs), 'README.md')
})

test('devDocs: 目录结构图沿同一真实树展开，保留全局和同级分支', () => {
  const tree = buildDevDocsTree(buildDevDocsItems({
    'README.md': '# 仓库入口',
    'docs/README.md': '# 文档入口',
    'docs/architecture/README.md': '# 架构',
    'docs/engineering/模块实施治理.md': '# 工程',
    'docs/engineering/testing/README.md': '# 测试',
    'web/README.md': '# 前端',
  }))
  const initial = resolveDevDocsDirectory(tree, null)
  assert.deepEqual(initial, { path: 'docs', unavailable: false })
  const overview = buildDevDocsDirectoryGraph(tree, initial.path)
  assert.deepEqual(new Set(overview.nodes.map(({ key }) => key)), new Set([
    'dir:', 'dir:docs', 'dir:docs/architecture', 'dir:docs/engineering', 'dir:web',
    'doc:README.md', 'doc:docs/README.md',
  ]))
  assert.equal(overview.nodes.find(({ key }) => key === 'dir:docs').summary, 'docs/ · 4 篇')
  const branch = buildDevDocsDirectoryGraph(tree, 'docs/engineering')
  assert(branch.edges.some(({ from, to }) => from === 'dir:docs' && to === 'dir:docs/architecture'))
  assert(branch.edges.some(({ from, to }) => from === 'dir:docs/engineering' && to === 'dir:docs/engineering/testing'))
  assert(branch.edges.some(({ from, to }) => from === 'dir:docs/engineering' && to === 'doc:docs/engineering/模块实施治理.md'))
  const filtered = buildDevDocsDirectoryGraph(tree, 'docs/engineering', new Set(['doc:docs/engineering/模块实施治理.md']))
  assert.deepEqual(filtered.nodes.filter(({ type }) => type === 'document').map(({ key }) => key), ['doc:docs/engineering/模块实施治理.md'])
  assert.deepEqual(filtered.nodes.filter(({ type }) => type === 'directory'), branch.nodes.filter(({ type }) => type === 'directory'))
  assert.deepEqual(resolveDevDocsDirectory(tree, ''), { path: '', unavailable: false })
  assert.deepEqual(resolveDevDocsDirectory(tree, 'docs/engineering/retired'), { path: 'docs/engineering', unavailable: true })
  assert.deepEqual(resolveDevDocsDirectory(tree, 'docs/engineering/模块实施治理.md'), { path: 'docs/engineering', unavailable: true })
})

test('devDocs: 同路径文档热更新后使用新正文，其他文档保留已加载的内容', () => {
  const changingPath = 'docs/architecture/example.md'
  const unchangedPath = 'docs/architecture/other.md'
  const oldLoader = async () => '# 旧例子\n\n旧正文'
  const newLoader = async () => '# 新例子\n\n新正文'
  const otherLoader = async () => '# 另一份文档\n\n现有正文'
  const modules = {
    [`../../../../${changingPath}`]: { title: '新例子', loadSource: newLoader },
    [`../../../../${unchangedPath}`]: { title: '另一份文档', loadSource: otherLoader },
  }
  const docs = buildDevDocsItems(modules)
  const loaded = {
    [changingPath]: { status: 'ready', source: '# 旧例子\n\n旧正文', loadSource: oldLoader },
    [unchangedPath]: { status: 'ready', source: '# 另一份文档\n\n现有正文', loadSource: otherLoader },
  }

  const pending = applyDevDocsSourceState(docs, loaded)
  assert.equal(pending.find((item) => item.path === changingPath)?.source, '')
  assert.equal(pending.find((item) => item.path === unchangedPath)?.source, '# 另一份文档\n\n现有正文')
  assert.equal(filterDevDocsItems(pending, '旧正文', DEV_DOCS_SEARCH_SCOPE_ALL).length, 0)

  loaded[changingPath] = { status: 'ready', source: '# 新例子\n\n新正文', loadSource: newLoader }
  const updated = applyDevDocsSourceState(docs, loaded)
  assert.equal(filterDevDocsItems(updated, '新正文', DEV_DOCS_SEARCH_SCOPE_ALL)[0]?.path, changingPath)
})

test('devDocs: Vite serves registered documents and withholds controlled and unlisted material', async (t) => {
  const publicPath = 'docs/engineering/public.md'
  const publicSource = [
    '<a id="日志审计与-trace--log-audit-and-trace"></a>',
    '# Public contract',
    '<a id="detail-only"></a>',
    '## Appendix',
    'unique-body-payload-sentinel',
    '',
  ].join('\n\n')
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'plush-docs-distribution-')))
  const webRoot = path.join(root, 'web')
  const entryPath = 'web/src/dev-workbench/pages/entry.mjs'
  const withheldPaths = [
    'docs/customers/example/甲方反馈记录.md',
    'docs/customers/example/raw-source-files/attachment.md',
    'deployments/example/env/secrets.required.md',
    'deployments/example/evidence/releases/2026-06-29/report.md',
    'docs/archive/history.md',
  ]
  const unlisted = 'docs/engineering/draft-local.md'
  const aliased = 'docs/engineering/aliased.md'
  const approvedPaths = [
    publicPath,
    'progress.md',
    'config/README.md',
    'server/docs/api.md',
    'server/internal/biz/README.md',
    'deployments/example/evidence/releases/release-evidence-template.md',
    '.agents/skills/plush-example/SKILL.md',
    '.agents/skills/plush-example/references/detail.md',
  ]
  const registered = [...approvedPaths, ...withheldPaths, aliased, 'docs/customers/export-ignored/README.md']
  let server
  let httpServer
  try {
    for (const [file, source] of Object.entries({
      [entryPath]: "export { default } from 'virtual:plush-workbench-documents'\n",
      [DOCUMENT_INVENTORY_PATH]: registered.map((file) => `| \`${file}\` | title |`).join('\n'),
      ...Object.fromEntries(approvedPaths.map((file) => [file, '# Registered document\n'])),
      [publicPath]: publicSource,
      'server/docs/api.md': '# 接口\n<!-- BEGIN GENERATED RPC FIELD CONTRACTS -->\n值\n<!-- END GENERATED RPC FIELD CONTRACTS -->',
      ...Object.fromEntries([...withheldPaths, unlisted].map((file) => [file, '# fictitious-withheld-source\n'])),
      '.agents/skills/plush-example/SKILL.md': '# Skill contract\n\n[Detail](references/detail.md#scope)\n',
      '.agents/skills/plush-example/references/detail.md': '# Detail\n\n## Scope\n',
    })) {
      const target = path.join(root, file)
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, source)
    }
    await symlink(path.join(root, unlisted), path.join(root, aliased))
    server = await createServer({
      root: webRoot,
      plugins: [createDevDocsMetadataPlugin()],
      configFile: false,
      logLevel: 'silent',
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
        fs: { allow: [root] },
      },
    })
    const modules = await server.ssrLoadModule('/src/dev-workbench/pages/entry.mjs')
    assert.deepEqual(Object.keys(modules.default).sort(), [...approvedPaths].sort())
    const skillDocs = buildDevDocsItems(modules.default)
    assert.equal(skillDocs.find((item) => item.path === '.agents/skills/plush-example/SKILL.md')?.title, 'Skill contract')
    assert.equal(skillDocs.find((item) => item.path === '.agents/skills/plush-example/references/detail.md')?.title, 'Detail')
    const publicDoc = modules.default[publicPath]
    assert.equal(publicDoc.title, 'Public contract')
    assert.equal(typeof publicDoc.loadSource, 'function')
    const items = buildDevDocsItems(modules.default)
    const mixed = items.find((item) => item.path === 'server/docs/api.md')
    assert.equal(mixed.ssotHost.to, '/__dev/integration')
    assert.equal(mixed.probeCount, 1)
    assert.ok(items.every((item) => item.contractRole && item.roleLabel && item.ssotHost.docBoundary))
    assert.doesNotMatch(JSON.stringify(Object.values(modules.default).map((item) => item.contract)), /verified\.json|fingerprint|internal\/service/u)
    assert.deepEqual(mixed.sync, { kind: 'mixed', state: 'unverified', reason: 'api' })
    assert.equal(documentSyncSummary(mixed.sync).label, '缺少依据')
    assert.equal(matchesDocumentSync(mixed, 'mixed'), true)
    assert.equal(matchesDocumentSync(mixed, 'verified'), false)
    assert.equal(matchesDocumentSync({ ...mixed, bookmarks: {} }, 'mixed'), false)
    const options = documentSyncOptions([...items, { ...mixed, bookmarks: {} }])
    assert.deepEqual(options.find((item) => item.value === 'mixed'), { value: 'mixed', label: '混合维护', count: 1 })
    assert.equal(options.find((item) => item.value === 'verified').count, 0)
    const transformed = await server.transformRequest(`/@fs/${root}/server/docs/api.md?dev-doc-meta`)
    assert.ok(transformed.code.includes('unverified'))
    assert.doesNotMatch(transformed.code, /verified\.json|fingerprint|internal\/service/u)
    assert.equal(items.find((item) => item.path === publicPath)?.source, '')
    assert.equal(filterDevDocsItems(items, 'Public contract', DEV_DOCS_SEARCH_SCOPE_TITLE).length, 1)
    assert.deepEqual(
      filterDevDocsItems(items, '日志、审计与 Trace', DEV_DOCS_SEARCH_SCOPE_TITLE).map((item) => item.path),
      [publicPath]
    )
    assert.equal(filterDevDocsItems(items, 'detail only', DEV_DOCS_SEARCH_SCOPE_TITLE).length, 0)
    let unavailable = true
    httpServer = createHTTPServer((request, response) => {
      if (unavailable) {
        response.writeHead(503)
        response.end()
        return
      }
      server.middlewares(request, response)
    })
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
    const origin = `http://127.0.0.1:${httpServer.address().port}`
    const nativeFetch = globalThis.fetch
    t.mock.method(globalThis, 'fetch', (url, options) => nativeFetch(new URL(url, origin), options))
    await assert.rejects(publicDoc.loadSource(), /Document request failed/u)
    unavailable = false
    const loadedSource = await publicDoc.loadSource()
    assert.equal(loadedSource, publicSource)
    await writeFile(path.join(root, publicPath), '# 另一版正文')
    await assert.rejects(publicDoc.loadSource(), /Document request failed/u)
    await writeFile(path.join(root, publicPath), publicSource)
    assert.equal(await publicDoc.loadSource(), publicSource)
    const loadedItems = applyDevDocsSourceState(items, {
      [publicPath]: { status: 'ready', source: loadedSource, loadSource: publicDoc.loadSource },
    })
    assert.equal(filterDevDocsItems(loadedItems, '日志、审计与 Trace', DEV_DOCS_SEARCH_SCOPE_TITLE)[0]?.path, publicPath)
    for (const file of [...withheldPaths, unlisted, aliased]) {
      for (const query of ['', '?import&dev-doc-meta']) {
        const response = await fetch(`/@fs/${path.join(root, file)}${query}`)
        assert.equal(response.status, 403, `${file}${query}`)
        assert.equal(await response.text(), '')
      }
    }
    const result = await build({
      root: webRoot,
      configFile: false,
      logLevel: 'silent',
      plugins: [createDevDocsMetadataPlugin()],
      build: {
        write: false,
        minify: false,
        lib: { entry: path.join(root, entryPath), formats: ['es'] },
      },
    })
    const output = [result].flat().flatMap((item) => item.output)
    const chunks = output.filter((item) => item.type === 'chunk')
    const entry = chunks.find((item) => item.isEntry)
    assert(entry)
    assert.equal(entry.code.includes('unique-body-payload-sentinel'), false, 'document bodies stay out of the eager index')
    assert(output.some((item) => item.type === 'asset' && String(item.source).includes('unique-body-payload-sentinel')))
    assert(output.every((item) => !String(item.code || item.source).includes('fictitious-withheld-source')))
  } finally {
    if (httpServer) await new Promise((resolve) => httpServer.close(resolve))
    try { await server?.close() } finally { await rm(root, { recursive: true, force: true }) }
  }
})

function findDirectory(nodes, path) {
  for (const node of nodes) {
    if (node.type === 'directory' && node.path === path) {
      return node
    }
    if (node.type === 'directory') {
      const nested = findDirectory(node.children, path)
      if (nested) {
        return nested
      }
    }
  }
  return null
}

test('devDocs: 只通过开发态独立路径暴露', () => {
  assert.equal(DEV_DOCS_ROUTE, '/__dev/docs')
  assert.equal(isDevDocsEnabled({ DEV: true }), true)
  assert.equal(isDevDocsEnabled({ DEV: false }), false)
  assert.equal(isDevDocsEnabled({}), false)
  assert(!DEV_DOCS_ROUTE.startsWith('/erp/'))
  assert.match(devDocsPageSource, /from 'virtual:plush-workbench-documents'/u)
  assert.match(
    devDocsPageSource,
    /aria-current=\{active \? 'true' : undefined\}/u
  )
})

test('devDocs: 目录范围和搜索不改变已选正文的有效入口', () => {
  assert.match(
    devDocsPageSource,
    /const isSearching = trimmedKeyword\.length > 0/u
  )
  assert.match(
    devDocsPageSource,
    /const selectedDoc = documentUnavailable \|\| bookmarkTarget \? undefined :/u
  )
  assert.match(
    devDocsPageSource,
    /const candidates = isSearching \? docsWithPinnedState : directoryDocs/u
  )
  assert.match(
    devDocsPageSource,
    /\{selectedDoc && !mapOpen \? \([\s\S]*?erp-dev-docs-reader__toolbar[\s\S]*?\) : null\}/u
  )
  assert.match(
    devDocsPageSource,
    /description=\{fullTextSearchPending \? '正在检索完整正文' : emptySearchDescription\}/u
  )
})

test('devDocs: 合并后的专题和操作说明仍能在查看器内查阅', () => {
  const registered = listInventoryMarkdownPaths(readFileSync(path.join(repoRoot, DOCUMENT_INVENTORY_PATH), 'utf8'))
  for (const source of [
    'server/docs/api.md',
    'server/deploy/gitlab/README.md',
    'server/deploy/compose/prod/README.md',
    'scripts/qa/README.md',
    'scripts/deploy/README.md',
    'scripts/import/README.md',
    'deployments/yoyoosun/runbooks/01-first-deploy.md',
    'deployments/yoyoosun/checklists/smoke-test-checklist.md',
  ]) {
    assert(
      registered.includes(source),
      `missing documentation source: ${source}`
    )
  }
  const items = buildDevDocsItems({
    '../../../../server/docs/api.md': '# JSON-RPC API 说明',
    '../../../../server/docs/ent.md': '# Ent + Atlas 数据模型与迁移',
    '../../../../scripts/qa/README.md': '# QA 操作',
    '../../../../scripts/import/README.md': '# 导入准备',
    '../../../../deployments/yoyoosun/runbooks/08-daily-ops.md': '# 日常巡检',
  })
  assert.equal(items.length, 5)
  assert(items.some((item) => item.path === 'server/docs/api.md'))
  assert(
    items.some(
      (item) => item.path === 'deployments/yoyoosun/runbooks/08-daily-ops.md'
    )
  )
})

test('devDocs: 当前工作区项目文档列表不恢复产品内文档 registry', () => {
  const docs = buildDevDocsItems({
    '../../../../README.md': '# 仓库 README',
    '../../../../AGENTS.md': '# 协作约定',
    '../../../README.md': '# 前端 README',
    '../../../scripts/README.md': '# Web 脚本说明',
    '../../../../docs/当前真源与交接顺序.md': '# 当前真源与交接顺序',
    '../../../../docs/README.md': '# 文档入口与治理',
    '../../../../docs/business/页面来源生成入口规则.md': '# 工厂业务规则',
    '../../../../docs/customers/yoyoosun/README.md': '# 永绅客户资料边界',
    '../../../../config/customers/yoyoosun/README.md':
      '# 永绅 yoyoosun 客户配置',
    '../../../../server/deploy/README.md': '# 服务端部署说明',
    '../../../../server/deploy/compose/prod/README.md': '# 生产 Compose 说明',
  })

  const keys = docs.map((item) => item.key)
  const paths = docs.map((item) => item.path)

  assert.equal(new Set(keys).size, keys.length)
  assert.equal(
    docs.find((item) => item.path === 'docs/README.md')?.key,
    'doc:docs/README.md'
  )
  assert(paths.includes('README.md'))
  assert(paths.includes('AGENTS.md'))
  assert(paths.includes('web/README.md'))
  assert(paths.includes('web/scripts/README.md'))
  assert(paths.includes('server/deploy/README.md'))
  assert(paths.includes('server/deploy/compose/prod/README.md'))
  assert(paths.includes('docs/当前真源与交接顺序.md'))
  assert(paths.includes('docs/business/页面来源生成入口规则.md'))
  assert(paths.includes('docs/customers/yoyoosun/README.md'))
  assert(paths.includes('config/customers/yoyoosun/README.md'))
  assert(paths.includes('docs/README.md'))
  assert(!paths.some((path) => path.startsWith('web/src/erp/docs/')))
  assert(!paths.some((path) => path.includes('docs.mjs')))
  assert.equal(docs.find((item) => item.path === 'docs/business/页面来源生成入口规则.md')?.group, '业务')
  assert.equal(
    docs.find((item) => item.path === 'docs/customers/yoyoosun/README.md')
      ?.group,
    '客户'
  )
  assert.equal(
    docs.find((item) => item.path === 'config/customers/yoyoosun/README.md')
      ?.group,
    '客户配置'
  )
  assert.equal(docs[0]?.path, DEV_DOCS_HOME_PATH)
  assert.equal(docs[1]?.path, 'README.md')
  assert.equal(docs[2]?.path, 'AGENTS.md')
  assert.equal(
    docs.find((item) => item.path === 'README.md')?.defaultPinned,
    true
  )
})

test('devDocs: 交互设计资料进入同一目录和搜索', () => {
  const designPath = 'docs/design/ui-design'
  const spec = `${designPath}/交互设计说明.md`
  const rationale = `${designPath}/示例依据.md`
  const docs = buildDevDocsItems({
    '../../../../docs/当前真源与交接顺序.md': '# 当前真源\n\n书签定位',
    [`../../../../${designPath}/示例入口.md`]: '# 交互设计入口',
    [`../../../../${spec}`]: '# 交互设计说明\n\n书签定位',
    [`../../../../${rationale}`]: '# 设计依据\n\n书签定位',
  })

  const designDirectory = findDirectory(buildDevDocsTree(docs), designPath)
  assert.equal(designDirectory.label, 'ui-design/ · 交互设计')
  assert.deepEqual(
    designDirectory.children.map((item) => item.path).sort(),
    [`${designPath}/示例入口.md`, spec, rationale].sort()
  )
  assert.deepEqual(
    filterDevDocsItems(docs, '书签定位', DEV_DOCS_SEARCH_SCOPE_ALL).map((item) => item.path).sort(),
    ['docs/当前真源与交接顺序.md', spec, rationale].sort()
  )
})

test('devDocs: 按仓库路径生成目录树', () => {
  const docs = buildDevDocsItems({
    '../../../../README.md': '# 仓库 README',
    '../../../../docs/manuals/业务使用手册.md': '# 业务使用手册',
    '../../../../docs/customers/yoyoosun/导入策略.md': '# yoyoosun 导入策略',
    '../../../../docs/customers/yoyoosun/README.md':
      '# 永绅客户资料',
    '../../../../docs/business/页面来源生成入口规则.md': '# 工厂业务规则',
  })

  const tree = buildDevDocsTree(docs)
  const docsDir = findDirectory(tree, 'docs')
  const manualDir = findDirectory(tree, 'docs/manuals')
  const customerDir = findDirectory(tree, 'docs/customers/yoyoosun')

  assert.equal(manualDir?.label, 'manuals/ · 使用与实施手册')
  assert.equal(customerDir?.label, 'yoyoosun/')
  assert.equal(docsDir?.docCount, 4)
  assert.equal(manualDir?.docCount, 1)
  assert.equal(customerDir?.docCount, 2)
  assert(
    customerDir?.children.some(
      (node) =>
        node.type === 'document' &&
        node.path === 'docs/customers/yoyoosun/导入策略.md'
    )
  )
})

test('devDocs: 支持在全部与仅标题范围之间筛选', () => {
  const items = [
    {
      title: '当前真源',
      path: 'docs/当前真源与交接顺序.md',
      source: 'Current Source Of Truth',
    },
    { title: '测试策略', path: 'docs/engineering/testing/自动化测试策略.md' },
    {
      title: '路线图',
      path: 'docs/README.md',
      source: 'Phase V1',
    },
  ]

  assert.deepEqual(
    filterDevDocsItems(items, 'truth', DEV_DOCS_SEARCH_SCOPE_ALL).map(
      (item) => item.title
    ),
    ['当前真源']
  )
  assert.deepEqual(
    filterDevDocsItems(items, 'phase', DEV_DOCS_SEARCH_SCOPE_ALL).map(
      (item) => item.title
    ),
    ['路线图']
  )
  assert.deepEqual(
    filterDevDocsItems(items, 'phase', DEV_DOCS_SEARCH_SCOPE_TITLE).map(
      (item) => item.title
    ),
    []
  )
  assert.deepEqual(
    filterDevDocsItems(items, '路线', DEV_DOCS_SEARCH_SCOPE_TITLE).map(
      (item) => item.title
    ),
    ['路线图']
  )
})

test('正式规范和普通说明区分来源身份，已绑定及异常状态优先', () => {
  const sync = { kind: 'authored', state: 'unbound', reason: 'author' }
  for (const path of ['docs/README.md', 'docs/architecture/README.md', 'docs/architecture/业务节点驱动规范.md',
    'docs/design/可视化表达规范.md', 'docs/engineering/前端实现与交互约定.md']) {
    assert.equal(documentSyncSummary(sync, path).label, '正式规范真源')
    assert.equal(documentSyncSummary({ ...sync, state: 'review' }, path).issue, true)
    const bound = documentSyncSummary({ ...sync, state: 'unchanged', reason: 'baseline' }, path)
    assert.equal(bound.kind, '正式规范真源')
    assert.equal(bound.label, '关联未变')
    assert.equal(documentSyncSummary({ kind: 'generated', state: 'verified' }, path).label, '生成内容一致')
  }
  for (const path of ['web/README.md', 'docs/design/普通说明.md', 'progress.md']) {
    assert.equal(documentSyncSummary(sync, path).label, '人工维护文档')
  }
})

test('devDocs: 浮层显示完整的搜索方式、目录范围与核对条件', () => {
  assert.match(devDocsPageSource, /aria-label="目录范围快切"/u)
  assert.match(devDocsPageSource, /className="erp-dev-docs-quick-filter"[\s\S]*?架构契约/u)
  assert.match(devDocsPageSource, /className="erp-dev-docs-quick-filter"[\s\S]*?待复核/u)
  assert.match(devDocsPageSource, /label="搜索方式"\s+aria-label="项目文档搜索方式"/u)
  assert.match(devDocsPageSource, /label="目录范围"\s+aria-label="项目文档目录范围"/u)
  assert.match(devDocsPageSource, /label="核对状态与维护方式（全库）"\s+aria-label="文档核对范围"/u)
  assert.match(devDocsPageSource, /label: '全文搜索', value: DEV_DOCS_SEARCH_SCOPE_ALL/u)
  assert.match(devDocsPageSource, /label: '仅标题', value: DEV_DOCS_SEARCH_SCOPE_TITLE/u)
  assert.match(
    devDocsPageSource,
    /标题中没有匹配文档，可切换到全文搜索查路径和正文/u
  )
})

test('devDocs: 支持本地置顶路径归一化和排序', () => {
  const docs = buildDevDocsItems({
    '../../../../README.md': '# 仓库 README',
    '../../../../AGENTS.md': '# 协作约定',
    '../../../../docs/当前真源与交接顺序.md': '# 当前真源与交接顺序',
    '../../../../docs/README.md': '# 文档入口与治理',
    '../../../../docs/business/页面来源生成入口规则.md': '# 工厂业务规则',
  })

  assert.deepEqual(getDefaultDevDocsPinnedPaths(docs), [
    'docs/README.md',
    'README.md',
    'AGENTS.md',
    'docs/当前真源与交接顺序.md',
  ])
  assert.deepEqual(
    normalizeDevDocsPinnedPaths(
      [
        'docs/product/产品能力进度台账.md',
        'docs/business/README.md',
        'missing.md',
        'docs/README.md',
        '../unsafe.txt',
      ],
      docs
    ),
    ['docs/README.md', 'docs/business/页面来源生成入口规则.md']
  )

  const docsWithPinned = applyDevDocsPinnedState(docs, [
    'docs/business/页面来源生成入口规则.md',
    'docs/当前真源与交接顺序.md',
  ])
  const sortedPaths = sortDevDocsItemsByPinned(docsWithPinned).map(
    (item) => item.path
  )

  assert.deepEqual(sortedPaths.slice(0, 2), [
    'docs/business/页面来源生成入口规则.md',
    'docs/当前真源与交接顺序.md',
  ])
})

test('devDocs: 支持刷新后恢复当前文档路径', () => {
  const docs = buildDevDocsItems({
    '../../../../README.md': '# 仓库 README',
    '../../../../docs/当前真源与交接顺序.md': '# 当前真源与交接顺序',
    '../../../../docs/engineering/testing/自动化测试策略.md': '# 自动化测试策略',
  })

  assert.equal(
    DEV_DOCS_SELECTED_PATH_STORAGE_KEY,
    'plush_erp_dev_docs_selected_path'
  )
  assert.equal(
    normalizeDevDocsSelectedPath('docs/engineering/testing/自动化测试策略.md', docs),
    'docs/engineering/testing/自动化测试策略.md'
  )
  assert.equal(
    normalizeDevDocsSelectedPath('docs/engineering/testing/主链验收计划与证据边界.md', docs),
    'docs/engineering/testing/自动化测试策略.md'
  )
  assert.equal(
    normalizeDevDocsSelectedPath('docs/product/missing.md', docs),
    ''
  )
  assert.equal(normalizeDevDocsSelectedPath('../unsafe.txt', docs), '')
})

test('devDocs: workbench name changes preserve bookmarked section anchors', () => {
  const workbenchBookmarks = [
    ['产品工程入口-__devproduct-engineering', '产品与业务入口'],
    ['产品内核-__devproduct-core', '需求变更'],
    ['工程规范与-skill-__devproject-skills', 'Agent 规范与约束'],
    ['项目-skill-__devproject-skills', 'Agent 规范与约束'],
    ['项目-skill', 'Agent 规范与约束'],
    ['project-skills', 'Agent 规范与约束'],
    ['skill-execution-guides', 'Agent 规范与约束'],
    ['执行指引来源与维护--execution-guide-source', 'Agent 规范与约束'],
    ['开发文档-__devdocs', '项目文档'],
    ['ui-交互设计-__devui-design', '交互设计'],
    ['链路实测-__devbusiness-chain-audit', '链路实测报告'],
    ['交付运行总览-__devdelivery', '交付运维总览'],
  ]
  const sources = [
    ['docs/engineering/模块实施治理.md', workbenchBookmarks],
    ['docs/architecture/业务链与运行轨迹边界.md', [
      ['业务链观察的页面合同', '业务链路的页面合同'],
    ]],
    ['web/src/dev-workbench/pages/delivery/README.md', [
      ['交付运行页面', '交付运维页面'],
    ]],
    ['docs/design/ui-design/交互设计说明.md', [
      ['ui-交互设计', '交互设计'],
    ]],
  ]
  for (const [source, bookmarks] of sources) {
    const headings = extractMarkdownHeadings(readFileSync(path.join(repoRoot, source), 'utf8'), [1, 2, 3, 4, 5, 6])
    for (const [anchor, title] of bookmarks) {
      const heading = headings.find((item) => item.aliases.includes(anchor))
      assert(heading?.title.startsWith(title), `${source}#${anchor} must retain the renamed heading`)
    }
  }
})

test('devDocs: 可视化图谱解析与阅读模式智能切换满足深链兼容与脱敏边界', () => {
  const diagramAndTable = [
    '# 架构边界',
    '<!-- dev-docs:overview -->',
    '```mermaid',
    'flowchart LR',
    '  A --> B',
    '```',
    '| 列1 | 列2 |',
    '| --- | --- |',
    '| 值1 | 值2 |',
  ].join('\n')
  const assets = analyzeDevDocsVisualAssets(diagramAndTable)
  assert.equal(assets.diagramCount, 1)
  assert.equal(assets.tableCount, 1)
  assert.equal(assets.overviewCount, 1)
  assert.equal(assets.hasVisualAssets, true)

  const proseOnly = [
    '# 纯文本说明',
    '普通段落。',
    '```text',
    '| 不是表格 | 仅代码块 |',
    '| --- | --- |',
    '```',
  ].join('\n')
  assert.equal(analyzeDevDocsVisualAssets(proseOnly).hasVisualAssets, false)

  assert.deepEqual(
    resolveDevDocsReadingMode({ hasVisualAssets: true }),
    { mode: DEV_DOCS_VIEW_ATLAS, canSwitchMode: true }
  )
  assert.deepEqual(
    resolveDevDocsReadingMode({ hasVisualAssets: true, requestedHeadingId: 'section-1' }),
    { mode: DEV_DOCS_VIEW_SOURCE, canSwitchMode: true }
  )
  assert.deepEqual(
    resolveDevDocsReadingMode({ hasVisualAssets: true, requestedFocus: 'full' }),
    { mode: DEV_DOCS_VIEW_SOURCE, canSwitchMode: true }
  )
  assert.deepEqual(
    resolveDevDocsReadingMode({ hasVisualAssets: true, requestedView: DEV_DOCS_VIEW_SOURCE }),
    { mode: DEV_DOCS_VIEW_SOURCE, canSwitchMode: true }
  )
  assert.deepEqual(
    resolveDevDocsReadingMode({ hasVisualAssets: true, requestedView: DEV_DOCS_VIEW_ATLAS, requestedHeadingId: 'section-1' }),
    { mode: DEV_DOCS_VIEW_ATLAS, canSwitchMode: true }
  )
  assert.deepEqual(
    resolveDevDocsReadingMode({ hasVisualAssets: false }),
    { mode: DEV_DOCS_VIEW_SOURCE, canSwitchMode: false }
  )
  assert.deepEqual(
    resolveDevDocsReadingMode({ hasVisualAssets: true, isApiDoc: true }),
    { mode: DEV_DOCS_VIEW_SOURCE, canSwitchMode: false }
  )
  assert.deepEqual(
    resolveDevDocsReadingMode({ hasVisualAssets: true, docPath: 'docs/manuals/管理员与实施手册.md' }),
    { mode: DEV_DOCS_VIEW_SOURCE, canSwitchMode: true }
  )
  assert.deepEqual(
    resolveDevDocsReadingMode({
      hasVisualAssets: true,
      docPath: 'docs/manuals/管理员与实施手册.md',
      requestedView: DEV_DOCS_VIEW_ATLAS,
    }),
    { mode: DEV_DOCS_VIEW_ATLAS, canSwitchMode: true }
  )

  for (const relativePath of [
    'web/src/dev-workbench/pages/DevDocsPage.jsx',
    'web/src/dev-workbench/components/DevDocsContractBanner.jsx',
    'web/src/dev-workbench/components/DevDocsAtlas.jsx',
    'web/src/dev-workbench/components/DevDocsMindmap.jsx',
    'web/src/dev-workbench/styles/dev-docs.css',
  ]) {
    const content = readFileSync(path.join(repoRoot, relativePath), 'utf8')
    assert.doesNotMatch(content, /verified\.json|fingerprint|internal\/service/u, `${relativePath} 不得暴露内部核验实现字段`)
  }
  const bannerSource = readFileSync(path.join(repoRoot, 'web/src/dev-workbench/components/DevDocsContractBanner.jsx'), 'utf8')
  assert.match(bannerSource, /已登记 \{probeCount\} 项源码探针/u)
  assert.match(bannerSource, /未绑源码探针/u)
  assert.doesNotMatch(bannerSource, /data-probe-state="synced"|CheckCircleOutlined/u, '静态探针登记不得伪装实时同步校验通过')

  const guideSource = readFileSync(path.join(repoRoot, 'web/src/dev-workbench/components/DevDocsGuide.jsx'), 'utf8')
  assert.match(guideSource, /GuideChecks\.devDocsGuideKind = 'checks'/u)
  assert.match(guideSource, /GuideQuestions\.devDocsGuideKind = 'questions'/u)
  assert.match(guideSource, /<GuideChecks key=\{identity\} data-guide="checks" rows=\{rows\} \/>/u)
  assert.match(guideSource, /<GuideQuestions key=\{identity\} data-guide="questions" rows=\{rows\} \/>/u)

  const atlasSource = readFileSync(path.join(repoRoot, 'web/src/dev-workbench/components/DevDocsAtlas.jsx'), 'utf8')
  assert.match(atlasSource, /type\?\.devDocsGuideKind/u, '图谱分类器必须识别 GuideChecks 与 GuideQuestions')
  assert.match(atlasSource, /from 'react-router-dom'/u)
  assert.match(atlasSource, /<Link[\s\S]*?className="erp-dev-atlas__source-btn"[\s\S]*?to=\{buildSourceLocation\(section\.id\)\}/u)
  assert.match(atlasSource, /<Link[\s\S]*?className="erp-dev-atlas__prose-item"[\s\S]*?to=\{buildSourceLocation\(section\.id\)\}/u)

  const mindmapSource = readFileSync(path.join(repoRoot, 'web/src/dev-workbench/components/DevDocsMindmap.jsx'), 'utf8')
  assert.match(mindmapSource, /from '\.\/WorkbenchReadingViews\.jsx'/u)
  assert.match(mindmapSource, /displayMode === 'graph' \?/u, '目录图画布与关系明细表必须单挂载互斥')
  assert.match(mindmapSource, /源码探针登记/u)
  assert.match(mindmapSource, /文档同步状态/u)
})

test('业务与交付和核心目录按正文分流，全库检索和跨目录定位不丢文档', () => {
  const home = 'docs/README.md'
  const business = 'docs/business/roles/角色权限矩阵.md'
  const formula = 'docs/business/业务公式与计算口径.md'
  const customer = 'docs/customers/yoyoosun/README.md'
  const manual = 'docs/manuals/业务使用手册.md'
  const design = 'docs/design/可视化表达规范.md'
  const api = 'server/docs/api.md'
  const bookmark = 'docs/business/旧入口.md'
  const paths = [home, business, formula, customer, manual, design, api]
  const items = buildDevDocsItems({
    ...Object.fromEntries(paths.map((path) => [`../../../../${path}`, `# 查阅 ${path}`])),
    [`../../../../${bookmark}`]: { title: '旧入口', bookmarks: { '': './roles/角色权限矩阵.md' } },
  })
  const scope = (name) => items.filter((doc) => inDevDocsLibrary(doc, name)).map((doc) => doc.path).sort()
  assert.deepEqual(scope('business'), [home, business, formula, customer, manual].sort())
  assert.deepEqual(scope('core'), [home, business, formula, design].sort())
  assert.deepEqual(scope('all'), paths.sort())
  for (const denied of ['docs/product/README.md', 'docs/product/产品能力进度台账.md', 'docs/customers/yoyoosun/客户交付矩阵.md', 'docs/customers/private/原件.md',
    'docs/customers/yoyoosun/甲方反馈记录.md', 'docs/manuals/管理员与实施手册.md']) {
    assert.equal(isBusinessWorkbenchDocumentPath(denied), false, denied)
  }
  const doc = (path) => items.find((item) => item.path === path)
  assert.equal(libraryForDevDoc(), 'business')
  assert.equal(libraryForDevDoc(doc(customer)), 'business')
  assert.equal(libraryForDevDoc(doc(design)), 'core')
  assert.equal(libraryForDevDoc(doc(api)), 'all')
  assert.equal(libraryForDevDoc(doc(manual), 'core'), 'all')
  assert.equal(libraryForDevDoc(doc(formula), 'core'), 'core')
  assert.equal(libraryForDevDoc(doc(manual), 'all'), 'all')
  assert.equal(filterDevDocsItems(items, api)[0].path, api)
})
