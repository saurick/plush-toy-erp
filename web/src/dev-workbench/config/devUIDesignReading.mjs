import { Remarkable } from 'remarkable'
import { extractMarkdownAnchorIds, extractMarkdownHeadings } from '../../common/components/markdown/anchors.mjs'
import { BUSINESS_ROUTE_PATHS } from '../../common/consts/businessRoutePaths.mjs'
import { erpDesignMobilePath, erpDesignPreviewLocation, erpDesignPreviewParams } from './devERPDesignPreview.mjs'
import { DEV_DOCS_ROUTE, DEV_PAGE_TITLE_BY_ROUTE, DEV_UI_DESIGN_ROUTE } from './devRoutes.mjs'
import { getWorkCenterDesignTopic, WORK_CENTER_DESIGN_TOPICS } from './devWorkCenterDesign.mjs'

// A split document owns the browser URL. The left pane still owns its design filters.
export function designSourceSearch(source, live = window.location) {
  return live.pathname === source.pathname ? live.search : source.search
}

// 两个阅读页签各自生成章节目录，原文和全文检索共用一份契约。
export function splitDesignContract(source) {
  const sections = source.split(/^<a id="design-rationale"><\/a>$/mu)
  if (sections.length !== 2 || sections.some((section) => !section.trim())) {
    throw new Error('交互设计说明须包含唯一的设计依据章节')
  }
  return {
    specification: sections[0].trim(),
    rationale: `<a id="design-rationale"></a>\n${sections[1].trim()}`,
  }
}

export const TASK_FULFILLMENT_CHAPTER = '全端任务与成品入库--task-fulfillment'

export const TASK_FILTER_QUESTIONS = [
  { value: 'clear', label: '清空筛选', anchor: 'task-filter-clear' },
  { value: 'calendar', label: '日历日期', anchor: 'task-filter-calendar' },
  { value: 'conflict', label: '截止条件冲突', anchor: 'task-filter-conflict' },
]

// 核对入口沿用业务路由与预览参数。范围说明规则适用于哪里，展示方式说明当前图解能证明什么。
function previewLink(mode, path, label) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(erpDesignPreviewParams(mode, path))) {
    if (value) params.set(key, value)
  }
  return { label, href: `${DEV_UI_DESIGN_ROUTE}?${params}` }
}

const purchases = previewLink('desktop', BUSINESS_ROUTE_PATHS.purchaseOrders, '采购订单')
const orders = previewLink('desktop', BUSINESS_ROUTE_PATHS.salesOrders, '销售订单')
const inventory = previewLink('desktop', BUSINESS_ROUTE_PATHS.inventory, '库存台账')
const dashboard = previewLink('desktop', erpDesignPreviewLocation(new URLSearchParams()).path, '业务汇总')
const taskBoard = previewLink('desktop', '/erp/task-board', '任务管理')
const progress = previewLink('desktop', BUSINESS_ROUTE_PATHS.businessDashboard, '交付进度')
const mobileLink = (role) => previewLink('mobile-tasks', erpDesignMobilePath(role), '手机岗位')
const principle = (desktop, check) => ({ scope: '通用原则', desktop, check })
const business = (desktop, check, mobileCheck, role = 'warehouse') => ({
  scope: 'ERP 业务',
  desktop,
  check,
  mobile: mobileCheck ? mobileLink(role) : null,
  mobileCheck,
})

