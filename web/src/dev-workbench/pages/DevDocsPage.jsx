import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ApartmentOutlined,
  DownOutlined,
  FileMarkdownOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  PushpinFilled,
  PushpinOutlined,
  RightOutlined,
  VerticalAlignTopOutlined,
} from '@ant-design/icons'
import { Button, Dropdown, Space, Spin, Tooltip, Typography } from 'antd'
import { createPath, Link, useLocation, useNavigate } from 'react-router-dom'
import currentMarkdownModules from 'virtual:plush-workbench-documents'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SupplementalHelp from '@/common/components/help/SupplementalHelp.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import SearchInput from '@/common/components/SearchInput'
import AppSelect from '@/common/components/select/AppSelect.jsx'
import FilterSelect from '@/common/components/select/FilterSelect.jsx'
import { extractMarkdownHeadings } from '@/common/components/markdown'
import { renderDevDocsScan } from '../components/DevDocsScan.jsx'
import WorkbenchMarkdown from '../components/WorkbenchMarkdown.jsx'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import { downloadBlob } from '@/common/utils/downloadBlob.mjs'
import DevDocsLayout from '../components/DevDocsLayout.jsx'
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
  DEV_DOCS_EXPANDED_DIRS_STORAGE_KEY,
  DEV_DOCS_HOME_PATH,
  DEV_DOCS_PINNED_STORAGE_KEY,
  DEV_DOCS_SEARCH_SCOPE_ALL,
  DEV_DOCS_SEARCH_SCOPE_TITLE,
  DEV_DOCS_SELECTED_PATH_STORAGE_KEY,
  applyDevDocsPinnedState,
  applyDevDocsSourceState,
  buildDevDocsItems,
  buildDevDocsTree,
  filterDevDocsItems,
  getDevDocsDirectoryTrail,
  getDevDocsDisplayTitle,
  getDevDocsParentDirectory,
  getDefaultDevDocsPinnedPaths,
  normalizeDevDocsExpandedDirKeys,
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
  resolveDevDocsBookmark,
  resolveDevDocsMarkdownHref,
  resolveDevDocsReadingHeading,
} from './devDocsNavigation.mjs'

const { Text } = Typography
const API_CONTRACT_CHAPTER = { deepChapterId: DEV_DOCS_API_FIELDS_ID, deepSectionLevel: 4 }

function compactFilterLabel(shortLabel, fullLabel) {
  return <><span aria-hidden="true">{shortLabel}</span><span className="sr-only">{fullLabel}</span></>
}

const SEARCH_SCOPE_OPTIONS = Object.freeze([
  { label: compactFilterLabel('全文', '全文搜索'), value: DEV_DOCS_SEARCH_SCOPE_ALL },
  { label: compactFilterLabel('标题', '仅标题'), value: DEV_DOCS_SEARCH_SCOPE_TITLE },
])
const DIRECTORY_VIEW_OPTIONS = Object.freeze([
  { label: '目录结构', value: 'structure' },
  { label: '主题分类', value: 'topics' },
])

const LIBRARY_OPTIONS = Object.freeze([
  { label: compactFilterLabel('核心', '核心文档'), value: 'core' },
  { label: compactFilterLabel('全部', '全部资料'), value: 'all' },
])

const docs = buildDevDocsItems(currentMarkdownModules)
const activeDocuments = docs.filter(({ bookmarks }) => !bookmarks)
const groupsOf = (documents) => [...new Set(documents.map(({ group }) => group))].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
const allMapGroups = groupsOf(activeDocuments)
const coreMapGroups = groupsOf(activeDocuments.filter(({ core }) => core))

function collectDirectoryKeys(nodes) {
  return nodes.flatMap((node) => node.type === 'directory'
    ? [node.key, ...collectDirectoryKeys(node.children)]
    : [])
}

const availableDirectoryKeys = collectDirectoryKeys(buildDevDocsTree(activeDocuments))

function readExpandedDirectories() {
  if (typeof window !== 'undefined') {
    try {
      const keys = JSON.parse(window.localStorage.getItem(DEV_DOCS_EXPANDED_DIRS_STORAGE_KEY))
      if (Array.isArray(keys)) {
        return new Set(normalizeDevDocsExpandedDirKeys(keys, availableDirectoryKeys))
      }
    } catch {
      // 读取偏好失败时打开项目文档目录。
    }
  }
  return new Set(normalizeDevDocsExpandedDirKeys(['dir:docs'], availableDirectoryKeys))
}

