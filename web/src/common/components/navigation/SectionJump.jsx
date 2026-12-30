import React from 'react'
import { ToolbarButton } from '../ToolbarButton.jsx'

// 只在用户明确选择后移动焦点，不改路由、表单值或列表选择。
export default function SectionJump({ target, children }) {
  const locate = () => {
    const section = target.current
    if (!section) return
    section.focus({ preventScroll: true })
    section.scrollIntoView({ block: 'start', inline: 'nearest' })
  }
  return <ToolbarButton htmlType="button" onClick={locate}>{children}</ToolbarButton>
}
