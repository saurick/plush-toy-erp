import React, { useEffect, useRef, useState } from 'react'
import { Button, Checkbox } from 'antd'
import DevSimulationControls from './DevSimulationControls.jsx'
import MobileListContinuation from '@/common/components/navigation/MobileListContinuation.jsx'
import '../styles/dev-ui-page-states.css'

const RECORD_COUNT = 27
const BATCH_SIZE = 12

export default function DevUIMobileListContinuationExample({ active = true, simulating }) {
  const [loaded, setLoaded] = useState(BATCH_SIZE)
  const [loading, setLoading] = useState(false)
  const [failNextBatch, setFailNextBatch] = useState(false)
  const [error, setError] = useState('')
  const scrollRef = useRef(null)
  const pending = useRef(null)
  const hasMore = loaded < RECORD_COUNT

  useEffect(() => () => window.clearTimeout(pending.current), [])

  const append = () => {
    if (pending.current !== null || !hasMore) return
    setError('')
    setLoading(true)
    pending.current = window.setTimeout(() => {
      pending.current = null
      setLoading(false)
      setFailNextBatch(false)
      if (failNextBatch) {
        setError('请重试本批读取。')
        return
      }
      setLoaded((count) => Math.min(count + BATCH_SIZE, RECORD_COUNT))
    }, 400)
  }

  const reset = (scene = '可续读') => {
    window.clearTimeout(pending.current)
    pending.current = null
    setLoaded(scene === '已读完' ? RECORD_COUNT : BATCH_SIZE)
    setLoading(scene === '读取中')
    setFailNextBatch(false)
    setError(scene === '读取失败' ? '请重试本批读取。' : '')
    if (simulating) {
      requestAnimationFrame(() => {
        const list = scrollRef.current
        if (list) list.scrollTop = list.scrollHeight
      })
    } else scrollRef.current?.scrollTo(0, 0)
  }

  return (
    <div className="erp-control-example-stack">
      {simulating && (
        <DevSimulationControls
          options={['可续读', '读取中', '读取失败', '已读完']}
          value={loading ? '读取中' : error ? '读取失败' : hasMore ? '可续读' : '已读完'}
          onChange={reset}
        />
      )}
      <div className="erp-control-example-row">
        <Checkbox
          className="erp-control-mobile-list-failure-toggle"
          checked={failNextBatch}
          disabled={loading || !hasMore}
          onChange={(event) => setFailNextBatch(event.target.checked)}
        >
          模拟下一批读取失败
        </Checkbox>
        <Button onClick={() => reset()}>恢复初始内容</Button>
      </div>
      <section className="erp-page-state-phone erp-control-mobile-list-phone" aria-label="手机长列表续读样例">
        <div className="erp-page-state-phone__scroll" data-sample-part="mobile-list-viewport" ref={scrollRef}>
          <ol className="erp-control-mobile-records" aria-label="演示记录">
            {Array.from({ length: loaded }, (_, index) => (
              <li key={index + 1}>演示记录 {String(index + 1).padStart(2, '0')}</li>
            ))}
          </ol>
          <MobileListContinuation
            scrollRef={scrollRef}
            active={active}
            loaded={loaded}
            total={RECORD_COUNT}
            batchSize={BATCH_SIZE}
            hasMore={hasMore}
            loading={loading}
            error={error}
            onMore={append}
          />
        </div>
      </section>
    </div>
  )
}
