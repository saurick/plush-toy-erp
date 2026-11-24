import React, { useEffect, useId, useRef, useState } from 'react'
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

export default function BusinessDetailsReading({ open, children }) {
  const contentId = useId()
  const scrollRef = useRef(null)
  const sectionsRef = useRef(null)
  const landing = useRef(null)
  const [directory, setDirectory] = useState(EMPTY_DIRECTORY)

  useEffect(() => {
    if (!open) return undefined
    const scroller = scrollRef.current
    const content = sectionsRef.current
    let frame = 0
    const update = () => {
      frame = 0
      const visible = [...content.children].filter((node) => !node.hidden)
      const sections = visible.filter((node) => node.matches('[data-detail-section], [data-form-section]'))
      if (!sections.length && visible.length) sections.push(content)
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
      const items = sections.map(({ id, dataset }) => ({
        id,
        title: dataset.detailSection || dataset.formSection || '详情内容',
      }))
      if (landing.current && Math.abs(landing.current.top - scrollTop) > 1) landing.current = null
      const currentId = items.some(({ id }) => id === landing.current?.id)
        ? landing.current.id
        : items[index]?.id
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
  }, [open])

  const jumpTo = (id) => {
    const scroller = scrollRef.current
    const section = document.getElementById(id)
    if (!section || !sectionsRef.current.contains(section)) return
    const offset = section.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    scroller.scrollTo({ top: scroller.scrollTop + offset - 12, behavior: 'instant' })
    landing.current = { id, top: scroller.scrollTop }
    setDirectory((previous) => ({ ...previous, currentId: id }))
    const heading = section.querySelector('[role="heading"][tabindex]') || section
    heading.focus({ preventScroll: true })
  }

  const showDirectory = directory.items.length > 0
  return (
    <div className="erp-business-details-reading">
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
                  onClick={() => jumpTo(id)}
                >
                  {title}
                </DirectoryItem>
              ))}
            </div>
          </Directory>
        ) : null}
        <div className="erp-business-details-reading__scroll" ref={scrollRef}>
          <div className="erp-business-details-reading__sections" id={contentId} tabIndex={-1} ref={sectionsRef}>
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}
