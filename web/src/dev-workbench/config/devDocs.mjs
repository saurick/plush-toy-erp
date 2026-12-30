import {
  extractMarkdownHeadings,
  slugifyMarkdownHeading,
} from '../../common/components/markdown/anchors.mjs'
import { isBusinessWorkbenchDocumentPath, isCoreWorkbenchDocumentPath, mergedDocumentTargets } from '../../../../scripts/docs/workbench-documents.mjs'
import { isWorkbenchImplementationLink } from '../pages/devDocsNavigation.mjs'

export { DEV_DOCS_ROUTE } from './devRoutes.mjs'

export const DEV_DOCS_HOME_PATH = 'docs/README.md'

const maintenance = { authored: '人工维护', mixed: '混合维护', generated: '自动生成' }
const results = {
  blocked: '需修正',
  review: '待复核',
  unverified: '缺少依据',
  unchanged: '关联未变',
  unbound: '无代码比对项',
  verified: '生成内容一致',
}

export function documentSyncOptions(items) {
  return Object.entries({ ...results, ...maintenance }).map(([value, label]) => ({
    value,
    label,
    count: items.filter((item) => matchesDocumentSync(item, value)).length,
  }))
}

export function matchesDocumentSync(item, value) {
  return !item.bookmarks && (item.sync?.state === value || item.sync?.kind === value)
}

// 规范身份与实现比对分开判断，任何已登记的比对结果都要保留。
function isFormalSource(path) {
  return path === 'AGENTS.md' || path === DEV_DOCS_HOME_PATH || path === 'docs/文档清单.md' ||
    /^docs\/architecture\/README\.md$/u.test(path) ||
    /^docs\/(?:architecture|design|engineering)\/(?:.*\/)?[^/]*(?:规范|合同|约定|策略|治理|架构决策|边界|边界评审)\.md$/u.test(path) ||
    /^\.agents\/skills\/[^/]+\/SKILL\.md$/u.test(path)
}

export function documentSyncSummary(sync, path = '') {
  if (!sync) return null
  const { kind, state, reason, heading, anchor } = sync
  const formal = kind === 'authored' && isFormalSource(path)
  if (kind === 'authored' && state === 'unbound') {
    return {
      label: formal ? '正式规范真源' : '人工维护文档',
      description: formal
        ? '项目按此规范或目录核对实现与引用。标签标明文档职责，具体校验结果请查对应门禁。'
        : '正文由作者维护，没有关联代码可供自动比对。',
      issue: false,
    }
  }
  const issue = state === 'blocked' || state === 'review'
  const basis = {
    chapter: '已登记的章节缺失或不唯一，请核对章节和引用。',
    reference: '关联的实现已无法定位，请恢复来源或更正关联。',
    link: '引用的文档或章节已失效，请修正正文链接。',
    markers: '生成区标记不完整，请从正式来源重新生成。',
    output: '同一来源生成的正文被改动，请重新生成并检查差异。',
    failed: '生成检查未通过，请查看检查结果并核对生成来源。',
    changing: '检查时正文发生变化，请重新加载核对。',
    manual: state === 'verified' ? '已与共享帮助逐字比对。具体办理资格仍按业务规则核对。' : '手册与共享帮助不一致，请重新生成业务手册。',
    author: '未登记内容比对依据。可检查文档引用，正文含义仍需人工核对。',
    changed: heading ? `“${heading}”或其关联来源发生变化，请核对本节说明与实际行为。` : '关联实现发生变化，请复核受影响的说明。',
    new: '首次发现关联实现，请核对说明并记录比对基准。',
    removed: '此前关联的来源已全部移除，请确认说明是否仍然适用。',
    baseline: heading ? `仅“${heading}”及关联来源与比对基准一致，其他章节仍需人工核对。` : '关联实现与比对基准一致，未检查人工解释的业务含义。',
  }
  const target = reason === 'api' ? '接口字段与报文' : '数据字典'
  let description = basis[reason]
  if (kind === 'generated' && reason === 'changed') {
    description = '手册与共享帮助一致，但办理页面已有变动。请复核受影响的操作说明。'
  }
  if (reason === 'api' || reason === 'dictionary') {
    if (state === 'verified') {
      description = reason === 'api'
        ? '接口生成内容与核对时一致，人工解释需单独复核。'
        : '生成内容与核对时一致，实际数据库结构需按环境核实。'
    } else {
      description = `${state === 'review' ? '核对后来源或输出有变' : '没有同版核对结果'}，请重新核对${target}。`
    }
  }
  return { kind: formal ? '正式规范真源' : maintenance[kind], label: results[state], description, issue, anchor, heading }
}

