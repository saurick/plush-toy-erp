import { useState } from 'react'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'

// 切换入口可放入所属操作区。只挂载当前正文，避免隐藏图形参与测量或后台渲染。
export function ReadingSwitch({ label, options, value, onChange }) {
  if (options.length < 2) return null
  return <FilterChipGroup aria-label={label} options={options} value={value} onChange={onChange} />
}

export default function WorkbenchReadingViews({ label, initial, options }) {
  const [choice, choose] = useState(initial)
  const current = options.find((item) => item.value === choice) ?? options[0]
  return (
    <>
      <div className="erp-model-row erp-model-apart">
        <ReadingSwitch label={label} options={options} value={current.value} onChange={choose} />
        {current.controls}
      </div>
      {current.content}
    </>
  )
}
