import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { erpDesignPreviewLocation } from './devERPDesignPreview.mjs'
import { DEV_DOCS_ROUTE, DEV_UI_DESIGN_ROUTE } from './devRoutes.mjs'
import {
  designSourceSearch,
  splitDesignContract,
  designRuleGuides,
  getUIDesignDirectory,
  searchUIDesign,
  filterUIDesignRules,
  filterUIDesignTopics,
  findUIDesignChapter,
  findUIDesignRule,
  getUIDesignRuleKey,
  getUIDesignTopics,
  readUIDesignChapters,
  resolveUIDesignReading,
  TASK_FILTER_QUESTIONS,
  TASK_FULFILLMENT_CHAPTER,
} from './devUIDesignReading.mjs'

test('分栏阅读设计规范时只合并同一路径的新查询', () => {
  const source = { pathname: '/__dev/ui-design', search: '?view=specification' }
  assert.equal(designSourceSearch(source, { pathname: '/__dev/docs', search: '?path=other' }), source.search)
  assert.equal(designSourceSearch(source, { ...source, search: '?view=rationale' }), '?view=rationale')
})

const root = path.resolve(import.meta.dirname, '../../../..')
const read = (file) => readFileSync(path.join(root, file), 'utf8')

const directory = 'docs/design/ui-design'
const specificationPath = `${directory}/交互设计说明.md`
const designSections = splitDesignContract(read(specificationPath))

test('design documents describe the current ERP and sample entries', () => {
  assert.equal(DEV_UI_DESIGN_ROUTE, '/__dev/ui-design')
  assert.deepEqual(readdirSync(path.join(root, directory)).sort(), [
    '交互设计说明.md',
  ].sort())
  for (const section of Object.values(designSections)) assert(section.length > 300)
  assert.equal(findUIDesignRule(readUIDesignChapters(designSections.rationale), 'design-rationale')?.title, '设计依据')
  assert.throws(() => splitDesignContract(designSections.specification), /唯一/)
  assert.throws(() => splitDesignContract(read(specificationPath).repeat(2)), /唯一/)
})

test('模拟图片与参考图规范可从设计说明搜索、定位并打开样例', () => {
  const chapters = readUIDesignChapters(designSections.specification)
  const rule = findUIDesignRule(chapters, 'reference-images')
  assert.equal(rule.title, '模拟图片与参考图规范')
  assert(filterUIDesignRules(chapters, '模拟图片 参考图').some((hit) => hit.rule.id === rule.id))
  assert.match(rule.content, /control=attachment-upload/u)
  assert.match(rule.content, /用户试传文件、客户原图及已冻结快照保持原样/u)
})

test('hierarchical directories render branches through the shared owner', () => {
  const src = path.join(root, 'web/src')
  const branchOwners = readdirSync(src, { recursive: true })
    .filter((file) => /\.[jt]sx$/u.test(file))
    .filter((file) => /className="erp-directory-branch"/u.test(readFileSync(path.join(src, file), 'utf8')))
  assert.deepEqual(branchOwners, [path.join('common', 'components', 'navigation', 'Directory.jsx')])
})

test('design chapters retain full content and resolve aliases without splitting fenced headings', () => {
  const source = [
    '# 设计说明',
    '',
    '阅读入口。',
    '',
    '<a id="layout"></a>',
    '## 布局 / Layout',
    '',
    '布局说明。',
    '```text',
    '## 代码里的标题',
    '```',
    '',
    '<a id="alignment"></a>',
    '### 对齐',
    '',
    '子章节说明。',
    '',
    '#### 数量对齐',
    '',
    '金额右对齐。',
    '',
    '### 其他规则',
    '',
    '不属于对齐。',
    '',
    '## 恢复 / Recovery',
    '',
    '```mermaid',
    'flowchart LR',
    '  A[失败] --> B[重试]',
    '```',
  ].join('\n')
  const chapters = readUIDesignChapters(source)
  assert.deepEqual(
    chapters.map(({ title }) => title),
    ['阅读入口', '布局', '恢复']
  )
  assert.equal(chapters.map(({ content }) => content).join('\n\n'), source)
  for (const anchor of ['layout', 'alignment', '对齐']) {
    assert.equal(findUIDesignChapter(chapters, anchor), chapters[1])
  }
  assert.equal(findUIDesignChapter(chapters, '代码里的标题'), undefined)
  assert.equal(findUIDesignRule(chapters, 'alignment').content, [
    '<a id="alignment"></a>', '### 对齐', '', '子章节说明。', '', '#### 数量对齐', '', '金额右对齐。',
  ].join('\n'))
  assert.equal(findUIDesignRule(chapters, '数量对齐').content, '#### 数量对齐\n\n金额右对齐。')
  assert.deepEqual(chapters[2].diagrams, [
    'flowchart LR\n  A[失败] --> B[重试]',
  ])
  assert.deepEqual(readUIDesignChapters(''), [])
})

