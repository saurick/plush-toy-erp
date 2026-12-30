import { Remarkable } from 'remarkable'
import { connectionLegendSections, LINEAGE_LINKS } from '../../common/components/diagram/diagramConnections.mjs'
import { devWorkspaceRedirect, resolveDevWorkspaceTool } from './devWorkspaceTools.mjs'
import { figureKinds, readFigureEvidence, registeredFigureKind } from './devFigureUsage.mjs'

export const legendTitle = (notation) => connectionLegendSections(['main'], notation)[0].label

export const BUSINESS_EXAMPLE = '业务示例'

export const legendTopics = [
  { value: 'bpmn', kind: figureKinds.flow, convention: '路径配色', label: 'BPMN 流程', hint: '下一步由谁办理？在什么条件下继续、分支、汇合或回退？' },
  { value: 'lineage', kind: figureKinds.relations, convention: '线型与配色', label: '血缘与关联', hint: '数据从哪里来、供谁使用、如何追溯与纠正？这些关联不直接派发任务。' },
  { value: 'state', kind: figureKinds.state, convention: '分类与配色', label: legendTitle('state'), hint: '看同一张单据经过什么操作，从哪个状态转到哪个状态。' },
  { value: 'drd', kind: figureKinds.decision, convention: '分组与配色', label: legendTitle('drd'), hint: '箭头指向使用该输入或上游结论的决策。' },
  { value: 'sequence', kind: figureKinds.time, convention: '消息配色', label: legendTitle('sequence'), hint: '按时间顺序区分发出的调用和返回的消息。' },
  { value: 'entities', kind: figureKinds.relations, convention: '关联线型', label: legendTitle('entities'), hint: '看实体如何关联，以及每一端允许关联多少条记录。' },
  { value: 'system', kind: figureKinds.architecture, convention: '连线分类', label: '架构与拓扑', hint: '按用途区分系统调用、网络路径、部署与依赖。' },
  { value: 'symbols', convention: '任务路线、领域与节点', label: '链路标记', hint: '用领域底色辨认分工，悬停预览任务路线和节点类型，点击锁定，再点取消。' },
]

