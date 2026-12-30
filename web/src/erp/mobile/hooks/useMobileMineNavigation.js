import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const pages = new Set(['display', 'password', 'about', 'account', 'phone', 'devices'])
const childPages = { account: ['phone', 'password', 'devices'] }
const views = new Set([...pages, 'roles', 'desktop', 'logout', 'revoke'])

function readView(state, scope) {
  const mine = state?.mobileMine
  return mine?.scope === scope && views.has(mine?.view) ? mine.view : ''
}

export default function useMobileMineNavigation(active, scope) {
  const [view, setView] = useState(() => active ? readView(window.history.state, scope) : '')
  const trigger = useRef(null)
  const roleTrigger = useRef(null)
  const panelRef = useRef(null)
  const detailScroll = useRef(0)
  const detailRef = useRef(null)
  const restoreChild = useRef(null)
  const busy = useRef(false)
  const pendingLogout = useRef(null)
  const page = active && view === 'revoke' ? 'devices' : active && pages.has(view) ? view : ''
  const parent = page ? window.history.state?.mobileMine?.parent : ''

  useLayoutEffect(() => {
    if (!active) {
      setView('')
      trigger.current = null
      restoreChild.current = null
      return undefined
    }
    const restore = (event) => {
      if (busy.current) {
        window.history.forward()
        return
      }
      const next = readView(event.state, scope)
      if (childPages[next]?.includes(view)) restoreChild.current = view
      setView(next)
      const logout = pendingLogout.current
      pendingLogout.current = null
      if (!next) logout?.()
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [active, scope, view])

  useLayoutEffect(() => {
    // 刷新或浏览器前进也能打开岗位选择器，此时没有点击事件可记录入口。
    if (view === 'roles') trigger.current = roleTrigger.current
    else if (view && !trigger.current && pages.has(view)) {
      trigger.current = panelRef.current?.querySelector(`[data-mine-link="${view}"]`)
    }
    if (!view && trigger.current) {
      trigger.current.focus({ preventScroll: true })
      trigger.current = null
    }
  }, [view])

  useEffect(() => {
    if (!restoreChild.current) return
    const target = detailRef.current?.querySelector(`[data-mine-link="${restoreChild.current}"]`)
    restoreChild.current = null
    if (detailRef.current) detailRef.current.scrollTop = detailScroll.current
    target?.focus({ preventScroll: true })
  }, [page])

  return {
    view,
    roleTrigger,
    panelRef,
    busy,
    detailRef,
    page,
    parent,
    open: (next) => (event) => {
      const confirm = view === 'devices' && next === 'revoke'
      if (busy.current || (view && !confirm && !childPages[view]?.includes(next))) return
      if (!view) trigger.current = event.currentTarget
      if (page && !confirm) detailScroll.current = detailRef.current?.scrollTop || 0
      // 保存页面层级，改密表单和登录列表只保留在组件内。
      window.history.pushState({ ...window.history.state, mobileMine: { view: next, scope, parent: confirm ? parent : page } }, '')
      setView(next)
    },
    // 先退回“我的”，让登录页替换原入口，避免重新登录后回到旧账号菜单。
    confirmLogout: (logout) => {
      if (pendingLogout.current || readView(window.history.state, scope) !== 'logout') return
      pendingLogout.current = logout
      window.history.back()
    },
    back: () => {
      if (!busy.current && view && readView(window.history.state, scope) === view) window.history.back()
    },
  }
}
