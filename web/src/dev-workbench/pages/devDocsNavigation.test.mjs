import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { mergedDocumentTargets } from '../../../../scripts/docs/workbench-documents.mjs'
import { extractMarkdownHeadings } from '../../common/components/markdown/anchors.mjs'
import { buildDevDocsApiReading, DEV_DOCS_API_FIELDS_ID } from './devDocsApiReading.mjs'

import {
  buildDevDocsChapterOutline,
  buildDevDocsLocation,
  isWorkbenchImplementationLink,
  resolveDevDocsBookmark,
  resolveDevDocsMarkdownHref,
  resolveDevDocsReadingHeading,
} from './devDocsNavigation.mjs'

test('控制台只把文档、回执与流水线作为查阅入口', () => {
  for (const link of [
    '../../../web/src/Feature.jsx', '/__dev/docs?path=server%2Fservice.go', '/__dev/docs?path=Makefile',
    '../../config/customer.jsonc', '../../.githooks/pre-commit', 'vscode://file/workspace/README.md',
    'https://git.example.com/p/-/blob/main/README.md', 'https://git.example.com/p/-/commit/abc123',
    'https://github.com/a/b/compare/base...head', 'https://raw.githubusercontent.com/a/b/main/README.md',
  ]) assert.equal(isWorkbenchImplementationLink(link), true, link)
  for (const link of [
    'rules.md#conditions', '#复验', '/__dev/docs?path=docs%2FREADME.md',
    'https://git.example.com/p/-/commit/abc123/pipelines', 'https://git.example.com/p/-/pipelines/41/test_report',
    '/__dev/api/report?artifact=receipt.json', 'https://example.com/guide.html',
  ]) assert.equal(isWorkbenchImplementationLink(link), false, link)
})

test('已合并文档的旧 URL 受正式目录准入限制，保留章节定位', () => {
  for (const [path, target] of Object.entries(mergedDocumentTargets)) {
    const [destination, headingId = ''] = target.split('#')
    const docs = [{ path: destination }]
    assert.equal(resolveDevDocsBookmark([], path), null)
    assert.equal(resolveDevDocsBookmark([{ path: destination, bookmarks: {} }], path), null)
    assert.deepEqual(resolveDevDocsBookmark(docs, path), { path: destination, headingId })
    if (headingId === 'design-rationale') {
      assert.deepEqual(resolveDevDocsBookmark(docs, path, 'composite-cell-layout'), {
        path: destination, headingId: 'composite-cell-rationale',
      })
    }
  }
})

test('旧书签只允许跳到已收录的正式章节，保留目录查询与未知地址反馈', () => {
  const old = 'docs/engineering/旧页.md'
  const documents = [
    { path: old, bookmarks: { '': '现行.md#阅读', previous: '../design/规则.md#节点', private: '../customers/秘密.md', chain: '另一旧页.md', external: 'https://example.com/a.md' } },
    { path: 'docs/engineering/现行.md' },
    { path: 'docs/design/规则.md' },
    { path: 'docs/engineering/另一旧页.md', bookmarks: { '': '现行.md' } },
  ]
  assert.deepEqual(resolveDevDocsBookmark(documents, old), { path: 'docs/engineering/现行.md', headingId: '阅读' })
  const target = resolveDevDocsBookmark(documents, old, 'previous')
  assert.deepEqual(target, { path: 'docs/design/规则.md', headingId: '节点' })
  assert.equal(new URLSearchParams(buildDevDocsLocation({ search: '?library=all', ...target }).search).get('library'), 'all')
  for (const anchor of ['missing', 'private', 'chain', 'external']) {
    assert.equal(resolveDevDocsBookmark(documents, old, anchor), null)
  }
})