const workCenterRules = {
  'task-cards': { label: '任务卡片', rule: '任务卡片的条件差异', use: business(taskBoard, '在待办列表核对办理事项，在任务查询筛选独立任务并核对经办人', '进入任务管理，核对卡片标题和关联清单') },
  'task-handling': { label: '办理信息', rule: 'task-action-input', use: business(taskBoard, '打开待办，核对可选动作及所需资料', '进入任务管理，打开可办理的待办核对输入') },
  'work-progress': { label: '进度数字', rule: '7-订单进度与详情', use: business(progress, '核对订单交付与生产进度，在订单详情查看卡点、按需查本单流程并返回', '在「进度」对照订单交付与生产执行', 'all') },
  'work-tracking': { label: '流程跟踪', rule: '流程跟踪', use: business(previewLink('desktop', '/erp/task-board?tracking=visible', '任务管理 · 流程追溯'), '在流程追溯和异常跟踪的分栏中切换关联、资料和记录，核对当前环节、异常责任和办理后的返回位置', '进入流程跟踪，核对单页返回和底栏') },
  'work-exceptions': { label: '异常', rule: 'exception-follow-up', use: business(previewLink('desktop', '/erp/task-board?tracking=visible&view=exceptions', '异常跟踪'), '查异常跟踪中的责任、原因和处理历史', '在异常跟踪核对当前卡点和责任') },
  'work-results': { label: '办理结果', rule: '提交结果', use: business(taskBoard, '办理演示任务后，核对回执和返回去向', '在任务管理办理演示任务，核对结果和下一步') },
  'work-overview': { label: '待办日历', rule: '待办日历', use: business(taskBoard, '从待我处理切到日历，点年月选年，核对同月的任务截止日期', '从待办切到日历，试选年份、取消和回到今天') },
  'mobile-entry': { label: '岗位与换端', rule: '手机任务界面层级--mobile-task-presentation', use: business(null, null, '打开「我的」，核对任务查看范围与工作入口', 'all') },
}

