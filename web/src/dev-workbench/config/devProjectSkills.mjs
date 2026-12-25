import { Remarkable } from 'remarkable'
import { extractMarkdownAnchorIds } from '../../common/components/markdown/anchors.mjs'
import { MERMAID_WIRE_CLASSES } from '../../common/components/diagram/diagramConnections.mjs'
import { formatBusinessGraphLabel } from '../../common/components/diagram/mermaidGraph.mjs'

export const DEV_PROJECT_SKILLS_API = '/__dev/api/project-skills'

export const PROJECT_SKILL_STEP_FIELDS = [
  { key: 'preconditions', label: '前置条件' },
  { key: 'operation', label: '具体操作' },
  { key: 'completion', label: '完成标准' },
  { key: 'failure', label: '失败处理' },
]

const tokensFor = (keyword) => keyword.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean)
const matchesSearch = (tokens, values) => {
  const text = values.join(' ').toLocaleLowerCase()
  return tokens.every((token) => text.includes(token))
}
const stepText = (node) => [
  node.id, node.label, ...PROJECT_SKILL_STEP_FIELDS.map(({ key }) => node[key]),
]
const topicText = (topic) => [
  topic.id, topic.title, topic.summary, ...topic.nodes.flatMap(stepText),
  ...topic.edges.map(({ condition }) => condition),
]

export function filterProjectSkills(skills, keyword = '') {
  const tokens = tokensFor(keyword)
  return skills.filter((skill) => matchesSearch(tokens, [
    skill.name, skill.title, skill.scope, skill.summary,
    ...(skill.topics || []).flatMap(topicText),
  ]))
}

export function findProjectSkillSearchPosition(topics, keyword) {
  const tokens = tokensFor(keyword)
  if (!tokens.length) return {}
  for (const topic of topics) {
    if (matchesSearch(tokens, [topic.id, topic.title, topic.summary])) return { topic: topic.id }
    const step = topic.nodes.find((node) => matchesSearch(tokens, stepText(node)))
    if (step) return { topic: topic.id, step: step.id }
    if (matchesSearch(tokens, topicText(topic))) return { topic: topic.id }
  }
  return {}
}