test('API 阅读按正式原文重组，保留跨方法的重复章节锚点和完整字节', () => {
  const source = readFileSync(new URL('../../../../server/docs/api.md', import.meta.url), 'utf8')
  const reader = buildDevDocsApiReading(source)
  assert(reader)
  const sections = [...new Set(reader.byAnchor.values())]
  assert.equal(sections.map((section) => section.source).join('\n') === source, true)
  const headings = extractMarkdownHeadings(source, [1, 2, 3, 4, 5, 6])
  assert(headings.every((heading) => reader.byAnchor.has(heading.id)))

  const section = reader.byAnchor.get('过账采购收货-purchasepost_purchase_receipt')
  assert(section?.method)
  assert(section.source.includes('result.data.purchase_receipt.items[].quantity'))
  assert(!section.source.includes('过账采购收货调整'))
  assert.equal(section.domain.id, '采购收货与退货-purchase')
  assert.equal(reader.byAnchor.get(section.headings[1].id), section)
  const duplicate = section.headings.find((heading) => heading.title === '返回结果')
  assert.match(duplicate.id, /^返回结果-\d+$/u)
  assert.equal(reader.byAnchor.get(duplicate.id), section)
  const { chapters, locationByHeadingId } = buildDevDocsChapterOutline(reader.headings, reader.headings[0].id, {
    deepChapterId: DEV_DOCS_API_FIELDS_ID,
    deepSectionLevel: 4,
  })
  assert(chapters.find((chapter) => chapter.heading.id === DEV_DOCS_API_FIELDS_ID).sections.some((method) => method.id === section.heading.id))
  assert.deepEqual(locationByHeadingId.get(duplicate.id), { chapterId: DEV_DOCS_API_FIELDS_ID, tocHeadingId: section.heading.id })
})

test('API 分段时把正文锚点与同一方法保留，不将代码示例当标题', () => {
  const source = [
    '# API', '', '## 统一入口', '', '## 全量接口字段合同 / RPC Field Contracts', '',
    '<a id="old-inbound-target"></a>', '#### 过账 `inventory.post`', '',
    '```md', '#### 代码片段标题', '```', '', '##### 返回结果', '', '#### 查询 `inventory.get`', '', '##### 返回结果',
  ].join('\r\n')
  const reader = buildDevDocsApiReading(source)
  const method = reader.byAnchor.get('old-inbound-target')
  assert(method.source.startsWith('<a id="old-inbound-target"></a>\r\n####'))
  assert.equal(reader.byAnchor.get('返回结果'), method)
  assert.equal(reader.byAnchor.get('返回结果-1').heading.title, '查询 inventory.get')
  assert(!reader.byAnchor.has('代码片段标题'))
  assert.equal(reader.methods.length, 2)
})

test('buildDevDocsChapterOutline: 列出两级标题，深层标题沿用最近的目录项', () => {
  const headings = [
    { id: 'title', level: 1 },
    { id: 'example', level: 2 },
    { id: 'contract', level: 2 },
    { id: 'note', level: 4 },
    { id: 'workflow', level: 3, title: '4.1 流程' },
    { id: 'master-data', level: 5 },
    { id: 'facts', level: 3, title: '业务事实' },
    { id: 'finance', level: 2 },
  ]
  const { chapters, locationByHeadingId } = buildDevDocsChapterOutline(headings, 'title')
  assert.deepEqual(chapters.map(({ heading, sections }) => [
    heading.id, sections.map(({ id }) => id),
  ]), [
    ['example', []],
    ['contract', ['workflow', 'facts']],
    ['finance', []],
  ])
  assert.equal(locationByHeadingId.has('title'), false)
  assert.deepEqual(locationByHeadingId.get('note'), { chapterId: 'contract', tocHeadingId: 'contract' })
  assert.deepEqual(locationByHeadingId.get('master-data'), { chapterId: 'contract', tocHeadingId: 'workflow' })
  assert.deepEqual(locationByHeadingId.get('facts'), { chapterId: 'contract', tocHeadingId: 'facts' })
  assert.deepEqual(locationByHeadingId.get('finance'), { chapterId: 'finance', tocHeadingId: 'finance' })
})