const UI_DESIGN_TOPICS = [
  {
    key: 'spacing',
    use: principle(purchases, '切换外观与密度，对照同一页的行高和留白'),
    title: '间距与密度',
    group: '基础视觉',
    description: '调整留白，对比同一屏里的内容空间',
    rules: { specification: 'page-shell-dimensions', rationale: '2-各处留白解决什么问题' },
  },
  {
    key: 'surfaces',
    use: principle(inventory, '对照列表底色、选中行与详情层次'),
    title: '平面与层次',
    group: '基础视觉',
    description: '底色、边界、圆角与选中态',
    rules: { specification: 'erp-surface-palette', rationale: 'flat-and-hierarchy' },
  },
  {
    key: 'type',
    use: principle(orders, '核对产品、单号和数量的对齐'),
    title: '文字与对齐',
    group: '基础视觉',
    description: '标题、复合信息、金额与辅助说明的阅读顺序',
    rules: { specification: 'composite-cell-layout', rationale: 'composite-cell-rationale' },
  },
  {
    key: 'layout',
    use: principle(purchases, '对照页头、查询区和单据操作的位置'),
    title: '页面骨架',
    group: '页面布局',
    description: '在采购订单整页位置图中查看页签、搜索筛选、整页操作、记录操作、表格、可视化和说明的放置理由',
    rules: { specification: 'page-shell-dimensions', rationale: '1-入口与标题减少重复查找' },
  },
  {
    key: 'forms',
    use: principle(purchases, '对照列表、单据详情和完整录入'),
    title: '整页、分栏与弹窗',
    group: '页面布局',
    description: '详情查看与办理方式选择规范。先判断是连续换行、聚焦一张单，还是同时对照两页。',
    rules: { specification: '2-根据任务选择容器', rationale: '3-表单与详情保留录入和核对上下文' },
  },
  {
    key: 'dialogs',
    use: principle(purchases, '打开列设置，核对标题、正文和底部操作'),
    sample: 'business-form-modal',
    title: '弹窗结构与尺寸',
    group: '页面布局',
    description: '解剖标题、正文和操作区，按任务选择尺寸',
    rules: { specification: '弹窗结构与尺寸--dialog-anatomy', rationale: '弹窗布局的取舍--dialog-layout-tradeoffs' },
  },
  {
    key: 'data',
    use: principle(dashboard, '在业务汇总核对范围、单位和明细'),
    rationale: '表格方便逐笔核对，图表适合比较变化。缺少来源或范围时，图形容易让人误读。',
    sample: 'table',
    title: '数据与可视化',
    group: '数据展示',
    description: '来源、权限、筛选与表格、图表的选择',
    rules: { specification: '1-各业务视图比较什么', rationale: '1-业务问题与视图对应' },
  },
  {
    key: 'navigation',
    use: principle(orders, '筛选后查看订单，再返回原列表'),
    rationale: '带着原来的条件、记录和位置返回，查完详情就能接着处理下一条。',
    sample: 'navigation',
    title: '查找、下钻与返回',
    group: '数据展示',
    description: '筛选结果、精确来源和返回时的上下文',
    rules: { specification: '1-查找与返回的主线', rationale: '状态与上下文' },
  },
  {
    key: 'filters',
    use: principle(taskBoard, '切换待办分类，核对数量和列表范围'),
    sample: 'filter-chip',
    title: '状态筛选与数量',
    group: '数据展示',
    direct: true,
    rules: { specification: '带数量的状态筛选--counted-status-filters', rationale: '2-列表与筛选让条件紧邻结果' },
  },
  {
    key: 'feedback',
    use: principle(orders, '复制订单号，核对成功提示及关闭方式'),
    sample: 'feedback',
    title: 'Toast 与反馈选择',
    group: '交互与反馈',
    description: '点选字段错误、区域提示、Toast 或持续通知，查看实际显示的位置',
    rules: { specification: '反馈选择--feedback-selection', rationale: '反馈持续时间的取舍--feedback-lifetime' },
  },
  {
    key: 'submission',
    use: principle(purchases, '在新建单据中核对必填校验和草稿保留'),
    sample: 'business-form',
    title: '提交与恢复',
    group: '交互与反馈',
    description: '校验、加载、成功、失败与结果未知的可用动作',
    rules: { specification: '提交与恢复--submission-and-recovery', rationale: '保留上下文与确认结果--context-and-results' },
  },
  {
    key: 'closing',
    use: principle(purchases, '修改草稿后尝试关闭，核对放弃确认及焦点'),
    sample: 'business-form-modal',
    title: '关闭与焦点',
    group: '交互与反馈',
    description: '未保存保护、Escape、遮罩、嵌套浮层与焦点返回',
    rules: { specification: 'dismissal-behavior', rationale: 'dismissal-rationale' },
  },
  {
    key: 'states',
    use: principle(inventory, '用无匹配条件查询，再清空条件恢复列表'),
    rationale: '首次读取还没有可用内容。刷新失败时保留上次结果，并标明数据未更新。',
    sample: 'empty',
    title: '状态与异常恢复',
    group: '交互与反馈',
    description: '首次读取、刷新、空结果和读取失败时保留什么',
    rules: { specification: 'reading-and-recovery', rationale: '6-状态键盘与关闭保护' },
  },
  {
    key: 'responsive',
    use: principle(taskBoard, '缩窄窗口，核对任务、责任与操作是否可读'),
    rationale: '窄屏优先保留对象、状态和操作。重排能减少来回横滑，减少动效时仍需看清状态变化。',
    title: '窄屏与动效',
    group: '多端适配',
    description: '重排内容、局部滚动与减少动态效果',
    rules: { specification: '响应式与动效--responsive-and-motion', rationale: '8-动效与验证各自证明什么' },
  },
  ...WORK_CENTER_DESIGN_TOPICS.map(({ key, title, description, points }) => ({
    key,
    title,
    description,
    group: '业务场景',
    points,
    pointText: [...new Set([...points, ...getWorkCenterDesignTopic(key, true).points])]
      .map(({ title, shows, when, why }) => [title, shows, when, why].join(' ')).join(' '),
    workCenter: workCenterRules[key].label,
    use: workCenterRules[key].use,
    rules: { specification: workCenterRules[key].rule, rationale: 'work-center-rationale' },
  })),
  {
    key: 'fulfillment',
    use: business(taskBoard, '打开任务详情，在同单关联核对本次流程与相关工作', '进入任务管理，在任务详情核对资料和办理结果'),
    title: '全端任务与成品入库',
    group: '业务场景',
    direct: true,
    rules: { specification: TASK_FULFILLMENT_CHAPTER, rationale: TASK_FULFILLMENT_CHAPTER },
  },
  {
    key: 'lines',
    use: business(purchases, '新建采购订单，核对明细分组与连续录入'),
    sample: 'business-form',
    title: '单据明细编辑',
    group: '业务场景',
    direct: true,
    rules: { specification: '明细编辑--line-editing', rationale: '3-表单与详情保留录入和核对上下文' },
  },
  {
    key: 'workbench',
    use: { scope: '控制台专用', desktop: { href: DEV_DOCS_ROUTE, label: DEV_PAGE_TITLE_BY_ROUTE[DEV_DOCS_ROUTE] }, check: '对照页头、操作区、目录和正文分栏，缩窄再放宽，核对组间竖线和控件对齐' },
    sample: 'workbench-layout',
    title: '研发控制台',
    group: '业务场景',
    direct: true,
    rules: { specification: '研发控制台交互演示--engineering-workbench-preview', rationale: '5-控制台工具原理与证据分别展开' },
  },
]