function toggleDirectoryKey(keys, key) {
  const next = new Set(keys)
  if (!next.delete(key)) next.add(key)
  return next
}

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
  expandedDirectories,
  onToggleDirectory,
  onToggleDocPin,
  onSelectDoc,
}) {
  if (node.type === 'directory') {
    const expanded = expandedDirectories.has(node.key)
    return (
      <DirectoryGroup
        className="erp-dev-docs-tree__node"
        expanded={expanded}
        onToggle={() => onToggleDirectory(node)}
        label={(
          <>
            {expanded ? <FolderOpenOutlined aria-hidden="true" /> : <FolderOutlined aria-hidden="true" />}
            <span className="erp-dev-docs-tree__name">{node.label}</span>
            <span className="erp-dev-docs-tree__count">{node.docCount}</span>
          </>
        )}
        itemProps={{
          'data-dev-doc-dir': node.path,
          'aria-current': currentDirectory === node.path || (!expanded && selectedDoc?.path.startsWith(`${node.path}/`)) ? 'location' : undefined,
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
            expandedDirectories={expandedDirectories}
            onToggleDirectory={onToggleDirectory}
            onToggleDocPin={onToggleDocPin}
            onSelectDoc={onSelectDoc}
          />
        ))}
      </DirectoryGroup>
    )
  }

  const active = node.item.key === selectedDoc?.key
  const pinned = Boolean(node.item.pinned)
  return (
    <div
      data-dev-doc-key={node.item.key}
      className={
        active
          ? 'erp-dev-docs-tree__doc-shell erp-dev-docs-tree__doc-shell--active'
          : 'erp-dev-docs-tree__doc-shell'
      }
    >
      <DirectoryItem
        className="erp-dev-docs-tree__row erp-dev-docs-tree__doc"
        title={getDevDocsDisplayTitle(node.item.title)}
        aria-current={active ? 'true' : undefined}
        onClick={() => onSelectDoc(node.item.key)}
      >
        <FileMarkdownOutlined />
        <span className="erp-dev-docs-tree__doc-copy">
          <span className="erp-dev-docs-tree__doc-title">
            {getDevDocsDisplayTitle(node.item.title)}
          </span>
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

function DevDocsChapterNavigation({ chapters, activeLocation, requestedLocation, onOpenHeading }) {
  const tocRef = useRef(null)
  const compactToggle = useRef(null)
  const tocId = useId()
  const [compactOpen, setCompactOpen] = useState(false)
  const [expandedChapters, setExpandedChapters] = useState(() => new Set())
  const firstChapter = chapters.find(({ sections }) => sections.length > 0)?.heading.id
  const { chapterId, tocHeadingId } = activeLocation ?? {}
  const currentItemId = expandedChapters.has(chapterId) ? tocHeadingId : chapterId

  useLayoutEffect(() => {
    const chapterToReveal = requestedLocation?.chapterId || firstChapter
    if (!chapterToReveal) return
    setExpandedChapters((current) => current.has(chapterToReveal)
      ? current : new Set([...current, chapterToReveal]))
  }, [firstChapter, requestedLocation])

  useEffect(() => {
    const toc = tocRef.current
    if (!toc?.getClientRects().length) return
    const currentItem = toc.querySelector('[aria-current="location"]')
    if (!currentItem) {
      toc.scrollTop = 0
      return
    }

    revealChildInScrollContainer(toc, currentItem)
  }, [chapters, compactOpen, currentItemId, expandedChapters])

  const closeCompactDirectory = () => {
    if (!compactToggle.current?.getClientRects().length) return
    setCompactOpen(false)
    compactToggle.current.focus({ preventScroll: true })
  }

  const tocItemProps = ({ id, title }) => ({
    className: 'erp-dev-docs-toc__item',
    'data-dev-doc-heading-id': id,
    'aria-current': id === currentItemId ? 'location' : undefined,
    title,
  })
  const renderTocHeading = (heading, { chapterStart = false } = {}) => {
    const title = getDevDocsDisplayTitle(heading.title)
    const props = chapterStart
      ? { ...tocItemProps(heading), 'aria-label': `本章开头 · ${title}` }
      : tocItemProps(heading)
    return (
      <DirectoryItem
        {...props}
        onClick={() => {
          closeCompactDirectory()
          onOpenHeading(heading.id)
        }}
      >
        <span>{chapterStart ? '本章开头' : title}</span>
      </DirectoryItem>
    )
  }

  if (chapters.length === 0) return null

  return (
    <Directory
      className="erp-dev-docs-toc-shell"
      data-compact-open={compactOpen || undefined}
      aria-label="文档章节"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && compactOpen && compactToggle.current?.getClientRects().length) {
          event.preventDefault()
          closeCompactDirectory()
        }
      }}
      headerClassName="erp-dev-docs-sidebar__section-head erp-dev-docs-toc__header"
      title={(
        <>
          <Text strong className="erp-dev-docs-toc__title">章节目录</Text>
          <Button
            ref={compactToggle}
            type="text"
            icon={compactOpen ? <DownOutlined aria-hidden="true" /> : <RightOutlined aria-hidden="true" />}
            className="erp-dev-docs-toc__compact-toggle"
            aria-expanded={compactOpen}
            aria-controls={tocId}
            onClick={() => setCompactOpen((current) => !current)}
          >
            章节目录
          </Button>
        </>
      )}
    >
      <ul id={tocId} className="erp-directory-list erp-dev-docs-toc" ref={tocRef}>
        {chapters.map(({ heading, sections }) => sections.length ? (
          <DirectoryGroup
            key={heading.id}
            as="li"
            branchAs="ul"
            label={<span>{getDevDocsDisplayTitle(heading.title)}</span>}
            expanded={expandedChapters.has(heading.id)}
            onToggle={() => setExpandedChapters((current) => toggleDirectoryKey(current, heading.id))}
            itemProps={{
              ...tocItemProps(heading),
              'aria-current': !expandedChapters.has(heading.id) && currentItemId === heading.id ? 'location' : undefined,
            }}
          >
            <li>{renderTocHeading(heading, { chapterStart: true })}</li>
            {sections.map((section) => <li key={section.id}>{renderTocHeading(section)}</li>)}
          </DirectoryGroup>
        ) : <li key={heading.id}>{renderTocHeading(heading)}</li>)}
      </ul>
    </Directory>
  )
}

