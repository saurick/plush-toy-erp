export const COLLABORATION_SKILL = 'plush-chat-collaboration'
export const NODE_RULES_REFERENCE = {
  path: 'docs/architecture/业务节点驱动规范.md',
  headingId: 'node-paradigm-and-formula',
  command: 'node scripts/qa/business-map.mjs --rules',
}
export const ROUTE_ENTRIES = ['Gemini 起手', 'Codex 起手']
// 这里只列分工表可推荐的档位。Pro 只能由用户单次指定。
export const CHAT_EFFORTS = ['Medium', 'High', 'XHigh', 'Max']
const participation = ['按需', '不介入']
const effortTerms = new Set([...CHAT_EFFORTS, 'Pro', ...participation].map((value) => value.toLowerCase()))

export function roleColumns(view) {
  if (view === 'Gemini') return ['gemini', 'evidence', 'start', 'end']
  if (view === 'Codex') return ['codex', 'evidence', 'chat', 'effort']
  return ['codex', 'gemini', 'chat', 'effort']
}

export function filterAgentTasks({ tasks, model }, view, keyword) {
  const columns = roleColumns(view)
  const showEffort = columns.includes('effort')
  const query = keyword.trim().toLowerCase()
  const terms = query.split(/\s+/u)
  return tasks.filter((task) => {
    if (view === '联合' && task.decision !== '联合') return false
    if (!query) return true
    const web = showEffort && CHAT_EFFORTS.includes(task.effort)
    if (query === model.toLowerCase()) return web
    const text = [
      task.name, task.category, task.decision === '联合' ? '联合裁定' : '',
      ...columns.map((key) => task[key]), web ? model : '',
    ].join(' ').toLowerCase()
    // 完整档位词只核对该列，避免 High 命中 XHigh，或说明里的“不介入”命中按需任务。
    return terms.every((term) => effortTerms.has(term)
      ? showEffort && task.effort.toLowerCase() === term
      : text.includes(term))
  })
}

// 只接受具名章节下的纯文本表格。缺列或重复时避免展示看似完整的分工。
function readTable(source, anchor, headings) {
  const sections = source.split(`<a id="${anchor}"></a>`)
  if (sections.length !== 2) return []
  const section = sections[1].split(/\n<a id=|\n## /u, 1)[0]
  const tables = section.trim().split(/\r?\n\s*\r?\n/u).filter((part) => part.startsWith('|'))
  if (tables.length !== 1) return []
  const lines = tables[0].split(/\r?\n/u)
  const rows = lines.map((line) => line.trim().slice(1, -1).split('|').map((cell) => cell.trim()))
  const [headers, divider, ...records] = rows
  if (lines.some((line) => !/^\|.*\|\s*$/u.test(line)) ||
      rows.some((row) => row.length !== headings.length || row.some((cell) => !cell)) ||
      headers.some((text, index) => text !== headings[index]) ||
      !divider?.every((cell) => /^:?-{3,}:?$/u.test(cell)) ||
      new Set(records.map(([name]) => name)).size !== records.length) return []
  return records
}

export function readAgentRoles(source) {
  const settings = Object.fromEntries(readTable(source, 'chat-effort', ['协作设置', '规则']))
  const routeRows = readTable(source, 'entry-routes', [
    '起手入口', '适用场景', '规划与锁范围', '落地与测试', '审查与放行', '禁止越界',
  ])
  const rows = readTable(source, 'agent-roles', [
    '任务场景', '裁定方式', '网页协作（仅 Codex）', '任务类别', 'Chat 建议档', 'Codex 起手分工', 'Gemini 起手分工', '起点', '收尾', '交付依据', '遇到阻碍',
  ])
  const model = settings['网页模型']
  if (!model || participation.includes(model) ||
      !settings.ChatGPT || !settings.Codex || !settings.Gemini ||
      !settings['调用边界'] || !settings['网页选档'] || !settings['联合裁定'] ||
      routeRows.length !== ROUTE_ENTRIES.length || !rows.length) return null
  const entryRoutes = routeRows.map(([entry, scope, planning, delivery, review, boundary]) => ({
    entry, scope, planning, delivery, review, boundary,
  }))
  if (entryRoutes.some(({ entry }) => !ROUTE_ENTRIES.includes(entry))) return null
  const tasks = rows.map(([name, decision, chat, category, effort, codex, gemini, start, end, evidence, recovery]) => ({
    name, decision, chat, category, effort, codex, gemini, start, end, evidence, recovery,
  }))
  for (const { decision, category, effort, chat } of tasks) {
    if (!['常规', '联合'].includes(decision) || !['产品', '工程'].includes(category)) return null
    if ((effort === '不介入') !== (chat === '本地完成')) return null
    if (decision === '常规' && participation.includes(effort)) continue
    if (!CHAT_EFFORTS.includes(effort)) return null
  }
  return {
    model,
    chatRule: settings.ChatGPT,
    codexRule: settings.Codex,
    geminiRule: settings.Gemini,
    boundaryRule: settings['调用边界'],
    webRule: settings['网页选档'],
    jointRule: settings['联合裁定'],
    entryRoutes,
    tasks,
  }
}
