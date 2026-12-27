import { createContext, useContext } from 'react'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'

// 嵌入已有主导航的预览时，工作中心内部的内容切换使用分段样式。
export const EmbeddedWorkCenter = createContext(false)

export default function WorkCenterSecondaryTabs(props) {
  const embedded = useContext(EmbeddedWorkCenter)
  return <SlidingTabList {...props} boxed={embedded} />
}
