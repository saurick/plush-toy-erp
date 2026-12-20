import { useLayoutEffect, useRef, useState } from 'react'

function readView(state, scope) {
  return state?.mobileMine?.scope === scope ? state.mobileMine.view : ''
}

const pages = new Set(['display', 'password', 'about'])

export default function useMobileMineNavigation(active, scope) {
  const [view, setView] = useState(() => active ? readView(window.history.state, scope) : '')
  const trigger = useRef(null)
  const busy = useRef(false)
  const pendingLogout = useRef(null)

  useLayoutEffect(() => {
    if (!active) {
      setView('')
      return undefined
    }
    const restore = (event) => {
      if (busy.current) {
        window.history.forward()
        return
      }
      const next = readView(event.state, scope)
      setView(next)
      const logout = pendingLogout.current
      pendingLogout.current = null
      if (!next) logout?.()
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [active, scope])

  useLayoutEffect(() => {
    if (!view && trigger.current) {
      trigger.current.focus({ preventScroll: true })
      trigger.current = null
    }
  }, [view])

  return {
    view,
    busy,
    page: active && pages.has(view) ? view : '',
    open: (next) => (event) => {
      if (view) return
      trigger.current = event.currentTarget
      // 与任务详情一样只压入一层本地历史，保留任务筛选与位置，不保存表单内容。
      window.history.pushState({ ...window.history.state, mobileMine: { view: next, scope } }, '')
      setView(next)
    },
    // 先退回“我的”，让登录页替换原入口，避免重新登录后回到旧账号菜单。
    confirmLogout: (logout) => {
      if (pendingLogout.current || readView(window.history.state, scope) !== 'logout') return
      pendingLogout.current = logout
      window.history.back()
    },
    back: () => {
      if (!busy.current && readView(window.history.state, scope)) window.history.back()
    },
  }
}
