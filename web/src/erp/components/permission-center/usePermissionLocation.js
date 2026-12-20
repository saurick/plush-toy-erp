import { useLayoutEffect, useRef, useState } from 'react'

const sectionsIn = (root) => [
  ...root.querySelectorAll('[data-permission-module]'),
]
const headerHeight = (root) => {
  const height =
    root.querySelector('thead')?.getBoundingClientRect().height || 0
  return height > 1 ? height : 0
}

// 桌面只滚工作区，窄屏沿用页面滚动。定位时仅调整这一个容器。
function scrollOwner(root) {
  return getComputedStyle(root).overflowY === 'visible'
    ? root.closest('.erp-admin-content') || root
    : root
}

export default function usePermissionLocation(
  sections,
  objectMode,
  navigation,
  search,
  filters
) {
  const contentRef = useRef(null)
  const directoryRef = useRef(null)
  const [selection, setSelection] = useState({})
  const group =
    sections.find(
      (item) => item.key === selection.domain && item.items.length
    ) || sections.find((item) => item.items.length)
  const row =
    group?.rows.find((item) => item.key === selection.resource) ||
    group?.rows[0]
  const activeKey = group?.key
  const jump = useRef(null)
  const scrolled = useRef(false)
  const position = useRef(null)

  const choose = (domain, resource, focusKey) => {
    setSelection({ domain, resource })
    jump.current = { focusKey }
  }

  useLayoutEffect(() => {
    const root = contentRef.current
    if (!root || navigation) return
    if (scrolled.current) {
      scrolled.current = false
      return
    }
    const requested = jump.current
    jump.current = null
    const owner = scrollOwner(root)
    const section = sectionsIn(root).find(
      (node) => node.dataset.permissionModule === activeKey
    )
    const target =
      requested?.focusKey &&
      [...root.querySelectorAll('[data-permission-key]')]
        .find((node) => node.dataset.permissionKey === requested.focusKey)
        ?.closest('label')
        ?.querySelector('input')
    if (target) {
      target.focus({ preventScroll: true })
      target.scrollIntoView({ block: 'center' })
    } else if (owner === root || requested) {
      if (section) {
        const delta =
          section.getBoundingClientRect().top -
          owner.getBoundingClientRect().top
        owner.scrollTop += delta - headerHeight(root)
      } else if (owner === root) owner.scrollTop = 0
    }
    // 末组或短结果不一定能顶到表头。忽略程序定位本身产生的滚动事件。
    position.current = owner.scrollTop
  }, [objectMode, navigation, activeKey, selection, search, filters])

  useLayoutEffect(() => {
    const root = contentRef.current
    if (!root || objectMode || navigation) return
    const outer = root.closest('.erp-admin-content')
    const sync = (event) => {
      const owner = event.currentTarget
      if (
        owner !== scrollOwner(root) ||
        position.current === owner.scrollTop ||
        !root.clientHeight
      ) {
        return
      }
      position.current = owner.scrollTop
      const nodes = sectionsIn(root)
      if (!nodes.length) return
      const top = owner.getBoundingClientRect().top + headerHeight(root) + 2
      const atEnd =
        owner.scrollTop > 0 &&
        owner.scrollHeight - owner.scrollTop <= owner.clientHeight + 1
      const active = atEnd
        ? nodes.at(-1)
        : nodes.findLast((node) => node.getBoundingClientRect().top <= top) ||
          nodes[0]
      const domain = active.dataset.permissionModule
      if (domain !== activeKey) {
        scrolled.current = true
        setSelection({ domain })
      }
    }
    root.addEventListener('scroll', sync)
    outer?.addEventListener('scroll', sync)
    return () => {
      root.removeEventListener('scroll', sync)
      outer?.removeEventListener('scroll', sync)
    }
  }, [objectMode, navigation, activeKey])

  useLayoutEffect(() => {
    const rail = directoryRef.current
    const item = rail?.querySelector('[aria-current="true"]')
    if (!item || !rail.clientHeight) return
    const rect = item.getBoundingClientRect()
    const box = rail.getBoundingClientRect()
    if (rect.top < box.top) rail.scrollTop -= box.top - rect.top
    if (rect.bottom > box.bottom) rail.scrollTop += rect.bottom - box.bottom
  }, [activeKey, row?.key, objectMode, navigation])

  return { group, row, choose, contentRef, directoryRef }
}
