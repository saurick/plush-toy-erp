export const COLLABORATION_SKILL = 'plush-chat-collaboration'
export const ROLE_LEADS = ['ChatGPT', 'Codex', '联合']
export const CHAT_EFFORTS = ['Medium', 'High', 'XHigh']

// 只接受两个具名章节下的纯文本表格。缺列或重复时避免展示看似完整的分工。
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
  const rows = readTable(source, 'agent-roles', [
    '任务场景', '主导方', 'ChatGPT 负责', 'Chat 建议档', 'Codex 负责', '起点', '收尾', '交付依据', '遇到阻碍',
  ])
  if (!settings['版本基准'] || !settings.ChatGPT || !settings.Codex || !settings['网页选档'] || !rows.length) return null
  const tasks = rows.map(([name, lead, chat, effort, codex, start, end, evidence, recovery]) => ({
    name, lead, chat, effort, codex, start, end, evidence, recovery,
  }))
  if (tasks.some(({ lead, effort }) => !ROLE_LEADS.includes(lead) ||
    !(CHAT_EFFORTS.includes(effort) || (lead === 'Codex' && effort === '按需')))) return null
  return {
    model: settings['版本基准'],
    chatRule: settings.ChatGPT,
    codexRule: settings.Codex,
    webRule: settings['网页选档'],
    tasks,
  }
}
