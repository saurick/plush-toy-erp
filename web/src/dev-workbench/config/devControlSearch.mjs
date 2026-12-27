import { filterUsage, USAGE_LABELS } from './devComponentUsage.mjs'

const normalize = (text) => text.normalize('NFKC').toLowerCase().trim()

// 只交换明确的动作与对象，避免拆成单字后命中不相关的说明。
const actions = '上传|下载|添加|选择|预览|查看|搜索|筛选|复制|编辑|导入|导出|排序|切换|重试|清空|拖拽|移除|新建|放大|缩小|调整'
const actionFirst = new RegExp(`^(${actions})([\\p{Script=Han}]{2,})$`, 'u')
const actionLast = new RegExp(`^([\\p{Script=Han}]{2,})(${actions})$`, 'u')

export function controlSearchWords(query) {
  return normalize(query).split(/[\s、，,]+/u).filter(Boolean)
}

function alternatives(word) {
  const pair = word.match(actionFirst) ?? word.match(actionLast)
  return pair ? [word, pair[2] + pair[1]] : [word]
}

export function matchControlText(words, fields) {
  const labels = fields.filter((value) => typeof value === 'string' && value.trim())
  const normalized = labels.map(normalize)
  const hits = new Set()
  for (const word of words) {
    let index = -1
    for (const term of alternatives(word)) {
      index = normalized.findIndex((value) => value.includes(term))
      if (index !== -1) break
    }
    if (index === -1) return null
    hits.add(labels[index])
  }
  return [...hits].join(' · ')
}

function fields(topic, sampleLabels) {
  const { title, label, component, keywords, description, summary, consumer, usageRules = [], checks = [] } = topic
  return [
    title, label, component, ...(sampleLabels ?? []),
    description, summary, consumer?.title, consumer?.task,
    ...usageRules.flatMap(([item, , instruction]) => [item, instruction]), ...checks, keywords,
  ]
}

export function findControlMatches(query, topics, { primary, aliases, groups, entries, sampleLabels }) {
  const words = controlSearchWords(query)
  const exact = primary.get(words.join(''))
  const owner = exact || words.map((word) => primary.get(word)).find(Boolean)
  const group = groups.find(({ label }) => label === query.trim())
  const matches = []
  for (const topic of topics) {
    if (group && topic.directoryGroup !== group.key) continue
    if (owner && owner !== topic.key) continue
    if (!words.length || group || exact) {
      matches.push({ topic, hit: exact ? topic.component : group?.label })
      continue
    }
    const controls = [topic.component, ...topic.componentRefs].filter(Boolean)
    const related = topic.componentRefs.filter((name) => !primary.has(normalize(name)))
    const base = [
      ...fields(topic, sampleLabels[topic.key]), ...related,
      ...(aliases[topic.key] ?? '').split(' '),
      ...controls.flatMap((name) => entries[name]?.labels ?? []),
    ]
    const baseHit = matchControlText(words, base)
    if (baseHit && (aliases[topic.key] ?? '').split(' ').some((word) => normalize(word) === normalize(query))) {
      matches.push({ topic, hit: baseHit })
      continue
    }
    let match
    for (const variant of topic.variants ?? []) {
      const extra = fields(variant, sampleLabels[`${topic.key}:${variant.value}`])
      if (!words.some((word) => matchControlText([word], extra))) continue
      const hit = matchControlText(words, [...extra, ...base])
      if (hit) {
        match = { topic, variant, hit }
        break
      }
    }
    const hit = match?.hit ?? baseHit
    if (hit) matches.push(match ?? { topic, hit })
  }
  return matches
}

export function appliesToControlDevice(topic, device) {
  return device === 'all' || topic.device === 'shared' || topic.device === device
}

export function controlScope(topic) {
  return topic.device === 'shared' ? 'shared' : 'single'
}

const usageOptions = [{ value: '', label: '全部' }, ...Object.entries(USAGE_LABELS).map(([value, label]) => ({ value, label }))]
const singleDeviceLabels = { all: '单端专用', desktop: '电脑专用', mobile: '手机专用' }

export function controlCatalog(topics, config, { device, query, scope, usage }) {
  const available = topics.filter((topic) => appliesToControlDevice(topic, device)).map((topic) =>
    device === 'mobile' && topic.mobileConsumer
      ? { ...topic, consumer: topic.mobileConsumer }
      : topic.desktopVariants ? { ...topic, variants: topic.desktopVariants } : topic
  )
  const hits = findControlMatches(query, available, config)
  const usageFilter = usageOptions.find(({ value }) => value === usage)?.value ?? ''
  const candidates = filterUsage(hits, usageFilter)
  // 每组数量只受其他条件影响，选中一项后仍能看见另一项有多少样例。
  const shared = candidates.filter(({ topic }) => controlScope(topic) === 'shared').length
  const scopeOptions = [
    { value: 'shared', label: '两端通用', count: shared },
    { value: 'single', label: singleDeviceLabels[device], count: candidates.length - shared },
  ]
  const scopeFilter = scopeOptions.find(({ value }) => value === scope)?.value ?? ''
  const inScope = (topic) => !scopeFilter || controlScope(topic) === scopeFilter
  const scopedHits = hits.filter(({ topic }) => inScope(topic))
  return {
    scopeFilter,
    scopeOptions,
    usageFilter,
    topics: available.filter(inScope),
    matches: candidates.filter(({ topic }) => inScope(topic)),
    usageOptions: usageOptions.map((option) => ({ ...option, count: filterUsage(scopedHits, option.value).length })),
  }
}
