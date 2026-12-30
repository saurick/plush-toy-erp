import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from 'antd'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import {
  designSourceSearch,
  getUIDesignDirectory,
  getUIDesignRuleKey,
  findUIDesignRule,
  searchUIDesign,
  resolveUIDesignReading,
  TASK_FILTER_QUESTIONS,
  TASK_FULFILLMENT_CHAPTER,
} from '../config/devUIDesignReading.mjs'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { DevReferenceLink, DevRouteAction } from './DevReadingNavigation.jsx'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SearchInput from '@/common/components/SearchInput'
import { lazyWithDynamicImportRetry } from '@/common/utils/lazyImportRetry.mjs'
import { Loading } from '@/common/components/loading'
import { WorkbenchToolbar } from './WorkbenchPattern.jsx'
import WorkbenchMarkdown from './WorkbenchMarkdown.jsx'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import {
  buildDevDocsLocation,
  findDevDocsMarkdownAnchor,
  resolveDevDocsMarkdownHref,
} from '../pages/devDocsNavigation.mjs'
import DevUIDesignChapter from './DevUIDesignChapter.jsx'
import DevUIDesignIllustrations from './DevUIDesignIllustrations.jsx'
import Directory, { DirectoryGroup, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import { isDocumentReadingClick, useDevDocumentReading } from './useDevDocumentReading.js'

const DevUIDesignSample = lazyWithDynamicImportRetry(
  () => import('./DevControlStandards.jsx').then(({ DesignRuleSample }) => ({ default: DesignRuleSample }))
)

const SOURCE_DIRECTORY = 'docs/design/ui-design/'
const EMPTY_READING_STATE = {}
const scopeTags = { 通用原则: '通用', 'ERP 业务': 'ERP', 控制台专用: '控制台' }

function readingLocation(pathname, view, anchor, changes = {}) {
  const params = new URLSearchParams({ view, read: 'reference', ...changes })
  return { pathname, search: `?${params}`, hash: anchor ? `#${encodeURIComponent(anchor)}` : '' }
}

function decodeHash(value) {
  try {
    return decodeURIComponent(value.replace(/^#/, ''))
  } catch {
    return ''
  }
}

function revealRuleInPanel(panel, article, target) {
  let placedTop
  const align = () => {
    const top = panel.scrollTop + target.getBoundingClientRect().top - panel.getBoundingClientRect().top - 16
    panel.scrollTop = top
    placedTop = panel.scrollTop
    return top > placedTop + 1
  }

  // A rule that loads a diagram can grow after the initial scroll reaches the bottom.
  if (!align()) return undefined
  const inputEvents = ['wheel', 'pointerdown', 'keydown']
  const observer = new ResizeObserver(() => {
    if (Math.abs(panel.scrollTop - placedTop) > 1 || !align()) stop()
  })
  function stop() {
    observer.disconnect()
    for (const event of inputEvents) panel.removeEventListener(event, stop, true)
  }
  for (const event of inputEvents) {
    panel.addEventListener(event, stop, { capture: true, passive: true })
  }
  observer.observe(article)
  return stop
}

function TopicUsage({ topic, mobile }) {
  const { use, presentation } = topic
  const phone = use.mobile && (mobile || !use.desktop)
  const target = phone ? use.mobile : use.desktop
  return (
    <div className="erp-design-topic-usage" role="group" aria-label="适用范围与核对入口">
      <span>{use.scope} · {presentation}</span>
      <DevRouteAction to={target.href} data-reading-focus="usage">
        {use.scope === '控制台专用' ? '打开' : '预览'}{target.label}
      </DevRouteAction>
      <span>{phone ? use.mobileCheck : use.check}</span>
    </div>
  )
}

export default function DevUIDesignDocument({ documents, view: requestedView, active, children }) {
  const currentLocation = useLocation()
  const { remember, restored: savedEntry } = useDevDocumentReading()
  const lastLocation = useRef(currentLocation)
  if (active) lastLocation.current = currentLocation
  const location = lastLocation.current
  const navigate = useNavigate()
  const navigationType = useNavigationType()
  const rootRef = useRef(null)
  const contentRef = useRef(null)
  const directoryRef = useRef(null)
  const ruleRef = useRef(null)
  const positions = useRef(new Map())
  const previousSelection = useRef(null)
  const [directoryMode, setDirectoryMode] = useState({})
  const params = new URLSearchParams(location.search)
  const readingState = location.state?.designReading ?? EMPTY_READING_STATE
  const hash = decodeHash(location.hash)
  const read = params.get('read')
  const query = params.get('q') || ''
  const showSearchResults = Boolean(query && (!read || read === 'results'))
  const filterDirectory = Boolean(query)
  const fromSearch = filterDirectory && !showSearchResults
  const results = useMemo(() => filterDirectory ? searchUIDesign(documents, requestedView, query) : null,
    [documents, filterDirectory, query, requestedView])
  const { scope, options, groups, topics: filteredTopics, rules: matchingRules, first: firstEntry } =
    getUIDesignDirectory(documents[requestedView].topics, results, params.get('scope'))
  const first = showSearchResults ? firstEntry : undefined
  const view = first?.view ?? requestedView
  const { label, file, chapters, topics } = documents[view]
  const scopedTopics = topics.filter((entry) => !scope || entry.use.scope === scope)
  if (first?.resultId) {
    params.set('chapter', first.key)
    params.set('read', 'search-rule')
  } else if (first) params.set('topic', first.key)
  const reading = resolveUIDesignReading(chapters, scopedTopics, params, hash, view)
  const { rule, chapter, mode } = reading
  const ruleId = rule && getUIDesignRuleKey(rule)
  const sourceHit = Boolean(first?.resultId || (fromSearch && read === 'search-rule' && params.has('chapter')))
  const emptyView = fromSearch && read === 'search-rule' && !params.has('chapter') && !params.has('topic') && !hash
  const noMatch = emptyView || (showSearchResults && !first)
  const guideKey = noMatch ? undefined : documents[view].guides.get(rule)
  const linkedTopic = scopedTopics.find((entry) => entry.key === guideKey)
  const linkedGuide = linkedTopic?.key
  const noTopic = noMatch || (showSearchResults && sourceHit)
  const topic = noTopic ? undefined : sourceHit ? linkedTopic : reading.topic
  const topicKey = topic?.key
  const topicSelected = Boolean(topic)
  const sourceDirectory = directoryMode[location.key] ?? readingState.restore?.chapters ??
    !topicSelected
  const showChapters = !filterDirectory && sourceDirectory
  const workCenter = topic?.workCenter
  const showTopic = topicSelected && !topic.direct && mode !== 'full'
  const showChapter = mode === 'chapter' && (!showSearchResults || topicSelected)
  const showRule = !emptyView && (mode === 'rule' || mode === 'full') && (!showSearchResults || Boolean(first))
  const specialChapter = view === 'specification' && chapter?.id === TASK_FULFILLMENT_CHAPTER
  const question = TASK_FILTER_QUESTIONS.find(({ value }) => value === params.get('point')) ?? TASK_FILTER_QUESTIONS[0]
  const questionRule = specialChapter && findUIDesignRule(chapters, question.anchor)
  const otherView = view === 'specification' ? 'rationale' : 'specification'
  const counterpart = !topicSelected && chapter && findUIDesignRule(documents[otherView].chapters, chapter.id)
  const related = showTopic ? matchingRules.filter((entry) =>
    entry.guide === topicKey && entry.rule !== rule && entry.rule !== topic.rule
  ) : []
  const footerGuide = topicKey === 'work-tracking' && (rule?.id === '返回与底栏' ||
    (!sourceHit && related.some((entry) => entry.rule.id === '返回与底栏')))
  const workTopics = scopedTopics.filter((entry) => entry.workCenter)
  const selectedKey = workCenter && !filterDirectory ? workTopics[0].key : topicKey
  const selection = JSON.stringify([view, scope, showSearchResults, fromSearch, mode, topicKey, ruleId, hash, showSearchResults ? query : ''])

  const sourceLocation = (entry, anchor) => buildDevDocsLocation({
    path: `${SOURCE_DIRECTORY}${file}`,
    headingId: anchor || entry.aliases[0] || (entry.id === 'introduction' ? '' : entry.id),
  })

  const readingPosition = useCallback((focus) => {
    const node = document.activeElement
    return {
      keyword: rootRef.current?.querySelector('[data-reading-focus="search"]')?.value,
      directoryTop: directoryRef.current?.scrollTop,
      chapters: sourceDirectory,
      contentTop: contentRef.current?.scrollTop,
      focus: focus || (rootRef.current?.contains(node) ? node.dataset?.readingFocus : undefined),
    }
  }, [sourceDirectory])

  const rememberPosition = useCallback((focus) => {
    if (active && previousSelection.current?.key === location.key) {
      positions.current.set(location.key, readingPosition(focus))
    }
  }, [active, location.key, readingPosition])

  const navigateTo = (to, { replace = false, state = readingState, restore, focus } = {}) => {
    rememberPosition(focus)
    navigate(to, {
      replace,
      preventScrollReset: true,
      state: { designReading: { ...state, restore } },
    })
  }
  const updateLocation = (changes, { fragment = '', ...options } = {}) => {
    // Merge into the live URL when controls are used in quick succession.
    const next = new URLSearchParams(designSourceSearch(location))
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    navigateTo({ pathname: location.pathname, search: `?${next}`, hash: fragment }, options)
  }
  const currentEntry = (focus) => ({
    to: { pathname: location.pathname, search: location.search, hash: location.hash },
    state: { ...readingState, restore: undefined },
    position: readingPosition(focus),
  })
  const { searchOrigin } = readingState
  const changeScope = (value) => {
    if (scope === value && !showChapters) return
    if (query) {
      if (fromSearch && !emptyView && (!value || topic?.use.scope === value)) {
        updateLocation({ scope: value }, { fragment: location.hash })
      } else {
        updateLocation({ scope: value, read: 'results', topic: '', chapter: '', point: '' })
      }
      return
    }
    const next = topic && (!value || topic.use.scope === value) ? topic
      : topics.find((entry) => !value || entry.use.scope === value)
    updateLocation({ scope: value, topic: next.key, chapter: '', read: '', point: next === topic ? params.get('point') : '' })
  }
  const clearSearch = () => {
    const previous = searchOrigin && new URLSearchParams(searchOrigin.to.search)
    // 改过范围后，旧阅读位置可能已经不在目录内。
    if (previous && (previous.get('scope') || '') === scope) {
      previous.delete('q')
      navigateTo({ ...searchOrigin.to, search: `?${previous}` }, {
        state: searchOrigin.state,
        restore: { ...searchOrigin.position, focus: 'search', keyword: '' },
      })
      return
    }
    updateLocation({ q: '', read: !query ? read : fromSearch && rule ? 'rule' : '' }, {
      replace: true,
      fragment: location.hash,
      state: {},
      restore: { focus: 'search' },
    })
  }
  const submitSearch = (value) => {
    if (!value || (filterDirectory && value === query)) return
    // 结果使用独立地址，刷新来源页时也能找回上次提交的关键词。
    if (!filterDirectory) remember({ keyword: value })
    const origin = searchOrigin ?? (filterDirectory ? undefined : currentEntry('search'))
    updateLocation({ q: value, topic: '', chapter: '', read: 'results', point: '' }, { state: { searchOrigin: origin } })
  }
  const selectTopic = (entry) => {
    const focus = `topic:${entry.key}`
    updateLocation({ view, topic: entry.key, read: filterDirectory ? 'search-rule' : '', chapter: '', point: '' }, {
      focus,
    })
  }
  const selectSearchRule = (entry) => {
    const focus = `result:${entry.resultId}`
    updateLocation({ view: entry.view, topic: entry.guide, read: 'search-rule', chapter: entry.key, point: '' }, {
      focus,
    })
  }

  const switchSearchView = (key) => {
    const next = groups.flatMap(({ entries }) => entries).find((entry) => entry.view === key)
    if (next) selectSearchRule(next)
    else updateLocation({ view: key, topic: linkedGuide ?? filteredTopics[0]?.key, chapter: '', read: 'search-rule', point: '' })
  }

  const openChapter = (entry) => {
    const key = getUIDesignRuleKey(entry)
    updateLocation({ chapter: key, topic: '', read: '', point: '' }, { focus: `directory:${key}` })
  }
  const openChapterRule = (entry, focus, nextRead = 'rule') => {
    updateLocation({ chapter: getUIDesignRuleKey(entry), topic: '', read: nextRead, point: specialChapter ? question.value : '' }, {
      focus,
    })
  }
  const openTopicRule = () => {
    updateLocation({ topic: topicKey, read: filterDirectory ? 'rule' : '', chapter: getUIDesignRuleKey(topic.rule) }, {
      focus: 'topic-rule',
    })
  }

  useLayoutEffect(() => {
    if (!active) {
      previousSelection.current = null
      return undefined
    }
    const panel = contentRef.current
    const directory = directoryRef.current
    const previous = previousSelection.current
    const restored = (navigationType === 'POP' && positions.current.get(location.key)) || readingState.restore
    previousSelection.current = { key: location.key, selection, restoredDirectory: restored?.directoryTop !== undefined }
    // 同一主题内的演示自行恢复记录和焦点，阅读器只接管跨内容的返回。
    if (previous?.selection === selection) return undefined
    if (restored) {
      if (restored.directoryTop !== undefined) directory.scrollTop = restored.directoryTop
      if (restored.contentTop !== undefined) panel.scrollTop = restored.contentTop
      const focused = [...rootRef.current.querySelectorAll('[data-reading-focus]')]
        .find((element) => element.dataset.readingFocus === restored.focus)
      ;(focused || panel).focus({ preventScroll: true })
      return undefined
    }
    if (showSearchResults) {
      directory.scrollTop = 0
      panel.scrollTop = 0
      return undefined
    }
    const article = ruleRef.current
    if (article && !(sourceHit && topicSelected) && !topic?.direct) {
      const anchor = findDevDocsMarkdownAnchor(article, hash)
      const target = anchor?.closest('[data-markdown-anchor="heading"]') || anchor || article
      const stop = revealRuleInPanel(panel, article, target)
      article.focus({ preventScroll: true })
      return stop
    }
    panel.scrollTop = 0
    if (previous && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true })
    return undefined
  }, [active, location.key, selection, navigationType, readingState.restore, hash, showSearchResults, topic, sourceHit, topicSelected])

  useLayoutEffect(() => {
    const directory = directoryRef.current
    const activeEntry = directory?.querySelector('[aria-current]')
    if (!active || !activeEntry) return undefined
    const revealCurrent = () => revealChildInScrollContainer(directory, activeEntry)
    if (!previousSelection.current?.restoredDirectory) revealCurrent()
    let width = directory.clientWidth
    let height = directory.clientHeight
    const observer = new ResizeObserver(() => {
      if (width === directory.clientWidth && height === directory.clientHeight) return
      width = directory.clientWidth
      height = directory.clientHeight
      revealCurrent()
    })
    observer.observe(directory)
    return () => observer.disconnect()
  }, [active, selection, sourceDirectory])

  // 用文本范围标记可见文字，保持目录按钮的可访问名称和 Markdown 锚点不变。
  useLayoutEffect(() => {
    if (!active || !filterDirectory || !CSS.highlights) return undefined
    const matches = new window.Highlight()
    const terms = [...new Set(query.trim().split(/\s+/u).filter(Boolean))].sort((a, b) => b.length - a.length)
    if (!terms.length) return undefined
    const pattern = new RegExp(terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'giu')
    for (const root of [directoryRef.current, contentRef.current]) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const match of node.data.matchAll(pattern)) {
          const range = new Range()
          range.setStart(node, match.index)
          range.setEnd(node, match.index + match[0].length)
          matches.add(range)
        }
      }
    }
    CSS.highlights.set('design-search', matches)
    return () => CSS.highlights.delete('design-search')
  }, [active, filterDirectory, selection, query])

  const resolveHref = (href) => {
    const target = resolveDevDocsMarkdownHref(href, `${SOURCE_DIRECTORY}${file}`)
    if (!target) return href
    const inRationale = target.headingId === 'design-rationale' || (
      findUIDesignRule(documents.rationale.chapters, target.headingId) &&
      !findUIDesignRule(documents.specification.chapters, target.headingId)
    )
    const targetView = target.path === SOURCE_DIRECTORY + file
      ? (inRationale ? 'rationale' : 'specification')
      : undefined
    let next
    if (targetView) {
      const targetRule = findUIDesignRule(documents[targetView].chapters, target.headingId)
      const keepFull = mode === 'full' && targetView === view && (targetRule?.chapterId ?? targetRule?.id) === chapter.id
      next = readingLocation(location.pathname, targetView, target.headingId, keepFull ? { chapter: chapter.id, read: 'full' } : undefined)
    } else {
      next = buildDevDocsLocation(target)
    }
    return `${next.pathname}${next.search}${next.hash}`
  }

  const followRuleLink = (event) => {
    const anchor = event.target?.closest?.('a[href]')
    if (!anchor || anchor.target || !isDocumentReadingClick(event)) return
    const url = new URL(anchor.href)
    if (url.origin !== window.location.origin || url.pathname !== location.pathname || !url.searchParams.has('view')) return
    event.preventDefault()
    if (query) url.searchParams.set('q', query)
    if (scope) url.searchParams.set('scope', scope)
    if (filterDirectory && url.searchParams.get('read') === 'reference') url.searchParams.set('read', 'search-rule')
    navigateTo({ pathname: url.pathname, search: url.search, hash: url.hash })
  }

  const directoryTopic = (entry) => {
    const entryTitle = entry.workCenter ? (filterDirectory ? entry.workCenter : '工作中心') : entry.title
    const scopeLabel = entry.use?.scope
    return (
      <DirectoryItem
        key={entry.key}
        data-reading-focus={`topic:${entry.key}`}
        aria-label={entryTitle}
        aria-description={scopeLabel}
        aria-current={!sourceHit && topicSelected && entry.key === selectedKey ? 'page' : undefined}
        onClick={() => selectTopic(entry)}
      >
        <span className="erp-design-topic-title" title={entryTitle}>{entryTitle}</span>
        {filterDirectory && <small aria-hidden="true" className="erp-design-guide-kind">图解</small>}
        {scopeLabel && (
          <small aria-hidden="true" className="erp-design-scope-tag" data-scope={scopeLabel}>
            {scopeTags[scopeLabel]}
          </small>
        )}
      </DirectoryItem>
    )
  }
  const directoryRule = (entry) => {
    const key = getUIDesignRuleKey(entry)
    const itemProps = {
      'data-reading-focus': `directory:${key}`,
      'aria-current': (rule ?? topic?.rule) === entry ? 'location' : undefined,
      className: entry.chapterId ? undefined : 'erp-design-reading-chapter',
      title: entry.title,
    }
    if (entry.sections?.length) {
      return (
        <DirectoryGroup key={key} itemProps={itemProps} label={<span>{entry.title}</span>} onSelect={() => openChapter(entry)}>
          {entry.sections.map(directoryRule)}
        </DirectoryGroup>
      )
    }
    return <DirectoryItem key={key} {...itemProps} onClick={() => openChapter(entry)}>{entry.title}</DirectoryItem>
  }
  const toggleDirectory = () => {
    setDirectoryMode((current) => ({ ...current, [location.key]: !sourceDirectory }))
    directoryRef.current.scrollTop = 0
  }

  return (
    <section ref={rootRef} className="erp-dev-ui-design-document" hidden={!active} aria-label={label}>
      <WorkbenchToolbar
        surface
        className="erp-design-reader-tools"
        actions={(
          <>
            {!topic && linkedGuide && (
              <DevRouteAction
                to={{ search: `?${new URLSearchParams({
                  view, topic: linkedGuide, ...(scope ? { scope } : {}), ...(filterDirectory ? { q: query, read: 'search-rule' } : {}),
                })}` }}
                state={location.state}
              >
                查看图解
              </DevRouteAction>
            )}
            {topic?.sample && <DevRouteAction to={{ search: `?page=controls&control=${topic.sample}` }}>{topic.direct ? '组件用法' : '查看样例'}</DevRouteAction>}
          </>
        )}
        tools={children(topicKey ?? linkedGuide, view, (sourceHit || emptyView) && !topicKey ? switchSearchView : null)}
      >
        <div className="erp-design-reader-search" role="search" aria-label="查找图解主题">
          <SearchInput
            data-reading-focus="search"
            aria-label="搜索图解、章节或正文"
            aria-controls={`design-reading-directory-${view}`}
            placeholder="搜索主题、使用页面与原文"
            value={query || positions.current.get(location.key)?.keyword || savedEntry?.keyword || ''}
            allowClear
            onSearch={(value) => { if (!value) clearSearch() }}
            onSubmitted={submitSearch}
          />
        </div>
        <FilterChipGroup
          aria-label="按适用范围查找主题"
          options={options}
          value={scope}
          onSelect={changeScope}
        />
      </WorkbenchToolbar>
      <SplitLayout
        className="erp-design-document-shell"
        resizable
        label="调整设计阅读目录宽度"
        controls={`design-reading-directory-${view}`}
        storageKey="plush_dev_design_reading_width"
        initialRatio={0.25}
        min={224}
        max={420}
        minOther={450}
        stackAt={660}
      >
        <aside id={`design-reading-directory-${view}`} className="erp-design-document-sidebar">
          <Directory
            className="erp-design-directory"
            aria-label="设计阅读目录"
            collapsible={!filterDirectory}
            scopeKey={filterDirectory ? 'search' : showChapters ? 'chapters' : scope}
            title={<strong>{filterDirectory ? '搜索结果' : showChapters ? '原文章节' : '规范主题'}</strong>}
            actions={filterDirectory ? (
              <span className="erp-design-reading-match" role="status">图解 {filteredTopics.length} · 原文 {matchingRules.length}</span>
            ) : (
              <ToolbarButton className="erp-design-directory-jump" size="small" onClick={toggleDirectory}>
                {showChapters ? '主题目录' : '完整章节'}
              </ToolbarButton>
            )}
          >
            <div
              ref={directoryRef}
              id={`design-reading-directory-scroll-${view}`}
              className="erp-directory-list erp-design-document-toc"
              onScroll={() => rememberPosition()}
              onFocusCapture={() => rememberPosition()}
            >
              {!showChapters && groups.map(({ label: group, entries }) => (
                <DirectoryGroup key={group} label={<span>{group}</span>}>
                  {entries.map((entry) => entry.resultId ? (
                    <DirectoryItem
                      key={entry.resultId}
                      className="erp-design-reading-result"
                      data-reading-result={entry.resultId}
                      data-reading-focus={`result:${entry.resultId}`}
                      aria-current={sourceHit && entry.view === view && entry.key === ruleId ? 'location' : undefined}
                      onClick={() => selectSearchRule(entry)}
                    >
                      <span>{entry.rule.title}</span>
                      <small className="erp-design-reading-match">
                        {entry.label}{entry.chapter ? ` · ${entry.chapter}` : ''} · {entry.match}
                      </small>
                    </DirectoryItem>
                  ) : directoryTopic(entry))}
                </DirectoryGroup>
              ))}
              {filterDirectory && !filteredTopics.length && !matchingRules.length && (
                <Empty description="没有匹配的图解或规则">
                  <Button onClick={clearSearch}>清除搜索</Button>
                </Empty>
              )}
              {showChapters && (
                <section className="erp-dev-reading-section">
                  {chapters.map(directoryRule)}
                </section>
              )}
            </div>
          </Directory>
        </aside>
        <div className="erp-design-reader-pane" data-workbench-area="content">
          <div
            ref={contentRef}
            tabIndex={-1}
            role="document"
            className="erp-design-document-content"
            aria-label="当前设计内容"
            data-reading-focus="content"
            onScroll={() => rememberPosition()}
            onFocusCapture={() => rememberPosition()}
          >
            {showSearchResults && !first && (
              <p role="status">没有匹配的图解、章节或正文。</p>
            )}
            {emptyView && <p role="status">{label}没有匹配内容，可在搜索结果中选择{documents[otherView].label}的原文。</p>}
            {workCenter && !filterDirectory && (
              <Segmented
                className="erp-design-chapter-questions"
                aria-label="工作中心主题"
                value={topicKey}
                options={workTopics.map((entry) => ({ value: entry.key, label: entry.workCenter }))}
                onChange={(key) => selectTopic(workTopics.find((entry) => entry.key === key))}
              />
            )}
            {topic && mode !== 'full' && (
              <TopicUsage topic={topic} mobile={params.get('page') === 'mobile-tasks'} />
            )}
            {topic?.direct && topic.sample && (
              <React.Suspense fallback={<Loading title="正在加载样例" />}>
                <DevUIDesignSample key={topicKey} control={topic.sample} active={active} />
              </React.Suspense>
            )}
            {showTopic && (
              <DevUIDesignIllustrations
                key={topicKey}
                topic={topic}
                initialPoint={footerGuide ? 'footer' : undefined}
                chapters={documents.specification.chapters}
                view={view}
                active={active}
              />
            )}
            {showTopic && (!rule || (!sourceHit && related.length > 0)) && (
              <div className="erp-design-related-rules" role="group" aria-label="当前图解的规范来源">
                <span>查阅规则</span>
                {!rule && (
                  <Button data-reading-focus="topic-rule" onClick={openTopicRule}>{topic.rule.title}</Button>
                )}
                {!sourceHit && related.map((entry) => (
                  <Button key={entry.resultId} data-reading-focus={`result:${entry.resultId}`} onClick={() => selectSearchRule(entry)}>
                    {entry.label} · {entry.rule.title}
                  </Button>
                ))}
              </div>
            )}
            {(!showSearchResults || showChapter) && !showTopic && chapter?.sections.length > 0 && (
              <div hidden={!showChapter}>
                <DevUIDesignChapter
                  key={chapter.id}
                  chapter={chapter}
                  question={question}
                  showExample={topicKey === 'fulfillment' || specialChapter}
                  questionRule={questionRule}
                  counterpart={counterpart && {
                    label: documents[otherView].label,
                    to: readingLocation(location.pathname, otherView, counterpart.id),
                  }}
                  sourceLocation={sourceLocation}
                  onQuestion={(point) => updateLocation({ point }, { fragment: location.hash })}
                  onRead={openChapterRule}
                  onFull={() => openChapterRule(chapter, 'full-chapter', 'full')}
                />
              </div>
            )}
            {showRule && (
              <article
                id={`design-related-rule-${view}`}
                aria-label={mode === 'full' ? chapter.title : rule.title}
                tabIndex={-1}
                className="erp-design-prose"
                ref={ruleRef}
                data-reading-focus="rule"
              >
                <WorkbenchMarkdown
                  key={mode === 'full' ? chapter.id : ruleId}
                  source={mode === 'full' ? chapter.content : rule.excerpt}
                  headings={mode === 'full' ? chapter.headings : rule.excerptHeadings}
                  resolveLinkHref={resolveHref}
                  renderLink={(link) => React.cloneElement(link, { onClick: followRuleLink })}
                />
                <div className="erp-design-chapter-actions">
                  <DevReferenceLink buttonType="default" to={sourceLocation(rule, hash)}>正式原文</DevReferenceLink>
                </div>
              </article>
            )}
          </div>
        </div>
      </SplitLayout>
    </section>
  )
}
