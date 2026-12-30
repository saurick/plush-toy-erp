import React, { forwardRef, useCallback, useContext, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import Select from '@/common/components/select/AppSelect'
import MobileBackToTop from '@/common/components/scroll/MobileBackToTop'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import Directory, { DirectoryHeader, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import { ERPThemeContext } from '@/common/theme/erpThemeContext.jsx'
import { activeFormSectionIndex } from '../../utils/businessFormSections.mjs'
import { BusinessFormSectionContext } from './BusinessFormSectionContext.js'

function renderSectionPopup(menu) {
  // 跳转后由分区标题接收焦点，阻止弹层再次聚焦选择框。
  return <div onMouseDown={(event) => event.stopPropagation()}>{menu}</div>
}

function formSectionScroller(body) {
  let candidate = body
  while (candidate && candidate !== document.body) {
    if (/(auto|scroll)/u.test(window.getComputedStyle(candidate).overflowY)) return candidate
    candidate = candidate.parentElement
  }
  return body
}

function revealFocusedFormControl({ currentTarget: body, target }) {
  if (!body.contains(target)) return
  window.requestAnimationFrame(() => {
    if (document.activeElement !== target || !target.matches(':focus-visible') || body.scrollHeight <= body.clientHeight) return
    const control = target.closest('.ant-select, .ant-picker') || target
    const bounds = control.getBoundingClientRect()
    const visibleBottom = body.getBoundingClientRect().top + body.clientTop + body.clientHeight
    // 浏览器可能只滚到能看到一部分的位置，正文需要露出完整控件。
    if (bounds.height <= body.clientHeight && bounds.bottom > visibleBottom) {
      body.scrollTop += Math.ceil(bounds.bottom - visibleBottom)
    }
  })
}

function ownedSections(body) {
  return Array.from(body.querySelectorAll('[data-form-section]')).filter((section) => {
    const hiddenAncestor = section.parentElement.closest('[hidden]')
    return section.closest('[data-business-form-body]') === body &&
      !body.contains(hiddenAncestor) &&
      (!section.hidden || section.getAttribute('role') === 'tabpanel')
  })
}

const BusinessFormBody = forwardRef(({
  open,
  initialSection,
  tabHost,
  active: presented = true,
  loading,
  busy,
  children,
  navigation = true,
  formDisplay: displayOverride,
  readOnly = false,
  minimumSections = readOnly ? 1 : 2,
  navigationLabel = '表单分区',
  tabsLabel = '表单页签',
  bodyClassName,
  onNavigationChange,
  hidden,
  dialog = false,
}, ref) => {
  const appearance = useContext(ERPThemeContext)?.appearance
  const formDisplay = displayOverride ?? appearance?.formDisplay ?? 'all'
  const bodyRef = useRef(null)
  const navigationAnchor = useRef(null)
  const rememberedScroll = useRef(0)
  const sectionPositions = useRef(new Map())
  const positionKeyRef = useRef('all')
  const [sections, setSections] = useState([])
  const [active, setActive] = useState('')
  const [stackedDirectory, setStackedDirectory] = useState(false)
  const [scrollArea, setScrollArea] = useState({ shared: false, top: 0, height: 0, readingTop: 0 })
  const showNavigation = navigation && open && !loading && sections.length >= minimumSections
  const sectionMode = showNavigation && formDisplay === 'section'
  const activeRef = useRef(active)
  activeRef.current = active
  const sectionModeRef = useRef(sectionMode)
  sectionModeRef.current = sectionMode
  const rememberPosition = useCallback(() => {
    const body = bodyRef.current
    if (!body) return
    const scroller = formSectionScroller(body)
    sectionPositions.current.set(positionKeyRef.current, scroller.scrollTop)
  }, [])
  const activateSection = useCallback((id) => {
    const body = bodyRef.current
    if (!body) return
    if (id !== activeRef.current) rememberPosition()
    const scroller = formSectionScroller(body)
    navigationAnchor.current = { id, top: scroller.scrollTop }
    setActive(id)
  }, [rememberPosition])
  const revealSection = useCallback((section) => {
    if (!section || section.closest('[data-business-form-body]') !== bodyRef.current) return
    if (section.hidden) {
      // 字段定位是原生操作，须等 React 先显示目标页签。
      flushSync(() => activateSection(section.id))
    } else {
      activateSection(section.id)
    }
  }, [activateSection])
  const sectionNavigation = useMemo(() => ({
    activeSectionID: open && presented && !loading ? active : '',
    activateSection: open && presented && !loading && !busy ? activateSection : null,
    sectionMode: sectionMode && presented,
  }), [active, activateSection, busy, loading, open, presented, sectionMode])

  useImperativeHandle(ref, () => ({
    getScroller() {
      return bodyRef.current ? formSectionScroller(bodyRef.current) : null
    },
    restoreScroll({ top, left }) {
      const scroller = bodyRef.current && formSectionScroller(bodyRef.current)
      if (!scroller) return
      rememberedScroll.current = top
      sectionPositions.current.set(positionKeyRef.current, top)
      scroller.scrollTo({ top, left, behavior: 'instant' })
      navigationAnchor.current = { id: activeRef.current, top: scroller.scrollTop }
    },
    revealSection,
    revealValidationErrors(form, name) {
      const body = bodyRef.current
      if (!body) return
      const instance = name != null ? form?.getFieldInstance?.(name) : null
      const element = instance?.nativeElement ?? instance
      const target = element instanceof Element && body.contains(element)
        ? element
        : body.querySelector('.ant-form-item-has-error')
      revealSection(target?.closest('[data-form-section]'))
    },
  }), [revealSection])

  const visibleSection = sectionMode ? active : ''
  useLayoutEffect(() => {
    if (open && presented && !loading) onNavigationChange?.({ showNavigation, visibleSection })
  }, [loading, onNavigationChange, open, presented, showNavigation, visibleSection])

  const positionKey = sectionMode ? active : 'all'
  useLayoutEffect(() => {
    if (!sectionMode || !presented) return
    const tabs = bodyRef.current?.parentElement.querySelector('.erp-business-form-page__section-tabs')
    const tab = tabs?.querySelector('[aria-selected="true"]')
    if (!tab) return
    const reveal = () => {
      if (tab.offsetLeft < tabs.scrollLeft) tabs.scrollLeft = tab.offsetLeft
      else if (tab.offsetLeft + tab.offsetWidth > tabs.scrollLeft + tabs.clientWidth) {
        tabs.scrollLeft = tab.offsetLeft + tab.offsetWidth - tabs.clientWidth
      }
    }
    const resize = new ResizeObserver(reveal)
    resize.observe(tabs)
    resize.observe(tab)
    reveal()
    return () => resize.disconnect()
  }, [active, presented, sectionMode])

  useLayoutEffect(() => {
    if (!open || !presented || !bodyRef.current) return
    const body = bodyRef.current
    const scroller = formSectionScroller(body)
    positionKeyRef.current = positionKey
    // 内嵌表单可能在用户已滚到任务中段时才挂载。首次显示沿用外层位置。
    if (scroller === body || sectionPositions.current.size > 0) {
      scroller.scrollTop = sectionPositions.current.get(positionKey) ?? 0
    }
    rememberedScroll.current = scroller.scrollTop
    navigationAnchor.current = { id: activeRef.current, top: scroller.scrollTop }
  }, [open, positionKey, presented])

  useLayoutEffect(() => {
    if (!open) {
      rememberedScroll.current = 0
      sectionPositions.current.clear()
      setActive('')
    }
    if (!open || !presented || loading || !navigation) return undefined
    const body = bodyRef.current
    const layout = body.parentElement
    const page = body.closest('[data-business-form-page]')
    const scroller = formSectionScroller(body)
    let frame = 0
    const update = () => {
      frame = 0
      const width = layout.clientWidth
      setStackedDirectory(width > 0 && width <= (dialog ? 1440 : 1080))
      const workspaceNavigation = page?.closest('[data-business-editor-workspace]')?.querySelector(':scope > [data-business-editor-navigation]')
      const top = scroller !== body ? workspaceNavigation?.offsetHeight || 0 : 0
      const height = Math.max(0, scroller.clientHeight - top)
      const shared = scroller !== body
      const sectionNavigation = body.parentElement.querySelector(':scope > .erp-business-form-page__navigation')
      const horizontalNavigation = sectionModeRef.current || sectionNavigation?.querySelector('.erp-business-form-page__section-picker')?.getClientRects().length
      const navigationHeight = shared && horizontalNavigation ? sectionNavigation?.offsetHeight || 0 : 0
      const readingInset = shared ? top + navigationHeight : 0
      setScrollArea((previous) => previous.shared === shared && previous.top === top && previous.height === height && previous.readingTop === readingInset ? previous : { shared, top, height, readingTop: readingInset })
      const nodes = ownedSections(body)
      const next = nodes.map((node) => ({
        id: node.id,
        title: node.dataset.formNavigationTitle || node.dataset.formSection,
        errors: node.querySelectorAll('.ant-form-item-has-error').length,
      }))
      setSections((previous) =>
        previous.length === next.length &&
        previous.every(
          (section, index) =>
            section.id === next[index].id && section.title === next[index].title && section.errors === next[index].errors
        )
          ? previous
          : next
      )
      if (formDisplay === 'section' && next.length >= minimumSections) {
        if (!next.some((section) => section.id === activeRef.current)) {
          setActive(next.find((section) => section.title === initialSection)?.id || next[0]?.id || '')
        }
        return
      }
      const scrollerTop = scroller.getBoundingClientRect().top
      const index = activeFormSectionIndex(
        nodes.map(
          (node) => node.getBoundingClientRect().top - scrollerTop + scroller.scrollTop
        ),
        scroller.scrollTop,
        scroller.clientHeight,
        scroller.scrollHeight,
        readingInset
      )
      const anchor = navigationAnchor.current
      if (anchor && next.some((section) => section.id === anchor.id) && Math.abs(scroller.scrollTop - anchor.top) <= 2) {
        setActive(anchor.id)
      } else {
        navigationAnchor.current = null
        setActive(next[index]?.id || '')
      }
    }
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    const onScroll = () => {
      if (scroller !== body && body.closest('[hidden]')) return
      rememberedScroll.current = scroller.scrollTop
      rememberPosition()
      schedule()
    }
    const mutation = new MutationObserver(schedule)
    mutation.observe(body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'role', 'class', 'data-form-section', 'data-form-navigation-title'],
    })
    const resize = new ResizeObserver(schedule)
    resize.observe(layout)
    resize.observe(body)
    if (scroller !== body) resize.observe(scroller)
    const sectionNavigation = body.parentElement.querySelector(':scope > .erp-business-form-page__navigation')
    if (sectionNavigation) resize.observe(sectionNavigation)
    if (body.firstElementChild) resize.observe(body.firstElementChild)
    scroller.addEventListener('scroll', onScroll, { passive: true })
    if (scroller === body) scroller.scrollTop = rememberedScroll.current
    navigationAnchor.current = { id: activeRef.current, top: scroller.scrollTop }
    update()
    return () => {
      mutation.disconnect()
      resize.disconnect()
      scroller.removeEventListener('scroll', onScroll)
      window.cancelAnimationFrame(frame)
    }
  }, [dialog, loading, open, presented, navigation, formDisplay, initialSection, minimumSections, rememberPosition])

  const navigate = (id, focusHeading = true) => {
    const body = bodyRef.current
    const scroller = formSectionScroller(body)
    const section = ownedSections(body).find((node) => node.id === id)
    if (!section) return
    const focusOrigin = document.activeElement
    activateSection(id)
    window.requestAnimationFrame(() => {
      if (!section.isConnected || (focusHeading && document.activeElement !== focusOrigin && document.activeElement !== document.body)) return
      if (sectionModeRef.current) {
        if (focusHeading) {
          const heading = section.querySelector('[role="heading"][tabindex]') || section
          heading.focus({ preventScroll: true })
        }
        return
      }
      const workspaceNavigation = body.closest('[data-business-editor-workspace]')?.querySelector(':scope > [data-business-editor-navigation]')
      const sectionNavigation = body.parentElement.querySelector(':scope > .erp-business-form-page__navigation')
      const picker = sectionNavigation?.querySelector('.erp-business-form-page__section-picker')
      const pickerHeight = scroller !== body && picker?.getClientRects().length ? sectionNavigation.offsetHeight : 0
      const fixedBottom = scroller !== body ? workspaceNavigation?.getBoundingClientRect().bottom || 0 : 0
      const offset = Math.max(12, fixedBottom ? fixedBottom - scroller.getBoundingClientRect().top + pickerHeight + 12 : pickerHeight + 12)
      const top = Math.max(
        0,
        Math.min(
          section.getBoundingClientRect().top -
            scroller.getBoundingClientRect().top +
            scroller.scrollTop -
            offset,
          scroller.scrollHeight - scroller.clientHeight
        )
      )
      // Keep the chosen section active when the viewport cannot align it at the top.
      navigationAnchor.current = { id, top }
      rememberedScroll.current = top
      scroller.scrollTo({ top, behavior: 'instant' })
      setActive(id)
      const heading =
        section.querySelector('h2[tabindex], [role="heading"][tabindex]') || section
      heading?.focus({ preventScroll: true })
    })
  }
  const tabs = showNavigation && (
    <SlidingTabList
      className="erp-navigation-tabs erp-business-form-page__section-tabs"
      aria-label={tabsLabel}
      hidden={!sectionMode}
    >
      {sections.map((section) => (
        <button
          key={section.id}
          id={`${section.id}-tab`}
          type="button"
          role="tab"
          aria-selected={section.id === active}
          aria-controls={section.id}
          disabled={busy}
          onClick={() => navigate(section.id, false)}
        >
          {section.title}
          {section.errors > 0 ? <span className="erp-business-form-page__section-errors">{section.errors} 项待修改</span> : null}
        </button>
      ))}
    </SlidingTabList>
  )
  const inlineTabs = sectionMode && tabHost
  return (
    <div
      className="erp-business-form-page__main"
      hidden={hidden}
      data-tabs-inline={inlineTabs ? 'true' : undefined}
      data-section-navigation={showNavigation ? 'true' : undefined}
      data-stacked-directory={stackedDirectory && !sectionMode ? 'true' : undefined}
      data-shared-scroll={scrollArea.shared ? 'true' : undefined}
      data-form-display={sectionMode ? 'section' : 'all'}
      style={scrollArea.shared ? { '--erp-form-section-top': `${scrollArea.top}px`, '--erp-form-section-height': `${scrollArea.height}px`, '--erp-form-reading-top': `${scrollArea.readingTop}px` } : undefined}
    >
      {inlineTabs ? createPortal(tabs, tabHost) : showNavigation ? (
        <Directory
          className="erp-business-form-page__navigation"
          aria-label={navigationLabel}
          title={null}
          inert={busy ? '' : undefined}
        >
          <div className="erp-business-form-page__navigation-content">
            {sectionMode ? null : <DirectoryHeader />}
            {tabs}
            <div className="erp-directory-list erp-business-form-page__section-links" hidden={sectionMode}>
              {sections.map((section) => (
                <DirectoryItem
                  key={section.id}
                  aria-current={section.id === active ? 'location' : undefined}
                  aria-controls={section.id}
                  onClick={() => navigate(section.id)}
                >
                  <span>{section.title}</span>
                  {section.errors > 0 ? <span className="erp-business-form-page__section-errors">{section.errors} 项待修改</span> : null}
                </DirectoryItem>
              ))}
            </div>
            <label className="erp-business-form-page__section-picker" hidden={sectionMode}>
              跳转到
              <Select
                allowClear={false /* 不可清空：此值反映当前滚动位置，文档分区始终存在，清空不会改变当前位置。 */}
                placeholder="跳转到"
                aria-label="跳转到"
                disabled={busy}
                virtual={false}
                data-value={active}
                value={active}
                onSelect={navigate}
                popupRender={renderSectionPopup}
                options={sections.map(({ id, title, errors }) => ({
                  value: id,
                  label: errors ? `${title}（${errors} 项待修改）` : title,
                  'data-select-value': id,
                }))}
              />
            </label>
          </div>
        </Directory>
      ) : null}
      <div
        ref={bodyRef}
        className={['erp-business-form-page__body', bodyClassName].filter(Boolean).join(' ')}
        data-business-form-body=""
        onFocusCapture={revealFocusedFormControl}
        inert={busy || loading ? '' : undefined}
      >
        <BusinessFormSectionContext.Provider value={sectionNavigation}>
          {children}
        </BusinessFormSectionContext.Provider>
        {dialog ? null : <MobileBackToTop mobileOnly enabled={open && !loading && !busy} />}
      </div>
    </div>
  )
})

BusinessFormBody.displayName = 'BusinessFormBody'

export default BusinessFormBody
