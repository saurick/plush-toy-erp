import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import {
  UpOutlined,
} from '@ant-design/icons'
import { Button } from 'antd'
import { useLocation, useNavigate } from 'react-router-dom'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SearchInput from '@/common/components/SearchInput'
import { Markdown } from '@/common/components/markdown'
import { revealChildInScrollContainer } from '@/common/components/scroll/revealChildInScrollContainer.mjs'
import {
  buildDevDocsLocation,
  resolveDevDocsMarkdownHref,
} from '../pages/devDocsNavigation.mjs'
import {
  readUIDesignChapters,
  getUIDesignTopics,
  getUIDesignRuleKey,
  findUIDesignRule,
  filterUIDesignRules,
  filterUIDesignTopics,
  resolveUIDesignReading,
} from '../config/devUIDesignReading.mjs'
import DevUIDesignIllustrations from './DevUIDesignIllustrations.jsx'
import Directory, { DirectoryGroup, DirectoryItem } from '@/common/components/navigation/Directory.jsx'

function documentHref(href) {
  const [path, anchor = ''] = href.split('#')
  if (path === 'index.html') return '/__dev/ui-design'
  if (path === '交互设计说明.md' || path === '设计依据.md') {
    return `/__dev/ui-design?view=${path === '设计依据.md' ? 'rationale' : 'specification'}&read=reference${anchor ? `#${anchor}` : ''}`
  }
  const target = resolveDevDocsMarkdownHref(
    href,
    'docs/product/ui-design/README.md'
  )
  if (!target) return null
  const next = buildDevDocsLocation(target)
  return `${next.pathname}${next.search}${next.hash}`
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

export default function DevUIDesignDocument({ source, specification, view, active }) {
  const currentLocation = useLocation()
  const lastLocation = useRef(currentLocation)
  if (active) lastLocation.current = currentLocation
  const location = lastLocation.current
  const navigate = useNavigate()
  const contentRef = useRef(null)
  const directoryRef = useRef(null)
  const searchRef = useRef(null)
  const focusSearchAfterClear = useRef(false)
  const ruleRef = useRef(null)
  const ruleTriggerRef = useRef(null)
  const ruleReturnRef = useRef(null)
  const searchOrigin = useRef(null)
  const restoreSearchOrigin = useRef(null)
  const searchResultReturn = useRef(null)
  const previousSelection = useRef(null)
  const chapters = useMemo(() => readUIDesignChapters(source), [source])
  const diagramChapters = useMemo(
    () => source === specification ? chapters : readUIDesignChapters(specification),
    [chapters, source, specification]
  )
  const topics = useMemo(
    () => getUIDesignTopics(view, chapters),
    [view, chapters]
  )
  const params = new URLSearchParams(location.search)
  const hash = decodeHash(location.hash)
  const { topic, rule } = resolveUIDesignReading(chapters, topics, params, hash)
  const topicKey = topic?.key
  const ruleId = rule ? getUIDesignRuleKey(rule) : undefined
  const topicRuleOpen = Boolean(rule && rule === topic?.rule)
  const query = params.get('q') || ''
  const showSearchResults = query && params.get('read') === 'results'
  const fromSearch = params.get('read') === 'search-rule'
  const filtered = filterUIDesignTopics(topics, query)
  const matchingRules = filterUIDesignRules(chapters, query)
  const formalEntries = rule && !topic && !showSearchResults && !matchingRules.some(({ key }) => key === ruleId)
    ? [{ key: ruleId, rule, match: '章节' }, ...matchingRules]
    : matchingRules
  const groups = [...new Set(filtered.map((entry) => entry.group))]
  if (formalEntries.length) groups.push('正式规则')
  const currentGroup = topic?.group ?? '正式规则'

  const updateLocation = useCallback((changes, { replace = false, fragment = location.hash } = {}) => {
    // Match Help Center: merge into the latest URL during rapid navigation.
    const next = new URLSearchParams(window.location.search)
    Object.entries(changes).forEach(([key, value]) => {
      if (value) next.set(key, value)
      else next.delete(key)
    })
    navigate(
      { pathname: location.pathname, search: `?${next}`, hash: fragment },
      { replace }
    )
  }, [location.hash, location.pathname, navigate])
  const selectTopic = (entry) =>
    updateLocation({ topic: entry.key, read: '', chapter: '', point: '' }, { fragment: '' })
  const selectRule = (entry) => {
    const related = topics.find((item) => item.rule === entry.rule)
    if (showSearchResults) {
      searchResultReturn.current = { key: entry.key, top: directoryRef.current?.scrollTop }
    }
    updateLocation({ topic: related?.key, read: showSearchResults ? 'search-rule' : '', chapter: entry.key, point: '' }, { fragment: '' })
  }
  const selectChapter = (entry) => selectRule({ key: getUIDesignRuleKey(entry), rule: entry })
  const clearEmptySearch = () => {
    focusSearchAfterClear.current = true
    if (searchOrigin.current) {
      returnToReading('')
      return
    }
    updateLocation({ q: '', read: '' }, { replace: true })
  }
  const returnToReading = (keyword = query) => {
    const { params: previous, hash: sourceHash, scrollTop } = searchOrigin.current
    restoreSearchOrigin.current = { scrollTop }
    searchOrigin.current = null
    updateLocation({ q: keyword, topic: '', read: '', chapter: '', point: '', ...previous }, { fragment: sourceHash })
  }
  const closeRule = () => {
    if (fromSearch) {
      if (!searchResultReturn.current) searchResultReturn.current = { key: ruleId }
      updateLocation({ topic: '', read: 'results', chapter: '', point: '' }, { fragment: '' })
    } else {
      updateLocation({ topic: topicKey, read: '', chapter: '' }, { fragment: '' })
    }
  }
  const toggleTopicRule = () => {
    if (topicRuleOpen) {
      closeRule()
      return
    }
    ruleReturnRef.current = { topicKey, scrollTop: contentRef.current.scrollTop }
    updateLocation({ topic: topicKey, read: '', chapter: getUIDesignRuleKey(topic.rule) }, { fragment: '' })
  }

  useEffect(() => {
    if (query || !focusSearchAfterClear.current) return
    focusSearchAfterClear.current = false
    searchRef.current?.focus({ preventScroll: true })
  }, [query])

  useLayoutEffect(() => {
    if (!active) return undefined
    const panel = contentRef.current
    if (!panel) return undefined
    if (restoreSearchOrigin.current) {
      const { scrollTop } = restoreSearchOrigin.current
      restoreSearchOrigin.current = null
      panel.scrollTop = scrollTop ?? 0
      searchRef.current?.focus({ preventScroll: true })
      return undefined
    }
    if (showSearchResults && searchResultReturn.current) {
      const { key, top } = searchResultReturn.current
      searchResultReturn.current = null
      const directory = directoryRef.current
      const result = [...(directory?.querySelectorAll('[data-reading-result]') ?? [])].find((entry) => entry.dataset.readingResult === key)
      if (directory && top !== undefined) directory.scrollTop = top
      if (result) result.focus({ preventScroll: true })
      else searchRef.current?.focus({ preventScroll: true })
      return undefined
    }
    const previous = previousSelection.current
    previousSelection.current = { topicKey, ruleId }
    const article = ruleRef.current
    if (article) {
      const anchor = hash ? [...article.querySelectorAll('[id]')].find((element) => element.id === hash) : null
      const target = anchor?.closest('[data-markdown-anchor="heading"]') || anchor || article
      const stop = revealRuleInPanel(panel, article, target)
      article.focus({ preventScroll: true })
      return stop
    }
    if (previous?.ruleId && previous.topicKey === topicKey) {
      const trigger = ruleTriggerRef.current
      const origin = ruleReturnRef.current
      if (origin?.topicKey === topicKey) {
        panel.scrollTop = origin.scrollTop
        trigger?.focus({ preventScroll: true })
      } else {
        (trigger || panel).focus()
      }
      return undefined
    }
    panel.scrollTop = 0
    return undefined
  }, [topicKey, ruleId, hash, active, showSearchResults])

  useEffect(() => {
    const article = ruleRef.current
    if (!article) return undefined
    const followRuleLink = (event) => {
      const anchor = event.target?.closest?.('a[href^="#"]')
      if (!anchor || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      if (!findUIDesignRule(chapters, decodeHash(anchor.hash))) return
      event.preventDefault()
      updateLocation({ topic: topicKey, read: '', chapter: '' }, { fragment: anchor.hash })
    }
    article.addEventListener('click', followRuleLink)
    return () => article.removeEventListener('click', followRuleLink)
  }, [chapters, ruleId, topicKey, updateLocation])

  useLayoutEffect(() => {
    const directory = directoryRef.current
    if (!active || !directory) return
    const revealCurrent = () => {
      const selected = directory.querySelector('[aria-current]')
      if (selected) revealChildInScrollContainer(directory, selected)
    }
    revealCurrent()
    const observer = new ResizeObserver(revealCurrent)
    observer.observe(directory)
    return () => observer.disconnect()
  }, [active, topicKey, ruleId, query])

  return (
    <section
      className="erp-dev-ui-design-document"
      hidden={!active}
      aria-label={view === 'specification' ? '设计说明' : '设计依据'}
    >
      <div className="erp-design-reader-location">
        <div className="erp-design-reader-search" role="search" aria-label="查找图解主题">
          <SearchInput
            ref={searchRef}
            aria-label="搜索图解、章节或正文"
            aria-controls={`design-reading-directory-${view}`}
            placeholder="搜索图解、章节或正文"
            value={query}
            allowClear
            onSearch={(value) => {
              if (value && value !== query) {
                if (!showSearchResults) {
                  searchOrigin.current = {
                    params: {
                      topic: params.get('topic') || topicKey,
                      chapter: params.get('chapter'),
                      read: params.get('read'),
                      point: params.get('point'),
                    },
                    hash: location.hash,
                    scrollTop: contentRef.current?.scrollTop,
                  }
                }
                updateLocation({ q: value, topic: '', chapter: '', read: 'results', point: '' }, { fragment: '' })
              } else if (!value) clearEmptySearch()
            }}
            onSubmitted={() => {
                    }}
          />
        </div>
        <div className="erp-design-reader-context">
          <span>
            {showSearchResults ? '搜索结果' : <>{currentGroup} / <strong>{topic?.title ?? rule?.title}</strong></>}
          </span>
        </div>
      </div>
      <div className="erp-design-document-shell">
        <aside
          id={`design-reading-directory-${view}`}
          className="erp-design-document-sidebar"
        >
          <Directory
            ref={directoryRef}
            className="erp-directory-list erp-design-document-toc"
            aria-label="设计阅读目录"
            title={<strong>阅读目录</strong>}
          >
            {groups.map((group) => (
              <DirectoryGroup
                key={group}
                label={<span>{group}</span>}
              >
                {group === '正式规则' ? formalEntries.map((entry) => (
                  <DirectoryItem
                    key={entry.key}
                    data-reading-result={entry.key}
                    aria-current={entry.key === ruleId ? 'location' : undefined}
                    onClick={() => selectRule(entry)}
                  >
                    <span>{entry.rule.title}{entry.chapter ? ` · ${entry.chapter}` : ''}</span>
                    <small className="erp-design-reading-match">{entry.match}</small>
                  </DirectoryItem>
                )) : filtered.filter((entry) => entry.group === group).map((entry) => (
                  <DirectoryItem
                    key={entry.key}
                    aria-current={entry.key === topicKey ? 'page' : undefined}
                    onClick={() => {
                      selectTopic(entry)
                      contentRef.current?.focus({ preventScroll: true })
                    }}
                  >
                    <span>{entry.title}</span>
                  </DirectoryItem>
                ))}
              </DirectoryGroup>
            ))}
            {!filtered.length && !formalEntries.length ? (
              <Empty
                description="没有匹配的图解或规则"
              >
                <Button onClick={clearEmptySearch}>
                  清除搜索
                </Button>
              </Empty>
            ) : null}
            {!query && (
              <section className="erp-dev-reading-section">
                <h3>完整章节目录</h3>
                {chapters.map((chapter) => chapter.sections.length ? (
                  <DirectoryGroup
                    key={chapter.id}
                    label={chapter.title}
                    active={(rule?.chapterId ?? rule?.id) === chapter.id && !topic}
                  >
                    <DirectoryItem aria-current={rule === chapter && !topic ? 'location' : undefined} onClick={() => selectChapter(chapter)}>本章开头</DirectoryItem>
                    {chapter.sections.map((section) => (
                      <DirectoryItem key={section.id} aria-current={rule === section && !topic ? 'location' : undefined} onClick={() => selectChapter(section)}>
                        {section.title}
                      </DirectoryItem>
                    ))}
                  </DirectoryGroup>
                ) : (
                  <DirectoryItem key={chapter.id} aria-current={rule === chapter && !topic ? 'location' : undefined} onClick={() => selectChapter(chapter)}>
                    {chapter.title}
                  </DirectoryItem>
                ))}
              </section>
            )}
          </Directory>
        </aside>
        <div className="erp-design-reader-pane">
          <div
            ref={contentRef}
            tabIndex={-1}
            className="erp-design-document-content"
            aria-label="当前设计内容"
          >
            {showSearchResults && (
              <>
                <p role="status">
                  {filtered.length || matchingRules.length
                    ? `${filtered.length} 个图解 · ${matchingRules.length} 条正式规则。选择目录中的结果阅读。`
                    : '没有匹配的图解、章节或正文。'}
                </p>
                {searchOrigin.current && <Button type="link" onClick={() => returnToReading()}>返回原阅读位置</Button>}
              </>
            )}
            {!showSearchResults && topic && !rule && <DevUIDesignIllustrations
              key={topicKey}
              topic={topic}
              chapters={diagramChapters}
              view={view}
              active={active}
            />}
            {!showSearchResults && topic?.rule && !rule ? (
              <div className="erp-design-related-rules" role="group" aria-label="当前图解的规范来源">
                <span>查阅规则</span>
                <Button
                  ref={ruleTriggerRef}
                  onClick={toggleTopicRule}
                >
                  {topic.rule.title}
                </Button>
              </div>
            ) : null}
            {rule ? (
              <article
                id={`design-related-rule-${view}`}
                aria-label={rule.title}
                tabIndex={-1}
                className="erp-design-prose"
                ref={(element) => {
                  ruleRef.current = element
                  element?.querySelectorAll('a[href]').forEach((link) => {
                    const href = link.getAttribute('href')
                    if (!href || /^(?:#|[a-z]+:|\/)/iu.test(href)) return
                    const next = documentHref(href)
                    if (next) link.setAttribute('href', next)
                  })
                }}
              >
                <Markdown source={rule.content} />
                <Button className="erp-design-rule-close" icon={<UpOutlined aria-hidden="true" />} onClick={closeRule}>
                  {fromSearch ? '返回搜索结果' : '返回图解'}
                </Button>
              </article>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  )
}