const EXECUTION_HEADING = '执行流程 / Execution Guide'
const TOPIC_HEADING = /^(.+?) \/ ([a-z][a-z0-9-]*)$/u
const STEP_HEADING = /^`([A-Za-z][A-Za-z0-9_]*)` \[([^\]]+)\]\(#([\p{L}\p{N}][\p{L}\p{M}\p{N}._:-]*)\)$/u
const DIRECTION = /^flowchart (LR|RL|TB|TD|BT)$/u
const DECLARATION = /^([A-Za-z][A-Za-z0-9_]*)(?:\["[^"]+"\]|\{"[^"]+"\}|(\(\["[^"]+"\]\)))$/u
const EDGE = /^([A-Za-z][A-Za-z0-9_]*)\s+-->\s*(?:\|([^|]+)\|\s*)?([A-Za-z][A-Za-z0-9_]*)$/u
const INIT = /^%%\{init:\s*(\{.*\})\}%%$/u
const MAINLINE = /^%%\s*mainline:\s*((?:[A-Za-z][A-Za-z0-9_]*\s+)+[A-Za-z][A-Za-z0-9_]*)$/u
const GRAPH_SPACING = new Set(['rankSpacing', 'nodeSpacing', 'padding'])

function isGraphComment(line) {
  if (/^%%(?!\{)/u.test(line)) return true
  const init = INIT.exec(line)
  if (!init) return false
  try {
    const config = JSON.parse(init[1])
    return Object.keys(config).length === 1 && Boolean(config.flowchart) &&
      Object.entries(config.flowchart).every(([key, value]) =>
        GRAPH_SPACING.has(key) && Number.isInteger(value) && value >= 0
      )
  } catch {
    return false
  }
}

function readExecutionGraph(chart, nodes, issue) {
  const [header, ...lines] = chart.split(/\r?\n/u)
  const direction = DIRECTION.exec(header)?.[1]
  const declarations = new Set()
  const stopIds = []
  const edges = []
  const edgeCounts = new Map()
  let mainline = []
  if (!direction) issue('direction', '流程图需要显式方向')
  for (const [index, original] of lines.entries()) {
    const line = original.trim()
    const mainlineDeclaration = MAINLINE.exec(line)
    if (mainlineDeclaration) {
      if (mainline.length) issue('mainline', '主线只声明一次')
      mainline = mainlineDeclaration[1].split(/\s+/u)
    }
    if (!line || isGraphComment(line)) continue
    const declaration = DECLARATION.exec(line)
    if (declaration) {
      const [, id, stop] = declaration
      if (declarations.has(id)) issue('duplicate-node', `节点 ${id} 重复声明`)
      declarations.add(id)
      if (stop) stopIds.push(id)
      continue
    }
    const edge = EDGE.exec(line)
    if (!edge) {
      issue('graph-syntax', `流程图第 ${index + 2} 行的节点或连线格式无效`)
      continue
    }
    const [, from, label = '', to] = edge
    const condition = label.trim()
    const pair = `${from}:${to}`
    edgeCounts.set(pair, (edgeCounts.get(pair) || 0) + 1)
    const id = `SkillEdge${edges.length}`
    if ((label && !condition) || edges.some((item) =>
      item.from === from && item.to === to && item.condition === condition
    )) {
      issue('edge-condition', `连线 ${from} → ${to} 的条件为空或重复`)
    }
    edges.push({ id, key: pair, from, to, condition })
    lines[index] = original.replace('-->', `${id}@-->`)
  }

  const stepIds = new Set(nodes.map(({ id }) => id))
  const onlyGraph = [...declarations].filter((id) => !stepIds.has(id))
  const onlySteps = [...stepIds].filter((id) => !declarations.has(id))
  if (onlyGraph.length) issue('missing-step', `节点缺少步骤说明：${onlyGraph.join('、')}`)
  if (onlySteps.length) issue('missing-node', `步骤缺少图中节点：${onlySteps.join('、')}`)
  if (declarations.size > 12 || edges.length > 18) issue('graph-size', '专题超过 12 个节点或 18 条连线，请拆成多个专题')

  const outgoing = new Map([...declarations].map((id) => [id, []]))
  for (const edge of edges) {
    if (!declarations.has(edge.from) || !declarations.has(edge.to)) {
      issue('edge-reference', `连线指向不存在的节点：${edge.from} → ${edge.to}`)
      continue
    }
    outgoing.get(edge.from).push(edge.to)
  }
  for (const id of stopIds) {
    if (outgoing.get(id).length) issue('stop-edge', `停止节点 ${id} 仍有后续连线`)
  }

  const entry = [...declarations][0]
  const mainlinePairs = new Set(mainline.slice(1).map((to, index) => `${mainline[index]}:${to}`))
  if (mainline.length && (mainline[0] !== entry || new Set(mainline).size !== mainline.length ||
    stopIds.includes(mainline.at(-1)) || outgoing.get(mainline.at(-1))?.length ||
    [...mainlinePairs].some((pair) => edgeCounts.get(pair) !== 1))) {
    issue('mainline', '主线从入口沿唯一连线到达正常终点')
  }
  const reachable = new Set(entry ? [entry] : [])
  for (const id of reachable) {
    for (const destination of outgoing.get(id)) reachable.add(destination)
  }
  const unreachable = [...declarations].filter((id) => !reachable.has(id))
  if (unreachable.length) issue('unreachable', `从入口 ${entry} 无法走到：${unreachable.join('、')}`)
  return {
    chart: [header, ...lines].join('\n'),
    entry,
    edges,
    stopIds,
    nodeCount: declarations.size,
    reachableCount: reachable.size,
  }
}

export function buildProjectSkillReadingChart(topic) {
  return buildProjectSkillDiagram(topic).chart
}

export function buildProjectSkillDiagram({ chart, entry, edges, stopIds, nodes }) {
  const original = chart.split(/\r?\n/u)
  const mainline = original.map((line) => MAINLINE.exec(line.trim())).find(Boolean)?.[1].split(/\s+/u) || []
  const mainlinePairs = new Set(mainline.slice(1).map((to, index) => `${mainline[index]}:${to}`))
  const outgoing = new Map()
  for (const { from, to } of edges) {
    if (!outgoing.has(from)) outgoing.set(from, [])
    outgoing.get(from).push(to)
  }
  // 正文提供步骤与可选出口。额外的事件和分流网关只参与制图，不能写入步骤书签。
  const lines = original.filter((line) => DIRECTION.test(line.trim()) || INIT.test(line.trim()))
  const captions = new Map(original.flatMap((line) => {
    const declaration = DECLARATION.exec(line.trim())
    if (!declaration) return []
    const text = line.split('"')[1].replace(/<br\s*\/?>/giu, '')
    return [[declaration[1], text]]
  }))
  const tasks = nodes.map((node) => ({ ...node, key: node.id, symbol: 'task', terminal: stopIds.includes(node.id) }))
  const symbols = []
  const extra = []
  const fork = new Map()
  const attach = (id, symbol, label, from, to) => {
    symbols.push({ id, key: id, label, symbol })
    const wire = { id: `SkillFlow${extra.length}`, key: `${from}>${to}`, from, to, kind: 'main', tone: 'main', label: '' }
    extra.push(wire)
    lines.push(`  ${from} ${wire.id}@--> ${to}`)
  }
  for (const { id, label } of tasks) {
    lines.push(`  ${id}("${formatBusinessGraphLabel(captions.get(id) || label, 10)}")`)
  }
  // Mermaid 按标签宽度确定圆的半径，以零宽空格隔开留白，避免文本归一化后事件缩成小点。
  const eventShape = '(("\u200b \u200b \u200b \u200b"))'
  lines.push(`  SK_start_${eventShape}`)
  attach('SK_start_', 'start', '开始', 'SK_start_', entry)
  for (const { id, label } of tasks) {
    if (!outgoing.has(id)) {
      const end = `SK_end_${id}`
      lines.push(`  ${end}${eventShape}`, `  class ${end} bpmnEnd`)
      attach(end, 'end', `${label}结束`, id, end)
    } else if (outgoing.get(id).length > 1) {
      const gateway = `SK_choice_${id}`
      fork.set(id, gateway)
      lines.push(`  ${gateway}{"×"}`)
      attach(gateway, 'exclusive', `${label} · 出口`, id, gateway)
    }
  }
  const bypassByDestination = new Map()
  const connections = edges.map((edge) => {
    if (!bypassByDestination.has(edge.to)) {
      // A mandatory earlier step is a return destination on every path to this step.
      const bypass = new Set(edge.to === entry ? [] : [entry])
      for (const from of bypass) {
        for (const to of outgoing.get(from) || []) {
          if (to !== edge.to) bypass.add(to)
        }
      }
      bypassByDestination.set(edge.to, bypass)
    }
    const isReturn = !bypassByDestination.get(edge.to).has(edge.from) && !stopIds.includes(edge.to)
    const branch = edge.condition && !mainlinePairs.has(`${edge.from}:${edge.to}`)
    const from = fork.get(edge.from) || edge.from
    const caption = edge.condition ? `|"${formatBusinessGraphLabel(edge.condition, 12)}"|` : ''
    lines.push(`  ${from} ${edge.id}@-->${caption} ${edge.to}`)
    const wire = MERMAID_WIRE_CLASSES[isReturn ? 'return' : branch ? 'condition' : 'main']
    if (wire) lines.push(`  class ${edge.id} ${wire}`)
    return {
      ...edge,
      sourceStep: edge.from,
      from,
      kind: 'main',
      label: edge.condition,
      tone: isReturn ? 'recovery' : branch ? 'branch' : 'main',
    }
  })
  if (stopIds.length) lines.push(`  class ${stopIds.join(',')} diagramBranchTerminal`)
  return {
    chart: lines.join('\n'),
    notation: 'bpmn',
    nodes: [...tasks, ...symbols],
    edges: [...extra, ...connections],
  }
}

// 服务端解析原文与浏览器推演的生命周期不同。双方用同一份连线判断可选路线，
// 不让刷新后的页面依赖常驻开发服务启动时计算的展示字段。
export function checkProjectSkillRoutes(topic) {
  if (topic.check.status !== 'ok') return topic
  const { entry, nodes, stopIds } = topic
  // 从实际连线恢复阅读标识，避免重复起终点的书签随排列次序指向另一条件。
  // 条件中的逗号须与网址的路径分隔符区分。
  const edges = topic.edges.map((edge) => {
    const pair = `${edge.from}:${edge.to}`
    const parallel = topic.edges.some((other) =>
      other !== edge && other.from === edge.from && other.to === edge.to
    )
    const key = parallel ? `${pair}:condition:${encodeURIComponent(edge.condition)}` : pair
    return { ...edge, key }
  })
  const errors = []
  const issue = (code, message) => errors.push({ code, message })
  const terminals = []
  for (const { id } of nodes) {
    const options = edges.filter(({ from }) => from === id)
    if (!options.length) terminals.push(id)
    if (options.length > 1 && options.some(({ condition }) => !condition)) {
      issue('branch-condition', `步骤 ${id} 有多条去路，请为每条连线写明条件`)
    }
    if (options.length === 1 && options[0].condition) {
      issue('single-condition', `步骤 ${id} 只有一个条件，请补充另一种结果或改为直达`)
    }
  }
  const endCount = terminals.filter((id) => !stopIds.includes(id)).length
  if (!endCount) {
    issue('missing-end', `从入口 ${entry} 无法到达正常终点，请补充完成或交接路径`)
  } else {
    // 允许回接，但另一条能正常结束的分支不能掩盖没有出口的循环。
    const canFinish = new Set(terminals)
    for (const id of canFinish) {
      for (const { from, to } of edges) {
        if (to === id) canFinish.add(from)
      }
    }
    const trapped = nodes.map(({ id }) => id).filter((id) => !canFinish.has(id))
    if (trapped.length) issue('no-exit', `以下步骤无法到达正常终点或停止点：${trapped.join('、')}`)
  }
  return {
    ...topic,
    edges,
    check: { ...topic.check, status: errors.length ? 'failed' : 'ok', errors, endCount },
  }
}

function readExecutionTopic(tokens, anchors) {
  const rawTitle = tokens[1]?.content || ''
  const heading = TOPIC_HEADING.exec(rawTitle)
  const [, title, id] = heading || ['', rawTitle, null]
  const errors = []
  const issue = (code, message) => errors.push({ code, message })
  if (!id) issue('topic-heading', '专题标题缺少稳定标识')
  const diagrams = tokens.filter((token) => token.type === 'fence' && token.params.trim() === 'mermaid')
  const chart = diagrams[0]?.content.trim() || ''
  if (diagrams.length !== 1) issue('flowchart', '每个专题需要一张有向流程图')

  const summary = tokens.find((token, index) => token.type === 'inline' &&
    token.level === 1 && tokens[index - 1]?.type === 'paragraph_open')?.content || ''
  if (!summary) issue('topic-scope', '缺少专题适用范围')

  const nodes = []
  let node
  for (const [index, token] of tokens.entries()) {
    if (token.type !== 'inline') continue
    if (token.level === 3 && tokens[index - 2]?.type === 'list_item_open') {
      const step = STEP_HEADING.exec(token.content)
      if (!step) {
        issue('step-heading', '步骤须使用稳定标识、名称与原文章节链接')
        node = undefined
        continue
      }
      const [, nodeId, label, headingId] = step
      if (!anchors.has(headingId)) issue('source-anchor', `步骤 ${nodeId} 的原文章节 #${headingId} 不存在`)
      if (nodes.some((item) => item.id === nodeId)) issue('duplicate-step', `步骤 ${nodeId} 重复说明`)
      node = { id: nodeId, label, headingId }
      nodes.push(node)
    } else if (token.level === 5 && tokens[index - 2]?.type === 'list_item_open') {
      const field = PROJECT_SKILL_STEP_FIELDS.find((item) => token.content.startsWith(`${item.label}：`))
      const value = field && token.content.slice(field.label.length + 1).trim()
      if (node && field && value && !node[field.key]) node[field.key] = value
      else issue('step-field', `步骤 ${node?.id || '说明'} 的字段为空、重复或不可识别`)
    }
  }
  if (!nodes.length) issue('missing-steps', '专题缺少步骤说明')
  for (const step of nodes) {
    const missing = PROJECT_SKILL_STEP_FIELDS.filter(({ key }) => !step[key])
    if (missing.length) issue('missing-field', `步骤 ${step.id} 缺少：${missing.map(({ label }) => label).join('、')}`)
  }

  const { nodeCount, reachableCount, ...graph } = readExecutionGraph(chart, nodes, issue)
  const check = { status: errors.length ? 'failed' : 'ok', nodeCount, reachableCount, edgeCount: graph.edges.length, errors }
  return checkProjectSkillRoutes({ id, title, summary, nodes, ...graph, check })
}

export function inspectProjectSkillExecutionGuides(source = '') {
  const tokens = source.includes(EXECUTION_HEADING) ? new Remarkable().parse(source, {}) : []
  const isSectionHeading = (token) =>
    token.type === 'heading_open' && token.level === 0 && token.hLevel <= 2
  const start = tokens.findIndex(
    (token, index) => isSectionHeading(token) && token.hLevel === 2 &&
      tokens[index + 1]?.content === EXECUTION_HEADING
  )
  if (start < 0) return { topics: [], errors: [{ code: 'guide-heading', message: '缺少「执行流程 / Execution Guide」章节' }] }
  const end = tokens.findIndex((token, index) => index > start && isSectionHeading(token))
  const section = tokens.slice(start + 3, end < 0 ? tokens.length : end)
  const starts = []
  for (const [index, token] of section.entries()) {
    if (token.type === 'heading_open' && token.level === 0 && token.hLevel === 3) starts.push(index)
  }
  if (!starts.length) return { topics: [], errors: [{ code: 'missing-topics', message: '执行流程章节没有专题' }] }

  const anchors = extractMarkdownAnchorIds(source)
  const topics = []
  const errors = []
  for (const [offset, index] of starts.entries()) {
    const topic = readExecutionTopic(section.slice(index, starts[offset + 1]), anchors)
    if (!topic.id) {
      for (const error of topic.check.errors) errors.push({ ...error, message: `${topic.title || '未命名专题'}：${error.message}` })
    } else if (topics.some(({ id }) => id === topic.id)) {
      errors.push({ code: 'duplicate-topic', message: `专题 ${topic.id} 的稳定标识重复` })
    } else {
      topics.push(topic)
    }
  }
  return { topics, errors }
}

export function resolveProjectSkillRoute(topic, choices = []) {
  const path = [topic.entry]
  const edges = []
  const decisions = []
  let usedChoices = 0
  let outcome
  while (!outcome) {
    const node = path.at(-1)
    const options = topic.edges.filter(({ from }) => from === node)
    if (!options.length) {
      outcome = topic.stopIds.includes(node) ? 'stop' : 'end'
      continue
    }
    const requiresChoice = options.length > 1 || Boolean(options[0].condition)
    const choice = choices[usedChoices]
    const edge = requiresChoice ? options.find(({ key }) => choice === key) : options[0]
    if (requiresChoice) decisions.push({ node, options, selected: edge?.key })
    if (!edge) {
      outcome = 'condition'
      continue
    }
    if (requiresChoice) usedChoices += 1
    if (path.includes(edge.to)) outcome = 'return'
    edges.push(edge)
    path.push(edge.to)
  }
  return { outcome, path, edges, decisions, choices: choices.slice(0, usedChoices) }
}