function locateHeadings(source, lines, tokens, levels) {
  const starts = tokens
    .filter((token) => token.type === 'heading_open' && token.level === 0 && levels.includes(token.hLevel))
    .map((token) => {
      let start = token.lines[0]
      while (
        start > 0 &&
        (!lines[start - 1].trim() ||
          /^\s*<a (?:id|name)=/u.test(lines[start - 1]))
      ) {
        start -= 1
      }
      return start
    })
  return extractMarkdownHeadings(source, levels).map((heading, index) => ({
    ...heading,
    start: starts[index],
  }))
}

// Share the viewer's heading and anchor identities; each excerpt stops at its next peer.
export function readUIDesignChapters(source = '') {
  const lines = source.split('\n')
  const parser = new Remarkable()
  const headings = locateHeadings(source, lines, parser.parse(source, {}), [1, 2, 3, 4, 5, 6])
  const parts = [
    { id: 'introduction', title: '阅读入口', aliases: [], start: 0 },
    ...headings.filter(({ level }) => level === 2),
  ]
  return parts
    .map((part, index) => {
      const chapterEnd = parts[index + 1]?.start ?? lines.length
      const headingsInChapter = headings.filter(({ start }) => start >= part.start && start < chapterEnd)
      const firstSection = headingsInChapter.findIndex(({ level }) => level > 2)
      const content = lines.slice(part.start, chapterEnd).join('\n').trim()
      const excerpt = lines.slice(part.start, headingsInChapter[firstSection]?.start ?? chapterEnd).join('\n').trim()
      const sections = headingsInChapter.flatMap((heading, index) => {
        if (heading.level <= 2) return []
        const end = headingsInChapter.slice(index + 1).find(({ level }) => level <= heading.level)?.start
        const excerpt = lines.slice(heading.start, headingsInChapter[index + 1]?.start ?? chapterEnd).join('\n').trim()
        return [{
          id: heading.id,
          aliases: heading.aliases,
          chapterId: part.id,
          level: heading.level,
          title: heading.title.split(' / ')[0].replace(/^\d+\.\s+/u, ''),
          excerpt,
          excerptHeadings: [heading],
          anchors: extractMarkdownAnchorIds(excerpt),
          content: lines.slice(heading.start, end ?? chapterEnd).join('\n').trim(),
        }]
      })
      const diagrams = parser.parse(content, {})
        .filter(
          (token) => token.type === 'fence' && token.params.trim() === 'mermaid'
        )
        .map((token) => token.content.trim())
      return {
        id: part.id,
        title: part.title.split(' / ')[0],
        aliases: part.aliases,
        content,
        headings: headingsInChapter,
        excerpt,
        excerptHeadings: firstSection === -1 ? headingsInChapter : headingsInChapter.slice(0, firstSection),
        anchors: extractMarkdownAnchorIds(excerpt),
        sections,
        diagrams,
      }
    })
    .filter((part) => part.content)
}

export function findUIDesignChapter(chapters, value) {
  const rule = findUIDesignRule(chapters, value)
  return rule?.chapterId ? chapters.find(({ id }) => id === rule.chapterId) : rule
}