test('buildDevDocsChapterOutline: 使用文档实际的主标题层级', () => {
  const headings = [
    { id: 'title', level: 1 },
    { id: 'chapter', level: 3 },
    { id: 'section', level: 4 },
    { id: 'detail', level: 5 },
  ]
  assert.deepEqual(buildDevDocsChapterOutline(headings.slice(0, 1), 'title').chapters, [])
  assert.deepEqual(buildDevDocsChapterOutline(headings, 'title').chapters, [
    { heading: headings[1], sections: [headings[2]] },
  ])
})

test('resolveDevDocsReadingHeading: 阅读位置、底部与短文档各自定位', () => {
  const headings = [
    { id: 'intro', top: 18 },
    { id: 'details', top: 220 },
    { id: 'end', top: 760 },
  ]
  assert.equal(resolveDevDocsReadingHeading([]), '')
  assert.equal(resolveDevDocsReadingHeading(headings), 'intro')
  assert.equal(
    resolveDevDocsReadingHeading(headings, {
      scrollTop: 204,
      clientHeight: 300,
      scrollHeight: 1000,
    }),
    'details'
  )
  assert.equal(
    resolveDevDocsReadingHeading(headings, {
      scrollTop: 700,
      clientHeight: 300,
      scrollHeight: 1000,
    }),
    'end'
  )
  assert.equal(
    resolveDevDocsReadingHeading(headings, {
      scrollTop: 0,
      clientHeight: 1200,
      scrollHeight: 1000,
    }),
    'intro'
  )
})

test('resolveDevDocsReadingHeading: 正文展开后，标题进入阅读区上边距即定位到本章', () => {
  const headings = [
    { id: 'example', top: 170 },
    { id: 'diagrams', top: 490 },
  ]
  assert.equal(resolveDevDocsReadingHeading(headings, {
    scrollTop: 470,
    clientHeight: 600,
    scrollHeight: 1800,
    readingInset: 24,
  }), 'diagrams')
})

test('resolveDevDocsReadingHeading: 页尾多个章节共用滚动位置时，保留已定位的可见章节', () => {
  const headings = [
    { id: 'intro', top: 24 },
    { id: 'details', top: 700 },
    { id: 'end', top: 900 },
  ]
  const bottom = { scrollTop: 600, clientHeight: 400, scrollHeight: 1000 }
  assert.equal(resolveDevDocsReadingHeading(headings, bottom, 'details'), 'details')
  assert.equal(resolveDevDocsReadingHeading(headings, bottom, 'intro'), 'end')
  assert.equal(resolveDevDocsReadingHeading(headings, bottom), 'end')

  const short = { scrollTop: 0, clientHeight: 1200, scrollHeight: 1000 }
  assert.equal(resolveDevDocsReadingHeading(headings, short, 'end'), 'end')
})

test('buildDevDocsLocation: 同步 path、保留其他 query 并按需清理 hash', () => {
  const location = buildDevDocsLocation({
    pathname: '/__dev/docs',
    search: '?view=tree&path=docs%2Fold.md',
    path: 'docs/当前真源与交接顺序.md',
  })

  assert.equal(location.pathname, '/__dev/docs')
  assert.equal(location.hash, '')
  assert.equal(new URLSearchParams(location.search).get('view'), 'tree')
  assert.equal(
    new URLSearchParams(location.search).get('path'),
    'docs/当前真源与交接顺序.md'
  )

  const headingLocation = buildDevDocsLocation({
    path: 'docs/README.md',
    headingId: '索引同步-index-sync',
  })
  assert.equal(
    decodeURIComponent(headingLocation.hash.slice(1)),
    '索引同步-index-sync'
  )
})

