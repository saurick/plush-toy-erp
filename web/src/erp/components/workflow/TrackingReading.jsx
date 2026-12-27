import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import './trackingReading.css'

// 只在第一次选择时读取资料。父级按账号、对象和查询版本更换实例。
export default function TrackingReading({ heading, tabs, footer, scrollRef, label, bodyClass = '', className = '' }) {
  const prefix = useId()
  const [reading, setReading] = useState(tabs[0].value)
  const [visited, setVisited] = useState([tabs[0].value])
  const ownScroll = useRef(null)
  const scroller = scrollRef || ownScroll
  const positions = useRef(new Map())
  const active = tabs.some((tab) => tab.value === reading) ? reading : tabs[0].value
  const options = tabs.map(({ value, label: title }) => ({
    value,
    label: title,
    tabId: `${prefix}-tab-${value}`,
    panelId: `${prefix}-body-${value}`,
  }))
  useLayoutEffect(() => {
    scroller.current.scrollTop = positions.current.get(active) || 0
  }, [active, scroller])
  const change = (next) => {
    positions.current.set(active, scroller.current.scrollTop)
    if (!visited.includes(next)) setVisited([...visited, next])
    setReading(next)
  }
  return (
    <section className={`tracking-reading ${className}`} aria-label={label}>
      <header className="tracking-reading__header">
        {heading}
        <SlidingTabList aria-label="详情查阅" horizontalScroll options={options} value={active} onChange={change} />
      </header>
      <div ref={scroller} className={`tracking-reading__body ${bodyClass}`}>
        {tabs.map(({ value, children }, index) => (
          <div key={value} role="tabpanel" id={options[index].panelId} aria-labelledby={options[index].tabId} hidden={active !== value}>
            {visited.includes(value) && children}
          </div>
        ))}
      </div>
      {footer && <footer className="tracking-reading__actions">{footer}</footer>}
    </section>
  )
}
