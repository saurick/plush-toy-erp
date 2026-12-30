import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ApartmentOutlined,
  FileMarkdownOutlined,
  FolderOpenOutlined,
  PushpinFilled,
  PushpinOutlined,
  VerticalAlignTopOutlined,
} from '@ant-design/icons'
import { Button, Grid, Space, Spin, Tag, Tooltip, Typography } from 'antd'
import { createPath, Link, useLocation, useNavigate } from 'react-router-dom'
import currentMarkdownModules from 'virtual:plush-workbench-documents'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SupplementalHelp from '@/common/components/help/SupplementalHelp.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented.jsx'
import FilterChip from '@/common/components/navigation/FilterChip.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import SearchInput from '@/common/components/SearchInput'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import FilterSelect from '@/common/components/select/FilterSelect.jsx'
import BusinessFilterPopover from '@/erp/components/business-list/BusinessFilterPopover.jsx'
import { extractMarkdownHeadings } from '@/common/components/markdown'
import { renderDevDocsScan } from '../components/DevDocsScan.jsx'
import WorkbenchMarkdown from '../components/WorkbenchMarkdown.jsx'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import { useDevWorkspaceNavigation } from '../components/DevPageNav.jsx'
import DevDocsLayout from '../components/DevDocsLayout.jsx'
import DevDocsContractBanner from '../components/DevDocsContractBanner.jsx'
import { insertContractBanner, renderDevDocsAtlas } from '../components/DevDocsAtlas.jsx'
import {
  DEV_DOCS_VIEW_ATLAS,
  DEV_DOCS_VIEW_SOURCE,
  analyzeDevDocsVisualAssets,
  resolveDevDocsReadingMode,
} from '../components/devDocsAtlas.mjs'
import { renderDevDocsGuide } from '../components/DevDocsGuide.jsx'
import Directory, { DirectoryGroup, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import { DevProjectDocumentNav } from '../components/DevWorkspaceDocumentNav.jsx'
import DevDocsMindmap from '../components/DevDocsMindmap.jsx'
import { WorkbenchNotice, WorkbenchToolbar } from '../components/WorkbenchPattern.jsx'
import { isDocumentReadingClick, useDevDocumentReading } from '../components/useDevDocumentReading.js'
import { DevDocumentFigureLink } from '../components/DevReadingNavigation.jsx'
import { DOCUMENT_FIGURES } from '../config/devDocumentFigures.mjs'
import { DEV_DOCS_ROUTE } from '../config/devRoutes.mjs'
import { buildDevDocsApiReading, DEV_DOCS_API_FIELDS_ID, DEV_DOCS_API_PATH } from './devDocsApiReading.mjs'
import {
  DEV_DOCS_HOME_PATH,
  DEV_DOCS_PINNED_STORAGE_KEY,
  DEV_DOCS_SEARCH_SCOPE_ALL,
  DEV_DOCS_SEARCH_SCOPE_TITLE,
  DEV_DOCS_SELECTED_PATH_STORAGE_KEY,
  applyDevDocsPinnedState,
  applyDevDocsSourceState,
  buildDevDocsItems,
  buildDevDocsTree,
  documentSyncOptions,
  documentSyncSummary,
  filterDevDocsItems,
  getDevDocsDirectoryTrail,
  getDevDocsDisplayTitle,
  getDevDocsParentDirectory,
  getDefaultDevDocsPinnedPaths,
  inDevDocsLibrary,
  libraryForDevDoc,
  matchesDocumentSync,
  normalizeDevDocsPinnedPaths,
  normalizeDevDocsSelectedPath,
  resolveDevDocsDirectory,
  sortDevDocsItemsByPinned,
} from '../config/devDocs.mjs'
import {
  buildDevDocsChapterOutline,
  focusDevDocsSection,
  buildDevDocsLocation,
  findDevDocsMarkdownAnchor,
  getMergedDocumentFallback,
  resolveDevDocsBookmark,
  resolveDevDocsMarkdownHref,
  resolveDevDocsReadingHeading,
} from './devDocsNavigation.mjs'

const { Text } = Typography
const API_CONTRACT_CHAPTER = { deepChapterId: DEV_DOCS_API_FIELDS_ID, deepSectionLevel: 4 }

const SEARCH_SCOPE_OPTIONS = Object.freeze([
  { label: '全文搜索', value: DEV_DOCS_SEARCH_SCOPE_ALL },
  { label: '仅标题', value: DEV_DOCS_SEARCH_SCOPE_TITLE },
])
const DIRECTORY_VIEW_OPTIONS = Object.freeze([
  { label: '目录结构', value: 'structure' },
  { label: '主题分类', value: 'topics' },
  { label: '真源归属', value: 'ssot' },
])

const READING_MODE_OPTIONS = Object.freeze([
  { label: <span><span className="erp-dev-docs-mode-extra">可视化</span>图谱</span>, value: DEV_DOCS_VIEW_ATLAS },
  { label: <span>原文<span className="erp-dev-docs-mode-extra">底稿</span></span>, value: DEV_DOCS_VIEW_SOURCE },
])

const LIBRARY_OPTIONS = Object.freeze([
  { label: '业务与交付', value: 'business' },
  { label: '核心文档', value: 'core' },
  { label: '全部资料', value: 'all' },
])

const LIBRARY_SWITCH_OPTIONS = LIBRARY_OPTIONS.map(({ value, label }) => ({
  value,
  label: <span className="erp-dev-docs-scope-label" data-scope={value}>{label}</span>,
}))

const CONTRACT_ROLE_OPTIONS = Object.freeze([
  { value: 'boundary-contract', label: '架构契约' },
  { value: 'host-supplement', label: '专题补充' },
  { value: 'generated-reference', label: '代码同源' },
  { value: 'customer-record', label: '客户档案' },
])

const docs = buildDevDocsItems(currentMarkdownModules)
const activeDocuments = docs.filter(({ bookmarks }) => !bookmarks)
const syncOptions = documentSyncOptions(activeDocuments)
const reviewSyncOption = syncOptions.find(({ value }) => value === 'review')
const contractRoleOptions = CONTRACT_ROLE_OPTIONS.map((option) => ({
  ...option,
  count: activeDocuments.filter((item) => item.contractRole === option.value).length,
}))
const boundaryRoleOption = contractRoleOptions.find(({ value }) => value === 'boundary-contract')

function buildDocSummaryTooltip(item) {
  const parts = [
    getDevDocsDisplayTitle(item.title),
    item.roleLabel,
    item.ssotHost?.label ? `真源：${item.ssotHost.label}` : '',
    item.probeCount > 0 ? `已登记 ${item.probeCount} 项源码探针` : '',
  ].filter(Boolean)
  return parts.join(' · ')
}

function documentSearch(search, doc) {
  const params = new URLSearchParams(search)
  if (!doc) {
    params.delete('library')
    params.delete('sync')
    params.delete('role')
    return params
  }
  if (!matchesDocumentSync(doc, params.get('sync'))) params.delete('sync')
  if (params.get('role') && doc.contractRole !== params.get('role')) params.delete('role')
  return params
}

function DocumentLabel({ doc, compact = false }) {
  const summary = documentSyncSummary(doc?.sync, doc?.path)
  if (!summary || (compact && !summary.issue)) return null
  const color = doc.sync.state === 'blocked' ? 'error' : summary.issue ? 'warning' : 'default'
  return (
    <span className="erp-dev-docs-sync" data-sync-state={doc.sync.state}>
      <Tag color={color}>
        {!compact && summary.kind && <span className="erp-dev-docs-sync__kind">{summary.kind} · </span>}
        {summary.label}
      </Tag>
    </span>
  )
}
const groupsOf = (documents) => [...new Set(documents.map(({ group }) => group))].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
const hostsOf = (documents) => [...new Set(documents.map(({ ssotHost }) => ssotHost?.label).filter(Boolean))].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
const libraryFacets = Object.fromEntries(LIBRARY_OPTIONS.map(({ value }) => {
  const items = activeDocuments.filter((doc) => inDevDocsLibrary(doc, value))
  return [value, { mapGroups: groupsOf(items), mapHosts: hostsOf(items) }]
}))

function readSelectedPathFromSearch(search = '') {
  try {
    return new URLSearchParams(search).get('path') || ''
  } catch {
    return ''
  }
}

function readHeadingIdFromHash(hash = '') {
  const rawHash = String(hash || '')
    .replace(/^#/, '')
    .trim()
  if (!rawHash) {
    return ''
  }
  try {
    return decodeURIComponent(rawHash)
  } catch {
    return rawHash
  }
}

function getHeadingScrollTop(container, headingTop) {
  return Math.max(0, Math.min(headingTop - 8, container.scrollHeight - container.clientHeight))
}

function scrollMarkdownContainerToHeading(container, headingId) {
  const anchor = headingId ? findDevDocsMarkdownAnchor(container, headingId) : null
  if (headingId && !anchor) return null

  const target = anchor?.closest('[data-markdown-anchor="heading"]') ?? anchor
  const scrollTop = target
    ? getHeadingScrollTop(
      container,
      container.scrollTop + target.getBoundingClientRect().top - container.getBoundingClientRect().top
    )
    : 0
  container.scrollTo({ top: scrollTop, behavior: 'instant' })
  return { id: target?.id, scrollTop }
}

function captureDocumentReading(container, documentPath, documentFigure) {
  return {
    documentPath,
    documentTop: container?.scrollTop ?? 0,
    documentPageTop: window.scrollY,
    documentFigure,
    documentScan: container?.querySelector('.erp-dev-scan__sections')?.dataset.kind,
  }
}

function readPinnedPaths(docs = []) {
  if (typeof window === 'undefined') {
    return getDefaultDevDocsPinnedPaths(docs)
  }

  try {
    const rawValue = window.localStorage.getItem(DEV_DOCS_PINNED_STORAGE_KEY)
    if (!rawValue) {
      return getDefaultDevDocsPinnedPaths(docs)
    }
    const parsedValue = JSON.parse(rawValue)
    return normalizeDevDocsPinnedPaths(
      Array.isArray(parsedValue) ? parsedValue : [],
      docs
    )
  } catch {
    return getDefaultDevDocsPinnedPaths(docs)
  }
}

function readSelectedKey(docs = []) {
  if (typeof window === 'undefined') {
    return docs[0]?.key || ''
  }

  try {
    const selectedPath = normalizeDevDocsSelectedPath(
      window.localStorage.getItem(DEV_DOCS_SELECTED_PATH_STORAGE_KEY),
      docs
    )
    return (
      docs.find((item) => item.path === selectedPath)?.key || docs[0]?.key || ''
    )
  } catch {
    return docs[0]?.key || ''
  }
}

function DevDocsPath({ path, onDirectory, className = '' }) {
  const trail = getDevDocsDirectoryTrail(path)
  return (
    <nav className={`erp-dev-docs-path ${className}`.trim()} aria-label="仓库路径" title={path || '仓库'}>
      <button type="button" className="erp-dev-docs-path__part" aria-current={!path ? 'location' : undefined} onClick={() => onDirectory('')}>
        仓库
      </button>
      {trail.map(({ name, path: location }) => (
        <React.Fragment key={location}>
          <span className="erp-dev-docs-path__separator" aria-hidden="true">/</span>
          <button
            type="button"
            className="erp-dev-docs-path__part"
            aria-current={location === path ? 'location' : undefined}
            onClick={() => onDirectory(location)}
          >
            {name}
          </button>
        </React.Fragment>
      ))}
    </nav>
  )
}

function DevDocsTreeNode({
  node,
  selectedDoc,
  currentDirectory,
  onSelectDirectory,
  onToggleDocPin,
  onSelectDoc,
}) {
  if (node.type === 'directory') {
    return (
      <DirectoryGroup
        className="erp-dev-docs-tree__node"
        onSelect={onSelectDirectory ? () => onSelectDirectory(node.path) : undefined}
        label={(
          <>
            <FolderOpenOutlined aria-hidden="true" />
            <span className="erp-dev-docs-tree__name">{node.label}</span>
            <span className="erp-dev-docs-tree__count">{node.docCount}</span>
          </>
        )}
        itemProps={{
          'data-dev-doc-dir': node.path,
          'aria-current': currentDirectory === node.path ? 'location' : undefined,
          title: node.path,
          className: 'erp-dev-docs-tree__row',
        }}
      >
        {node.children.map((child) => (
          <DevDocsTreeNode
            key={child.key}
            node={child}
            selectedDoc={selectedDoc}
            currentDirectory={currentDirectory}
            onSelectDirectory={onSelectDirectory}
            onToggleDocPin={onToggleDocPin}
            onSelectDoc={onSelectDoc}
          />
        ))}
      </DirectoryGroup>
    )
  }

  const active = node.item.key === selectedDoc?.key
  const pinned = Boolean(node.item.pinned)
  const probeCount = node.item.probeCount ?? 0
  return (
    <div
      data-dev-doc-key={node.item.key}
      data-contract-role={node.item.contractRole || undefined}
      className={
        active
          ? 'erp-dev-docs-tree__doc-shell erp-dev-docs-tree__doc-shell--active'
          : 'erp-dev-docs-tree__doc-shell'
      }
    >
      <DirectoryItem
        className="erp-dev-docs-tree__row erp-dev-docs-tree__doc"
        title={buildDocSummaryTooltip(node.item)}
        aria-current={active ? 'true' : undefined}
        onClick={() => onSelectDoc(node.item.key)}
      >
        <FileMarkdownOutlined />
        <span className="erp-dev-docs-tree__doc-copy">
          <span className="erp-dev-docs-tree__doc-line">
            <span className="erp-dev-docs-tree__doc-title">
              {getDevDocsDisplayTitle(node.item.title)}
            </span>
            {node.item.contractRole ? (
              <span
                className="erp-dev-docs-tree__role-dot"
                data-contract-role={node.item.contractRole}
                aria-hidden="true"
              />
            ) : null}
            {probeCount > 0 ? (
              <span className="erp-dev-docs-tree__probe" aria-hidden="true">
                {probeCount}
              </span>
            ) : null}
          </span>
          <DocumentLabel doc={node.item} compact />
        </span>
      </DirectoryItem>
      <Tooltip title={pinned ? '取消置顶' : '置顶文档'}>
        <button
          type="button"
          className={
            pinned
              ? 'erp-dev-docs-row-pin erp-dev-docs-row-pin--active'
              : 'erp-dev-docs-row-pin'
          }
          aria-label={
            pinned ? `取消置顶 ${node.item.title}` : `置顶 ${node.item.title}`
          }
          aria-pressed={pinned}
          onClick={() => onToggleDocPin(node.item)}
        >
          {pinned ? <PushpinFilled /> : <PushpinOutlined />}
        </button>
      </Tooltip>
    </div>
  )
}

function DevDocsChapterNavigation({ chapters, activeLocation, onOpenHeading }) {
  const tocRef = useRef(null)
  const currentItemId = activeLocation?.tocHeadingId || activeLocation?.chapterId

  useEffect(() => {
    const toc = tocRef.current
    if (!toc?.getClientRects().length) return
    const currentItem = toc.querySelector('[aria-current="location"]')
    if (!currentItem) {
      toc.scrollTop = 0
      return
    }

    revealChildInScrollContainer(toc, currentItem)
  }, [chapters, currentItemId])

  const tocItemProps = ({ id, title }) => ({
    className: 'erp-dev-docs-toc__item',
    'data-dev-doc-heading-id': id,
    'aria-current': id === currentItemId ? 'location' : undefined,
    title,
  })
  const renderTocHeading = (heading) => (
    <DirectoryItem {...tocItemProps(heading)} onClick={() => onOpenHeading(heading.id)}>
      <span>{getDevDocsDisplayTitle(heading.title)}</span>
    </DirectoryItem>
  )

  if (chapters.length === 0) return null

  return (
    <Directory
      className="erp-dev-docs-toc-shell"
      aria-label="文档章节"
      headerClassName="erp-dev-docs-sidebar__section-head erp-dev-docs-toc__header"
      title={<Text strong>章节目录</Text>}
    >
      <ul className="erp-directory-list erp-dev-docs-toc" ref={tocRef}>
        {chapters.map(({ heading, sections }) => sections.length ? (
          <DirectoryGroup
            key={heading.id}
            as="li"
            branchAs="ul"
            label={<span>{getDevDocsDisplayTitle(heading.title)}</span>}
            itemProps={tocItemProps(heading)}
            onSelect={() => onOpenHeading(heading.id)}
          >
            {sections.map((section) => <li key={section.id}>{renderTocHeading(section)}</li>)}
          </DirectoryGroup>
        ) : <li key={heading.id}>{renderTocHeading(heading)}</li>)}
      </ul>
    </Directory>
  )
}

export default function DevDocsPage() {
  const mobile = Grid.useBreakpoint().md === false
  const location = useLocation()
  const navigate = useNavigate()
  const reading = useDevDocumentReading()
  const inPanel = useDevWorkspaceNavigation()?.reading
  const mapReading = useRef(null)
  const mapViewport = useRef(null)
  const viewParams = new URLSearchParams(location.search)
  const mapOpen = !inPanel && viewParams.get('directory') === 'graph'
  const syncOption = !inPanel && !mapOpen && syncOptions.find(({ value }) => value === viewParams.get('sync'))
  const sync = syncOption?.value
  const roleOption = !inPanel && !mapOpen && contractRoleOptions.find(({ value }) => value === viewParams.get('role'))
  const roleFilter = roleOption?.value
  const requestedPath = readSelectedPathFromSearch(location.search)
  const querySelectedPath = normalizeDevDocsSelectedPath(requestedPath, docs)
  const requestedGroup = viewParams.get('group')
  const requestedHost = viewParams.get('host')
  const requestedFolder = viewParams.get('folder')
  const requestedLibrary = viewParams.get('library')
  const requestedDocument = activeDocuments.find(({ path }) => path === querySelectedPath)
  const openedFromFullDirectory = reading.from?.kind === 'directory' && reading.from.saved?.directory?.scope === 'all'
  const defaultLibraryScope = mapOpen || openedFromFullDirectory ? 'all' : libraryForDevDoc(requestedDocument)
  const libraryScope = Object.hasOwn(libraryFacets, requestedLibrary) ? requestedLibrary : defaultLibraryScope
  const { mapGroups, mapHosts } = libraryFacets[libraryScope]
  const mapGroupOptions = [{ value: 'all', label: '全部分类' }, ...mapGroups.map((group) => ({ value: group, label: group }))]
  const mapHostOptions = [{ value: 'all', label: '全部宿主' }, ...mapHosts.map((host) => ({ value: host, label: host }))]
  const mapHost = requestedHost ? (mapHosts.includes(requestedHost) ? requestedHost : 'all') : null
  const mapGroup = !mapHost && requestedGroup ? (mapGroups.includes(requestedGroup) ? requestedGroup : 'all') : null
  const ssotMap = mapOpen && mapHost !== null
  const structureMap = mapOpen && mapGroup === null && mapHost === null
  const navigateFilters = (params, { keyword: nextKeyword = keyword, scope = searchScope, hash = location.hash } = {}) => {
    if (mapOpen) reading.remember(captureMap())
    navigate({ pathname: location.pathname, search: params.toString(), hash }, {
      state: { ...location.state, documentReadingRestore: { search: { keyword: nextKeyword, scope } } },
      preventScrollReset: true,
    })
  }
  const changeLibraryScope = (scope) => {
    if (scope === libraryScope && !sync && !roleFilter) return
    const next = new URLSearchParams(location.search)
    next.set('library', scope)
    next.delete('sync')
    next.delete('role')
    const facets = libraryFacets[scope]
    if (mapGroup && !facets.mapGroups.includes(mapGroup)) next.set('group', 'all')
    if (mapHost && !facets.mapHosts.includes(mapHost)) next.set('host', 'all')
    if (requestedFolder && !activeDocuments.some((doc) =>
      inDevDocsLibrary(doc, scope) && doc.path.startsWith(`${requestedFolder}/`)
    )) next.delete('folder')
    navigateFilters(next)
  }
  const selectMapGroup = (group) => {
    const next = new URLSearchParams(location.search)
    if (group === mapGroup) return
    next.set('group', group)
    next.delete('host')
    const to = { pathname: location.pathname, search: next.toString(), hash: location.hash }
    if (mapGroup === 'all') {
      reading.open(to, 'directoryOverview', captureMap({ focusNode: `group:${group}` }), { keyword, scope: searchScope })
      return
    }
    navigateFilters(next)
  }
  const selectMapHost = (hostLabel) => {
    const next = new URLSearchParams(location.search)
    if (hostLabel === mapHost) return
    next.set('host', hostLabel)
    next.delete('group')
    const to = { pathname: location.pathname, search: next.toString(), hash: location.hash }
    if (mapHost === 'all') {
      reading.open(to, 'directoryOverview', captureMap({ focusNode: `host:${hostLabel}` }), { keyword, scope: searchScope })
      return
    }
    navigateFilters(next)
  }
  const showMap = (open, folder) => {
    const params = new URLSearchParams(location.search)
    if (open) {
      if (folder === undefined && reading.from?.kind === 'directory' &&
          reading.from.saved?.directory?.scope === libraryScope) {
        reading.goBack()
        return
      }
      mapReading.current = captureDocumentReading(markdownRef.current, selectedDocPath)
      params.set('directory', 'graph')
      params.delete('sync')
      params.delete('role')
      if (folder !== undefined) {
        params.set('folder', folder)
        params.delete('group')
        params.delete('host')
        if (requestedLibrary) params.set('library', libraryForDevDoc(selectedDoc, libraryScope))
      }
    } else params.delete('directory')
    navigateFilters(params)
  }
  const [sourceLoadState, setSourceLoadState] = useState({})
  const [sourceReloadToken, setSourceReloadToken] = useState(0)
  const sourceLoadRequestedRef = useRef(new Map())
  const docsWithSources = useMemo(
    () => applyDevDocsSourceState(docs, sourceLoadState),
    [sourceLoadState]
  )
  const [pinnedPaths, setPinnedPaths] = useState(() => readPinnedPaths(docs))
  const docsWithPinnedState = useMemo(
    () => applyDevDocsPinnedState(docsWithSources, pinnedPaths),
    [docsWithSources, pinnedPaths]
  )
  const [fallbackKey] = useState(() => readSelectedKey(activeDocuments.filter((doc) => inDevDocsLibrary(doc, libraryScope))))
  const requestedHeadingId = readHeadingIdFromHash(location.hash)
  const bookmarkTarget = useMemo(() => resolveDevDocsBookmark(docs, requestedPath, requestedHeadingId), [requestedPath, requestedHeadingId])
  useLayoutEffect(() => {
    if (!bookmarkTarget) return
    const mergedFallback = getMergedDocumentFallback(requestedPath)
    const search = new URLSearchParams(location.search)
    const target = activeDocuments.find((doc) => doc.path === bookmarkTarget.path)
    if (search.get('library') === 'business') search.set('library', libraryForDevDoc(target))
    navigate(buildDevDocsLocation({ pathname: location.pathname, search, ...bookmarkTarget }), {
      replace: true,
      state: {
        ...location.state,
        mergedBookmarkFallback: mergedFallback
          ? { path: bookmarkTarget.path, fallbackHeadingId: mergedFallback.headingId }
          : undefined,
      },
      preventScrollReset: true,
    })
  }, [bookmarkTarget, location.pathname, location.search, location.state, navigate, requestedPath])
  const documentUnavailable = Boolean(requestedPath && !querySelectedPath)
  const querySelectedDoc = docsWithPinnedState.find(
    (item) => item.path === querySelectedPath
  )
  const selectedKey = querySelectedDoc?.key || fallbackKey
  const directoryDocs = useMemo(
    () => docsWithPinnedState.filter((doc) => inDevDocsLibrary(doc, libraryScope)),
    [docsWithPinnedState, libraryScope]
  )
  const docTree = useMemo(
    () => buildDevDocsTree(directoryDocs),
    [directoryDocs]
  )
  const mapDirectory = resolveDevDocsDirectory(docTree, requestedFolder)
  const [search, setSearch] = useState({ keyword: '', scope: DEV_DOCS_SEARCH_SCOPE_ALL })
  const { keyword, scope: searchScope } = reading.restored?.search ?? search
  const updateSearch = (next) => {
    reading.remember({ search: next })
    setSearch(next)
  }
  const setKeyword = (value) => updateSearch({ keyword: value, scope: searchScope })
  const setSearchScope = (scope) => updateSearch({ keyword, scope })
  const captureMap = (changes) => ({
    search: { keyword, scope: searchScope },
    mapViewport: mapViewport.current?.read(),
    mapPageTop: window.scrollY,
    directory: {
      scope: libraryScope,
      treeTop: treeRef.current?.scrollTop,
      resultsTop: resultsRef.current?.scrollTop,
    },
    focusNode: undefined,
    sidebarFocus: undefined,
    ...changes,
  })
  const changeMapView = (view) => {
    const params = new URLSearchParams(location.search)
    if (view === 'topics') {
      params.set('group', 'all')
      params.delete('host')
    } else if (view === 'ssot') {
      params.set('host', 'all')
      params.delete('group')
    } else {
      params.delete('group')
      params.delete('host')
    }
    reading.remember(captureMap())
    navigate({ ...location, search: params.toString() }, {
      state: { documentReadingRestore: { search: { keyword, scope: searchScope } } },
      preventScrollReset: true,
    })
  }
  const openMapFolder = (folder, focusKey) => {
    if (folder === mapDirectory.path && !mapDirectory.unavailable) return
    const params = new URLSearchParams(location.search)
    params.set('folder', folder)
    reading.remember(captureMap({ focusNode: focusKey }))
    navigate({ ...location, search: params.toString() }, {
      state: { documentReadingRestore: { search: { keyword, scope: searchScope }, focusNode: focusKey } },
      preventScrollReset: true,
    })
  }
  const markdownRef = useRef(null)
  const [missingHeading, setMissingHeading] = useState(null)
  const headingLandingRef = useRef(null)
  const [readingHeading, setReadingHeading] = useState(null)
  const treeRef = useRef(null)
  const resultsRef = useRef(null)
  const pendingTreeRevealRef = useRef(null)
  const directoryEntryRef = useRef(null)
  const directoryRestoreRef = useRef(null)
  const trimmedKeyword = keyword.trim()
  const isSearching = trimmedKeyword.length > 0
  const matchesFacetSelection = (doc, nextSync, nextRole) => (
    Boolean(doc) &&
    !doc.bookmarks &&
    (!nextSync || matchesDocumentSync(doc, nextSync)) &&
    (!nextRole || doc.contractRole === nextRole)
  )
  const currentReadingDoc = querySelectedDoc || docsWithPinnedState.find((item) => item.key === selectedKey)
  const changeSync = (value) => {
    const params = new URLSearchParams(location.search)
    const nextSync = value || undefined
    if (nextSync) params.set('sync', nextSync)
    else params.delete('sync')
    const keepCurrent = !nextSync || matchesFacetSelection(currentReadingDoc, nextSync, roleFilter)
    if (!keepCurrent) {
      params.delete('path')
      params.delete('focus')
    }
    navigateFilters(params, { hash: keepCurrent ? location.hash : '' })
  }
  const changeRoleFilter = (value) => {
    const params = new URLSearchParams(location.search)
    const nextRole = value || undefined
    if (nextRole) params.set('role', nextRole)
    else params.delete('role')
    const keepCurrent = !nextRole || matchesFacetSelection(currentReadingDoc, sync, nextRole)
    if (!keepCurrent) {
      params.delete('path')
      params.delete('focus')
    }
    navigateFilters(params, { hash: keepCurrent ? location.hash : '' })
  }
  const clearFilters = ({ clearKeyword = false } = {}) => {
    const params = new URLSearchParams(location.search)
    params.delete('library')
    params.delete('sync')
    params.delete('role')
    // group / host 的存在表示正在看对应目录图视角，清空具体筛选项仍保留该视图。
    if (mapOpen && mapGroup) params.set('group', 'all')
    if (mapOpen && mapHost) params.set('host', 'all')
    const nextKeyword = clearKeyword ? '' : keyword
    if (clearKeyword) updateSearch({ keyword: '', scope: DEV_DOCS_SEARCH_SCOPE_ALL })
    if (params.toString() === viewParams.toString()) {
      if (!clearKeyword) setSearchScope(DEV_DOCS_SEARCH_SCOPE_ALL)
    } else {
      navigateFilters(params, { keyword: nextKeyword, scope: DEV_DOCS_SEARCH_SCOPE_ALL })
    }
  }

  const hasQuickFacet = Boolean(sync || roleFilter)
  const searchableDocs = useMemo(
    () => {
      if (sync || roleFilter) {
        return docsWithPinnedState.filter((item) => (
          (!sync || matchesDocumentSync(item, sync)) &&
          (!roleFilter || (!item.bookmarks && item.contractRole === roleFilter))
        ))
      }
      const candidates = isSearching ? docsWithPinnedState : directoryDocs
      if (mapOpen && mapGroup && mapGroup !== 'all') return candidates.filter(({ group }) => group === mapGroup)
      if (mapOpen && mapHost && mapHost !== 'all') return candidates.filter(({ ssotHost }) => ssotHost?.label === mapHost)
      return candidates
    },
    [directoryDocs, docsWithPinnedState, isSearching, mapGroup, mapHost, mapOpen, roleFilter, sync]
  )
  const visibleDocs = useMemo(
    () =>
      sortDevDocsItemsByPinned(
        filterDevDocsItems(searchableDocs, keyword, searchScope)
      ),
    [searchableDocs, keyword, searchScope]
  )
  const mapDocuments = useMemo(() => visibleDocs.filter(({ bookmarks }) => !bookmarks), [visibleDocs])
  const pinnedDocs = useMemo(
    () => sortDevDocsItemsByPinned(directoryDocs.filter((item) => item.pinned)),
    [directoryDocs]
  )
  const fullTextSearchPending =
    isSearching &&
    searchScope === DEV_DOCS_SEARCH_SCOPE_ALL &&
    searchableDocs.some((item) => !item.bookmarks && item.loadSource && !item.source && item.sourceLoad?.status !== 'error')
  const isTitleOnlySearch = searchScope === DEV_DOCS_SEARCH_SCOPE_TITLE
  const activeFilters = [
    isTitleOnlySearch && '仅标题',
    roleOption?.label,
    syncOption?.label,
    !hasQuickFacet && libraryScope !== defaultLibraryScope && LIBRARY_OPTIONS.find(({ value }) => value === libraryScope).label,
    mapOpen && mapGroup && mapGroup !== 'all' && mapGroup,
    mapOpen && mapHost && mapHost !== 'all' && mapHost,
  ].filter(Boolean)
  const emptySearchDescription = hasQuickFacet ? '当前筛选范围没有匹配文档' : isTitleOnlySearch
    ? '标题中没有匹配文档，可切换到全文搜索查路径和正文'
    : '没有匹配的文档'
  const mapSearch = useMemo(() => isSearching ? {
    keyword: trimmedKeyword,
    pending: fullTextSearchPending,
    emptyDescription: emptySearchDescription,
  } : null, [emptySearchDescription, fullTextSearchPending, isSearching, trimmedKeyword])
  const matchingBookmark = isSearching && !mapOpen && querySelectedDoc &&
    !visibleDocs.some((item) => item.key === selectedKey)
    ? visibleDocs.find((item) => item.bookmarks && resolveDevDocsBookmark(docs, item.path)?.path === querySelectedPath)
    : undefined
  const selectedDoc = documentUnavailable || bookmarkTarget ? undefined : (
    (hasQuickFacet || (isSearching && !mapOpen && !matchingBookmark) ? visibleDocs : docsWithPinnedState).find((item) => item.key === selectedKey) ||
    (isSearching || (hasQuickFacet && requestedPath) ? undefined : visibleDocs[0])
  )
  const syncSummary = documentSyncSummary(selectedDoc?.sync, selectedDoc?.path)
  const { path: selectedDocPath, source: selectedDocSource } = selectedDoc || {}
  const selectedDocPinned = Boolean(selectedDoc?.pinned)
  const selectedSourceLoadState = selectedDoc?.sourceLoad
  const apiReading = useMemo(() => (
    selectedDocPath === DEV_DOCS_API_PATH && selectedDocSource ? buildDevDocsApiReading(selectedDocSource) : null
  ), [selectedDocPath, selectedDocSource])
  const apiSection = apiReading?.byAnchor.get(requestedHeadingId) ?? apiReading?.overview
  const visualAssets = useMemo(
    () => analyzeDevDocsVisualAssets(selectedDocSource),
    [selectedDocSource]
  )
  const requestedView = viewParams.get('view') || ''
  const requestedFocusParam = viewParams.get('focus') || ''
  const { mode: readingMode, canSwitchMode } = resolveDevDocsReadingMode({
    hasVisualAssets: visualAssets.hasVisualAssets,
    requestedView,
    requestedFocus: requestedFocusParam,
    requestedHeadingId,
    isApiDoc: Boolean(apiReading),
    docPath: selectedDocPath,
  })
  const isAtlasMode = readingMode === DEV_DOCS_VIEW_ATLAS
  const headings = useMemo(
    () => apiReading?.headings ?? extractMarkdownHeadings(selectedDocSource || '', [1, 2, 3, 4, 5, 6], { includeSourceLine: true }),
    [apiReading, selectedDocSource]
  )
  const isKnownDocumentHeading = useCallback((headingId) => {
    if (!headingId) return true
    return headings.some((item) => item.id === headingId || item.aliases?.includes(headingId))
  }, [headings])
  const focusSection = requestedFocusParam || 'auto'
  const section = useMemo(() => (
    !apiReading && selectedDocSource
      ? focusDevDocsSection(selectedDocSource, headings, requestedHeadingId, focusSection) : null
  ), [apiReading, focusSection, headings, requestedHeadingId, selectedDocSource])
  const renderedSource = apiSection?.source ?? section?.source ?? selectedDocSource
  const nextSection = apiSection?.next ?? section?.next
  const titleHeadingId =
    headings[0]?.level === 1 && headings[0].title === selectedDoc?.title
      ? headings[0].id
      : ''
  const { chapters, locationByHeadingId } = useMemo(
    () => buildDevDocsChapterOutline(headings, titleHeadingId, apiReading ? API_CONTRACT_CHAPTER : undefined),
    [apiReading, headings, titleHeadingId]
  )
  const firstHeadingId = headings[0]?.id || ''
  const activeHeadingId =
    readingHeading?.path === selectedDocPath &&
    headings.some((heading) => heading.id === readingHeading.id)
      ? readingHeading.id
      : requestedHeadingId || firstHeadingId
  const atReadingTop = !requestedHeadingId &&
    (readingHeading?.path !== selectedDocPath || readingHeading?.atTop)
  const activeLocation = locationByHeadingId.get(activeHeadingId)
  const activeChapterId = activeLocation?.chapterId
  const sourceFigure = reading.from?.kind === 'figure' ? new URLSearchParams(reading.from.to.search).get('figure') : null
  const renderChapterHeading = useCallback((heading, section) => {
    const { id } = heading.props
    if (apiSection?.method && id === apiSection.heading.id) {
      return (
        <React.Fragment key={id}>
          {heading}
          <Space size={[12, 4]} wrap>
            {apiSection.domain && <a href={`#${encodeURIComponent(apiSection.domain.id)}`}>业务域规则与权限</a>}
            <a href="#鉴权规则">通用鉴权</a>
            <a href="#默认返回结构">响应与错误码</a>
          </Space>
        </React.Fragment>
      )
    }
    if (section.level === 1) {
      const displayTitle = getDevDocsDisplayTitle(section.title)
      if (displayTitle === section.title) return heading
      const aliases = React.Children.toArray(heading.props.children)
        .filter((child) => child?.props?.['data-markdown-anchor'] === 'alias')
      return React.cloneElement(heading, { title: section.title }, ...aliases, displayTitle)
    }
    const chapter = locationByHeadingId.get(id)?.chapterId === id ? React.cloneElement(heading, {
      className: 'erp-dev-docs-chapter-title',
      'data-current-section-title': id === activeChapterId ? 'true' : undefined,
    }) : heading
    const figure = DOCUMENT_FIGURES.find(({ path, anchor }) => path === selectedDocPath &&
      (anchor === id || section.aliases?.includes(anchor)))
    if (!figure || figure.key === sourceFigure) return chapter
    return (
      <React.Fragment key={id}>
        {chapter}
        <DevDocumentFigureLink
          figureKey={figure.key}
          data-document-figure={figure.key}
          capture={() => captureDocumentReading(markdownRef.current, selectedDocPath, figure.key)}
        >
          查看完整图
        </DevDocumentFigureLink>
      </React.Fragment>
    )
  }, [activeChapterId, apiSection, locationByHeadingId, selectedDocPath, sourceFigure])

  const markReadingHeading = useCallback((id, atTop) => {
    setReadingHeading((current) =>
      current?.path === selectedDocPath && current.id === id && current.atTop === atTop
        ? current
        : { path: selectedDocPath, id, atTop }
    )
  }, [selectedDocPath])

  const jumpToHeading = useCallback((headingId) => {
    const container = markdownRef.current
    if (!container) return

    const landing = scrollMarkdownContainerToHeading(container, headingId)
    if (!landing) return false

    if ((headingId || requestedPath) && window.matchMedia('(max-width: 1023px)').matches) {
      container.closest('.erp-dev-docs-reader').scrollIntoView({
        block: 'start',
        inline: 'nearest',
        behavior: 'instant',
      })
    }
    headingLandingRef.current = landing
    markReadingHeading(landing.id ?? firstHeadingId, container.scrollTop <= 1)
    return true
  }, [firstHeadingId, markReadingHeading, requestedPath])

  const openHeading = useCallback((headingId) => {
    if (!selectedDocPath) return
    jumpToHeading(headingId)
    if (requestedHeadingId === headingId) return

    navigate(buildDevDocsLocation({
      pathname: location.pathname,
      search: location.search,
      path: selectedDocPath,
      headingId,
    }), { state: location.state })
  }, [jumpToHeading, location.pathname, location.search, location.state, navigate, requestedHeadingId, selectedDocPath])

  const changeReadingMode = useCallback((nextMode) => {
    if (!selectedDocPath || nextMode === readingMode) return
    const params = new URLSearchParams(location.search)
    if (nextMode === DEV_DOCS_VIEW_ATLAS) {
      params.set('view', DEV_DOCS_VIEW_ATLAS)
      params.delete('focus')
      navigate(buildDevDocsLocation({
        pathname: location.pathname,
        search: params,
        path: selectedDocPath,
        headingId: '',
      }), { state: location.state })
      return
    }
    params.set('view', DEV_DOCS_VIEW_SOURCE)
    navigate(buildDevDocsLocation({
      pathname: location.pathname,
      search: params,
      path: selectedDocPath,
      headingId: requestedHeadingId,
    }), { state: location.state })
  }, [location.pathname, location.search, location.state, navigate, readingMode, requestedHeadingId, selectedDocPath])

  const { remember } = reading
  const buildSourceLocation = useCallback((headingId = '') => {
    const params = new URLSearchParams(location.search)
    params.set('view', DEV_DOCS_VIEW_SOURCE)
    if (!headingId) params.set('focus', 'full')
    else params.delete('focus')
    return buildDevDocsLocation({
      pathname: location.pathname,
      search: params,
      path: selectedDocPath,
      headingId,
    })
  }, [location.pathname, location.search, selectedDocPath])

  const rememberCurrentReading = useCallback((event) => {
    if (event && !isDocumentReadingClick(event)) return
    if (!selectedDocPath) return
    remember(captureDocumentReading(markdownRef.current, selectedDocPath))
  }, [remember, selectedDocPath])

  const openSourceHeading = useCallback((headingId = '') => {
    if (!selectedDocPath) return
    remember(captureDocumentReading(markdownRef.current, selectedDocPath))
    navigate(buildSourceLocation(headingId), { state: location.state })
  }, [buildSourceLocation, location.state, navigate, remember, selectedDocPath])

  const jumpAtlasSection = useCallback((headingId) => {
    if (!headingId) return
    jumpToHeading(headingId)
  }, [jumpToHeading])

  const openScanHeading = (id) => {
    openHeading(id)
    const anchor = id && markdownRef.current && findDevDocsMarkdownAnchor(markdownRef.current, id)
    if (anchor) {
      anchor.tabIndex = -1
      anchor.focus({ preventScroll: true })
    }
  }

  const savedDocument = reading.restored?.documentPath === selectedDocPath ? reading.restored : undefined
  const scanKind = savedDocument?.documentScan ?? (mapReading.current?.documentPath === selectedDocPath ? mapReading.current?.documentScan : undefined)
  const comesFromFigure = reading.from?.kind === 'figure'
  const comesFromDirectory = reading.from?.kind === 'directory'
  const savedDocumentTop = savedDocument?.documentTop
  const savedDocumentPageTop = savedDocument?.documentPageTop
  const savedDocumentFigure = savedDocument?.documentFigure
  useLayoutEffect(() => {
    if (mapOpen) return
    headingLandingRef.current = null
    const container = markdownRef.current
    const previous = mapReading.current
    mapReading.current = null
    const fromMap = previous?.documentPath === selectedDocPath ? previous : undefined
    const top = savedDocumentTop ?? fromMap?.documentTop
    const pageTop = savedDocumentPageTop ?? fromMap?.documentPageTop
    if (container && top !== undefined) {
      // 异步图表分批撑开正文。保留原始目标，不把临时页底当成恢复位置。
      headingLandingRef.current = { restoreTop: top }
      container.scrollTop = top
      window.scrollTo({ top: pageTop, behavior: 'instant' })
      const link = [...container.querySelectorAll('[data-document-figure]')]
        .find((element) => element.dataset.documentFigure === savedDocumentFigure)
      link?.focus({ preventScroll: true })
      return
    }
    const located = jumpToHeading(requestedHeadingId)
    if (located === false && isAtlasMode && requestedHeadingId && isKnownDocumentHeading(requestedHeadingId)) {
      setMissingHeading(null)
      navigate(buildSourceLocation(requestedHeadingId), {
        replace: true,
        state: location.state,
        preventScrollReset: true,
      })
      return
    }
    const missing = located === false && !isKnownDocumentHeading(requestedHeadingId)
    if (missing) {
      const mergedFallback = location.state?.mergedBookmarkFallback
      if (mergedFallback?.path === selectedDocPath) {
        const nextHeading = mergedFallback.fallbackHeadingId && isKnownDocumentHeading(mergedFallback.fallbackHeadingId)
          ? mergedFallback.fallbackHeadingId
          : ''
        setMissingHeading(null)
        navigate(buildDevDocsLocation({
          pathname: location.pathname,
          search: location.search,
          path: selectedDocPath,
          headingId: nextHeading,
        }), {
          replace: true,
          state: { ...location.state, mergedBookmarkFallback: undefined },
          preventScrollReset: true,
        })
        return
      }
    }
    setMissingHeading(missing ? { path: selectedDocPath, heading: requestedHeadingId } : null)
    if (container && comesFromFigure) {
      const anchor = findDevDocsMarkdownAnchor(container, requestedHeadingId)
      const heading = anchor?.closest('[data-markdown-anchor="heading"]') ?? anchor
      if (heading) {
        heading.tabIndex = -1
        heading.focus({ preventScroll: true })
      }
    } else if (container && comesFromDirectory) {
      const heading = container.querySelector('[data-markdown-anchor="heading"]')
      if (heading) {
        heading.tabIndex = -1
        heading.focus({ preventScroll: true })
      }
    }
  }, [buildSourceLocation, comesFromDirectory, comesFromFigure, isAtlasMode, isKnownDocumentHeading, jumpToHeading,
    location.key, location.pathname, location.search, location.state, mapOpen, navigate, readingMode,
    requestedHeadingId, savedDocumentFigure, savedDocumentPageTop, savedDocumentTop, selectedDocPath, selectedDocSource])

  useEffect(() => {
    const container = markdownRef.current
    if (!container || !renderedSource) return undefined
    const anchors = [...container.querySelectorAll('[data-markdown-anchor="heading"]')]
    const tables = [...container.querySelectorAll('table')]
    let frame
    const update = () => {
      const { top } = container.getBoundingClientRect()
      const { scrollTop } = container
      const positions = anchors
        .map((anchor) => ({
          id: anchor.id,
          top: anchor.getBoundingClientRect().top - top + scrollTop,
        }))
      const landing = headingLandingRef.current
      const target = landing?.id && positions.find((position) => position.id === landing.id)
      // Delayed content can move the heading or make more of the document scrollable.
      if (target && Math.abs(getHeadingScrollTop(container, target.top) - landing.scrollTop) > 1) {
        headingLandingRef.current = scrollMarkdownContainerToHeading(container, landing.id)
        markReadingHeading(landing.id, container.scrollTop <= 1)
        return
      }
      if (landing?.scrollTop !== undefined && Math.abs(landing.scrollTop - scrollTop) > 1) {
        headingLandingRef.current = null
      }
      const { paddingBlockStart, fontSize } = window.getComputedStyle(container)
      const readingInset = Number.parseFloat(paddingBlockStart) + Number.parseFloat(fontSize)
      const id = resolveDevDocsReadingHeading(
        positions,
        {
          scrollTop,
          clientHeight: container.clientHeight,
          scrollHeight: container.scrollHeight,
          readingInset,
        },
        headingLandingRef.current?.id
      )
      // 阅读位置只更新章节提示，不改写 URL 或增加历史记录。
      markReadingHeading(id, scrollTop <= 1)
    }
    const schedule = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(update)
    }
    const releaseLanding = () => {
      headingLandingRef.current = null
    }
    const releaseOnScrollKey = ({ key }) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Tab'].includes(key)) {
        releaseLanding()
      }
    }
    container.addEventListener('scroll', schedule, { passive: true })
    container.addEventListener('wheel', releaseLanding, { passive: true })
    container.addEventListener('pointerdown', releaseLanding, { passive: true })
    container.addEventListener('keydown', releaseOnScrollKey)
    const observer = new ResizeObserver(() => {
      const restoreTop = headingLandingRef.current?.restoreTop
      if (restoreTop !== undefined && container.scrollTop !== restoreTop) {
        container.scrollTop = restoreTop
      }
      const scrollableSet = new Set(tables.filter((table) => table.scrollWidth > table.clientWidth + 1))
      for (const table of tables) {
        if (scrollableSet.has(table)) {
          if (table.tabIndex !== 0) table.tabIndex = 0
        } else if (table.hasAttribute('tabindex')) {
          table.removeAttribute('tabindex')
        }
      }
      schedule()
    })
    observer.observe(container)
    const documentContent = container.firstElementChild
    if (documentContent) observer.observe(documentContent)
    schedule()
    return () => {
      window.cancelAnimationFrame(frame)
      container.removeEventListener('scroll', schedule)
      container.removeEventListener('wheel', releaseLanding)
      container.removeEventListener('pointerdown', releaseLanding)
      container.removeEventListener('keydown', releaseOnScrollKey)
      observer.disconnect()
    }
  }, [headings, mapOpen, markReadingHeading, readingMode, renderedSource])

  const revealDirectoryInTree = useCallback((folder) => {
    if (!folder) return
    const tree = treeRef.current
    const current = Array.from(tree?.querySelectorAll('[data-dev-doc-dir]') ?? []).find((item) => item.dataset.devDocDir === folder)
    if (current && tree.clientHeight) revealChildInScrollContainer(tree, current)
    else pendingTreeRevealRef.current = { folder }
  }, [])
  const savedDirectory = reading.restored?.directory
  const sidebarFocus = reading.restored?.sidebarFocus

  useLayoutEffect(() => {
    if (directoryEntryRef.current === location.key) return
    directoryEntryRef.current = location.key
    pendingTreeRevealRef.current = null
    directoryRestoreRef.current = null
    if (mapOpen && savedDirectory) {
      directoryRestoreRef.current = { ...savedDirectory, focus: sidebarFocus }
    } else if (structureMap) {
      revealDirectoryInTree(mapDirectory.path)
    } else if (!mapOpen && selectedDocPath && selectedDocPath !== DEV_DOCS_HOME_PATH) {
      pendingTreeRevealRef.current = { document: true }
    }
  }, [location.key, mapDirectory.path, mapOpen, revealDirectoryInTree,
    savedDirectory, selectedDocPath, sidebarFocus, structureMap])

  useLayoutEffect(() => {
    const saved = directoryRestoreRef.current
    const pending = pendingTreeRevealRef.current
    if (!saved && !pending) return undefined
    const frame = window.requestAnimationFrame(() => {
      const tree = treeRef.current
      const results = resultsRef.current
      if (saved) {
        directoryRestoreRef.current = null
        if (tree && saved.treeTop !== undefined) tree.scrollTop = saved.treeTop
        if (results && saved.resultsTop !== undefined) results.scrollTop = saved.resultsTop
        if (saved.focus) {
          const inResults = saved.focus.source === 'results'
          const region = inResults ? results : tree
          const row = Array.from(region?.querySelectorAll('[data-dev-doc-key]') ?? [])
            .find((item) => item.dataset.devDocKey === saved.focus.key)
          const target = row?.querySelector(inResults ? '.erp-dev-docs-list__open' : '.erp-dev-docs-tree__doc')
          if (region?.clientHeight) (target ?? region).focus({ preventScroll: true })
        }
      } else if (tree?.clientHeight) {
        const current = pending.document
          ? tree.querySelector('.erp-dev-docs-tree__doc[aria-current="true"]')
          : Array.from(tree.querySelectorAll('[data-dev-doc-dir]')).find((item) => item.dataset.devDocDir === pending.folder)
        if (current) revealChildInScrollContainer(tree, current)
        pendingTreeRevealRef.current = null
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [location.key, mapDirectory.path, selectedDocPath, visibleDocs])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }
    try {
      window.localStorage.setItem(
        DEV_DOCS_PINNED_STORAGE_KEY,
        JSON.stringify(normalizeDevDocsPinnedPaths(pinnedPaths, docs))
      )
    } catch {
      // 本地偏好写入失败时不影响 dev docs 主路径浏览。
    }
  }, [pinnedPaths])

  useEffect(() => {
    const searchAllSources =
      keyword.trim() && searchScope === DEV_DOCS_SEARCH_SCOPE_ALL
    const pendingDocs = searchAllSources
      ? searchableDocs.filter(({ bookmarks }) => !bookmarks)
      : [!mapOpen && selectedDoc].filter(Boolean)
    const requested = sourceLoadRequestedRef.current
    for (const item of pendingDocs) {
      const { path, loadSource } = item
      if (!loadSource || item.source || requested.get(path)?.loadSource === loadSource) {
        continue
      }
      // HMR replaces the loader for the changed Markdown file.
      const request = { loadSource }
      requested.set(path, request)
      const updateSourceLoad = (value) => {
        if (requested.get(path) !== request) return
        setSourceLoadState((current) => ({ ...current, [path]: { ...value, loadSource } }))
      }
      updateSourceLoad({ status: 'loading' })

      Promise.resolve()
        .then(() => loadSource())
        .then((value) => {
          const source =
            typeof value === 'string'
              ? value
              : typeof value?.default === 'string'
                ? value.default
                : ''
          if (!source) {
            throw new Error('文档内容为空')
          }
          updateSourceLoad({ status: 'ready', source })
        })
        .catch(() => {
          updateSourceLoad({ status: 'error', message: '文档正文加载失败，请重试' })
        })
    }
  }, [selectedDoc, mapOpen, searchableDocs, keyword, searchScope, sourceReloadToken])

  useEffect(() => {
    if (typeof window === 'undefined' || mapOpen || !selectedDoc?.path) {
      return
    }
    try {
      window.localStorage.setItem(
        DEV_DOCS_SELECTED_PATH_STORAGE_KEY,
        normalizeDevDocsSelectedPath(selectedDoc.path, docs)
      )
    } catch {
      // 当前文档偏好写入失败时不影响 dev docs 主路径浏览。
    }
  }, [mapOpen, selectedDoc?.path])

  useEffect(() => {
    // 文档分包加载期间可能已切换工具，默认文档只能补全原地址。
    if (window.location.pathname !== location.pathname || window.location.search !== location.search) return
    if (!mapOpen && !requestedPath && selectedDoc?.path) {
      navigate(
        buildDevDocsLocation({
          pathname: location.pathname,
          search: new URLSearchParams([...new URLSearchParams(location.search)].filter(([key]) =>
            ['library', 'focus', 'sync', 'role', 'view'].includes(key))),
          path: selectedDoc.path,
        }),
        { replace: true, state: location.state }
      )
    }
  }, [
    location.pathname,
    location.search,
    location.state,
    mapOpen,
    navigate,
    requestedPath,
    selectedDoc?.path,
  ])

  const resolveMarkdownHref = useCallback((href) => {
    if (href?.startsWith('#')) return href
    const target = resolveDevDocsMarkdownHref(href, selectedDocPath)
    return target ? createPath(buildDevDocsLocation(target)) : href
  }, [selectedDocPath])

  const searchForDocument = useCallback((docKey) => ({
    keyword: !isSearching || visibleDocs.some(({ key }) => key === docKey) ? keyword : '',
    scope: searchScope,
  }), [isSearching, keyword, searchScope, visibleDocs])

  useEffect(() => {
    const container = markdownRef.current
    if (!container) return undefined

    const handleMarkdownLinkClick = (event) => {
      if (!isDocumentReadingClick(event)) return
      const anchor = event.target?.closest?.('a[href]')
      if (!anchor || !container.contains(anchor) || anchor.hasAttribute('download') ||
          (anchor.target && anchor.target !== '_self')) return

      const href = anchor.getAttribute('href')
      if (href.startsWith('#')) {
        event.preventDefault()
        const targetId = readHeadingIdFromHash(href)
        if (isAtlasMode && targetId && !findDevDocsMarkdownAnchor(container, targetId)) {
          openSourceHeading(targetId)
          return
        }
        openHeading(targetId)
        return
      }
      if (!href.startsWith(`${DEV_DOCS_ROUTE}?`)) return

      const link = new URL(anchor.href)
      const path = link.searchParams.get('path')
      if (!path || link.searchParams.get('directory') === 'graph') return

      event.preventDefault()
      const headingId = readHeadingIdFromHash(link.hash)
      if (path === selectedDocPath) {
        if (isAtlasMode && headingId && !findDevDocsMarkdownAnchor(container, headingId)) {
          openSourceHeading(headingId)
          return
        }
        openHeading(headingId)
        return
      }

      const doc = docs.find((item) => item.path === path)
      const targetSearch = documentSearch(location.search, doc)
      targetSearch.delete('focus')
      targetSearch.delete('view')
      for (const [key, value] of link.searchParams) targetSearch.set(key, value)
      if (doc && !doc.bookmarks && targetSearch.has('library')) {
        targetSearch.set('library', libraryForDevDoc(doc, targetSearch.get('library')))
      }
      remember(captureDocumentReading(container, selectedDocPath))
      navigate(buildDevDocsLocation({ search: targetSearch, path, headingId }), {
        state: {
          ...(comesFromDirectory ? location.state : undefined),
          documentReadingRestore: { search: searchForDocument(doc?.key) },
        },
      })
    }

    container.addEventListener('click', handleMarkdownLinkClick)
    return () => container.removeEventListener('click', handleMarkdownLinkClick)
  }, [comesFromDirectory, isAtlasMode, location.search, location.state, mapOpen, navigate, openHeading, openSourceHeading, remember,
    searchForDocument, selectedDocPath, selectedDocSource])

  const toggleDocPin = (doc) => {
    if (!doc?.path) {
      return
    }

    setPinnedPaths((current) => {
      const normalizedCurrent = normalizeDevDocsPinnedPaths(current, docs)
      const next = normalizedCurrent.includes(doc.path)
        ? normalizedCurrent.filter((path) => path !== doc.path)
        : [doc.path, ...normalizedCurrent]
      return normalizeDevDocsPinnedPaths(next, docs)
    })
  }

  const selectDoc = (docKey, source) => {
    const doc = docsWithPinnedState.find((item) => item.key === docKey)
    if (!doc?.path) {
      return
    }
    const destinationSearch = source === 'home' ? { keyword: '', scope: searchScope } : searchForDocument(docKey)
    const targetSearch = documentSearch(location.search, source === 'home' ? null : doc)
    targetSearch.delete('directory')
    targetSearch.delete('view')
    if (isSearching && source !== 'home') targetSearch.set('focus', 'full')
    else targetSearch.delete('focus')
    if (mapOpen || targetSearch.has('library')) targetSearch.set('library', libraryForDevDoc(doc, libraryScope))
    const to = buildDevDocsLocation({ pathname: location.pathname, search: targetSearch, path: doc.path })
    if (mapOpen) {
      reading.open(to, 'directory', captureMap({
        focusNode: source === 'graph' ? docKey : undefined,
        sidebarFocus: source === 'tree' || source === 'results' ? { source, key: docKey } : undefined,
        openedDoc: docKey,
      }), destinationSearch)
      return
    }
    navigate(to, {
      state: {
        ...(comesFromDirectory ? location.state : undefined),
        documentReadingRestore: { search: destinationSearch },
      },
    })
  }

  const retrySelectedSource = () => {
    if (!selectedDoc?.path) {
      return
    }
    sourceLoadRequestedRef.current.delete(selectedDoc.path)
    setSourceLoadState((current) => {
      const next = { ...current }
      delete next[selectedDoc.path]
      return next
    })
    setSourceReloadToken((current) => current + 1)
  }

  return (
    <div className="erp-dev-docs-view">
      <DevProjectDocumentNav hidden={inPanel} mapOpen={mapOpen} onMapChange={showMap}>
        <div className="erp-dev-docs-controls" role="group" aria-label="项目文档检索">
          <SearchInput
            allowClear
            submitOnClear
            aria-label="搜索项目文档"
            value={keyword}
            placeholder={isTitleOnlySearch ? '搜索文档标题' : '搜索项目文档'}
            searchHint={
              isTitleOnlySearch
                ? '当前仅搜索文档标题，切换到全文搜索可查路径和正文'
                : '搜索标题、路径和正文'
            }
            onSearch={setKeyword}
            className="erp-dev-docs-search"
          />
          <Segmented
            aria-label="目录范围快切"
            className="erp-dev-docs-scope-switch"
            options={LIBRARY_SWITCH_OPTIONS}
            value={libraryScope}
            onChange={changeLibraryScope}
          />
          {!mapOpen && (
            <div className="erp-dev-docs-quick-filters">
              <FilterChip
                className="erp-dev-docs-quick-filter"
                selected={roleFilter === 'boundary-contract'}
                count={boundaryRoleOption?.count ?? 0}
                onClick={() => changeRoleFilter(roleFilter === 'boundary-contract' ? '' : 'boundary-contract')}
              >
                架构契约
              </FilterChip>
              <FilterChip
                className="erp-dev-docs-quick-filter"
                selected={sync === 'review'}
                count={reviewSyncOption?.count ?? 0}
                onClick={() => changeSync(sync === 'review' ? '' : 'review')}
              >
                待复核
              </FilterChip>
            </div>
          )}
          <BusinessFilterPopover count={activeFilters.length} activeLabel={activeFilters.join('、')} onClear={clearFilters}>
            <FilterChipGroup
              label="搜索方式"
              aria-label="项目文档搜索方式"
              options={SEARCH_SCOPE_OPTIONS}
              value={searchScope}
              onChange={setSearchScope}
            />
            {!mapOpen && (
              <FilterChipGroup
                label="契约角色（全库）"
                aria-label="文档契约角色"
                allowClear
                value={roleFilter}
                options={contractRoleOptions}
                onChange={changeRoleFilter}
              />
            )}
            {!mapOpen && (
              <FilterChipGroup
                label="核对状态与维护方式（全库）"
                aria-label="文档核对范围"
                allowClear
                value={sync}
                options={syncOptions}
                onChange={changeSync}
              />
            )}
            {!sync && (
              <FilterChipGroup
                label="目录范围"
                aria-label="项目文档目录范围"
                options={LIBRARY_OPTIONS}
                value={libraryScope}
                onChange={changeLibraryScope}
              />
            )}
            {mapOpen && mapGroup && (
              <FilterSelect
                label="文档分类"
                labelPlacement="stacked"
                showSearch
                optionFilterProp="label"
                allowClear={mapGroup !== 'all'}
                value={mapGroup}
                options={mapGroupOptions}
                onChange={(group) => selectMapGroup(group || 'all')}
              />
            )}
            {mapOpen && mapHost && (
              <FilterSelect
                label="真源宿主"
                labelPlacement="stacked"
                showSearch
                optionFilterProp="label"
                allowClear={mapHost !== 'all'}
                value={mapHost}
                options={mapHostOptions}
                onChange={(hostLabel) => selectMapHost(hostLabel || 'all')}
              />
            )}
          </BusinessFilterPopover>
        </div>
      </DevProjectDocumentNav>
      <DevDocsLayout readerOnly={inPanel}>
        <aside id="dev-docs-sidebar" className="erp-dev-docs-sidebar">
          {!mapOpen && !hasQuickFacet && pinnedDocs.length > 0 ? (
            <section className="erp-dev-docs-sidebar__section erp-dev-docs-pinned erp-workbench-surface">
              <h2 className="erp-dev-docs-sidebar__section-head">
                <span>
                  <PushpinOutlined className="erp-dev-docs-sidebar__section-icon" />
                  置顶文档
                </span>
              </h2>
              <div className="erp-dev-docs-pinned__list">
                {pinnedDocs.map((item) => (
                  <div
                    key={item.key}
                    data-dev-doc-pinned-key={item.key}
                    className={
                      item.key === selectedDoc?.key
                        ? 'erp-dev-docs-pinned__item erp-dev-docs-pinned__item--active'
                        : 'erp-dev-docs-pinned__item'
                    }
                  >
                    <button
                      type="button"
                      className="erp-directory-item erp-dev-docs-pinned__open"
                      title={getDevDocsDisplayTitle(item.title)}
                      aria-current={
                        item.key === selectedDoc?.key ? 'true' : undefined
                      }
                      onClick={() => selectDoc(item.key)}
                    >
                      <FileMarkdownOutlined />
                      <span className="erp-dev-docs-pinned__copy">
                        <span className="erp-dev-docs-pinned__title">
                          {getDevDocsDisplayTitle(item.title)}
                        </span>
                        <DocumentLabel doc={item} compact />
                      </span>
                    </button>
                    <Tooltip title="取消置顶">
                      <button
                        type="button"
                        className="erp-dev-docs-row-pin erp-dev-docs-row-pin--active erp-dev-docs-row-pin--pinned"
                        aria-label={`取消置顶 ${item.title}`}
                        aria-pressed
                        onClick={() => toggleDocPin(item)}
                      >
                        <PushpinFilled />
                      </button>
                    </Tooltip>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {isSearching || hasQuickFacet ? (
            <section className="erp-workbench-surface erp-dev-docs-sidebar__section erp-dev-docs-sidebar__section--results">
              <div className="erp-directory-header erp-dev-docs-sidebar__section-head">
                <Text strong>
                  {hasQuickFacet ? [roleOption?.label, syncOption?.label].filter(Boolean).join(' · ') : '搜索结果'}
                </Text>
                {isSearching && (
                  <Text type="secondary" className="erp-dev-docs-list__query" title={trimmedKeyword}>
                    “{trimmedKeyword}”
                  </Text>
                )}
                {hasQuickFacet ? <Text type="secondary">全库匹配 {visibleDocs.length} 篇</Text> : (
                  <Text type="secondary">
                    {visibleDocs.length} 条匹配 / {searchableDocs.length === docs.length ? '全库' : '当前分类'} {searchableDocs.length} 个获准入口
                    {searchableDocs.length !== docs.length && ` · 全库 ${docs.length} 个获准入口`}
                  </Text>
                )}
              </div>
              {fullTextSearchPending ? (
                <Space role="status">
                  <Spin size="small" />
                  <Text type="secondary">正在检索完整正文</Text>
                </Space>
              ) : null}
              {keyword.trim() &&
              searchScope === DEV_DOCS_SEARCH_SCOPE_ALL &&
              searchableDocs.some(
                (item) => item.sourceLoad?.status === 'error'
              ) ? (
                <Button
                  size="small"
                  onClick={() => {
                    for (const item of searchableDocs) {
                      if (item.sourceLoad?.status === 'error') {
                        sourceLoadRequestedRef.current.delete(item.path)
                      }
                    }
                    setSourceReloadToken((value) => value + 1)
                  }}
                >
                  部分正文加载失败，重新检索
                </Button>
              ) : null}
              <div ref={resultsRef} role="region" tabIndex={-1} aria-label="文档搜索结果" className={isTitleOnlySearch ? 'erp-dev-docs-list erp-dev-docs-list--titles' : 'erp-dev-docs-list'}>
                {visibleDocs.length > 0 ? (
                  visibleDocs.map((item) => (
                    <div
                      key={item.key}
                      data-dev-doc-key={item.key}
                      className={
                        item.key === (matchingBookmark?.key ?? selectedDoc?.key)
                          ? 'erp-dev-docs-list__item erp-dev-docs-list__item--active'
                          : 'erp-dev-docs-list__item'
                      }
                    >
                      <button
                        type="button"
                        className="erp-directory-item erp-dev-docs-list__open erp-directory-item--stacked"
                        title={getDevDocsDisplayTitle(item.title)}
                        aria-label={isTitleOnlySearch ? item.title : undefined}
                        aria-current={
                          item.key === (matchingBookmark?.key ?? selectedDoc?.key) ? 'true' : undefined
                        }
                        onClick={() => selectDoc(item.key, 'results')}
                      >
                        <span className="erp-dev-docs-list__title">
                          <FileMarkdownOutlined aria-hidden="true" />
                          <span className="erp-dev-docs-list__name">
                            {getDevDocsDisplayTitle(item.title)}
                          </span>
                        </span>
                        {sync && item.sync ? (
                          <span className="erp-dev-docs-list__tag">{item.group} · {documentSyncSummary(item.sync, item.path).label}</span>
                        ) : (
                          <>
                            {isTitleOnlySearch ? null : (
                              <span className="erp-dev-docs-list__tag">
                                {[item.group, item.roleLabel, item.ssotHost?.label ? `真源：${item.ssotHost.label}` : ''].filter(Boolean).join(' · ')}
                              </span>
                            )}
                            <DocumentLabel doc={item} compact />
                          </>
                        )}
                      </button>
                      <Tooltip title={item.pinned ? '取消置顶' : '置顶文档'}>
                        <button
                          type="button"
                          className={
                            item.pinned
                              ? 'erp-dev-docs-row-pin erp-dev-docs-row-pin--active'
                              : 'erp-dev-docs-row-pin'
                          }
                          aria-label={
                            item.pinned
                              ? `取消置顶 ${item.title}`
                              : `置顶 ${item.title}`
                          }
                          aria-pressed={item.pinned}
                          onClick={() => toggleDocPin(item)}
                        >
                          {item.pinned ? (
                            <PushpinFilled />
                          ) : (
                            <PushpinOutlined />
                          )}
                        </button>
                      </Tooltip>
                    </div>
                  ))
                ) : (
                  <Empty
                    description={fullTextSearchPending ? '正在检索完整正文' : emptySearchDescription}
                  />
                )}
              </div>
            </section>
          ) : null}
          <Directory
            as="section"
            className="erp-workbench-surface erp-workbench-surface--compact erp-dev-docs-sidebar__section erp-dev-docs-sidebar__section--tree"
            aria-label="文档目录"
            scopeKey={libraryScope}
            revealKey={location.key}
            headerClassName="erp-dev-docs-sidebar__section-head"
            actions={(
              <ToolbarButton
                size="small"
                onClick={() => {
                  setKeyword('')
                  selectDoc(`doc:${DEV_DOCS_HOME_PATH}`, 'home')
                }}
              >
                文档首页
              </ToolbarButton>
            )}
            title={
              <Space size={2}>
                <Text strong>文档目录</Text>
                <Text type="secondary">{directoryDocs.length} 篇</Text>
                <SupplementalHelp
                  label="收录范围"
                  placement="bottomLeft"
                  content="文档阅读默认看「业务与交付」，包括文档首页、业务、客户交付和业务使用手册。「核心文档」涵盖首页、业务、架构、设计和工程。目录图默认看「全部资料」。手动选择随视图保留，搜索覆盖所有获准文档。旧书签直达正式章节，受控资料和固定回执另查正式入口。"
                />
              </Space>
            }
          >
            <div ref={treeRef} role="region" tabIndex={-1} className="erp-directory-list erp-dev-docs-tree" aria-label="项目文档目录树">
              {docTree.map((node) => (
                <DevDocsTreeNode
                  key={node.key}
                  node={node}
                  selectedDoc={mapOpen ? undefined : selectedDoc}
                  currentDirectory={structureMap ? mapDirectory.path : undefined}
                  onSelectDirectory={structureMap ? openMapFolder : undefined}
                  onToggleDocPin={toggleDocPin}
                  onSelectDoc={(key) => selectDoc(key, 'tree')}
                />
              ))}
            </div>
          </Directory>
        </aside>

        <section className="erp-dev-docs-reader">
          {selectedDoc && !mapOpen ? (
            <WorkbenchToolbar className="erp-workbench-surface erp-workbench-surface--flush erp-dev-docs-reader__toolbar erp-dev-docs-reader__toolbar--document">
              {inPanel ? <strong>{getDevDocsDisplayTitle(selectedDoc.title)}</strong> : (
                <>
                  <Tooltip title="查看所属目录图">
                    <ToolbarButton
                      aria-label="查看所属目录图"
                      icon={<ApartmentOutlined />}
                      onClick={() => showMap(true, getDevDocsParentDirectory(selectedDoc.path))}
                    />
                  </Tooltip>
                  <DevDocsPath
                    className="erp-dev-docs-reader__path"
                    path={getDevDocsParentDirectory(selectedDoc.path)}
                    onDirectory={(folder) => {
                      revealDirectoryInTree(folder)
                    }}
                  />
                </>
              )}
              <DocumentLabel doc={selectedDoc} />
              {syncSummary && (
                <SupplementalHelp toolbar label="文档核对" content={`${[syncSummary.kind, syncSummary.label].filter(Boolean).join(' · ')}。${syncSummary.description}`} />
              )}
              <div className={`erp-dev-docs-reader__actions${mobile ? ' erp-mobile-controls erp-mobile-action-row' : ''}`}>
                {canSwitchMode && (
                  <Segmented
                    aria-label="阅读模式"
                    hierarchy="secondary"
                    size="small"
                    options={READING_MODE_OPTIONS}
                    value={readingMode}
                    onChange={changeReadingMode}
                  />
                )}
                {!isAtlasMode && !apiReading && (section || locationByHeadingId.has(activeHeadingId)) && (
                  <Segmented
                    aria-label="阅读范围"
                    hierarchy="secondary"
                    size="small"
                    options={[{ value: 'section', label: '本节' }, { value: 'full', label: '全文' }]}
                    value={section ? 'section' : 'full'}
                    onChange={(focus) => {
                      const params = new URLSearchParams(location.search)
                      params.set('focus', focus)
                      navigate(buildDevDocsLocation({
                        search: params, path: selectedDocPath, headingId: section ? requestedHeadingId : activeHeadingId,
                      }), { state: location.state })
                    }}
                  />
                )}
                <Tooltip title={selectedDocPinned ? '取消置顶' : '置顶文档'}>
                  <ToolbarButton
                    className={
                      selectedDocPinned
                        ? 'erp-dev-docs-pin-button erp-dev-docs-pin-button--active'
                        : 'erp-dev-docs-pin-button'
                    }
                    icon={
                      selectedDocPinned ? (
                        <PushpinFilled />
                      ) : (
                        <PushpinOutlined />
                      )
                    }
                    aria-label={selectedDocPinned ? '取消置顶' : '置顶文档'}
                    aria-pressed={selectedDocPinned}
                    onClick={() => toggleDocPin(selectedDoc)}
                  />
                </Tooltip>
                <ToolbarButton
                  className="erp-dev-docs-reader__top"
                  aria-label="回到顶部"
                  title="回到顶部"
                  icon={<VerticalAlignTopOutlined aria-hidden="true" />}
                  aria-current={atReadingTop ? 'location' : undefined}
                  aria-disabled={atReadingTop || undefined}
                  tabIndex={atReadingTop ? -1 : undefined}
                  onClick={() => { if (!atReadingTop) openHeading('') }}
                >
                  <span className="erp-dev-docs-reader__top-label">回到顶部</span>
                </ToolbarButton>
              </div>
            </WorkbenchToolbar>
          ) : null}

          {!mapOpen && syncSummary?.issue && (
            <WorkbenchNotice
              tone={selectedDoc.sync.state === 'blocked' ? 'error' : 'warning'}
              title={syncSummary.description}
              action={syncSummary.anchor && selectedDocSource ? (
                <ToolbarButton
                  size="small"
                  onClick={() => {
                    if (isAtlasMode && !findDevDocsMarkdownAnchor(markdownRef.current, syncSummary.anchor)) {
                      openSourceHeading(syncSummary.anchor)
                    } else {
                      openHeading(syncSummary.anchor)
                    }
                  }}
                >
                  定位章节
                </ToolbarButton>
              ) : null}
            />
          )}

          {!mapOpen && selectedDoc && missingHeading?.path === selectedDocPath && missingHeading.heading === requestedHeadingId && (
            <WorkbenchNotice tone="warning" title="原章节已不可用" action={<Button onClick={() => openHeading('')}>查看文档顶部</Button>} />
          )}

          {apiSection && !mapOpen && (
            <WorkbenchToolbar className="erp-workbench-surface erp-dev-docs-reader__toolbar">
              <AppSelect
                className="erp-dev-docs-api-method"
                aria-label="查找接口方法"
                placeholder="按名称或方法查找"
                showSearch
                optionFilterProp="label"
                options={apiReading.methods}
                value={apiSection.method ? apiSection.heading.id : undefined}
                onChange={openHeading}
              />
            </WorkbenchToolbar>
          )}

          {mapOpen ? (
            <DevDocsMindmap
              entryKey={location.key}
              documents={mapDocuments}
              group={mapGroup}
              host={mapHost}
              tree={docTree}
              directory={mapDirectory}
              navigation={<DevDocsPath path={mapDirectory.path} onDirectory={openMapFolder} />}
              viewControls={(
                <FilterChipGroup
                  aria-label="目录图视图"
                  options={DIRECTORY_VIEW_OPTIONS}
                  value={ssotMap ? 'ssot' : structureMap ? 'structure' : 'topics'}
                  onChange={changeMapView}
                />
              )}
              onOpenFolder={openMapFolder}
              onGroupSelect={selectMapGroup}
              onHostSelect={selectMapHost}
              onDocSelect={(key) => selectDoc(key, 'graph')}
              selectedKey={reading.restored?.openedDoc ?? (structureMap ? undefined : selectedDoc?.key)}
              restoreKey={reading.restored?.focusNode}
              restorePageTop={reading.restored?.mapPageTop}
              initialViewport={reading.restored?.mapViewport}
              viewportRef={mapViewport}
              search={mapSearch}
            />
          ) : (
            <div
              className="erp-dev-docs-reader__body erp-workbench-surface erp-workbench-surface--flush"
              data-reading-mode={readingMode}
            >
              {!isAtlasMode && (
                <DevDocsChapterNavigation
                  key={selectedDocPath}
                  chapters={chapters}
                  activeLocation={activeLocation}
                  onOpenHeading={openHeading}
                />
              )}

              {documentUnavailable ? (
                <div className="erp-dev-docs-markdown erp-dev-docs-reader-state">
                  <Empty description="当前控制台未收录此文档">
                    <Typography.Paragraph>核对文档路径。受控资料须凭授权在完整仓库按原路径或在对应受控存储查阅。发布与验收请查正式回执。</Typography.Paragraph>
                    <Link to={buildDevDocsLocation({ path: DEV_DOCS_HOME_PATH })}>文档首页</Link>
                  </Empty>
                </div>
              ) : selectedDoc?.source ? (
                <article className="erp-dev-docs-markdown" ref={markdownRef} data-reading-mode={readingMode}>
                  <div className="erp-dev-docs-document" data-reading-mode={readingMode}>
                    <WorkbenchMarkdown
                      key={`${selectedDocPath}:${readingMode}`}
                      source={isAtlasMode ? selectedDocSource : renderedSource}
                      headings={isAtlasMode ? headings : (apiSection?.headings ?? section?.headings ?? headings)}
                      renderHeading={renderChapterHeading}
                      resolveLinkHref={resolveMarkdownHref}
                      renderGuide={renderDevDocsGuide}
                      renderBlocks={(nodes) => {
                        const contractBanner = <DevDocsContractBanner doc={selectedDoc} />
                        if (isAtlasMode) {
                          return renderDevDocsAtlas(nodes, {
                            buildSourceLocation,
                            onRememberReading: rememberCurrentReading,
                            onJumpAtlas: jumpAtlasSection,
                            contractBanner,
                            linkState: location.state,
                          })
                        }
                        const scanned = section ? nodes : renderDevDocsScan(nodes, openScanHeading, scanKind)
                        return insertContractBanner(scanned, contractBanner)
                      }}
                      cardLists
                      documentOverviews
                      hideSkillManifest={/^\.agents\/skills\/[^/]+\/SKILL\.md$/u.test(selectedDocPath)}
                    />
                    {!isAtlasMode && (apiSection || nextSection) && (
                      <nav className="erp-dev-docs-api-adjacent" aria-label={apiSection ? '相邻接口文档章节' : '相邻文档章节'}>
                        {apiSection?.previous && <a href={`#${encodeURIComponent(apiSection.previous.id)}`}>上一节 · {apiSection.previous.title}</a>}
                        {nextSection && <a href={`#${encodeURIComponent(nextSection.id)}`}>下一节 · {nextSection.title}</a>}
                      </nav>
                    )}
                  </div>
                </article>
            ) : selectedDoc && selectedSourceLoadState?.status === 'error' ? (
              <div className="erp-dev-docs-markdown erp-dev-docs-reader-state">
                <Empty description={selectedSourceLoadState.message}>
                  <Button onClick={retrySelectedSource}>重新加载</Button>
                </Empty>
              </div>
            ) : selectedDoc ? (
              <div className="erp-dev-docs-markdown erp-dev-docs-reader-state">
                <Space direction="vertical" align="center" size="small">
                  <Spin />
                  <Typography.Text type="secondary">
                    正在加载文档正文…
                  </Typography.Text>
                </Space>
              </div>
            ) : hasQuickFacet && querySelectedDoc && !visibleDocs.some((item) => item.key === querySelectedDoc.key) ? (
              <WorkbenchNotice
                title="这篇文档已不符合当前筛选条件"
                action={<ToolbarButton onClick={() => clearFilters({ clearKeyword: true })}>清除条件查看原文</ToolbarButton>}
              />
            ) : (
              <div className="erp-dev-docs-markdown">
                <Empty description="没有匹配的文档，阅读操作已隐藏" />
              </div>
            )}
            </div>
          )}
        </section>
      </DevDocsLayout>
    </div>
  )
}