export function getUIDesignTopics(view, chapters) {
  return UI_DESIGN_TOPICS.filter(({ rules }) => view in rules).map(({ rules, ...topic }) => ({
    ...topic,
    presentation: topic.direct ? (topic.sample ? '组件样例' : '规则原文') : '讲解示意',
    description: view === 'rationale' && topic.rationale ? topic.rationale : topic.description,
    rule: findUIDesignRule(chapters, rules[view]),
  }))
}

export function findUIDesignRule(chapters, value) {
  if (!value) return undefined
  if (value.includes('/')) {
    const [chapterId, sectionId] = value.split('/')
    return chapters.find(({ id }) => id === chapterId)?.sections.find(({ id }) => id === sectionId)
  }
  const entries = chapters.flatMap((chapter) => [chapter, ...chapter.sections])
  return entries.find(({ id, aliases }) => id === value || aliases.includes(value)) ??
    entries.find(({ anchors }) => anchors.has(value))
}

export function resolveUIDesignReading(chapters, topics, params, hash, view = 'specification') {
  const read = params.get('read')
  const chapterParam = read !== 'guide' ? params.get('chapter') : null
  const anchorRule = findUIDesignRule(chapters, hash)
  const pinnedRule = findUIDesignRule(chapters, chapterParam)
  const linkedRule = anchorRule || pinnedRule
  const requestedTopic = topics.find(({ key }) => key === params.get('topic'))

  // Bookmarks from the former chapter switch can still select the focused rule of that topic.
  const scopedRule = linkedRule && !anchorRule && !['full', 'rule', 'search-rule'].includes(read) &&
    !params.has('ruleOnly') && requestedTopic?.rule?.chapterId === linkedRule.id
    ? requestedTopic.rule
    : linkedRule
  const questionLink = view === 'specification' && TASK_FILTER_QUESTIONS.some(({ value }) => value === params.get('point'))
  const fallbackKey = params.get('page') === 'task-handling' ? 'task-handling' : questionLink ? 'fulfillment' : null
  const fallbackTopic = topics.find(({ key }) => key === fallbackKey) ?? topics[0]
  const current = requestedTopic || fallbackTopic
  const direct = current?.direct
  const rule = scopedRule || (direct || (read === 'reference' && !chapterParam && !hash) ? current?.rule : undefined)
  const chapter = rule?.chapterId ? chapters.find(({ id }) => id === rule.chapterId) : rule
  const topic = rule && requestedTopic?.rule !== rule && (linkedRule || !direct) ? undefined : current
  const mode = read === 'full' && chapter ? 'full'
    : rule && rule === chapter && chapter.sections.length && !['rule', 'search-rule'].includes(read) &&
      (!hash || hash === chapter.id || chapter.aliases.includes(hash)) && (!topic || topic.direct) ? 'chapter'
    : rule ? 'rule' : 'topic'
  return { topic, rule, chapter, mode }
}

export const getUIDesignRuleKey = (rule) => rule.chapterId ? `${rule.chapterId}/${rule.id}` : rule.id

export function filterUIDesignRules(chapters, query) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean)
  if (!terms.length) return []
  return chapters.flatMap((chapter) => [chapter, ...chapter.sections].flatMap((rule) => {
    const title = [rule.title, chapter.title, rule.id, ...rule.aliases].join(' ').toLocaleLowerCase()
    const text = `${title} ${rule.excerpt.toLocaleLowerCase()}`
    if (!terms.every((term) => text.includes(term))) return []
    return [{
      key: getUIDesignRuleKey(rule),
      chapter: rule === chapter ? '' : chapter.title,
      rule,
      match: terms.every((term) => title.includes(term)) ? '章节' : '正文',
    }]
  })).sort((left, right) => Number(left.match === '正文') - Number(right.match === '正文'))
}

