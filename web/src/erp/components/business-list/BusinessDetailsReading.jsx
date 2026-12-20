import React, { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import BusinessFormBody from './BusinessFormBody.jsx'

const BusinessDetailsReading = forwardRef(({ open, children, subview, onNavigationChange }, ref) => {
  const readingRef = useRef(null)
  const bodyRef = useRef(null)
  const subviewRef = useRef(null)
  const returnPosition = useRef(null)
  const [readingHeight, setReadingHeight] = useState(0)
  const subviewKey = subview?.key

  useImperativeHandle(ref, () => ({
    capturePosition(trigger) {
      const scroller = bodyRef.current?.getScroller()
      if (!scroller) return
      returnPosition.current = {
        top: scroller.scrollTop,
        left: scroller.scrollLeft,
        trigger,
      }
      setReadingHeight(readingRef.current.offsetHeight)
    },
  }), [])

  useLayoutEffect(() => {
    if (!open) {
      returnPosition.current = null
      return
    }
    if (subviewKey) {
      subviewRef.current.scrollTo({ top: 0, left: 0, behavior: 'instant' })
      subviewRef.current.focus({ preventScroll: true })
      return
    }
    const position = returnPosition.current
    returnPosition.current = null
    if (position) {
      bodyRef.current?.restoreScroll(position)
      const { trigger } = position
      if (trigger?.isConnected && !trigger.disabled) {
        trigger.focus({ preventScroll: true })
        return
      }
    }
    // 动画入场时也让 Esc 和 Tab 由当前详情接收。
    readingRef.current.focus({ preventScroll: true })
  }, [open, subviewKey])

  return (
    <div
      className="erp-business-details-reading"
      ref={readingRef}
      tabIndex={-1}
      style={subviewKey && !subview.fitContent && readingHeight ? { blockSize: readingHeight, maxBlockSize: '100%' } : undefined}
    >
      <BusinessFormBody
        ref={bodyRef}
        open={open}
        active={!subviewKey}
        hidden={Boolean(subviewKey)}
        minimumSections={2}
        navigationLabel="详情目录"
        tabsLabel="详情页签"
        bodyClassName="erp-business-details-reading__scroll"
        onNavigationChange={onNavigationChange}
        dialog
      >
        {children}
      </BusinessFormBody>
      {subviewKey ? (
        <div
          className="erp-business-form-page__body"
          ref={subviewRef}
          role="region"
          aria-label={subview.title}
          tabIndex={-1}
        >
          {subview.content}
        </div>
      ) : null}
    </div>
  )
})

BusinessDetailsReading.displayName = 'BusinessDetailsReading'

export default BusinessDetailsReading
