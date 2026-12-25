import React from 'react'
import { PauseCircleOutlined, PlayCircleOutlined } from '@ant-design/icons'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import '../styles/dev-control-simulation.css'

// 各样例维护真实的当前选项和恢复动作，只有能推进过程的样例传入播放控制。
export default function DevSimulationControls({ options, value, onChange, onPlay, playing, paused, disabled }) {
  const running = playing && !paused
  return (
    <div className="erp-sim-controls" data-sample-part="simulation-controls">
      <strong>模拟状态</strong>
      <FilterChipGroup
        aria-label="模拟状态"
        options={options.map((item) => typeof item === 'string' ? { label: item, value: item } : item)}
        value={value}
        disabled={disabled}
        onChange={(next) => onChange(next)}
      />
      {onPlay && (
        <ToolbarButton
          data-sample-part="simulation-play"
          icon={running ? <PauseCircleOutlined aria-hidden /> : <PlayCircleOutlined aria-hidden />}
          onClick={onPlay}
        >
          {running ? '定格演示' : paused ? '继续播放' : '播放流程'}
        </ToolbarButton>
      )}
    </div>
  )
}
