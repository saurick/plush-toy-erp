import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import AppSelect from '@/common/components/select/AppSelect.jsx'

export function WorkbenchTopicSelect({ label, value, options, disabled, onChange }) {
  return (
    <AppSelect
      className="erp-dev-view-switch__topic"
      aria-label={label}
      value={value}
      options={options}
      disabled={disabled}
      allowClear={false} // 不可清空：工作区始终显示一个已选专题。
      virtual={false}
      onChange={onChange}
    />
  )
}

// 主视图直接显示内容，只有用户主动展开选择器时才列出当前视图的其他专题。
export default function WorkbenchViewSwitch({ topic, disabled, ...tabs }) {
  return (
    <div className="erp-dev-view-switch">
      <SlidingTabList {...tabs} horizontalScroll disabled={disabled} />
      {topic && <WorkbenchTopicSelect {...topic} disabled={disabled} />}
    </div>
  )
}
