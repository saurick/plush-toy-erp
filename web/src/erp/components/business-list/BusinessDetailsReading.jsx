import React, { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import Directory, { DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import { activeFormSectionIndex } from '../../utils/businessFormSections.mjs'

const EMPTY_DIRECTORY = { items: [], currentId: undefined }

export function BusinessDetailsSection({ title, contentRef, children }) {
  const id = useId()
  return (
    <div id={id} ref={contentRef} data-detail-section={title} tabIndex={-1}>
      {children}
    </div>
  )
}

function readingSections(content) {
  const visible = [...content.children].filter((node) => !node.hidden)
  const sections = visible.filter((node) => node.matches('[data-detail-section], [data-form-section]'))
  if (!sections.length && visible.length) sections.push(content)
  return sections
}

const BusinessDetailsReading = forwardRef(({ open, children, subview }, ref) => {
  const contentId = useId()
  const readingRef = useRef(null)
  const scrollRef = useRef(null)
  const sectionsRef = useRef(null)
  const subviewRef = useRef(null)
  const returnPosition = useRef(null)
  const returnSection = useRef(null)
  const landing = useRef(null)
  const [directory, setDirectory] = useState(EMPTY_DIRECTORY)
  const [readingHeight, setReadingHeight] = useState(0)
  const subviewKey = subview?.key

  useImperativeHandle(ref, () => ({
    capturePosition(trigger) {
      const scroller = scrollRef.current
      returnPosition.current = {
        top: scroller.scrollTop,
        left: scroller.scrollLeft,
        trigger,
        landing: landing.current,
      }
      setReadingHeight(readingRef.current.offsetHeight)
    },
  }), [])

  const jumpTo = useCallback((id) => {
    const scroller = scrollRef.current
    const section = document.getElementById(id)
    if (!section) return
    const offset = section.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    scroller.scrollTo({ top: scroller.scrollTop + offset - 12, behavior: 'instant' })
    landing.current = { id, top: scroller.scrollTop }
    setDirectory((previous) => ({ ...previous, currentId: id }))
    const heading = section.querySelector('[role="heading"][tabindex]') || section
    heading.focus({ preventScroll: true })
  }, [])

  const activateDirectorySection = (id) => {
    if (subview && sectionsRef.current.contains(document.getElementById(id))) {
      if (subview.busy) return
      returnSection.current = id
      subview.onBack()
      return
    }
    jumpTo(id)
  }

  useLayoutEffect(() => {
    if (!open) {
      returnPosition.current = null
      returnSection.current = null
      return
    }
    const scroller = scrollRef.current
    landing.current = null
    if (subviewKey) {
      scroller.scrollTo({ top: 0, left: 0, behavior: 'instant' })
      subviewRef.current.focus({ preventScroll: true })
    } else if (returnPosition.current) {
      const { top, left, trigger, landing: detailLanding } = returnPosition.current
      returnPosition.current = null
      const section = returnSection.current
      returnSection.current = null
      if (section) {
        jumpTo(section)
        return
      }
      scroller.scrollTo({ top, left, behavior: 'instant' })
      landing.current = detailLanding
      const focus = trigger?.isConnected && !trigger.disabled ? trigger : sectionsRef.current
      focus.focus({ preventScroll: true })
    }
  }, [jumpTo, open, subviewKey])

  useEffect(() => {
    if (!open) return undefined
    const scroller = scrollRef.current
    const detail = sectionsRef.current
    const content = subviewKey ? subviewRef.current : detail
    let frame = 0
    const update = () => {
      frame = 0
      const sections = readingSections(content)
      if (!sections.length) {
        landing.current = null
        setDirectory(EMPTY_DIRECTORY)
        return
      }
      const { scrollTop, clientHeight, scrollHeight } = scroller
      const viewportTop = scroller.getBoundingClientRect().top
      const index = activeFormSectionIndex(
        sections.map((section) => section.getBoundingClientRect().top - viewportTop + scrollTop),
        scrollTop,
        clientHeight,
        scrollHeight
      )
      const directorySections = subviewKey ? [...readingSections(detail), ...sections] : sections
      const items = directorySections.map(({ id, dataset }) => ({
        id,
        title: dataset.detailSection || dataset.formSection || '详情内容',
      }))
      if (landing.current && Math.abs(landing.current.top - scrollTop) > 1) landing.current = null
      const currentId = sections.some(({ id }) => id === landing.current?.id)
        ? landing.current.id
        : sections[index]?.id
      setDirectory((previous) => (
        previous.currentId === currentId &&
        previous.items.length === items.length &&
        previous.items.every(({ id, title }, position) => id === items[position].id && title === items[position].title)
          ? previous
          : { items, currentId }
      ))
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const resize = new ResizeObserver(schedule)
    resize.observe(scroller)
    resize.observe(content)
    const mutation = new MutationObserver(schedule)
    mutation.observe(content, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'data-detail-section', 'data-form-section'],
    })
    scroller.addEventListener('scroll', schedule, { passive: true })
    schedule()
    return () => {
      resize.disconnect()
      mutation.disconnect()
      scroller.removeEventListener('scroll', schedule)
      cancelAnimationFrame(frame)
    }
  }, [open, subviewKey])

  const showDirectory = directory.items.length > 0
  return (
    <div
      className="erp-business-details-reading"
      ref={readingRef}
      style={subviewKey && readingHeight ? { blockSize: readingHeight, maxBlockSize: '100%' } : undefined}
    >
      <div
        className="erp-business-details-reading__layout"
        data-detail-directory={showDirectory ? 'true' : undefined}
      >
        {showDirectory ? (
          <Directory
            className="erp-business-details-reading__directory"
            aria-label="详情目录"
          >
            <div className="erp-directory-list erp-business-details-reading__links">
              {directory.items.map(({ id, title }) => (
                <DirectoryItem
                  key={id}
                  aria-controls={id}
                  aria-current={id === directory.currentId ? 'location' : undefined}
                  onClick={() => activateDirectorySection(id)}
                >
                  {title}
                </DirectoryItem>
              ))}
            </div>
          </Directory>
        ) : null}
        <div className="erp-business-details-reading__scroll" ref={scrollRef}>
          <div className="erp-business-details-reading__sections" id={contentId} tabIndex={-1} ref={sectionsRef} hidden={Boolean(subviewKey)}>
            {children}
          </div>
          {subviewKey ? (
            <div className="erp-business-details-reading__sections" id={`${contentId}-subview`} data-detail-section={subview.title} role="region" aria-label={subview.title} tabIndex={-1} ref={subviewRef}>
              {subview.content}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
})

BusinessDetailsReading.displayName = 'BusinessDetailsReading'

export default BusinessDetailsReading
