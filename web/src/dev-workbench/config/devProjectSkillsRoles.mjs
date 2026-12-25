export const COLLABORATION_SKILL = 'plush-chat-collaboration'
export const ROLE_LEADS = ['ChatGPT', 'Codex', 'Gemini', '联合']
export const ROUTE_ENTRIES = ['Gemini 起手', 'Codex 起手']
export const CHAT_EFFORTS = ['Medium', 'High', 'XHigh', 'Max', 'Pro']
const LOCAL_LEADS = new Set(['Codex', 'Gemini'])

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
    '任务场景', '主导方', 'ChatGPT 负责', '任务类别', 'Chat 建议档', 'Codex 负责', 'Gemini 负责', '起点', '收尾', '交付依据', '遇到阻碍',
  ])
  const model = settings['网页模型']
  if (!model || model === '按需' ||
      !settings.ChatGPT || !settings.Codex || !settings.Gemini ||
      !settings['调用边界'] || !settings['网页选档'] ||
      routeRows.length !== ROUTE_ENTRIES.length || !rows.length) return null
  const entryRoutes = routeRows.map(([entry, scope, planning, delivery, review, boundary]) => ({
    entry, scope, planning, delivery, review, boundary,
  }))
  if (entryRoutes.some(({ entry }) => !ROUTE_ENTRIES.includes(entry))) return null
  const tasks = rows.map(([name, lead, chat, category, effort, codex, gemini, start, end, evidence, recovery]) => ({
    name, lead, chat, category, effort, codex, gemini, start, end, evidence, recovery,
  }))
  for (const { lead, category, effort } of tasks) {
    if (!ROLE_LEADS.includes(lead)) return null
    if (category === '按需' && LOCAL_LEADS.has(lead) && effort === '按需') continue
    if (effort === 'Pro' && (category !== '工程' || lead !== '联合')) return null
    if (!['产品', '工程'].includes(category) || !CHAT_EFFORTS.includes(effort)) return null
  }
  return {
    model,
    chatRule: settings.ChatGPT,
    codexRule: settings.Codex,
    geminiRule: settings.Gemini,
    boundaryRule: settings['调用边界'],
    webRule: settings['网页选档'],
    entryRoutes,
    tasks,
  }
}