const CHOICES_HEADING = '选择表达 / Choosing A View'
const DIRECTORY_HEADING = '正式控制台入口 / Workbench Views'
const PRESENTATIONS_HEADING = '结构关系的呈现形式 / Structural Diagram Forms'
const CHOICE = /^<a id="visual-form-([a-z][a-z-]*)"><\/a>([^<]+)$/u
const PRESENTATION = /^<a id="(visual-presentation-[a-z][a-z-]*)"><\/a>([^<]+)$/u
const MARKDOWN_LINK = /\[([^\]]+)\]\(([^\s)]+)\)/gu
const WORKBENCH_LINK = /^\/__dev(?:[/?#][^\s]*)?$/u
const RELATIVE_DOCUMENT = /^(?:\.\.?\/)+[^\s]+\.md(?:#[^\s]+)?$/u
const isChapter = (token) => token.type === 'heading_open' && token.hLevel <= 2

// The selection table is the rule source for both readers and the workbench.
export function readVisualizationRows(source, heading) {
  const tokens = new Remarkable({ html: true }).parse(source, {})
  const start = tokens.findIndex(
    (token, index) =>
      token.type === 'heading_open' && tokens[index + 1]?.content === heading
  )
  if (start < 0) return []
  const end = tokens.findIndex((token, index) =>
    index > start && token.type === 'heading_open' && token.hLevel <= tokens[start].hLevel
  )
  const chapter = tokens.slice(start + 3, end < 0 ? tokens.length : end)
  const table = chapter.findIndex((token) => token.type === 'table_open')
  const body = chapter.findIndex((token, index) => index > table && token.type === 'tbody_open')
  const close = chapter.findIndex((token, index) => index > body && token.type === 'tbody_close')
  if (table < 0 || body < 0 || close < 0) return []

  const rows = []
  let cells = []
  for (const token of chapter.slice(body + 1, close)) {
    if (token.type === 'tr_open') cells = []
    if (token.type === 'inline') cells.push(token.content.trim())
    if (token.type === 'tr_close') rows.push(cells)
  }
  return rows
}

export function readVisualizationGuideSection(source, anchor) {
  const lines = source.split(/\r?\n/u)
  const anchorLine = lines.findIndex((line) => line.trim() === `<a id="${anchor}"></a>`)
  if (anchorLine < 0) return ''

  const chapters = new Remarkable({ html: true }).parse(source, {}).filter(isChapter)
  const index = chapters.findIndex((chapter) => chapter.lines[0] > anchorLine)
  if (index < 0 || lines.slice(anchorLine + 1, chapters[index].lines[0]).some((line) => line.trim())) return ''
  const nextChapter = chapters[index + 1]?.lines[0]
  return lines.slice(anchorLine, nextChapter).join('\n').trim().replace(/\n\s*<a id="[^"]+"><\/a>$/u, '')
}

export function readBpmnSymbols(source) {
  const remaining = new Set(['start', 'intermediate', 'end', 'task', 'exclusive', 'parallel', 'sequence', 'message', 'pool', 'lane',
    'user', 'service', 'manual', 'subprocess', 'timer', 'messageevent', 'boundary', 'inclusive', 'object', 'store', 'dataassociation', 'association', 'conditional', 'annotation'])
  const symbols = []
  for (const cells of readVisualizationRows(source, 'BPMN 标准图例 / BPMN Notation')) {
    const [identity, appearance, meaning] = cells
    const match = /^<a id="bpmn-([a-z]+)"><\/a>([^<]+)$/u.exec(identity)
    if (!match || cells.length !== 3 || !appearance || !meaning || !remaining.delete(match[1])) return []
    symbols.push({ kind: match[1], label: match[2], appearance, meaning })
  }
  return remaining.size ? [] : symbols
}

export function readVisualizationWireTypes(source) {
  const remaining = new Set(Object.keys(LINEAGE_LINKS))
  const types = []
  for (const cells of readVisualizationRows(source, '基础线型 / Wire Types')) {
    const [identity, appearance, meaning] = cells
    const match = /^<a id="visual-wire-([a-z-]+)"><\/a>([^<]+)$/u.exec(identity)
    if (!match || cells.length !== 3 || !appearance || !meaning || !remaining.delete(match[1])) return []
    const [, kind, label] = match
    if (LINEAGE_LINKS[kind].name !== label) return []
    types.push({ kind, label, appearance, meaning })
  }
  return remaining.size ? [] : types
}

export function readVisualizationChoices(source) {
  const choices = []
  for (const cells of readVisualizationRows(source, CHOICES_HEADING)) {
    const [identity, question, preferredForms, rule] = cells
    const match = CHOICE.exec(identity || '')
    if (!match || cells.length !== 4 || !question || !preferredForms || !rule) return []
    const [, value, rawLabel] = match
    const label = rawLabel.trim()
    if (!label || choices.some((item) => item.value === value || item.label === label)) return []
    choices.push({ value, label, rule })
  }
  return choices
}

function readVisualizationPresentations(source) {
  const presentations = new Map()
  for (const cells of readVisualizationRows(source, PRESENTATIONS_HEADING)) {
    const [identity, aliases] = cells
    const match = PRESENTATION.exec(identity || '')
    if (cells.length !== 2 || !match || !aliases) return new Map()
    const [, anchor, label] = match
    const key = `#${anchor}`
    if (presentations.has(key)) return new Map()
    presentations.set(key, { anchor, label: label.trim(), aliases: aliases.split('、').map((alias) => alias.trim()).filter(Boolean) })
  }
  return presentations
}

export function readVisualizationEntries(source) {
  const choices = new Map(readVisualizationChoices(source).map((choice) => [`#visual-form-${choice.value}`, choice]))
  const presentations = readVisualizationPresentations(source)
  const entries = []
  for (const cells of readVisualizationRows(source, DIRECTORY_HEADING)) {
    const [question, task, label, destinations, interaction, note, rules, presentationLink] = cells
    if (cells.length !== 8 || !question || !task || !label || !destinations || !interaction || !note || !rules) return []
    if (entries.some((entry) => entry.question === question || entry.label === label)) return []
    const links = [...destinations.matchAll(MARKDOWN_LINK)].map(([, name, to]) => {
      if (!WORKBENCH_LINK.test(to)) return { name, to }
      const url = new URL(to, 'https://workbench.local')
      const target = devWorkspaceRedirect(url.pathname, url.search)
      return { name, to: target ? target.pathname + target.search + url.hash : to }
    })
    if (!WORKBENCH_LINK.test(links[0]?.to || '') ||
      links.some(({ to }) => !WORKBENCH_LINK.test(to) && !RELATIVE_DOCUMENT.test(to))) return []
    const { pathname, search, hash } = new URL(links[0].to, 'https://workbench.local')
    const location = resolveDevWorkspaceTool(pathname, search, hash)
    if (!location) return []
    const forms = [...rules.matchAll(MARKDOWN_LINK)]
      .map(([, name, to]) => choices.get(to)?.label === name ? choices.get(to) : undefined)
    if (!forms.length || forms.includes(undefined)) return []
    let presentation
    if (presentationLink) {
      const [[, variant, to] = []] = presentationLink.matchAll(MARKDOWN_LINK)
      const definition = presentations.get(to)
      if (!definition || !forms.some(({ value }) => value === 'relations')) return []
      presentation = { ...definition, variant }
    }
    entries.push({
      question,
      task,
      label,
      kind: registeredFigureKind(label),
      links,
      interaction,
      note,
      forms,
      presentation,
      workbench: { tool: location.tool.label, view: location.view.label },
    })
  }
  return entries
}

export function readVisualizationGuideIntro(source, anchor) {
  const section = readVisualizationGuideSection(source, anchor)
  const tokens = new Remarkable({ html: true }).parse(section, {})
  const heading = tokens.findIndex(({ type }) => type === 'heading_close')
  const paragraph = tokens.findIndex(({ type, level }, index) => index > heading && type === 'paragraph_open' && level === 0)
  return paragraph < 0 ? '' : tokens[paragraph + 1].content
}

const searchTerms = (query) => query.normalize('NFKC').trim().toLowerCase().split(/\s+/u)
  .filter(Boolean)
const matchesSearch = (text, terms) => {
  const normalized = text.normalize('NFKC').toLowerCase()
  return terms.every((term) => normalized.includes(term))
}

function figureSourceTerms(sources = []) {
  const { callers, scenarios } = readFigureEvidence(sources)
  return [...sources.flatMap(({ file, site }) => [file, site]), ...scenarios, ...callers]
}

export function filterVisualizationEntries(entries, task, query) {
  const terms = searchTerms(query)
  return entries.filter((entry) => (!task || entry.task === task) && (!terms.length || matchesSearch([
    entry.question, entry.label, entry.kind, entry.task, entry.workbench?.tool, entry.workbench?.view,
    ...figureSourceTerms(entry.sources),
    entry.presentation?.label, entry.presentation?.variant, ...(entry.presentation?.aliases || []),
    ...entry.links.flatMap(({ name, to }) => [name, to]),
  ].join(' '), terms)))
}
