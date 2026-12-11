import { Remarkable } from 'remarkable'
import { extractMarkdownAnchorIds } from '../../common/components/markdown/anchors.mjs'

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
  if (!direction) issue('direction', '流程图需要显式方向')
  for (const [index, original] of lines.entries()) {
    const line = original.trim()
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
    const count = edgeCounts.get(pair) || 0
    edgeCounts.set(pair, count + 1)
    const id = `SkillEdge${edges.length}`
    const key = count ? `${pair}:${count}` : pair
    if ((label && !condition) || edges.some((item) =>
      item.from === from && item.to === to && item.condition === condition
    )) {
      issue('edge-condition', `连线 ${from} → ${to} 的条件为空或重复`)
    }
    edges.push({ id, key, from, to, condition })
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
  return { id, title, summary, nodes, ...graph, check }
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

export function projectSkillConditionLabel(edge, nodes) {
  return edge.condition || nodes.find(({ id }) => id === edge.to)?.label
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
