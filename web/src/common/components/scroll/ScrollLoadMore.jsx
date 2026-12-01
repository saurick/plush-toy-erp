import React, { useEffect, useRef } from 'react'

export default function ScrollLoadMore({ enabled, onLoadMore, scrollContainerRef }) {
  const tail = useRef(null)

  useEffect(() => {
    const target = tail.current
    if (!enabled || !target || typeof IntersectionObserver !== 'function') return undefined
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.unobserve(target)
      onLoadMore()
    }, { root: scrollContainerRef?.current || null, rootMargin: '120px 0px' })
    observer.observe(target)
    return () => observer.disconnect()
  }, [enabled, onLoadMore, scrollContainerRef])

  return enabled ? <div ref={tail} aria-hidden="true" /> : null
}
