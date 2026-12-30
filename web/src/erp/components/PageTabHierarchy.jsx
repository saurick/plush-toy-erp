import React, { useContext } from 'react'
import { PageTabHierarchyContext } from '@/common/components/navigation/PageTabHierarchyContext.mjs'
import SlidingTabList from '@/common/components/navigation/SlidingTabList.jsx'
import { EmbeddedWorkCenter } from './WorkCenterSecondaryTabs.jsx'

export function PageTabHierarchy({ workspace, pageKey, children }) {
  const workCenter = ['task-board', 'business-dashboard', 'global-dashboard'].includes(pageKey)
  const hasPrimaryUnderlineTabs = workspace?.tabs?.length > 1 || workCenter
  return (
    <PageTabHierarchyContext.Provider value={hasPrimaryUnderlineTabs ? 1 : 0}>
      {workCenter ? <EmbeddedWorkCenter.Provider value>{children}</EmbeddedWorkCenter.Provider> : children}
    </PageTabHierarchyContext.Provider>
  )
}

// 切换控件与结果区是兄弟节点，工具栏须把已占用的层级传给结果区及其 portal。
export function PageTabContent({ active, children }) {
  const depth = useContext(PageTabHierarchyContext)
  return (
    <PageTabHierarchyContext.Provider value={active ? depth + 1 : depth}>
      {children}
    </PageTabHierarchyContext.Provider>
  )
}

export function PageViewTabs({ children, ...props }) {
  const depth = useContext(PageTabHierarchyContext)
  if (depth >= 2 && (import.meta.env.DEV || import.meta.env.MODE === 'test')) {
    throw new Error('ERP 页面最多两层视图页签，不能挂载第三层。请将字段条件移到筛选区。')
  }
  return (
    <PageTabContent active>
      <SlidingTabList {...props} boxed={depth > 0} />
      {children}
    </PageTabContent>
  )
}