test('every design topic reads a focused source rule and mechanisms keep their formal diagrams', () => {
  const specification = readUIDesignChapters(
    designSections.specification
  )
  const rationale = readUIDesignChapters(designSections.rationale)
  for (const [view, chapters] of [
    ['specification', specification],
    ['rationale', rationale],
  ]) {
    const topics = getUIDesignTopics(view, chapters)
    assert.equal(new Set(topics.map(({ key }) => key)).size, topics.length)
    const devices = new Set()
    for (const { title, rule, use, presentation, sample } of topics) {
      assert(use.desktop || use.mobile, title)
      assert(presentation, title)
      if (sample) {
        const catalog = read('web/src/dev-workbench/components/DevControlStandards.jsx')
        assert(catalog.includes(`key: '${sample}'`), title)
        assert.match(catalog.split('const SAMPLE_COMPONENTS =')[1], new RegExp(`^  '?${sample}'?:`, 'mu'), title)
      }
      for (const mode of ['desktop', 'mobile']) {
        const target = use[mode]
        if (!target) continue
        assert(target.label && (mode === 'desktop' ? use.check : use.mobileCheck), title)
        if (use.scope === '控制台专用') {
          assert.equal(target.href, DEV_DOCS_ROUTE)
          continue
        }
        const { pathname, searchParams } = new URL(target.href, 'http://localhost')
        assert.equal(pathname, DEV_UI_DESIGN_ROUTE)
        const preview = erpDesignPreviewLocation(searchParams)
        assert.equal(preview.mode, mode === 'desktop' ? 'desktop' : 'mobile-tasks')
        if (searchParams.has('erp')) assert.equal(preview.path, searchParams.get('erp'))
        devices.add(preview.mode)
      }
      assert(rule?.content, `${view} / ${title} 必须能查阅原规则`)
      assert(findUIDesignChapter(chapters, rule.id)?.content.includes(rule.content))
    }
    assert.deepEqual([...devices].sort(), ['desktop', 'mobile-tasks'])
  }
  for (const [title, count] of [
    ['页面结构', 2],
    ['状态与恢复', 1],
    ['业务汇总口径', 1],
    ['响应式与动效', 1],
  ]) {
    assert.equal(
      specification.find((chapter) => chapter.title === title)?.diagrams.length,
      count,
      title
    )
  }
})

test('both reading modes share six categories, topic identities and direct source entries', () => {
  const views = [['specification', designSections.specification], ['rationale', designSections.rationale]]
  const keys = views.map(([view, path]) => {
    const chapters = readUIDesignChapters(path)
    const topics = getUIDesignTopics(view, chapters)
    assert.deepEqual([...new Set(topics.map((topic) => topic.group))],
      ['基础视觉', '页面布局', '数据展示', '交互与反馈', '多端适配', '业务场景'])
    assert.equal(new Set(topics.filter((t) => t.workCenter).map((t) => t.workCenter)).size, 8)
    assert.ok(filterUIDesignTopics(topics, '工作中心 进度数字').some((t) => t.key === 'work-progress'))
    for (const topic of topics) {
      const selected = resolveUIDesignReading(chapters, topics, new URLSearchParams({ topic: topic.key }), '', view)
      assert.equal(selected.topic.key, topic.key)
      if (topic.direct) {
        assert.equal(selected.rule, topic.rule)
        assert.equal(selected.mode, topic.rule.sections?.length ? 'chapter' : 'rule')
      } else assert.equal(selected.mode, 'topic')
    }
    return topics.map((t) => t.key)
  })
  assert.deepEqual(keys[0], keys[1])
})

