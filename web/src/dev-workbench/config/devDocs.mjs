import {
  extractMarkdownHeadings,
  slugifyMarkdownHeading,
} from '../../common/components/markdown/anchors.mjs'
import { isCoreWorkbenchDocumentPath } from '../../../../scripts/docs/workbench-documents.mjs'
import { isWorkbenchImplementationLink } from '../pages/devDocsNavigation.mjs'

export { DEV_DOCS_ROUTE } from './devRoutes.mjs'

export const DEV_DOCS_HOME_PATH = 'docs/README.md'

export const PINNED_DEV_DOC_PATHS = Object.freeze([
  DEV_DOCS_HOME_PATH,
  'README.md',
  'AGENTS.md',
  'web/README.md',
  'docs/当前真源与交接顺序.md',
  'docs/engineering/文档阅读与维护规范.md',
  'docs/engineering/项目治理地图.md',
  'docs/engineering/模块实施治理.md',
  'docs/product/产品完成路线图.md',
  'docs/product/产品能力进度台账.md',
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
export const DEV_DOCS_EXPANDED_DIRS_STORAGE_KEY = 'plush_erp_dev_docs_expanded_dirs'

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
      'docs/engineering/项目治理地图.md',
      'docs/文档清单.md',
    ].includes(path)
  ) {
    return '真源'
  }
  if (path.startsWith('docs/product/')) return '产品'
  if (path.startsWith('docs/architecture/')) return '架构'
  if (path.startsWith('docs/customers/')) return '客户'
  if (path.startsWith('config/customers/')) return '客户配置'
  if (path.startsWith('docs/business/workflow/')) return 'Workflow'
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
      core: isCoreWorkbenchDocumentPath(path),
      defaultPinned: PINNED_DEV_DOC_PATHS.includes(path),
      bookmarks: moduleValue?.bookmarks || null,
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

export function normalizeDevDocsPinnedPaths(paths = [], docs = []) {
  const availablePaths = new Set(docs.map((item) => item.path))
  return [...new Set(paths)]
    .map((path) => String(path || '').trim())
    .filter((path) => path.endsWith('.md'))
    .filter((path) => availablePaths.size === 0 || availablePaths.has(path))
}

export function normalizeDevDocsSelectedPath(path = '', docs = []) {
  const selectedPath = String(path || '').trim()
  if (!selectedPath.endsWith('.md')) {
    return ''
  }
  const availablePaths = new Set(docs.map((item) => item.path))
  return availablePaths.size === 0 || availablePaths.has(selectedPath)
    ? selectedPath
    : ''
}

export function normalizeDevDocsExpandedDirKeys(keys = [], availableKeys = []) {
  const availableKeySet = new Set(availableKeys)
  return [...new Set(keys.filter((key) => availableKeySet.has(key)))]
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
          type: node.type,
          label: getDevDocsDisplayTitle(node.item.title),
          accessibleLabel: `打开文档 ${node.item.title}`,
          summary: node.item.group,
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
