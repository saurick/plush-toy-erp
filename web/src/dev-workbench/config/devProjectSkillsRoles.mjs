export const COLLABORATION_SKILL = 'plush-chat-collaboration'
export const NODE_RULES_REFERENCE = {
  path: 'docs/architecture/业务节点驱动规范.md',
  headingId: 'node-paradigm-and-formula',
  command: 'node scripts/qa/business-map.mjs --rules',
}
export const ROUTE_ENTRIES = ['Gemini 起手', 'Codex 起手']
// 档位顺序用于校验和信号条，默认值由协作 Skill 指定。
export const CHAT_EFFORTS = ['Medium', 'High', 'XHigh', 'Max', 'Pro']
const participation = ['按需', '不介入']
const effortTerms = new Set([...CHAT_EFFORTS, ...participation].map((value) => value.toLowerCase()))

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
  const defaultEffort = settings['网页默认档']
  if (!model || participation.includes(model) || !CHAT_EFFORTS.includes(defaultEffort) ||
      !settings.ChatGPT || !settings.Codex || !settings.Gemini ||
      !settings['调用边界'] || !settings['网页选档'] || !settings['联合裁定'] ||
      routeRows.length !== ROUTE_ENTRIES.length || !rows.length) return null
  const entryRoutes = routeRows.map(([entry, scope, planning, delivery, review, boundary]) => ({
    entry, scope, planning, delivery, review, boundary,
  }))
  if (entryRoutes.some(({ entry }) => !ROUTE_ENTRIES.includes(entry))) return null
  const tasks = rows.map(([name, decision, chat, category, effort, codex, gemini, start, end, evidence, recovery]) => ({
    name,
    decision,
    chat,
    category,
    effort: effort === '默认' ? defaultEffort : effort,
    codex,
    gemini,
    start,
    end,
    evidence,
    recovery,
  }))
  for (const { decision, category, effort, chat } of tasks) {
    if (!['常规', '联合'].includes(decision) || !['产品', '工程'].includes(category)) return null
    if ((effort === '不介入') !== (chat === '本地完成')) return null
    if (decision === '常规' && participation.includes(effort)) continue
    if (!CHAT_EFFORTS.includes(effort)) return null
  }
  return {
    model,
    defaultEffort,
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

// 供读者对照起手规则。切换示例不读取额度，也不改变本机委派设置。
export const roleFlowBrains = [
  { value: 'Carbon', label: 'Carbon 起手' },
  { value: 'Neon', label: 'Neon 起手' },
]

export const roleFlowModes = [
  { value: 'audit', label: '高风险与高保真（显式前置审计）' },
  { value: 'routine', label: '常规实施（审施合一）' },
  { value: 'local', label: '开关关闭 / 零额度（内部梯队降级）' },
]

export function roleFlow(mode, brain = 'Carbon') {
  const local = mode === 'local'
  const routine = mode === 'routine'
  const neon = brain === 'Neon'
  const plan = neon ? {
    id: 'plan',
    title: local ? '① 规划与编码施工' : '① 规划与高保真直出',
    hint: local ? '免套娃直出 · 脏活交 Helium' : '免套娃 · 非直办 3 步熔断',
    model: 'Neon',
    entry: local
      ? '开关关闭或额度为零，说明降级原因；Neon 直出原型与复杂逻辑'
      : '先核授权与锁，开关开启才查额度；可直接编写原型与视觉微调',
    stop: local
      ? '关闭时不查额度、不调 Codex。非直办编码连续 3 步未收口即下放，本机验证交 Helium'
      : '不跑本机脏活（DB/端口/门禁/截图交 Helium）。非直办编码连续 3 步未收口即下放',
    output: local ? '单一写入者交付原型、差异与自测结果' : '目标、高保真原型与验收条件',
  } : {
    id: 'plan',
    title: '① 规划与规格定界',
    hint: '禁写高保真 · 3 步硬熔断',
    model: 'Carbon',
    entry: local ? '开关关闭或额度为零，说明降级原因' : '先核授权与锁，开关开启才查额度',
    stop: '不写高保真、不跑本机验证。连续 3 步未收口即下放',
    output: '目标、交互规格与验收条件',
  }
  const verify = {
    id: 'verify',
    title: '⑤ 本机门禁与截图',
    hint: 'Helium · DB / 端口',
    model: 'Helium',
    entry: '授权内刷库、查服务端口、核原生门禁锁',
    stop: '不绕锁。仅清理临时过程日志，保留原件和失败证据',
    output: '门禁回执与 4K 实页图，受限标明尺寸',
  }
  const review = {
    id: 'review',
    title: '⑥ 只读终审放行',
    hint: '摘要与 4K 实页图',
    model: neon ? 'Neon' : 'Carbon',
    entry: '核对决定版本、执行轮次与实际改动，查同版门禁回执与实页图',
    stop: local
      ? '不调用 Codex，缺口退原执行者'
      : neon
        ? '重度架构/死锁未收敛提示手切 Carbon；续修重核开关和额度'
        : '续修重核开关和额度，终审不授权发布',
    output: '放行结论或原线程复验清单',
  }
  if (local && neon) {
    return {
      nodes: [plan, verify, review],
      edges: [
        ['plan', 'verify', '本机验证交接'], ['verify', 'review', '交付实证'],
        ['review', 'plan', '缺口打回同线程', 'exception'],
      ],
    }
  }
  if (local) {
    const code = {
      id: 'local',
      title: '② 内部编码施工',
      hint: 'Neon · 原型与视觉/交互微调',
      model: 'Neon / Helium',
      entry: '原写入者已退出；Neon 负责原型及视觉/交互顺滑度微调，Helium 接常规改码',
      stop: '关闭时不查额度、不调 Codex。同仓严守单一写入者，零额度例外需明确指定',
      output: '单一写入者交付差异与自测结果',
    }
    return {
      nodes: [plan, code, verify, review],
      edges: [
        ['plan', 'local', '按授权降级'], ['local', 'verify', '本机验证交接'],
        ['verify', 'review', '交付实证'], ['review', 'local', '缺口打回同线程', 'exception'],
      ],
    }
  }
  const prepare = neon ? {
    id: 'prepare',
    title: '② 检索取证',
    hint: 'Helium · 免套娃派 Neon',
    model: 'Helium',
    entry: 'Neon 已直出原型或交互规格；由 Helium 补充源码定位与复现证据',
    stop: '只读取证，不套娃再派 Neon 子代理',
    output: '源码定位、复现证据与待核假设',
  } : {
    id: 'prepare',
    title: routine ? '② 检索取证' : '② 高保真编码与取证',
    hint: routine ? 'Helium · 按需检索' : 'Neon 视觉交互 · Helium 取证',
    model: routine ? 'Helium' : 'Neon / Helium',
    entry: routine ? '按需核实入口、调用方和复现条件' : '按交互规格做原型编码及视觉/交互顺滑度微调，也可委派有额度的 Codex',
    stop: routine ? '只读取证，不增加独立审计轮次' : '原型转正式开发另核授权；同仓严守单一写入者（无 Worktree 禁双写）',
    output: routine ? '源码定位与复现证据' : '同宽原型、检索证据与待核假设',
  }
  const audit = {
    id: 'audit',
    title: routine ? '③ 首步源码对账' : '③ 施工前源码反例审计',
    hint: routine ? '审施合一 · 同线程' : '只读 · 真源与契约',
    model: 'Codex (Astra)',
    entry: routine
      ? '常规实施已获准，第一步核对现仓'
      : neon ? '高风险、新模块、迁移或 Neon 直出高保真/核心代码转开发前' : '高风险、新模块、迁移或高保真转开发前',
    stop: '开关开启、无锁且额度 > 0%。硬反例停写上报',
    output: '唯一真源、状态机、并发锁、事务一致性与共享控件反例',
  }
  const judge = {
    id: 'judge',
    title: '③′ 反例裁决',
    hint: '限 1 轮 · 分歧交负责人',
    model: neon ? 'Neon' : 'Carbon',
    entry: '硬反例附源码位置、触发条件与影响',
    stop: neon
      ? '限 1 轮，重度架构/死锁未收敛提示手切 Carbon 或交负责人裁定'
      : '限 1 轮，未收敛停写交负责人裁定',
    output: '裁决依据与同线程续发范围',
  }
  const code = {
    id: 'code',
    title: '④ 独占改码与沙箱测试',
    hint: 'write: true · 唯一写入',
    model: 'Codex (Astra)',
    entry: '无冲突或裁决已放行，主力 Astra（批量替换/补测可选低费率 Sol）',
    stop: '单一写入者。Helium codex-worker 零轮询等待。超时或重启先核轮次、进程和差异，原写入者退出后才可接手',
    output: '按文件列实际改动、已验证行为与本机待验项。已落地的改动从缺少的验证继续',
  }
  return {
    nodes: [plan, prepare, audit, judge, code, verify, review],
    edges: [
      ['plan', 'prepare', '分派'], ['prepare', 'audit', routine ? '同线程对账' : '提交核查'],
      ['audit', 'code', '无冲突放行'], ['audit', 'judge', '发现硬反例停写上报', 'exception'],
      ['judge', 'code', '裁决同线程续发', 'return'], ['code', 'verify', '沙箱外验证交接'],
      ['verify', 'review', '交付实证'], ['review', 'code', '缺口打回同线程', 'exception'],
    ],
  }
}