test('设计搜索同列标题、图解和两份原文，按首项打开并保留全部匹配', () => {
  const documents = {}
  for (const [view, file] of [['specification', designSections.specification], ['rationale', designSections.rationale]]) {
    const chapters = readUIDesignChapters(file)
    const topics = getUIDesignTopics(view, chapters)
    documents[view] = { chapters, topics, guides: designRuleGuides(view, chapters, topics) }
  }
  for (const view of Object.keys(documents)) {
    const search = (query) => searchUIDesign(documents, view, query)
    const { topics: allTopics, chapters } = documents[view]
    const directory = (scope, results) => getUIDesignDirectory(allTopics, results, scope)
    const rows = (listing) => listing.groups.flatMap(({ entries }) => entries)
    const { options } = directory('')
    assert.deepEqual(options.map(({ label, count }) => [label, count]),
      [['全部', 18], ['通用原则', 14], ['ERP 业务', 3], ['控制台专用', 1]])
    assert.equal(directory('未知范围').scope, '')
    const topicsByScope = []
    for (const { value, count } of options) {
      const listing = directory(value)
      assert.equal(rows(listing).length, count)
      assert.equal(listing.groups.every(({ label, entries }) => entries.length && entries.every((t) => t.group === label)), true)
      if (!value) continue
      assert(listing.topics.every((topic) => topic.use.scope === value))
      topicsByScope.push(...listing.topics)
      const outside = allTopics.find((topic) => topic.use.scope !== value)
      const params = new URLSearchParams({ scope: value, topic: outside.key })
      assert.equal(resolveUIDesignReading(chapters, listing.topics, params, '', view).topic, listing.first)
    }
    assert.equal(new Set(topicsByScope).size, allTopics.length)
    assert.equal(directory('ERP 业务').topics.filter((topic) => topic.workCenter).length, 8)
    assert.equal(rows(directory('ERP 业务')).filter((topic) => topic.workCenter).length, 1)
    for (const keyword of ['分栏', '工作中心', '交付进度 明细交齐', '不存在的规范QX331']) {
      const results = search(keyword)
      for (const { value, count } of directory('', results).options) {
        const listing = directory(value, results)
        const expected = rows(results).filter((entry) => !value || (entry.resultId
          ? allTopics.find((topic) => topic.key === entry.guide)?.use.scope : entry.use.scope) === value)
        assert.deepEqual(rows(listing), expected)
        assert.equal(listing.first, expected[0])
        assert.equal(count, expected.length)
        assert.equal(count, listing.topics.length + listing.rules.length)
      }
    }
    for (const phrase of ['交付进度 明细交齐', '手机顶部 进度数字', '讲解示意 待交']) {
      assert(search(phrase).topics.some(({ key }) => key === 'work-progress'), phrase)
    }
    for (const query of ['图', '图片', '参考图', '模拟图片', '模拟图片 参考图', '模拟图片与参考图规范']) {
      const { groups, rules, topics, first } = search(query)
      const entries = groups.flatMap(({ entries }) => entries)
      assert.equal(first, entries[0])
      assert.equal(first.rule.title, '模拟图片与参考图规范', query)
      assert.equal(first.view, 'specification')
      assert.equal(groups[0].label, '标题匹配')
      assert.equal(new Set(entries).size, rules.length + topics.length)
      assert.equal(entries.length, rules.length + topics.length)
      if (query === '图片') {
        assert(topics.some(({ key }) => key === 'data') && rules.length > 1)
        assert(topics.some(({ key }) => key === 'work-progress'))
      }
    }
    assert.equal(search('任务进度与单据范围').first.view, 'rationale')
    const spacing = search('同组按钮间距').rules.filter((hit) => hit.guide === 'spacing')
    assert.deepEqual([...new Set(spacing.map((hit) => hit.view))].sort(), ['rationale', 'specification'])
    const split = search('分栏')
    assert.equal(split.first.key, 'forms')
    assert.ok(split.topics.some((entry) => entry.key === 'work-tracking'))
    assert.equal(new Set(split.topics.map((entry) => entry.key)).size, split.topics.length)
    assert.equal(new Set(split.rules.map((entry) => entry.resultId)).size,
      Object.values(documents).flatMap(({ chapters }) => filterUIDesignRules(chapters, '分栏')).length)
    assert.equal(search('返回与底栏').first.guide, 'work-tracking')
    assert.equal(search('控制台页面组合').first.guide, 'workbench')
    const layout = search('页面布局硬约束').rules.find(({ rule }) =>
      rule === findUIDesignRule(documents.specification.chapters, 'workbench-patterns'))
    assert.equal(layout?.guide, 'workbench')
    assert.match(layout.rule.excerpt, /一个任务视图只显示一个主内容区/u)
    assert.match(layout.rule.excerpt, /整页结果的按钮做成正文统计卡片/u)
    assert.match(layout.rule.excerpt, /版本对比.*六类验证矩阵/u)
    const grouping = search('操作区分组').first
    const rationale = search('短竖线').first
    assert.equal(grouping.guide, 'workbench')
    assert.equal(grouping.rule, findUIDesignRule(documents.specification.chapters, 'workbench-operation-groups'))
    assert.equal(rationale.guide, 'workbench')
    assert.equal(rationale.rule, findUIDesignRule(documents.rationale.chapters, 'workbench-operation-rationale'))
    assert.equal(search('操作区对齐').first.rule, rationale.rule)
    assert.match(grouping.rule.excerpt, /交互设计说明\.md#workbench-operation-rationale/u)
    assert.match(rationale.rule.excerpt, /交互设计说明\.md#workbench-operation-groups/u)
    assert.equal(search('单据明细编辑').first.key, 'lines')
    assert.equal(search('不存在的规范QX331').rules.length, 0)
    assert.equal(search('不存在的规范QX331').first, undefined)
    assert.equal(search('模板打印中心').rules.find((entry) => entry.rule.title === '模板打印中心').guide, undefined)
  }
})

test('design links keep exact anchors and old topic bookmarks open the focused rule', () => {
  const chapters = readUIDesignChapters(designSections.specification)
  const topics = getUIDesignTopics('specification', chapters)
  const resolve = (query, hash = '') => resolveUIDesignReading(chapters, topics, new URLSearchParams(query), hash)
  const layout = resolve('topic=layout&read=reference&chapter=高保真视觉合同--visual-contract')
  assert.equal(layout.topic.key, 'layout')
  assert.match(layout.rule.content, /桌面侧栏[\s\S]*侧栏品牌区[\s\S]*页面边距/u)
  assert.doesNotMatch(layout.rule.content, /颜色、内容面|日期、弹层|桌面输入框/u)
  assert.equal(resolve('topic=layout&chapter=侧栏页头与间距').rule, layout.rule)
  assert.equal(resolve('read=reference&topic=layout').rule, layout.rule)
  assert.equal(resolve('topic=layout&read=guide&chapter=高保真视觉合同--visual-contract').rule, undefined)
  const toolbar = resolve('read=reference', 'business-toolbar-composition')
  assert.match(toolbar.rule.content, /业务工具栏的组合与差异/u)
  assert.doesNotMatch(toolbar.rule.content, /先核对布局尺寸|高保真视觉合同/u)
})

test('long design chapters open indexes, excerpts and full chapters using the same document identities', () => {
  for (const [view, path] of [['specification', designSections.specification], ['rationale', designSections.rationale]]) {
    const chapters = readUIDesignChapters(path)
    const topics = getUIDesignTopics(view, chapters)
    const resolve = (query = '', hash = '') => resolveUIDesignReading(chapters, topics, new URLSearchParams(query), hash, view)
    const chapter = findUIDesignChapter(chapters, TASK_FULFILLMENT_CHAPTER)
    assert(chapter.sections.length > 2)
    assert.equal(resolve('', chapter.id).mode, 'chapter')
    assert.equal(resolve(`read=full&chapter=${chapter.id}`).mode, 'full')
    const intro = resolve(`read=search-rule&chapter=${chapter.id}`)
    assert.equal(intro.mode, 'rule')
    assert.equal(intro.rule.excerptHeadings.length, 1)
    assert.ok(chapter.content.startsWith(intro.rule.excerpt))
    assert.ok(chapter.content.length > intro.rule.excerpt.length)
    const section = chapter.sections[0]
    const result = resolve(`read=search-rule&chapter=${getUIDesignRuleKey(section)}`)
    assert.equal(result.mode, 'rule')
    assert.equal(result.chapter, chapter)
    assert.equal(result.rule, section)
    assert.equal(result.rule.excerptHeadings.length, 1)
    if (view === 'specification') {
      assert.equal(resolve().topic.key, 'spacing')
      assert.equal(resolve('point=calendar').chapter, chapter)
      assert.equal(resolve('topic=fulfillment').chapter, chapter)
      assert.equal(resolve('topic=fulfillment&point=calendar').mode, 'chapter')
      assert.equal(resolve('topic=task-cards').mode, 'topic')
      for (const question of TASK_FILTER_QUESTIONS) {
        const anchored = resolve('read=reference', question.anchor)
        assert.equal(anchored.rule.chapterId, chapter.id)
        assert.equal(anchored.mode, 'rule')
        assert.equal(anchored.rule.excerptHeadings.length, 1)
        assert(anchored.rule.excerptHeadings[0].aliases.includes(question.anchor))
      }
    } else {
      assert.equal(resolve().topic.key, 'spacing')
    }
  }
})

test('full text search does not surface parent bodies for a nested match and anchors keep source identities', () => {
  const source = [
    '## 第一章', '', '### 同名规则', '', '第一条说明。', '',
    '## 第二章', '', '### 分组', '', '分组自身说明。', '', '#### 同名规则', '',
    '| 条件 | 结果 |', '| --- | --- |', '| <a id="result-row"></a>精确命中 | 第二条 |', '',
    '#### 兄弟规则', '', '后续说明。',
  ].join('\n')
  const chapters = readUIDesignChapters(source)
  const entry = findUIDesignRule(chapters, 'result-row')
  assert.equal(entry.id, '同名规则-1')
  assert.equal(entry.excerptHeadings[0].id, '同名规则-1')
  assert.equal(findUIDesignRule(chapters, '同名规则'), chapters[0].sections[0])
  assert.deepEqual(filterUIDesignRules(chapters, '精确命中').map(({ rule }) => rule.id), [entry.id])
  assert.doesNotMatch(entry.excerpt, /分组自身说明|兄弟规则/u)
  assert.equal(findUIDesignRule(chapters, '分组').excerpt, '### 分组\n\n分组自身说明。')
})

test('design directory searches titles, explanations and formal rules with all query terms', () => {
  const entries = [
    {
      key: 'layout',
      title: '页面骨架',
      description: '区域与对齐',
      use: { scope: '通用原则' },
      rule: { content: 'CSS 像素 · 12px 留白' },
    },
    { key: 'state', title: '状态与恢复', use: { scope: '通用原则' }, rule: { content: '失败后保留输入，再重试' } },
  ]
  assert.deepEqual(filterUIDesignTopics(entries, '   '), entries)
  assert.deepEqual(filterUIDesignTopics(entries, 'css 留白'), [entries[0]])
  assert.deepEqual(filterUIDesignTopics(entries, '失败 输入'), [entries[1]])
  assert.deepEqual(filterUIDesignTopics(entries, '状态 对齐'), [])
})

test('mobile progress design groups business details without desktop source jumps', () => {
  const { specification, rationale } = designSections
  const mobileRule = specification.split('\n').find((line) => line.startsWith('| 手机完整进度 |')) || ''
  assert.match(mobileRule, /业务追溯、本单任务和本单流程/u)
  assert.match(mobileRule, /长内容滚动仍能切换分类/u)
  assert.ok(rationale.includes('业务追溯、本单任务和本单流程分类固定'), '设计依据说明手机进度详情的固定分类')
})

test('UI design modal backdrops follow the shared dismissal contract', () => {
  const { specification, rationale } = designSections
  assert.match(specification, /普通弹窗点击遮罩/u)
  assert.match(specification, /法务确认、断连恢复/u)
  assert.match(rationale, /点击确认层遮罩只返回继续编辑/u)
})

test('workbench design mirrors the Git index lock recovery decision flow', () => {
  const { specification, rationale } = designSections
  assert.match(specification, /Git `index[.]lock` Mermaid 判定图/u)
  assert.match(specification, /沿用已有授权继续/u)
  assert.match(rationale, /Mermaid 判定图/u)
  assert.match(rationale, /非空候选先保全再复核/u)
})

test('workbench design mirrors the waiting heartbeat handoff rule', () => {
  const { specification, rationale } = designSections
  assert.match(specification, /自动续办交接图/u)
  assert.match(specification, /删除失败保持执行阶段未开始/u)
  assert.match(rationale, /先删除并读回当前等待心跳/u)
  assert.match(rationale, /不让控制台成为新的任务调度真源/u)
})

test('design keeps the registered workbench route', () => {
  const routes = read('web/src/dev-workbench/DevWorkbenchRoutes.jsx')
  assert.match(routes, /path="ui-design"/)
  assert.match(routes, /DevUIDesignPage/)
  assert.doesNotMatch(routes, /path="prototypes"/)
})