test('resolveDevDocsMarkdownHref: 解析同文档和相对 Markdown 深链', () => {
  assert.deepEqual(
    resolveDevDocsMarkdownHref(
      '../当前真源与交接顺序.md#前端入口',
      'docs/engineering/模块实施治理.md'
    ),
    {
      path: 'docs/当前真源与交接顺序.md',
      headingId: '前端入口',
    }
  )
  assert.deepEqual(
    resolveDevDocsMarkdownHref('../../AGENTS.md', 'docs/architecture/README.md'),
    { path: 'AGENTS.md', headingId: '' }
  )
  assert.deepEqual(
    resolveDevDocsMarkdownHref('#governance', 'docs/engineering/模块实施治理.md'),
    { path: 'docs/engineering/模块实施治理.md', headingId: 'governance' }
  )
})

test('resolveDevDocsMarkdownHref: 站外、站内路由和非 Markdown 链接保持原行为', () => {
  for (const href of [
    'https://example.com/docs/readme.md',
    'mailto:owner@example.com',
    '//example.com/readme.md',
    '/erp/dashboard',
    './image.png',
  ]) {
    assert.equal(resolveDevDocsMarkdownHref(href, 'docs/engineering/模块实施治理.md'), null)
  }
})

test('只看本节沿用全文重复标题编号、显式别名及子节，不带相邻章节', async () => {
  const { focusDevDocsSection } = await import('./devDocsNavigation.mjs')
  const source = '# 总题\n## 同名\n内容甲\n<a id="case-b"></a>\n\n## 同名\n内容乙\n### 结果\n~~~\n## 例子\n~~~\n## 之后'
  const headings = extractMarkdownHeadings(source, [1, 2, 3], { includeSourceLine: true })
  const section = focusDevDocsSection(source, headings, 'case-b')
  assert.deepEqual(section.headings.map(({ id }) => id), ['同名-1', '结果'])
  assert.equal(section.source, source.slice(source.indexOf('<a'), source.indexOf('\n## 之后')))
  assert.equal(focusDevDocsSection(source, headings, '已删除'), null)
})

test('长文先读导读或指定章节，全文模式与短文不裁切', async () => {
  const { focusDevDocsSection } = await import('./devDocsNavigation.mjs')
  const body = '# 说明\n\n<!-- dev-docs:overview -->\n\n1. 选择任务\n\n## 采购\n到货\n\n## 财务\n核算'
  const headings = extractMarkdownHeadings(body, [1, 2, 3], { includeSourceLine: true })
  const source = body + '。'.repeat(12000)
  assert.equal(focusDevDocsSection(body, headings, '采购', 'auto'), null)
  assert.equal(focusDevDocsSection(source, headings, '采购', 'full'), null)
  assert.match(focusDevDocsSection(source, headings, '', 'auto').source, /选择任务/u)
  assert.doesNotMatch(focusDevDocsSection(source, headings, '', 'auto').source, /到货/u)
  assert.equal(focusDevDocsSection(source, headings, '采购', 'auto').source.trim(), '## 采购\n到货')
  assert.equal(focusDevDocsSection(source, headings, '缺失', 'auto'), null)
  const plain = source.replace('<!-- dev-docs:overview -->', '前言')
  assert.match(focusDevDocsSection(plain, headings, '', 'auto').source, /到货/u)
})

test('大章只按标题分段，下一节保持原编号并能继续阅读', async () => {
  const { focusDevDocsSection } = await import('./devDocsNavigation.mjs')
  const source = ['# 首页', '## 主章', '### 说明', '完整说明', '### 步骤', '1. 核对', '### 说明', '依据'.repeat(700), '### 交接', '完成'].join('\n')
  const headings = extractMarkdownHeadings(source, [1, 2, 3], { includeSourceLine: true })
  const first = focusDevDocsSection(source, headings, '主章')
  assert.match(first.source, /1. 核对/u)
  assert.doesNotMatch(first.source, /依据/u)
  assert.equal(first.next.id, '说明-1')
  const next = focusDevDocsSection(source, headings, first.next.id)
  assert(next.source.includes('依据'.repeat(700)))
  assert.equal(next.next.id, '交接')
})