export const PINNED_DEV_DOC_PATHS = Object.freeze([
  DEV_DOCS_HOME_PATH,
  'README.md',
  'AGENTS.md',
  'web/README.md',
  'docs/当前真源与交接顺序.md',
  'docs/engineering/文档阅读与维护规范.md',
  'docs/engineering/模块实施治理.md',
  'docs/engineering/testing/自动化测试策略.md',
])

const DIRECTORY_LABELS = Object.freeze({
  docs: '项目文档',
  'docs/manuals': '使用与实施手册',
  'docs/product': '产品与路线',
  'docs/business': '工厂业务规则',
  'docs/design': '交互与打印设计',
  'docs/design/ui-design': '交互设计',
  'docs/architecture': '架构与领域边界',
  'docs/engineering': '开发与交付',
  'docs/engineering/testing': '测试与验收',
  'docs/business/workflow': '工作流与协同',
  'docs/business/roles': '角色与权限',
  'docs/business/warehouse': '仓库与品质',
  'docs/business/finance': '财务',
  'docs/engineering/observability': '日志与审计',
  'docs/engineering/security': '安全与隐私',
  'docs/customers': '客户实施资料',
  server: '后端',
  'server/docs': '后端专题',
  'server/docs/database': '数据字典',
  'server/deploy': '服务端部署',
  web: '前端',
  scripts: '脚本与检查',
  deployments: '客户交付',
  config: '配置',
  'config/customers': '客户配置',
  '.agents': '工程约定',
  '.agents/skills': '项目 Skills',
})

export function getDevDocsDisplayTitle(title = '') {
  const value = String(title || '')
  // 中英对照标题保留完整检索值，导航只显示中文主标题。
  return value.replace(/^(.*[\u3400-\u9fff].*?)\s+\/\s+[A-Za-z][\x20-\x7e]*$/u, '$1')
    .replace(/^[A-Za-z][\x20-\x7e]*?\s+\/\s+(.+[\u3400-\u9fff].*)$/u, '$1')
}

export const DEV_DOCS_PINNED_STORAGE_KEY = 'plush_erp_dev_docs_pinned_paths'
export const DEV_DOCS_SELECTED_PATH_STORAGE_KEY =
  'plush_erp_dev_docs_selected_path'

export const DEV_DOCS_SEARCH_SCOPE_ALL = 'all'
export const DEV_DOCS_SEARCH_SCOPE_TITLE = 'title'

export function isDevDocsEnabled(env = import.meta.env) {
  return env?.DEV === true
}

