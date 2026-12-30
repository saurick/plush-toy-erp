import React, { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { ReloadOutlined, CloseOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Spin } from 'antd'
import SearchInput from '../SearchInput'
import Empty from '../empty/AppEmpty'
import HorizontalScroll from '../scroll/HorizontalScroll'
import MobileListContinuation from './MobileListContinuation.jsx'
import { SearchMatchContext } from '../SearchMatch'
import { getActionErrorMessage } from '@/common/utils/errorMessage'
import { isReadAccessDenied, RpcErrorCode } from '@/common/consts/errorCodes'

const SearchHost = createContext(null)
const SEARCH_HISTORY_KEY = 'mobileListSearch'

export function MobileListSearchHost({ children, onOpenChange, refreshKey = 0, hidden, ...attributes }) {
  const [container, setContainer] = useState(null)
  const [open, setOpen] = useState(false)
  const browse = useRef(null)
  const changeOpen = useCallback((open, visible = open) => {
    setOpen(visible)
    onOpenChange?.({ open, visible })
  }, [onOpenChange])

  useLayoutEffect(() => {
    browse.current.inert = open
  }, [open])
  const host = useMemo(() => ({ container, changeOpen, refreshKey, covered: Boolean(hidden) }), [container, changeOpen, refreshKey, hidden])

  return (
    <div hidden={hidden} {...attributes}>
      <SearchHost.Provider value={host}>
        <div className="erp-mobile-search-browse" ref={browse} data-search-open={open || undefined}>{children}</div>
        <div className="erp-mobile-search-host" ref={setContainer} />
      </SearchHost.Provider>
    </div>
  )
}

const rowKey = (item) => item.id ?? item.key

function SearchResults({ keyword, filters, loadPage, renderPage, refreshKey, getItemKey = rowKey, scrollRef, active }) {
  const [page, setPage] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const [appending, setAppending] = useState(false)
  const lastPage = useRef(null)
  const request = useRef(null)
  const readPage = useRef(loadPage)
  readPage.current = loadPage

  const load = useCallback(async ({ previous = null, restorePages = 1 } = {}) => {
    if (previous && request.current && !request.current.signal.aborted) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setError(null)
    setLoading(true)
    setAppending(Boolean(previous))
    let current = previous
    let cursor
    try {
      do {
        cursor = current?.nextCursor
        const next = await readPage.current({ keyword, filters, cursor, previous: current, signal: controller.signal })
        if (controller.signal.aborted) return
        const items = current && !next.replace
          ? [...new Map([...current.items, ...next.items].map((item) => [getItemKey(item), item])).values()]
          : next.items
        current = {
          ...next,
          items,
          nextCursor: next.nextCursor === cursor ? null : next.nextCursor,
          pagesRead: (current?.pagesRead ?? 0) + 1,
        }
      } while (current.nextCursor != null && current.pagesRead < restorePages)
      lastPage.current = current
      setPage(current)
    } catch (failure) {
      if (controller.signal.aborted) return
      const accessLost = isReadAccessDenied(failure)
      if (accessLost) {
        lastPage.current = null
        setPage(null)
      }
      const invalidContinuation = cursor != null && (failure?.isInvalidResponse || Number(failure?.code) === RpcErrorCode.INVALID_PARAM)
      setError({
        message: getActionErrorMessage(failure, '搜索失败，请重试'),
        restart: !previous || accessLost || invalidContinuation,
      })
    } finally {
      if (request.current === controller) request.current = null
      if (!controller.signal.aborted) {
        setLoading(false)
        setAppending(false)
      }
    }
  }, [getItemKey, filters, keyword])

  useEffect(() => {
    load({ restorePages: lastPage.current?.pagesRead })
    return () => request.current?.abort()
  }, [load, refreshKey])

  const total = page?.total
  return (
    <section aria-label="搜索结果" aria-busy={loading}>
      {page && (
        <div className="erp-mobile-search-summary" role="status">
          <span>“{keyword}”</span>
          <strong>{total == null ? `已显示 ${page.items.length} 条` : `${total} 条结果`}</strong>
        </div>
      )}
      {error?.restart && (
        <Alert
          type="error"
          showIcon
          message={error.message}
          action={<Button className="erp-icon-action" icon={<ReloadOutlined aria-hidden="true" />} onClick={() => load({ restorePages: page?.pagesRead })}>重试</Button>}
        />
      )}
      {page?.items.length > 0 ? renderPage(page, keyword, filters) : (
        page && page.nextCursor == null && !loading && !error && <Empty description="没有找到符合条件的记录" />
      )}
      {loading && !appending && (
        <div className="erp-mobile-search-feedback" role="status"><Spin size="small" /> 正在搜索…</div>
      )}
      {page && !error?.restart && (
        <MobileListContinuation
          scrollRef={scrollRef}
          active={active}
          waiting={loading}
          loading={appending}
          loaded={page.items.length}
          total={total}
          hasMore={page.nextCursor != null}
          error={error?.message}
          onMore={() => load({ previous: page })}
        />
      )}
    </section>
  )
}

export default function MobileListSearch({
  triggerContainer,
  active = true,
  disabled,
  scope,
  browseFilters,
  renderShortcuts,
  renderFilters,
  loadPage,
  renderPage,
  renderResults,
  getItemKey,
  onOpen,
  searchHint,
  ...inputProps
}) {
  const host = useContext(SearchHost)
  const container = host?.container
  const changeOpen = host?.changeOpen
  const covered = host?.covered
  const id = useId()
  const trigger = useRef(null)
  const input = useRef(null)
  const dismiss = useRef(null)
  const scroller = useRef(null)
  const resultScrollTop = useRef(0)
  const header = useRef(null)
  const historyEntry = useRef(null)
  const entrySequence = useRef(0)
  const cancelPending = useRef(false)
  const lastFocus = useRef(null)
  const wasObscured = useRef(false)
  const [open, setOpen] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [filters, setFilters] = useState(null)
  const [repeatedSubmit, setRepeatedSubmit] = useState(0)
  const visible = open && active
  const refreshKey = `${host?.refreshKey ?? 0}:${repeatedSubmit}`

  useEffect(() => {
    if (open) return () => changeOpen?.(false)
  }, [changeOpen, open])
  useEffect(() => {
    if (active || !open) return
    historyEntry.current = null
    cancelPending.current = false
    setOpen(false)
  }, [active, open])
  useLayoutEffect(() => {
    if (open) changeOpen?.(true, visible)
  }, [changeOpen, open, visible])
  useLayoutEffect(() => {
    if (!visible) return
    const strip = header.current?.querySelector('.erp-mobile-search-shortcuts')
    strip?.querySelector('button[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [visible])
  useLayoutEffect(() => {
    if (visible && !covered && wasObscured.current) {
      if (scroller.current) scroller.current.scrollTop = resultScrollTop.current
      const target = lastFocus.current?.isConnected ? lastFocus.current : dismiss.current
      target?.focus({ preventScroll: true })
    }
    wasObscured.current = open && (!visible || covered)
  }, [covered, open, visible])

  const start = () => {
    onOpen?.()
    const entry = `${id}-${++entrySequence.current}`
    window.history.pushState({ ...window.history.state, [SEARCH_HISTORY_KEY]: entry }, '')
    historyEntry.current = entry
    cancelPending.current = false
    // Mount the field during the tap so mobile Safari can open its keyboard.
    flushSync(() => {
      setKeyword('')
      setFilters(browseFilters)
      setOpen(true)
      changeOpen(true)
    })
    input.current?.focus({ preventScroll: true })
  }
  const close = useCallback(() => {
    cancelPending.current = false
    input.current?.blur()
    flushSync(() => {
      setOpen(false)
      changeOpen(false)
    })
    trigger.current?.focus({ preventScroll: true })
  }, [changeOpen])
  useEffect(() => {
    const onPopState = ({ state }) => {
      cancelPending.current = false
      if (historyEntry.current && state?.[SEARCH_HISTORY_KEY] === historyEntry.current) {
        if (!open) setOpen(true)
        return
      }
      if (open) close()
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [close, open])
  const cancel = () => {
    if (cancelPending.current) return
    if (historyEntry.current && window.history.state?.[SEARCH_HISTORY_KEY] === historyEntry.current) {
      cancelPending.current = true
      window.history.back()
      return
    }
    close()
  }
  const updateFilters = (changes) => setFilters((current) =>
    typeof changes === 'function' ? changes(current) : { ...current, ...changes }
  )
  useLayoutEffect(() => {
    resultScrollTop.current = 0
    scroller.current?.scrollTo({ top: 0 })
  }, [keyword, filters])
  const rememberResultScroll = (event) => {
    if (visible && !covered) resultScrollTop.current = event.currentTarget.scrollTop
  }
  const searchScope = open && (typeof scope === 'function' ? scope(filters) : scope)

  return (
    <>
      {active && container && triggerContainer && createPortal(
        <button
          ref={trigger}
          type="button"
          className="erp-mobile-list-search-trigger"
          data-testid="mobile-list-search-toggle"
          aria-label="展开搜索栏"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          disabled={disabled}
          onClick={start}
        >
          <SearchOutlined aria-hidden="true" />
        </button>,
        triggerContainer
      )}
      {open && container && createPortal(
        <section
          className="erp-mobile-search-page"
          hidden={!visible}
          id={id}
          aria-label="顶栏搜索"
          onFocusCapture={(event) => {
            if (event.currentTarget.contains(event.target)) lastFocus.current = event.target
          }}
        >
          <header ref={header} className="erp-mobile-search-header">
            <div className="erp-mobile-search erp-mobile-search--expanded" role="search" aria-label="顶栏搜索">
              <SearchInput
                {...inputProps}
                ref={input}
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                maxLength={100}
                value={keyword}
                onSearch={setKeyword}
                onSubmitted={(submitted) => {
                  if (submitted === keyword) setRepeatedSubmit((value) => value + 1)
                  dismiss.current?.focus({ preventScroll: true })
                }}
                onCancel={cancel}
                className="erp-mobile-search__control"
                allowClear
                requireKeyword
              />
              <button
                ref={dismiss}
                type="button"
                className="erp-icon-action erp-mobile-search-dismiss"
                onClick={cancel}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return
                  event.preventDefault()
                  event.stopPropagation()
                  cancel()
                }}
              >
                <CloseOutlined aria-hidden="true" />
                取消
              </button>
            </div>
            {(searchScope || renderShortcuts || renderFilters) && (
              <div className="erp-mobile-search-context">
                {renderShortcuts ? (
                  <>
                    {searchScope && <span className="erp-sr-only" id={`${id}-scope`}>范围：{searchScope}</span>}
                    <HorizontalScroll
                      className="erp-mobile-search-shortcuts"
                      role="group"
                      aria-label="搜索快捷筛选"
                      aria-describedby={searchScope ? `${id}-scope` : undefined}
                    >
                      {renderShortcuts(filters, updateFilters)}
                    </HorizontalScroll>
                  </>
                ) : searchScope && <span>范围：{searchScope}</span>}
                {renderFilters?.(filters, updateFilters)}
              </div>
            )}
          </header>
          <div
            ref={scroller}
            className="erp-mobile-search-scroll"
            onScroll={rememberResultScroll}
            onClickCapture={rememberResultScroll}
          >
            {keyword ? (
              <SearchMatchContext.Provider value={keyword}>
                {renderResults ? renderResults({ keyword, filters, refreshKey, scrollRef: scroller }) : (
                  <SearchResults
                    key={JSON.stringify([keyword, filters])}
                    {...{ keyword, filters, loadPage, renderPage, refreshKey, getItemKey }}
                    scrollRef={scroller}
                    active={visible && !covered}
                  />
                )}
              </SearchMatchContext.Provider>
            ) : (
              <div className="erp-mobile-search-prompt" role="status">
                <strong>输入关键词后搜索</strong>
                {searchHint && <span>{searchHint}</span>}
              </div>
            )}
          </div>
        </section>,
        container
      )}
    </>
  )
}
