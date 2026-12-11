import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from 'antd'
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SearchInput from '@/common/components/SearchInput'
import { Markdown } from '@/common/components/markdown'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import {
  buildDevDocsLocation,
  findDevDocsMarkdownAnchor,
  resolveDevDocsMarkdownHref,
} from '../pages/devDocsNavigation.mjs'
import {
  getUIDesignRuleKey,
  findUIDesignRule,
  filterUIDesignRules,
  filterUIDesignTopics,
  resolveUIDesignReading,
  TASK_FILTER_QUESTIONS,
  TASK_FULFILLMENT_CHAPTER,
} from '../config/devUIDesignReading.mjs'
import DevUIDesignChapter from './DevUIDesignChapter.jsx'
import DevUIDesignIllustrations from './DevUIDesignIllustrations.jsx'
import Directory, { DirectoryGroup, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import { isDocumentReadingClick } from './useDevDocumentReading.js'

const SOURCE_DIRECTORY = 'docs/design/ui-design/'
const EMPTY_READING_STATE = {}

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

export default function DevUIDesignDocument({ documents, view, active }) {
  const currentLocation = useLocation()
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
  const [directoryVisibility, setDirectoryVisibility] = useState({})
  const { label, file, chapters, topics } = documents[view]
  const params = new URLSearchParams(location.search)
  const readingState = location.state?.designReading ?? EMPTY_READING_STATE
  const hash = decodeHash(location.hash)
  const { topic, rule, chapter, mode } = resolveUIDesignReading(chapters, topics, params, hash, view)
  const topicKey = topic?.key
  const ruleId = rule && getUIDesignRuleKey(rule)
  const chapterReturn = readingState.chapterReturn?.view === view && readingState.chapterReturn.chapterId === chapter?.id
    ? readingState.chapterReturn : undefined
  const read = params.get('read')
  const query = params.get('q') || ''
  const showSearchResults = Boolean(query && read === 'results')
  const directoryOpen = directoryVisibility[location.key] ?? readingState.restore?.directoryOpen ?? showSearchResults
  const fromSearch = read === 'search-rule' && Boolean(query)
  const filterDirectory = showSearchResults || fromSearch
  const showTopic = !showSearchResults && topic && (mode === 'topic' ||
    (mode === 'rule' && params.get('topic') === topicKey && topic.rule === rule && !fromSearch))
  const showChapter = !showSearchResults && mode === 'chapter'
  const showRule = !showSearchResults && (mode === 'rule' || mode === 'full')
  const specialChapter = view === 'specification' && chapter?.id === TASK_FULFILLMENT_CHAPTER
  const question = TASK_FILTER_QUESTIONS.find(({ value }) => value === params.get('point')) ?? TASK_FILTER_QUESTIONS[0]
  const questionRule = specialChapter && findUIDesignRule(chapters, question.anchor)
  const otherView = view === 'specification' ? 'rationale' : 'specification'
  const counterpart = chapter && findUIDesignRule(documents[otherView].chapters, chapter.id)
  const filteredTopics = filterUIDesignTopics(topics, filterDirectory ? query : '')
  const matchingRules = useMemo(() => {
    if (!filterDirectory) return []
    return Object.entries(documents).flatMap(([key, document]) =>
      filterUIDesignRules(document.chapters, query).map((entry) => ({
        ...entry, view: key, label: document.label, resultId: `${key}/${entry.key}`,
      }))
    ).sort((left, right) => Number(left.match === '正文') - Number(right.match === '正文'))
  }, [documents, filterDirectory, query])
  const groups = Map.groupBy(filteredTopics, ({ group }) => group)
  const selection = JSON.stringify([showSearchResults, fromSearch, mode, topicKey, ruleId, hash, showSearchResults ? query : ''])

  const sourceLocation = (entry, anchor) => buildDevDocsLocation({
    path: `${SOURCE_DIRECTORY}${file}`,
    headingId: anchor || entry.aliases[0] || (entry.id === 'introduction' ? '' : entry.id),
  })

  const readingPosition = useCallback((focus) => {
    const node = document.activeElement
    return {
      directoryTop: directoryRef.current?.scrollTop,
      directoryOpen,
      contentTop: contentRef.current?.scrollTop,
      focus: focus || (rootRef.current?.contains(node) ? node.dataset?.readingFocus : undefined),
    }
  }, [directoryOpen])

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
    const next = new URLSearchParams(window.location.search)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    navigateTo({ pathname: location.pathname, search: `?${next}`, hash: fragment }, options)
  }
  const returnTo = (entry, { keepKeyword = false, focus } = {}) => {
    const url = new URLSearchParams(entry.to.search)
    if (keepKeyword) {
      if (query) url.set('q', query)
      else url.delete('q')
    }
    navigateTo({ ...entry.to, search: `?${url}` }, {
      state: entry.state,
      restore: { ...entry.position, focus: focus || entry.position.focus },
    })
  }
  const currentEntry = (focus) => ({
    to: { pathname: location.pathname, search: location.search, hash: location.hash },
    state: { ...readingState, restore: undefined },
    position: readingPosition(focus),
  })
  const { searchOrigin } = readingState
  const returnToReading = (clear = false) => {
    const previous = new URLSearchParams(searchOrigin.to.search)
    if (clear) previous.delete('q')
    else previous.set('q', query)
    returnTo({ ...searchOrigin, to: { ...searchOrigin.to, search: `?${previous}` } }, { focus: 'search' })
  }
  const clearSearch = () => {
    if (searchOrigin) {
      returnToReading(true)
      return
    }
    updateLocation({ q: '', read: showSearchResults ? '' : fromSearch && rule ? 'rule' : read }, {
      replace: true,
      fragment: location.hash,
      state: {},
      restore: { focus: 'search' },
    })
  }
  const submitSearch = (value) => {
    if (!value || (filterDirectory && value === query)) return
    const origin = searchOrigin ?? (showSearchResults ? undefined : currentEntry('search'))
    updateLocation({ q: value, topic: '', chapter: '', read: 'results', point: '' }, { state: { searchOrigin: origin } })
  }
  const resultState = (focus) => showSearchResults
    ? { searchOrigin, searchReturn: currentEntry(focus) }
    : readingState
  const selectTopic = (entry) => {
    const focus = `topic:${entry.key}`
    updateLocation({ topic: entry.key, read: filterDirectory ? 'search-rule' : '', chapter: '', point: '' }, {
      focus,
      state: resultState(focus),
    })
  }
  const selectSearchRule = (entry) => {
    const focus = `result:${entry.resultId}`
    updateLocation({ view: entry.view, topic: '', read: 'search-rule', chapter: entry.key, point: '' }, {
      focus,
      state: resultState(focus),
    })
  }
  const backToResults = () => {
    if (readingState.searchReturn) {
      returnTo(readingState.searchReturn, { keepKeyword: true })
    } else {
      updateLocation({ topic: '', read: 'results', chapter: '', point: '' }, { state: { searchOrigin } })
    }
  }

  const openChapter = (entry) => {
    const key = getUIDesignRuleKey(entry)
    updateLocation({ chapter: key, topic: '', read: '', point: '' }, { focus: `directory:${key}` })
  }
  const openChapterRule = (entry, focus, nextRead = 'rule') => {
    updateLocation({ chapter: getUIDesignRuleKey(entry), topic: '', read: nextRead, point: specialChapter ? question.value : '' }, {
      focus,
      state: { ...readingState, topicReturn: undefined, chapterReturn: { ...currentEntry(focus), view, chapterId: chapter.id } },
    })
  }
  const backToChapter = () => {
    if (chapterReturn) {
      returnTo(chapterReturn, { keepKeyword: true })
      return
    }
    updateLocation({ chapter: chapter.id, topic: '', read: '', point: specialChapter ? question.value : '' })
  }
  const openTopicRule = () => {
    updateLocation({ topic: topicKey, read: '', chapter: getUIDesignRuleKey(topic.rule) }, {
      focus: 'topic-rule',
      state: { ...readingState, chapterReturn: undefined, topicReturn: currentEntry('topic-rule') },
    })
  }
  const backToTopic = () => {
    if (readingState.topicReturn) returnTo(readingState.topicReturn, { keepKeyword: true })
    else updateLocation({ topic: topicKey, read: '', chapter: '' })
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
    if (restored) {
      if (restored.directoryTop !== undefined) directory.scrollTop = restored.directoryTop
      if (restored.contentTop !== undefined) panel.scrollTop = restored.contentTop
      const focused = [...rootRef.current.querySelectorAll('[data-reading-focus]')]
        .find((element) => element.dataset.readingFocus === restored.focus)
      ;(focused || panel).focus({ preventScroll: true })
      return undefined
    }
    if (previous?.selection === selection) return undefined
    if (showSearchResults) {
      directory.scrollTop = 0
      panel.scrollTop = 0
      return undefined
    }
    const article = ruleRef.current
    if (article) {
      const anchor = findDevDocsMarkdownAnchor(article, hash)
      const target = anchor?.closest('[data-markdown-anchor="heading"]') || anchor || article
      const stop = revealRuleInPanel(panel, article, target)
      article.focus({ preventScroll: true })
      return stop
    }
    panel.scrollTop = 0
    if (previous) panel.focus({ preventScroll: true })
    return undefined
  }, [active, location.key, selection, navigationType, readingState.restore, hash, showSearchResults])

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
  }, [active, selection])

  const resolveHref = (href) => {
    const target = resolveDevDocsMarkdownHref(href, `${SOURCE_DIRECTORY}${file}`)
    if (!target) return href
    const targetView = Object.keys(documents).find((key) => target.path === `${SOURCE_DIRECTORY}${documents[key].file}`)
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
    if (fromSearch && url.searchParams.get('read') === 'reference') url.searchParams.set('read', 'search-rule')
    navigateTo({ pathname: url.pathname, search: url.search, hash: url.hash })
  }

  const directoryRule = (entry, title, className) => {
    const key = getUIDesignRuleKey(entry)
    const matchesTopic = !entry.chapterId && topics.some((item) => item.title === title)
    return (
      <DirectoryItem
        key={key}
        className={className}
        data-reading-focus={`directory:${key}`}
        aria-label={matchesTopic ? `${title}（章节）` : undefined}
        aria-current={rule === entry && !showTopic ? 'location' : undefined}
        onClick={() => openChapter(entry)}
      >
        {title}
      </DirectoryItem>
    )
  }
  const jumpToDirectory = (prefix) => {
    const directory = directoryRef.current
    const first = directory.querySelector(`[data-reading-focus^="${prefix}:"]`)
    if (!first) return
    directory.scrollTop += first.getBoundingClientRect().top - directory.getBoundingClientRect().top
    first.focus({ preventScroll: true })
  }

  return (
    <section ref={rootRef} className="erp-dev-ui-design-document" hidden={!active} aria-label={label}>
      <div className="erp-design-reader-location">
        <div className="erp-design-reader-search" role="search" aria-label="查找图解主题">
          <SearchInput
            data-reading-focus="search"
            aria-label="搜索图解、章节或正文"
            aria-controls={`design-reading-directory-${view}`}
            placeholder="搜索图解、章节或正文"
            value={query}
            allowClear
            onSearch={(value) => { if (!value) clearSearch() }}
            onSubmitted={submitSearch}
          />
        </div>
        <div className="erp-design-reader-context">
          <span>
            {showSearchResults ? '搜索说明与依据全文' : <>{showTopic ? topic.group : (rule === chapter ? label : chapter?.title)} / <strong>{showTopic ? topic.title : rule?.title}</strong></>}
          </span>
        </div>
      </div>
      <div className="erp-design-document-shell">
        <aside id={`design-reading-directory-${view}`} className="erp-design-document-sidebar" data-directory-open={directoryOpen}>
          <Directory
            className="erp-design-directory"
            aria-label="设计阅读目录"
            title={<strong>阅读目录</strong>}
            actions={(
              <>
                {!filterDirectory && (
                  <>
                    <Button className="erp-design-directory-jump" type="link" size="small" onClick={() => jumpToDirectory('topic')}>图解主题</Button>
                    <Button className="erp-design-directory-jump" type="link" size="small" onClick={() => jumpToDirectory('directory')}>章节目录</Button>
                  </>
                )}
                <Button
                  className="erp-design-directory-toggle"
                  aria-controls={`design-reading-directory-scroll-${view}`}
                  aria-expanded={directoryOpen}
                  type="link"
                  onClick={() => setDirectoryVisibility((current) => ({ ...current, [location.key]: !directoryOpen }))}
                >
                  {directoryOpen ? '收起目录' : '展开目录'}
                </Button>
              </>
            )}
          >
            <div
              ref={directoryRef}
              id={`design-reading-directory-scroll-${view}`}
              className="erp-directory-list erp-design-document-toc"
              onScroll={() => rememberPosition()}
              onFocusCapture={() => rememberPosition()}
            >
              {[...groups].map(([group, entries]) => (
                <DirectoryGroup key={group} label={<span>{group}</span>}>
                  {entries.map((entry) => (
                    <DirectoryItem
                      key={entry.key}
                      data-reading-focus={`topic:${entry.key}`}
                      aria-current={!showSearchResults && (showTopic || mode === 'topic') && entry.key === topicKey ? 'page' : undefined}
                      onClick={() => selectTopic(entry)}
                    >
                      <span>{entry.title}</span>
                    </DirectoryItem>
                  ))}
                </DirectoryGroup>
              ))}
              {matchingRules.length > 0 && (
                <DirectoryGroup label={<span>正式规则</span>}>
                  {matchingRules.map((entry) => (
                    <DirectoryItem
                      key={entry.resultId}
                      className="erp-design-reading-result"
                      data-reading-result={entry.resultId}
                      data-reading-focus={`result:${entry.resultId}`}
                      aria-current={!showSearchResults && entry.view === view && entry.key === ruleId ? 'location' : undefined}
                      onClick={() => selectSearchRule(entry)}
                    >
                      <span>{entry.rule.title}</span>
                      <small className="erp-design-reading-match">
                        {entry.label}{entry.chapter ? ` · ${entry.chapter}` : ''} · {entry.match}
                      </small>
                    </DirectoryItem>
                  ))}
                </DirectoryGroup>
              )}
              {filterDirectory && !filteredTopics.length && !matchingRules.length && (
                <Empty description="没有匹配的图解或规则">
                  <Button onClick={clearSearch}>清除搜索</Button>
                </Empty>
              )}
              {!filterDirectory && (
                <section className="erp-dev-reading-section">
                  <h3>完整章节目录</h3>
                  {chapters.map((entry) => (
                    <React.Fragment key={entry.id}>
                      {directoryRule(entry, entry.title, 'erp-design-reading-chapter')}
                      {chapter === entry && entry.sections.map((section) =>
                        directoryRule(section, section.title, 'erp-design-reading-subsection'))}
                    </React.Fragment>
                  ))}
                </section>
              )}
            </div>
          </Directory>
        </aside>
        <div className="erp-design-reader-pane">
          <div
            ref={contentRef}
            tabIndex={-1}
            className="erp-design-document-content"
            aria-label="当前设计内容"
            data-reading-focus="content"
            onScroll={() => rememberPosition()}
            onFocusCapture={() => rememberPosition()}
          >
            {showSearchResults && (
              <>
                <p role="status">
                  {filteredTopics.length || matchingRules.length
                    ? `${filteredTopics.length} 个图解 · ${matchingRules.length} 条正式规则。选择目录中的结果阅读。`
                    : '没有匹配的图解、章节或正文。'}
                </p>
                {searchOrigin && <Button type="link" onClick={() => returnToReading()}>返回原阅读位置</Button>}
              </>
            )}
            {showTopic && (
              <>
                <DevUIDesignIllustrations key={topicKey} topic={topic} chapters={documents.specification.chapters} view={view} active={active} />
                {fromSearch && <Button type="link" onClick={backToResults}>返回搜索结果</Button>}
              </>
            )}
            {showTopic && topic.rule && !rule && (
              <div className="erp-design-related-rules" role="group" aria-label="当前图解的规范来源">
                <span>查阅规则</span>
                <Button data-reading-focus="topic-rule" onClick={openTopicRule}>{topic.rule.title}</Button>
              </div>
            )}
            {!showSearchResults && !showTopic && chapter?.sections.length > 0 && (
              <div hidden={!showChapter}>
                <DevUIDesignChapter
                  key={chapter.id}
                  chapter={chapter}
                  question={question}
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
                {mode === 'full' && <Button onClick={backToChapter}>返回本章入口</Button>}
                <Markdown
                  key={mode === 'full' ? chapter.id : ruleId}
                  source={mode === 'full' ? chapter.content : rule.excerpt}
                  headings={mode === 'full' ? chapter.headings : rule.excerptHeadings}
                  resolveLinkHref={resolveHref}
                  renderLink={(link) => React.cloneElement(link, { onClick: followRuleLink })}
                />
                <div className="erp-design-chapter-actions">
                  <Link to={sourceLocation(rule, hash)} target="_blank" rel="noreferrer">正式原文</Link>
                  {fromSearch ? <Button className="erp-design-rule-close" onClick={backToResults}>返回搜索结果</Button>
                    : mode !== 'full' && (chapterReturn || (!topic && chapter.sections.length > 0)) ? <Button className="erp-design-rule-close" onClick={backToChapter}>返回本章入口</Button>
                      : topic && mode !== 'full' ? <Button className="erp-design-rule-close" onClick={backToTopic}>返回图解</Button>
                        : null}
                </div>
              </article>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