export default function DevDocsPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const reading = useDevDocumentReading()
  const [directoryOpen, setDirectoryOpen] = useState(false)
  const mapReading = useRef(null)
  const mapViewport = useRef(null)
  const viewParams = new URLSearchParams(location.search)
  const mapOpen = viewParams.get('directory') === 'graph'
  const requestedPath = readSelectedPathFromSearch(location.search)
  const querySelectedPath = normalizeDevDocsSelectedPath(requestedPath, docs)
  const requestedGroup = viewParams.get('group')
  const requestedFolder = viewParams.get('folder')
  const requestedLibrary = viewParams.get('library')
  const referenceDocument = !mapOpen && activeDocuments.some(({ path, core }) => path === querySelectedPath && !core)
  const openedFromFullDirectory = reading.from?.kind === 'directory' && reading.from.saved?.directory?.scope === 'all'
  const libraryScope = requestedLibrary === 'all' || (requestedLibrary !== 'core' && (
    referenceDocument || mapOpen || openedFromFullDirectory
  )) ? 'all' : 'core'
  const mapGroups = libraryScope === 'all' ? allMapGroups : coreMapGroups
  const mapGroupOptions = [{ value: 'all', label: '全部分类' }, ...mapGroups.map((group) => ({ value: group, label: group }))]
  const mapGroup = requestedGroup ? (mapGroups.includes(requestedGroup) ? requestedGroup : 'all') : null
  const structureMap = mapOpen && mapGroup === null
  const changeLibraryScope = (scope) => {
    if (scope === libraryScope) return
    const next = new URLSearchParams(location.search)
    next.set('library', scope)
    if (scope === 'core' && mapGroup && !coreMapGroups.includes(mapGroup)) next.set('group', 'all')
    if (mapOpen) reading.remember(captureMap())
    navigate({ pathname: location.pathname, search: next.toString(), hash: location.hash }, {
      state: { ...location.state, documentReadingRestore: { search: { keyword, scope: searchScope } } },
      preventScrollReset: true,
    })
  }
  const selectMapGroup = (group) => {
    const next = new URLSearchParams(location.search)
    if (group === mapGroup) return
    next.set('group', group)
    const to = { pathname: location.pathname, search: next.toString(), hash: location.hash }
    if (mapGroup === 'all') {
      reading.open(to, 'directoryOverview', captureMap({ focusNode: `group:${group}` }), { keyword, scope: searchScope })
      return
    }
    reading.remember(captureMap())
    navigate(to, {
      state: { ...location.state, documentReadingRestore: { search: { keyword, scope: searchScope } } },
      preventScrollReset: true,
    })
  }
  const showMap = (open, folder) => {
    const params = new URLSearchParams(location.search)
    if (open) {
      if (folder === undefined && reading.from?.kind === 'directory') {
        reading.goBack()
        return
      }
      mapReading.current = captureDocumentReading(markdownRef.current, selectedDocPath)
      params.set('directory', 'graph')
      if (folder !== undefined) {
        params.set('folder', folder)
        params.delete('group')
        if (!selectedDoc?.core) params.set('library', 'all')
      }
    } else {
      reading.remember(captureMap())
      params.delete('directory')
    }
    navigate({ ...location, search: params.toString() }, { preventScrollReset: true })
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
  const [fallbackKey] = useState(() => readSelectedKey(docs))
  const requestedHeadingId = readHeadingIdFromHash(location.hash)
  const bookmarkTarget = useMemo(() => resolveDevDocsBookmark(docs, requestedPath, requestedHeadingId), [requestedPath, requestedHeadingId])
  useLayoutEffect(() => {
    if (!bookmarkTarget) return
    navigate(buildDevDocsLocation({ pathname: location.pathname, search: location.search, ...bookmarkTarget }), {
      replace: true,
      state: location.state,
      preventScrollReset: true,
    })
  }, [bookmarkTarget, location.pathname, location.search, location.state, navigate])
  const documentUnavailable = Boolean(requestedPath && !querySelectedPath)
  const querySelectedDoc = docsWithPinnedState.find(
    (item) => item.path === querySelectedPath
  )
  const selectedKey = querySelectedDoc?.key || fallbackKey
  const directoryDocs = useMemo(
    () => docsWithPinnedState.filter(({ core, bookmarks }) => !bookmarks && (libraryScope === 'all' || core)),
    [docsWithPinnedState, libraryScope]
  )
  const docTree = useMemo(
    () => buildDevDocsTree(directoryDocs),
    [directoryDocs]
  )
  const mapDirectory = resolveDevDocsDirectory(docTree, requestedFolder)
  const directoryKeys = useMemo(() => collectDirectoryKeys(docTree), [docTree])
  const [expandedDirectories, setExpandedDirectories] = useState(readExpandedDirectories)
  const toggleDirectory = (node) => {
    if (structureMap) {
      if (!expandedDirectories.has(node.key)) openMapFolder(node.path)
      else if (mapDirectory.path === node.path || mapDirectory.path.startsWith(`${node.path}/`)) {
        openMapFolder(getDevDocsParentDirectory(node.path))
      }
    }
    setExpandedDirectories((current) => toggleDirectoryKey(current, node.key))
  }
  const setDirectoryScopeExpanded = (expanded) => setExpandedDirectories((current) => {
    const next = new Set(current)
    for (const key of directoryKeys) {
      if (expanded) next.add(key)
      else next.delete(key)
    }
    return next
  })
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
      expandedKeys: [...expandedDirectories],
      open: directoryOpen,
      treeTop: treeRef.current?.scrollTop,
      resultsTop: resultsRef.current?.scrollTop,
    },
    focusNode: undefined,
    sidebarFocus: undefined,
    ...changes,
  })
  const changeMapView = (view) => {
    const params = new URLSearchParams(location.search)
    if (view === 'topics') params.set('group', 'all')
    else params.delete('group')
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

  const searchableDocs = useMemo(
    () => {
      const candidates = isSearching ? docsWithPinnedState : directoryDocs
      return mapOpen && mapGroup && mapGroup !== 'all' ? candidates.filter(({ group }) => group === mapGroup) : candidates
    },
    [directoryDocs, docsWithPinnedState, isSearching, mapGroup, mapOpen]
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
  const emptySearchDescription = isTitleOnlySearch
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
    (isSearching && !mapOpen && !matchingBookmark ? visibleDocs : docsWithPinnedState).find((item) => item.key === selectedKey) ||
    (isSearching ? undefined : visibleDocs[0])
  )
  const { path: selectedDocPath, source: selectedDocSource } = selectedDoc || {}
  const selectedDocPinned = Boolean(selectedDoc?.pinned)
  const selectedSourceLoadState = selectedDoc?.sourceLoad
  const apiReading = useMemo(() => (
    selectedDocPath === DEV_DOCS_API_PATH && selectedDocSource ? buildDevDocsApiReading(selectedDocSource) : null
  ), [selectedDocPath, selectedDocSource])
  const apiSection = apiReading?.byAnchor.get(requestedHeadingId) ?? apiReading?.overview
  const headings = useMemo(
    () => apiReading?.headings ?? extractMarkdownHeadings(selectedDocSource || '', [1, 2, 3, 4, 5, 6], { includeSourceLine: true }),
    [apiReading, selectedDocSource]
  )
  const focusSection = viewParams.get('focus') || 'auto'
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
      const restore = () => {
        container.scrollTop = top
        window.scrollTo({ top: pageTop, behavior: 'instant' })
      }
      restore()
      const link = [...container.querySelectorAll('[data-document-figure]')]
        .find((element) => element.dataset.documentFigure === savedDocumentFigure)
      link?.focus({ preventScroll: true })
      // 内嵌图在布局阶段测量后才撑开正文，首轮滚动可能被截到临时页底。
      const frame = window.requestAnimationFrame(restore)
      return () => window.cancelAnimationFrame(frame)
    }
    const located = jumpToHeading(requestedHeadingId)
    setMissingHeading(located === false ? { path: selectedDocPath, heading: requestedHeadingId } : null)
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
  }, [comesFromDirectory, comesFromFigure, jumpToHeading, location.key, mapOpen, requestedHeadingId, savedDocumentFigure,
    savedDocumentPageTop, savedDocumentTop, selectedDocPath, selectedDocSource])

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
      if (landing && Math.abs(landing.scrollTop - scrollTop) > 1) {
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
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(key)) {
        releaseLanding()
      }
    }
    container.addEventListener('scroll', schedule, { passive: true })
    container.addEventListener('wheel', releaseLanding, { passive: true })
    container.addEventListener('pointerdown', releaseLanding, { passive: true })
    container.addEventListener('keydown', releaseOnScrollKey)
    const observer = new ResizeObserver(() => {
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
  }, [headings, mapOpen, markReadingHeading, renderedSource])

  const expandTreePath = useCallback((folder) => {
    const parents = getDevDocsDirectoryTrail(folder).map(({ path }) => `dir:${path}`)
    setExpandedDirectories((current) => parents.some((key) => !current.has(key))
      ? new Set([...current, ...parents]) : current)
  }, [])
  const revealDirectoryInTree = useCallback((folder) => {
    if (!folder) return
    expandTreePath(folder)
    const tree = treeRef.current
    const current = Array.from(tree?.querySelectorAll('[data-dev-doc-dir]') ?? []).find((item) => item.dataset.devDocDir === folder)
    if (current && tree.clientHeight) revealChildInScrollContainer(tree, current)
    else pendingTreeRevealRef.current = { folder }
  }, [expandTreePath])
  const savedDirectory = reading.restored?.directory
  const sidebarFocus = reading.restored?.sidebarFocus

  useLayoutEffect(() => {
    if (directoryEntryRef.current === location.key) return
    directoryEntryRef.current = location.key
    pendingTreeRevealRef.current = null
    directoryRestoreRef.current = null
    if (mapOpen && savedDirectory) {
      setExpandedDirectories(new Set(normalizeDevDocsExpandedDirKeys(savedDirectory.expandedKeys, availableDirectoryKeys)))
      setDirectoryOpen(savedDirectory.open)
      directoryRestoreRef.current = { ...savedDirectory, focus: sidebarFocus }
    } else if (structureMap) {
      revealDirectoryInTree(mapDirectory.path)
    } else if (!mapOpen && selectedDocPath && selectedDocPath !== DEV_DOCS_HOME_PATH) {
      pendingTreeRevealRef.current = { document: true }
      expandTreePath(getDevDocsParentDirectory(selectedDocPath))
    }
  }, [expandTreePath, location.key, mapDirectory.path, mapOpen, revealDirectoryInTree,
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
  }, [directoryOpen, expandedDirectories, location.key, mapDirectory.path, selectedDocPath, visibleDocs])

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      window.localStorage.setItem(
        DEV_DOCS_EXPANDED_DIRS_STORAGE_KEY,
        JSON.stringify(normalizeDevDocsExpandedDirKeys([...expandedDirectories], availableDirectoryKeys))
      )
    } catch {
      // 写入偏好失败时保留当前会话展开的分支。
    }
  }, [expandedDirectories])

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
            ['library', 'focus'].includes(key))),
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

  const { remember } = reading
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
        openHeading(readHeadingIdFromHash(href))
        return
      }
      if (!href.startsWith(`${DEV_DOCS_ROUTE}?`)) return

      const link = new URL(anchor.href)
      const path = link.searchParams.get('path')
      if (!path || link.searchParams.get('directory') === 'graph') return

      event.preventDefault()
      const headingId = readHeadingIdFromHash(link.hash)
      if (path === selectedDocPath) {
        openHeading(headingId)
        return
      }

      const doc = docs.find((item) => item.path === path)
      const targetSearch = new URLSearchParams(location.search)
      targetSearch.delete('focus')
      for (const [key, value] of link.searchParams) targetSearch.set(key, value)
      if (doc && !doc.core && !doc.bookmarks) targetSearch.set('library', 'all')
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
  }, [comesFromDirectory, location.search, location.state, mapOpen, navigate, openHeading, remember,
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
    expandTreePath(getDevDocsParentDirectory(doc.path))
    setDirectoryOpen(false)
    const destinationSearch = searchForDocument(docKey)
    const targetSearch = new URLSearchParams(location.search)
    targetSearch.delete('directory')
    if (isSearching) targetSearch.set('focus', 'full')
    else targetSearch.delete('focus')
    if (mapOpen || !doc.core) targetSearch.set('library', doc.core ? libraryScope : 'all')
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
      <DevProjectDocumentNav mapOpen={mapOpen} onMapChange={showMap} />
      <DevDocsLayout
        readingSection={Boolean(section && !mapOpen && !isSearching)}
        directoryOpen={directoryOpen}
        onToggleDirectory={() => setDirectoryOpen((open) => !open)}
      >
        <aside id="dev-docs-sidebar" className="erp-dev-docs-sidebar">
          <div className="erp-dev-docs-controls erp-workbench-surface" role="group" aria-label="项目文档检索">
            <SearchInput
              allowClear
              submitOnClear
              aria-label="搜索项目文档"
              value={keyword}
              placeholder="搜索项目文档"
              searchHint={
                isTitleOnlySearch
                  ? '当前仅搜索文档标题，切换到全文搜索可查路径和正文'
                  : '搜索标题、路径和正文'
              }
              onSearch={setKeyword}
              className="erp-dev-docs-search"
            />
            <div className="erp-dev-docs-controls__filters">
              <FilterChipGroup
                className="erp-filter-field--inline"
                label="方式"
                aria-label="项目文档搜索方式"
                options={SEARCH_SCOPE_OPTIONS}
                value={searchScope}
                onChange={setSearchScope}
              />
              <FilterChipGroup
                className="erp-filter-field--inline"
                label="范围"
                aria-label="项目文档目录范围"
                options={LIBRARY_OPTIONS}
                value={libraryScope}
                onChange={changeLibraryScope}
              />
            </div>
            {mapOpen && mapGroup ? (
              <FilterSelect
                className="erp-dev-docs-controls__map-group"
                label="文档分类"
                showSearch
                optionFilterProp="label"
                value={mapGroup}
                options={mapGroupOptions}
                onChange={selectMapGroup}
              />
            ) : null}
          </div>
          {!mapOpen && pinnedDocs.length > 0 ? (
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

          {isSearching ? (
            <section className="erp-workbench-surface erp-dev-docs-sidebar__section erp-dev-docs-sidebar__section--results">
              <div className="erp-directory-header erp-dev-docs-sidebar__section-head">
                <Text strong>搜索结果</Text>
                <Text type="secondary" className="erp-dev-docs-list__query" title={trimmedKeyword}>
                  “{trimmedKeyword}”
                </Text>
                <Text type="secondary">
                  {visibleDocs.length} 条匹配 / {searchableDocs.length === docs.length ? '全库' : '当前分类'} {searchableDocs.length} 个获准入口
                  {searchableDocs.length !== docs.length && ` · 全库 ${docs.length} 个获准入口`}
                </Text>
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
                        {isTitleOnlySearch ? null : <span className="erp-dev-docs-list__tag">{item.group}</span>}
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
            className="erp-workbench-surface erp-dev-docs-sidebar__section erp-dev-docs-sidebar__section--tree"
            aria-label="文档目录"
            headerClassName="erp-dev-docs-sidebar__section-head"
            actions={(
              <>
                <Button
                  size="small"
                  type="link"
                  onClick={() => {
                    setKeyword('')
                    selectDoc(`doc:${DEV_DOCS_HOME_PATH}`)
                  }}
                >
                  文档首页
                </Button>
                <SupplementalHelp
                  label="收录范围"
                  placement="bottomLeft"
                  content="文档阅读默认浏览核心文档，目录图默认展示全部资料。主动选择的目录范围随视图切换保留。搜索覆盖所有获准文档，旧书签直达正式章节。客户受控资料和固定回执请从正式入口查阅。"
                >
                  收录范围
                </SupplementalHelp>
                {directoryKeys.length ? (
                  <Dropdown
                    trigger={['click']}
                    placement="bottomRight"
                    autoFocus
                    menu={{ items: [
                      { key: 'expand', label: '展开全部', disabled: directoryKeys.every((key) => expandedDirectories.has(key)), onClick: () => setDirectoryScopeExpanded(true) },
                      { key: 'collapse', label: '收起全部', disabled: directoryKeys.every((key) => !expandedDirectories.has(key)), onClick: () => setDirectoryScopeExpanded(false) },
                    ] }}
                  >
                    <Button size="small" aria-label="目录操作" aria-haspopup="menu">目录 <DownOutlined aria-hidden="true" /></Button>
                  </Dropdown>
                ) : null}
              </>
            )}
            title={
              <Space size={6}>
                <Text strong>文档目录</Text>
                <Text type="secondary">{directoryDocs.length} 篇</Text>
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
                  expandedDirectories={expandedDirectories}
                  onToggleDirectory={toggleDirectory}
                  onToggleDocPin={toggleDocPin}
                  onSelectDoc={(key) => selectDoc(key, 'tree')}
                />
              ))}
            </div>
          </Directory>
        </aside>

        <section className="erp-dev-docs-reader">
          {selectedDoc && !mapOpen ? (
            <WorkbenchToolbar surface className="erp-dev-docs-reader__toolbar erp-dev-docs-reader__toolbar--document">
              <Tooltip title="查看所属目录图">
                <Button
                  aria-label="查看所属目录图"
                  type="text"
                  size="small"
                  icon={<ApartmentOutlined />}
                  onClick={() => showMap(true, getDevDocsParentDirectory(selectedDoc.path))}
                />
              </Tooltip>
              <DevDocsPath
                className="erp-dev-docs-reader__path"
                path={getDevDocsParentDirectory(selectedDoc.path)}
                onDirectory={(folder) => {
                  setDirectoryOpen(true)
                  revealDirectoryInTree(folder)
                }}
              />
              <div className="erp-dev-docs-reader__actions">
                {!apiReading && (section || locationByHeadingId.has(activeHeadingId)) && (
                  <Button
                    type="link"
                    size="small"
                    onClick={() => {
                      const params = new URLSearchParams(location.search)
                      params.set('focus', section ? 'full' : 'section')
                      navigate(buildDevDocsLocation({
                        search: params, path: selectedDocPath, headingId: section ? requestedHeadingId : activeHeadingId,
                      }), { state: location.state })
                    }}
                  >{section ? '查看全文' : '只看本节'}
                  </Button>
                )}
                <Tooltip title={selectedDocPinned ? '取消置顶' : '置顶文档'}>
                  <Button
                    type="text"
                    size="small"
                    shape="circle"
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
                <Button
                  className="erp-dev-docs-reader__top"
                  type="text"
                  size="small"
                  aria-label="回到顶部"
                  title="回到顶部"
                  icon={<VerticalAlignTopOutlined aria-hidden="true" />}
                  aria-current={atReadingTop ? 'location' : undefined}
                  aria-disabled={atReadingTop || undefined}
                  tabIndex={atReadingTop ? -1 : undefined}
                  onClick={() => { if (!atReadingTop) openHeading('') }}
                >
                  <span className="erp-dev-docs-reader__top-label">回到顶部</span>
                </Button>
              </div>
            </WorkbenchToolbar>
          ) : null}

          {!mapOpen && selectedDoc && missingHeading?.path === selectedDocPath && missingHeading.heading === requestedHeadingId && (
            <WorkbenchNotice tone="warning" title="原章节已不可用" action={<Button onClick={() => openHeading('')}>查看文档顶部</Button>} />
          )}

          {apiSection && !mapOpen && (
            <WorkbenchToolbar surface className="erp-dev-docs-reader__toolbar">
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
              <Button onClick={() => downloadBlob(new Blob([selectedDocSource], { type: 'text/markdown;charset=utf-8' }), 'api.md')}>
                下载完整 Markdown
              </Button>
            </WorkbenchToolbar>
          )}

          {mapOpen ? (
            <DevDocsMindmap
              entryKey={location.key}
              documents={mapDocuments}
              group={mapGroup}
              tree={docTree}
              directory={mapDirectory}
              navigation={<DevDocsPath path={mapDirectory.path} onDirectory={openMapFolder} />}
              viewControls={(
                <FilterChipGroup aria-label="目录图视图" options={DIRECTORY_VIEW_OPTIONS} value={structureMap ? 'structure' : 'topics'} onChange={changeMapView} />
              )}
              onOpenFolder={openMapFolder}
              onGroupSelect={selectMapGroup}
              onDocSelect={(key) => selectDoc(key, 'graph')}
              selectedKey={reading.restored?.openedDoc ?? (structureMap ? undefined : selectedDoc?.key)}
              restoreKey={reading.restored?.focusNode}
              restorePageTop={reading.restored?.mapPageTop}
              initialViewport={reading.restored?.mapViewport}
              viewportRef={mapViewport}
              search={mapSearch}
            />
          ) : (
            <div className="erp-dev-docs-reader__body erp-workbench-surface erp-workbench-surface--flush">
              <DevDocsChapterNavigation
                key={selectedDocPath}
                chapters={chapters}
                activeLocation={activeLocation}
                requestedLocation={locationByHeadingId.get(requestedHeadingId)}
                onOpenHeading={openHeading}
              />

              {documentUnavailable ? (
                <div className="erp-dev-docs-markdown erp-dev-docs-reader-state">
                  <Empty description="当前工作台未收录此文档">
                    <Typography.Paragraph>核对文档路径。受控资料须凭授权在完整仓库按原路径或在对应受控存储查阅。发布与验收请查正式回执。</Typography.Paragraph>
                    <Link to={buildDevDocsLocation({ path: DEV_DOCS_HOME_PATH })}>文档首页</Link>
                  </Empty>
                </div>
              ) : selectedDoc?.source ? (
                <article className="erp-dev-docs-markdown" ref={markdownRef}>
                  <div className="erp-dev-docs-document">
                    <WorkbenchMarkdown
                      key={selectedDocPath}
                      source={renderedSource}
                      headings={apiSection?.headings ?? section?.headings ?? headings}
                      renderHeading={renderChapterHeading}
                      resolveLinkHref={resolveMarkdownHref}
                      renderGuide={renderDevDocsGuide}
                      renderBlocks={section ? undefined : (nodes) => renderDevDocsScan(nodes, openScanHeading, scanKind)}
                      cardLists
                      documentOverviews
                      hideSkillManifest={/^\.agents\/skills\/[^/]+\/SKILL\.md$/u.test(selectedDocPath)}
                    />
                    {(apiSection || nextSection) && (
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
