import { Button, Popover, Typography } from 'antd'
import { InfoCircleOutlined } from '@ant-design/icons'
import { SELECTION_ACTION_GROUPS } from './businessSelectionActions.mjs'

// Presentation only. Include compound actions and custom controls without mounting them twice.
export function readRecordActions(nodes) {
  return [...nodes].sort((a, b) => a.dataset.selectionActionIndex - b.dataset.selectionActionIndex)
    .flatMap((node) => [...node.querySelectorAll('button')].map((button) => {
      const anchor = button.closest('.erp-business-action-tooltip-anchor')
      const busy = button.classList.contains('ant-btn-loading')
      const disabled = busy || button.disabled || button.getAttribute('aria-disabled') === 'true'
      return {
        group: node.dataset.actionCategory,
        label: button.textContent.trim() || button.getAttribute('aria-label') || button.title,
        reason: disabled ? anchor?.getAttribute('aria-label') || button.title ||
          (busy ? '正在处理，请稍候' : '请核对所选记录与办理条件') : '',
      }
    })).filter(({ label }) => label)
}

export default function RecordActionGuide({ actions, details, hint }) {
  const available = actions.filter(({ reason }) => !reason)
  const summary = hint || details[0]?.value
  if (!actions.length && !details.length) return null
  return (
    <div className="erp-record-action-context">
      <Popover
        trigger="click"
        placement="bottomLeft"
        title="操作说明"
        content={
          <div className="erp-record-action-guide">
            {hint && <Typography.Text>{hint}</Typography.Text>}
            {details.map((item) => <div key={item.key || item.label}>{item.label} {item.value}</div>)}
            {Object.entries(SELECTION_ACTION_GROUPS).map(([group, title]) => {
              const items = actions.filter((action) => action.group === group)
              return items.length ? (
                <section key={group}>
                  <Typography.Text strong>{title}</Typography.Text>
                  {items.map(({ label, reason }, index) => (
                    <div className="erp-record-action-guide__item" key={index}>
                      <span>{label}</span>
                      <Typography.Text type={reason ? 'secondary' : 'success'}>{reason || '可用'}</Typography.Text>
                    </div>
                  ))}
                </section>
              ) : null
            })}
          </div>
        }
      >
        <Button type="text" size="small" className="erp-record-action-summary" aria-label={`操作说明，${available.length} / ${actions.length} 可用`}>
          <InfoCircleOutlined />
          <span>操作说明 · {available.length}/{actions.length} 可用</span>
        </Button>
      </Popover>
      {summary && <span className="erp-record-action-summary__hint" title={summary}>{summary}</span>}
    </div>
  )
}
