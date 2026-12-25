import { useEffect, useState } from 'react'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { WorkbenchExecutionTrack, WorkbenchToolbar } from './WorkbenchPattern.jsx'

export default function DevRecordPlayback({ items, value, onChange, label }) {
  const [playing, setPlaying] = useState(false)
  const index = items.findIndex(({ key }) => key === value)
  const next = items[index + 1]
  const previous = index > 0 ? items[index - 1] : null
  useEffect(() => {
    if (!playing) return undefined
    const timer = window.setTimeout(() => {
      if (next) onChange(next.key)
      else setPlaying(false)
    }, 850)
    return () => window.clearTimeout(timer)
  }, [playing, next, onChange])
  const select = (key) => {
    setPlaying(false)
    onChange(key)
  }
  if (!items.length) return null
  return (
    <>
      {items.length > 1 ? (
        <WorkbenchToolbar>
          <ToolbarButton disabled={!previous} onClick={() => select(previous.key)}>上一项</ToolbarButton>
          <ToolbarButton
            onClick={() => {
              if (!playing && !next) onChange(items[0].key)
              setPlaying(!playing)
            }}
          >
            {playing ? '暂停回放' : '回放记录'}
          </ToolbarButton>
          <ToolbarButton disabled={!next} onClick={() => select(next.key)}>下一项</ToolbarButton>
          <ToolbarButton disabled={!previous} onClick={() => select(items[0].key)}>回到开始</ToolbarButton>
        </WorkbenchToolbar>
      ) : null}
      <WorkbenchExecutionTrack items={items} value={value} onChange={select} label={label} />
    </>
  )
}