export function filterUIDesignTopics(topics, query, includeRule = true, includeUsage = true) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean)
  return topics.filter((topic) => {
    const text = [
      topic.title,
      topic.group,
      includeUsage ? [
        topic.use.scope, topic.presentation, topic.use.desktop?.label, topic.use.mobile?.label,
        topic.use.check, topic.use.mobileCheck, topic.pointText,
      ].join(' ') : '',
      topic.workCenter && '工作中心',
      topic.workCenter,
      topic.points?.map(({ title }) => title).join(' '),
      topic.description,
      includeRule ? (topic.rule?.excerpt ?? topic.rule?.content) : null,
    ]
      .join(' ')
      .toLocaleLowerCase()
    return terms.every((term) => text.includes(term))
  })
}

// 一个原文片段只归到一个最贴近的演示。其余命中仍可从原文目录按锚点阅读。
const relatedRules = {
  specification: {
    spacing: ['控件与表格尺寸', '4-页签表格与密度', 'control-width'],
    layout: ['2-标题与导航各做什么', 'business-toolbar-composition', 'navigation-and-task-context'],
    type: ['销售订单示例', '页面信息层级--page-information-hierarchy'],
    data: ['list-table-width', '5-宽表怎样滚动', '3-列设置选择保存恢复', '业务汇总口径--summary-scope'],
    filters: ['数量从哪里来', '点击与恢复', '统一筛选', '追踪筛选', '单据类型与任务筛选'],
    lines: ['editor-field-density', 'editor-line-grouping', '明细列分组与长名称', '连续新增与样例', '长明细分组与回货进度'],
    navigation: ['2-历史中心怎样返回与导出', '3-生产入口与任务返回'],
    responsive: ['1-变窄时先重排什么', '2-页签怎样连续切换'],
    states: ['空提示与读取反馈', 'boundary-preview'],
    workbench: ['workbench-operation-groups', 'workbench-patterns', '导航与动作位置', '说明与引用', '内容组织与视图选择--content-and-views'],
    'task-cards': ['4-任务标题卡片和看板', 'compact-work-items', '缺值与实际责任'],
    'task-handling': ['task-step-responsibilities', '任务详情与回执', '任务管理与提交去向'],
    'work-tracking': ['返回与底栏', '进入办理', '相关工作'],
    'work-progress': ['8-哪些数据可以画进度条'],
    'work-exceptions': ['异常关联与处理历史', '关联筛选与异常分支'],
    'work-results': ['回执版本与继续办理', '已办记录与审批去向'],
    fulfillment: ['风险和截止筛选', '手机筛选与条件清除--mobile-filter-controls', ...TASK_FILTER_QUESTIONS.map(({ anchor }) => anchor)],
  },
  rationale: {
    workbench: ['workbench-operation-rationale'],
    spacing: ['1-同一内容边距改变了什么', '3-调整尺寸的顺序'],
    navigation: ['导航与列表'],
    filters: ['桌面筛选与任务日历', '手机上怎样撤销筛选'],
    lines: ['4-长表单与展开内容'],
    type: ['按信息关系选择表达'],
    'task-cards': ['4-任务先看办理事项再核对对象'],
    'work-progress': ['任务进度与单据范围'],
    responsive: ['不同设备怎样保留同一任务'],
  },
}

export function designRuleGuides(view, chapters, topics) {
  const guides = new Map()
  for (const topic of topics) {
    // 工作中心共用一篇依据，单次搜索不重复列出八个问题。
    if (topic.rule && !guides.has(topic.rule)) guides.set(topic.rule, topic.key)
    for (const id of relatedRules[view][topic.key] ?? []) {
      const rule = findUIDesignRule(chapters, id)
      if (!rule) throw new Error(`设计图解缺少原文：${topic.key} / ${id}`)
      guides.set(rule, topic.key)
    }
  }
  return guides
}

