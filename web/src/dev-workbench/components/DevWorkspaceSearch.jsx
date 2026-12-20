import React, { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from 'antd'
import AppDrawer from '@/common/components/drawer/AppDrawer.jsx'
import SearchInput, { SEARCH_ICON } from '@/common/components/SearchInput'

const SearchResults = lazy(() => import('./DevWorkspaceSearchResults.jsx'))

function restoreSearchOpener(opener, opening) {
  if (!opening || opener.current !== opening) return
  opener.current = null
  if (opening.trigger?.isConnected) opening.trigger.focus({ preventScroll: true })
}

export default function DevWorkspaceSearch() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const buttonRef = useRef(null)
  const drawerField = useRef(null)
  const opener = useRef(null)
  const openSearch = (trigger) => {
    opener.current = { trigger, opened: false }
    setOpen(true)
  }
  useEffect(() => {
    const shortcut = (event) => {
      if (event.isComposing || event.defaultPrevented || !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== 'k' || document.querySelector('[role="dialog"]')) return
      const trigger = buttonRef.current
      if (!trigger?.offsetWidth) return
      event.preventDefault()
      openSearch(trigger)
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  useLayoutEffect(() => {
    // The Drawer can unmount before afterOpenChange when its entrance is interrupted.
    const opening = opener.current
    if (!open && opening && !opening.opened) restoreSearchOpener(opener, opening)
  }, [open])

  return (
    <div className="erp-dev-workspace-search">
      <Button
        className="erp-dev-workspace-search__trigger"
        ref={buttonRef}
        aria-label="打开全局搜索"
        icon={SEARCH_ICON}
        onClick={() => openSearch(buttonRef.current)}
      />
      <AppDrawer
        sidePanel={{ purpose: 'global-search' }}
        title="全局搜索"
        open={open}
        width="min(640px, 100vw)"
        destroyOnHidden
        onClose={() => setOpen(false)}
        afterOpenChange={(visible) => {
          const opening = opener.current
          if (visible && opening) {
            opening.opened = true
            drawerField.current?.focus({ preventScroll: true })
          } else if (!visible) {
            queueMicrotask(() => restoreSearchOpener(opener, opening))
          }
        }}
      >
        <SearchInput ref={drawerField} value={query} onFilter={setQuery} allowClear aria-label="搜索工作台" placeholder="查找事项、图形、工具、单据或岗位" maxLength={128} />
        <Suspense fallback={<p role="status">正在读取工作台目录…</p>}>
          <SearchResults query={query} close={() => setOpen(false)} />
        </Suspense>
      </AppDrawer>
    </div>
  )
}