function stripHeadingMarkdown(rawTitle = '') {
  return String(rawTitle || '')
    .replace(/\s+#+\s*$/, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim()
}

function normalizeGlobPath(modulePath = '') {
  const cleanPath = String(modulePath || '').replace(/\?.*$/, '')
  if (cleanPath === '../../../../README.md') {
    return 'README.md'
  }
  if (cleanPath === '../../../../AGENTS.md') {
    return 'AGENTS.md'
  }
  if (cleanPath === '../../../README.md') {
    return 'web/README.md'
  }
  if (cleanPath.startsWith('../../../../')) {
    return cleanPath.slice('../../../../'.length)
  }
  if (cleanPath.startsWith('../../../')) {
    return `web/${cleanPath.slice('../../../'.length)}`
  }
  return cleanPath.replace(/^\.?\//, '')
}

function fallbackTitleFromPath(path = '') {
  const segments = String(path || '')
    .split('/')
    .filter(Boolean)
  const filename = segments.at(-1) || path
  if (/^README\.md$/iu.test(filename) && segments.length > 1) {
    return `${segments.at(-2)} / README`
  }
  return String(filename || '').replace(/\.md$/iu, '')
}

export function getDevDocsTitleMetadata(source = '', path = '') {
  if (!source) return { title: fallbackTitleFromPath(path), titleAliases: [] }

  const text = String(source)
  const match = text.match(/^#\s+(.+)$/m)
  if (!match) return { title: filenameForPath(path).replace(/\.md$/iu, ''), titleAliases: [] }

  const throughTitle = text.slice(0, match.index + match[0].length)
  const [heading] = extractMarkdownHeadings(throughTitle, [1])
  return {
    title: stripHeadingMarkdown(match[1]),
    titleAliases: heading?.aliases ?? [],
  }
}

function groupForPath(path = '') {
  if (
    [
      'README.md',
      'AGENTS.md',
      'web/README.md',
      'server/README.md',
      'scripts/README.md',
    ].includes(path)
  ) {
    return '入口'
  }
  if (
    [
      'docs/README.md',
      'docs/当前真源与交接顺序.md',
      'docs/engineering/模块实施治理.md',
      'docs/文档清单.md',
    ].includes(path)
  ) {
    return '真源'
  }
  if (path.startsWith('docs/product/')) return '产品'
  if (path.startsWith('docs/architecture/')) return '架构'
  if (path.startsWith('docs/customers/')) return '客户'
  if (path.startsWith('config/customers/')) return '客户配置'
  if (path.startsWith('docs/business/warehouse/')) return '仓库'
  if (path.startsWith('docs/business/finance/')) return '财务'
  if (path.startsWith('docs/business/roles/')) return '角色'
  if (path.startsWith('docs/business/')) return '业务'
  if (path.startsWith('docs/design/')) return '设计'
  if (path.startsWith('docs/manuals/')) return '手册'
  if (path.startsWith('docs/engineering/observability/')) return '可观测'
  if (path.startsWith('docs/engineering/')) return '工程'
  if (path.startsWith('docs/')) return '文档'
  return '其他'
}

function filenameForPath(path = '') {
  return (
    String(path || '')
      .split('/')
      .pop() || path
  )
}

function normalizeModuleValue(value) {
  if (typeof value === 'string') return value
  if (typeof value?.default === 'string') return value.default
  return ''
}

function keyForPath(path = '') {
  return `doc:${String(path || '')}`
}

export function inDevDocsLibrary(doc, scope) {
  return Boolean(doc && !doc.bookmarks && (scope === 'all' || (scope === 'core' ? doc.core : doc.business)))
}

// 业务和核心是交叉范围。打开跨范围结果时，优先沿用仍包含该正文的目录。
export function libraryForDevDoc(doc, preferred = 'business') {
  if (!doc || doc.bookmarks || inDevDocsLibrary(doc, preferred)) return preferred
  return doc.core ? 'core' : 'all'
}

export function buildDevDocsItems(markdownModules = {}) {
  const defaultPinnedRank = new Map(
    PINNED_DEV_DOC_PATHS.map((path, index) => [path, index])
  )
  const byPath = new Map()

  Object.entries(markdownModules).forEach(([modulePath, moduleValue]) => {
    const path = normalizeGlobPath(modulePath)
    if (!path || byPath.has(path) || !path.endsWith('.md')) {
      return
    }
    const source = normalizeModuleValue(moduleValue)
    const loadSource =
      typeof moduleValue === 'function'
        ? moduleValue
        : moduleValue?.loadSource
    const titleMetadata = moduleValue?.title
      ? { title: moduleValue.title, titleAliases: moduleValue.titleAliases ?? [] }
      : getDevDocsTitleMetadata(source, path)
    byPath.set(path, {
      key: keyForPath(path),
      ...titleMetadata,
      filename: filenameForPath(path),
      path,
      group: groupForPath(path),
      business: !moduleValue?.bookmarks && isBusinessWorkbenchDocumentPath(path),
      core: isCoreWorkbenchDocumentPath(path),
      defaultPinned: PINNED_DEV_DOC_PATHS.includes(path),
      bookmarks: moduleValue?.bookmarks || null,
      sync: moduleValue?.sync ?? null,
      contractRole: moduleValue?.contract?.contractRole,
      roleLabel: moduleValue?.contract?.roleLabel,
      ssotHost: moduleValue?.contract?.ssotHost,
      probeCount: moduleValue?.contract?.probeCount,
      probeGroup: moduleValue?.contract?.probeGroup,
      source,
      loadSource,
    })
  })

  return [...byPath.values()].sort((left, right) => {
    const leftDefaultPinned = defaultPinnedRank.has(left.path)
    const rightDefaultPinned = defaultPinnedRank.has(right.path)
    if (leftDefaultPinned || rightDefaultPinned) {
      return (
        (defaultPinnedRank.get(left.path) ?? Number.MAX_SAFE_INTEGER) -
        (defaultPinnedRank.get(right.path) ?? Number.MAX_SAFE_INTEGER)
      )
    }
    if (left.group !== right.group) {
      return left.group.localeCompare(right.group, 'zh-Hans-CN')
    }
    return left.path.localeCompare(right.path, 'zh-Hans-CN')
  })
}

export function applyDevDocsSourceState(docs, sourceLoadState) {
  return docs.map((item) => {
    const loaded = sourceLoadState[item.path]
    if (!loaded || loaded.loadSource !== item.loadSource) return item
    if (loaded.status !== 'ready') return { ...item, sourceLoad: loaded }
    return {
      ...item,
      sourceLoad: loaded,
      source: loaded.source,
      ...getDevDocsTitleMetadata(loaded.source, item.path),
    }
  })
}

export function resolveCanonicalDevDocsPath(path = '') {
  const selectedPath = String(path || '').trim()
  if (!selectedPath.endsWith('.md')) {
    return ''
  }
  if (Object.hasOwn(mergedDocumentTargets, selectedPath)) {
    return mergedDocumentTargets[selectedPath].split('#')[0]
  }
  return selectedPath
}

export function normalizeDevDocsPinnedPaths(paths = [], docs = []) {
  const availablePaths = new Set(docs.map((item) => item.path))
  return [...new Set(
    paths
      .map((path) => resolveCanonicalDevDocsPath(path))
      .filter(Boolean)
  )].filter((path) => availablePaths.size === 0 || availablePaths.has(path))
}

export function normalizeDevDocsSelectedPath(path = '', docs = []) {
  const selectedPath = resolveCanonicalDevDocsPath(path)
  if (!selectedPath) {
    return ''
  }
  const availablePaths = new Set(docs.map((item) => item.path))
  return availablePaths.size === 0 || availablePaths.has(selectedPath)
    ? selectedPath
    : ''
}

export function getDefaultDevDocsPinnedPaths(docs = []) {
  return normalizeDevDocsPinnedPaths(PINNED_DEV_DOC_PATHS, docs)
}

export function applyDevDocsPinnedState(docs = [], pinnedPaths = []) {
  const pinnedRank = new Map(
    normalizeDevDocsPinnedPaths(pinnedPaths, docs).map((path, index) => [
      path,
      index,
    ])
  )
  return docs.map((item) => ({
    ...item,
    pinned: pinnedRank.has(item.path),
    pinnedRank: pinnedRank.get(item.path) ?? Number.MAX_SAFE_INTEGER,
  }))
}

export function sortDevDocsItemsByPinned(items = []) {
  return [...items].sort((left, right) => {
    if (left.pinned !== right.pinned) {
      return left.pinned ? -1 : 1
    }
    if (left.pinned && right.pinned) {
      return left.pinnedRank - right.pinnedRank
    }
    return 0
  })
}

export function buildDevDocsTree(items = []) {
  const root = {
    type: 'directory',
    key: 'dir:',
    name: '',
    path: '',
    children: [],
    docCount: 0,
  }

  items.forEach((item) => {
    const segments = String(item.path || '')
      .split('/')
      .filter(Boolean)
    if (segments.length === 0) {
      return
    }

    let current = root
    segments.slice(0, -1).forEach((segment, index) => {
      const dirPath = segments.slice(0, index + 1).join('/')
      let directory = current.children.find(
        (child) => child.type === 'directory' && child.path === dirPath
      )
      if (!directory) {
        const topic = DIRECTORY_LABELS[dirPath]
        directory = {
          type: 'directory',
          key: `dir:${dirPath}`,
          name: segment,
          label: topic ? `${segment}/ · ${topic}` : `${segment}/`,
          path: dirPath,
          children: [],
          docCount: 0,
        }
        current.children.push(directory)
      }
      current = directory
    })

    current.children.push({
      type: 'document',
      key: `doc:${item.path}`,
      name: item.filename || filenameForPath(item.path),
      path: item.path,
      item,
    })
  })

  function sortAndCount(node) {
    if (node.type !== 'directory') {
      return 1
    }

    node.children.sort((left, right) => {
      const leftIndex = left.type === 'document' && left.name === 'README.md'
      const rightIndex = right.type === 'document' && right.name === 'README.md'
      if (leftIndex !== rightIndex) return leftIndex ? -1 : 1
      if (left.type !== right.type) {
        return left.type === 'directory' ? -1 : 1
      }
      return left.name.localeCompare(right.name, 'zh-Hans-CN')
    })

    node.docCount = node.children.reduce(
      (total, child) => total + sortAndCount(child),
      0
    )
    return node.docCount
  }

  sortAndCount(root)
  return root.children
}

export function getDevDocsDirectoryTrail(path = '') {
  return path.split('/').filter(Boolean).map((name, index, parts) => ({
    name,
    path: parts.slice(0, index + 1).join('/'),
  }))
}

export function getDevDocsParentDirectory(path = '') {
  return path.split('/').slice(0, -1).join('/')
}

export function resolveDevDocsDirectory(tree, requestedPath) {
  if (requestedPath === null) {
    return { path: tree.find((node) => node.type === 'directory' && node.path === 'docs')?.path ?? '', unavailable: false }
  }
  let siblings = tree
  let path = ''
  for (const part of getDevDocsDirectoryTrail(requestedPath)) {
    const folder = siblings.find((node) => node.type === 'directory' && node.path === part.path)
    if (!folder) break
    path = folder.path
    siblings = folder.children
  }
  return { path, unavailable: requestedPath !== path }
}

export function buildDevDocsDirectoryGraph(tree, folder, matchingDocumentKeys) {
  const root = {
    key: 'dir:',
    path: '',
    type: 'directory',
    label: '仓库文档',
    accessibleLabel: '查看仓库根目录',
    summary: `${tree.reduce((total, node) => total + (node.docCount ?? 1), 0)} 篇`,
    shape: 'terminal',
  }
  const nodes = [root]
  const edges = []
  const expanded = new Set(getDevDocsDirectoryTrail(folder).map(({ path }) => path))

  function visit(children, parentKey, showDocuments) {
    for (const node of children) {
      if (node.type === 'directory') {
        nodes.push({
          key: node.key,
          path: node.path,
          type: node.type,
          label: `${node.label}\n${node.docCount} 篇`,
          accessibleLabel: `查看目录 ${node.path}/`,
          summary: `${node.path}/ · ${node.docCount} 篇`,
        })
      } else {
        if (!showDocuments || (matchingDocumentKeys && !matchingDocumentKeys.has(node.key))) continue
        nodes.push({
          key: node.key,
          docPath: node.item.path,
          type: node.type,
          label: getDevDocsDisplayTitle(node.item.title),
          accessibleLabel: `打开文档 ${node.item.title}`,
          summary: node.item.group,
          contractRole: node.item.contractRole,
          roleLabel: node.item.roleLabel,
          ssotHostLabel: node.item.ssotHost?.label,
          probeCount: node.item.probeCount ?? 0,
          sync: node.item.sync,
        })
      }
      edges.push({ from: parentKey, to: node.key })
      if (expanded.has(node.path)) visit(node.children, node.key, node.path === folder)
    }
  }

  visit(tree, root.key, true)
  return { nodes, edges }
}

export function filterDevDocsItems(
  items = [],
  keyword = '',
  scope = DEV_DOCS_SEARCH_SCOPE_ALL
) {
  const query = String(keyword || '')
    .trim()
    .toLowerCase()
  if (!query) {
    return items
  }
  if (isWorkbenchImplementationLink(query)) return []

  const aliasQuery = slugifyMarkdownHeading(query)
  return items.filter((item) => {
    const fields = scope === DEV_DOCS_SEARCH_SCOPE_TITLE
      ? [item.title]
      : [item.title, item.path, item.group, item.source]
    return fields.some((value) => value && String(value).toLowerCase().includes(query)) ||
      Boolean(aliasQuery && item.titleAliases?.some((alias) => alias.toLowerCase().includes(aliasQuery)))
  })
}
