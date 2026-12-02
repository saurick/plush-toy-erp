import React, { lazy, Suspense, useRef, useState } from 'react'
import { SearchOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import SearchInput from '@/common/components/SearchInput'

const SearchResults = lazy(() => import('./DevWorkspaceSearchResults.jsx'))

export default function DevWorkspaceSearch({ compact }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const buttonRef = useRef(null)
  const fieldRef = useRef(null)
  const drawerField = useRef(null)
  const opener = useRef(null)
  const openSearch = (trigger, value) => {
    opener.current = trigger
    if (value !== undefined) setQuery(value.slice(0, 128))
    setOpen(true)
  }
  return (
    <div className="erp-dev-workspace-search" data-compact={compact || undefined}>
      <Button className="erp-dev-workspace-search__trigger" ref={buttonRef} aria-label="打开全局搜索" icon={<SearchOutlined aria-hidden="true" />} onClick={() => openSearch(buttonRef.current)} />
      <SearchInput
        className="erp-dev-workspace-search__field"
        ref={fieldRef}
        aria-label="全局搜索"
        placeholder="搜索工具或业务节点"
        maxLength={128}
        requireKeyword
        onSearch={(value) => openSearch(fieldRef.current?.input, value)}
      />
      <AppDrawer
        title="全局搜索"
        open={open}
        width="min(640px, 100vw)"
        destroyOnHidden
        onClose={() => setOpen(false)}
        afterOpenChange={(visible) => {
          if (visible) drawerField.current?.focus({ preventScroll: true })
          else if (opener.current?.isConnected) opener.current.focus({ preventScroll: true })
        }}
      >
        <SearchInput ref={drawerField} value={query} onFilter={setQuery} allowClear aria-label="搜索工作台" placeholder="搜索工具、链路、节点或岗位" maxLength={128} />
        <Suspense fallback={<p role="status">正在读取工作台目录…</p>}>
          <SearchResults query={query} close={() => setOpen(false)} />
        </Suspense>
      </AppDrawer>
    </div>
  )
}