export function getUIDesignDirectory(topics, results, requestedScope) {
  const scopes = new Map(topics.map(({ key, use }) => [key, use.scope]))
  const labels = [...new Set(scopes.values())]
  const scope = labels.includes(requestedScope) ? requestedScope : ''
  // 普通目录的工作中心只有一个入口。搜索结果逐项列图解，原文按关联图解归类。
  const workCenter = topics.find((topic) => topic.workCenter)
  const groups = results?.groups ?? Array.from(Map.groupBy(
    topics.filter((topic) => !topic.workCenter || topic === workCenter), ({ group }) => group
  ), ([label, entries]) => ({ label, entries }))
  const entryScope = (entry) => scopes.get(entry.resultId ? entry.guide : entry.key)
  const rows = groups.flatMap(({ entries }) => entries)
  const options = [{ value: '', label: '全部', count: rows.length }, ...labels.map((label) => ({
    value: label, label, count: rows.filter((entry) => entryScope(entry) === label).length,
  }))]
  const matches = (entry) => !scope || entryScope(entry) === scope
  const visible = groups.map(({ label, entries }) => ({ label, entries: entries.filter(matches) }))
    .filter(({ entries }) => entries.length)
  return {
    scope,
    options,
    groups: visible,
    first: visible[0]?.entries[0],
    topics: (results?.topics ?? topics).filter(matches),
    rules: (results?.rules ?? []).filter(matches),
  }
}

export function searchUIDesign(documents, view, query) {
  const rules = Object.entries(documents).flatMap(([key, document]) =>
    filterUIDesignRules(document.chapters, query).map((entry) => ({
      ...entry,
      view: key,
      label: document.label,
      resultId: `${key}/${entry.key}`,
      guide: document.guides.get(entry.rule),
    }))
  ).sort((a, b) => Number(a.match === '正文') - Number(b.match === '正文'))
  const keys = new Set()
  const sources = Object.values(documents)
  for (const { topics } of sources) {
    for (const item of filterUIDesignTopics(topics, query, false, false)) keys.add(item.key)
  }
  // 正文里顺带提及的关键词留在原文检索，避免长章挤占主题结果。
  for (const entry of rules) if (entry.guide && entry.match === '章节') keys.add(entry.guide)
  if (!keys.size) {
    for (const entry of rules) if (entry.guide) keys.add(entry.guide)
  }
  // 标注和使用页面是补充命中，不能挤掉原文已经关联的图解。
  for (const topic of filterUIDesignTopics(documents[view].topics, query, false)) keys.add(topic.key)
  const topics = documents[view].topics.filter(({ key }) => keys.has(key))
  // 只用用户看到的标题判定直接命中，父章名、锚点和关联图解不能抢在小节标题前面。
  const phrase = query.trim().toLocaleLowerCase()
  const words = phrase.split(/\s+/u)
  const titleRank = (value) => {
    const title = value.toLocaleLowerCase()
    if (title === phrase) return 0
    if (title.includes(phrase)) return 1
    return words.every((word) => title.includes(word)) ? 2 : 3
  }
  // 同级原文标题中，优先展示文档阅读入口直接指向的规则。
  const overviewTargets = new Set(sources.flatMap(({ chapters }) =>
    [...(chapters.find(({ id }) => id === 'introduction')?.excerpt ?? '').matchAll(/\]\(#([^)]+)\)/gu)]
      .map((match) => findUIDesignRule(chapters, match[1])).filter(Boolean)
  ))
  const byTitle = []
  const guides = []
  const sourcesOnly = []
  for (const entry of [...topics, ...rules]) {
    const title = entry.resultId ? entry.rule.title : entry.workCenter || entry.title
    const rank = titleRank(title)
    if (rank < 3) byTitle.push({ entry, rank, order: !entry.resultId ? 0 : overviewTargets.has(entry.rule) ? 1 : 2 })
    else if (entry.resultId) sourcesOnly.push(entry)
    else guides.push(entry)
  }
  byTitle.sort((a, b) => a.rank - b.rank || a.order - b.order)
  const groups = [
    { label: '标题匹配', entries: byTitle.map(({ entry }) => entry) },
    { label: '相关图解', entries: guides },
    { label: '章节与正文', entries: sourcesOnly },
  ].filter(({ entries }) => entries.length)
  return { topics, rules, groups, first: groups[0]?.entries[0] }
}
