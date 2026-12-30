import React, { useLayoutEffect, useRef, useState } from 'react'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import Segmented from '@/common/components/navigation/SlidingSegmented'
import { DevLineEntrySheet } from './DevUIBusinessExamples.jsx'
import { lineEntryMetrics, lineEntryScales } from '../config/lineEntryMetrics.mjs'
import { WorkbenchToolbar } from './WorkbenchPattern.jsx'
import '../styles/dev-line-entry-pressure.css'

export default function DevLineEntryPressure() {
  const [size, setSize] = useState(lineEntryScales[0])
  const [results, setResults] = useState({})
  const root = useRef(null)
  const [revision, setRevision] = useState(0)
  useLayoutEffect(() => {
    const node = root.current
    let frame
    const pending = []
    const samples = []
    const record = (event) => {
      if (!event.target.matches('input, textarea')) return
      pending.push(performance.now())
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = null
        const now = performance.now()
        for (const start of pending) samples.push(now - start)
        pending.length = 0
        if (samples.length > 200) samples.splice(0, samples.length - 200)
        const metrics = lineEntryMetrics(samples)
        setResults((current) => ({ ...current, [size]: metrics }))
      })
    }
    node.addEventListener('input', record, true)
    return () => {
      node.removeEventListener('input', record, true)
      cancelAnimationFrame(frame)
    }
  }, [size, revision])
  const reset = (next) => {
    setResults((current) => ({ ...current, [next]: null }))
    setSize(next)
    setRevision((value) => value + 1)
  }
  return (
    <section className="erp-dev-entry-pressure" aria-label="本机录入测试">
      <p>选择行数后，在下表连续输入。回车移到下一行同一字段，Shift + 回车在多行框内换行。切档会重建当前示例，保留其他档的读数。</p>
      <WorkbenchToolbar tools={<ToolbarButton onClick={() => reset(size)}>重测本档</ToolbarButton>}>
        <Segmented aria-label="明细行数" value={size} options={lineEntryScales.map((value) => ({ value, label: `${value} 行` }))} onChange={reset} />
      </WorkbenchToolbar>
      <div className="erp-dev-tool-table-wrap">
        <AppReadTable className="erp-dev-tool-table" aria-label="输入到下一帧回调的延迟（毫秒）">
          <thead><tr><th>明细行数</th><th>输入次数</th><th>首个样本（毫秒）</th><th>P95（毫秒）</th><th>最慢（毫秒）</th></tr></thead>
          <tbody>{lineEntryScales.map((scale) => {
            const result = results[scale]
            return (
              <tr key={scale} aria-current={scale === size ? 'true' : undefined}>
                <th scope="row">{scale} 行{scale === size ? ' · 当前' : ''}</th>
                <td>{result?.count ?? '未采集'}</td>
                <td>{result ? result.first.toFixed(1) : '—'}</td>
                <td>{result ? result.p95.toFixed(1) : '—'}</td>
                <td>{result ? result.max.toFixed(1) : '—'}</td>
              </tr>
            )
          })}
          </tbody>
        </AppReadTable>
      </div>
      <p className="erp-dev-pressure-note">只记录本档最近 200 次输入到下一帧回调的耗时。P95 表示 95% 的输入在该时间内完成回调，建议至少输入 20 次。本地模拟不提交业务，不计入服务端压测报告。</p>
      <div ref={root} key={revision} className="erp-dev-entry-pressure__sheet">
        <DevLineEntrySheet size={size} />
      </div>
    </section>
  )
}
