import React, { createContext, forwardRef, useCallback, useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { RightOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import './directory.css'

const defaultTitle = <strong>目录</strong>

export function DirectoryHeader({ children = defaultTitle, actions, className = '' }) {
  return (
    <div className={`erp-directory-header ${className}`.trim()}>
      {children}
      {actions ? <div className="erp-directory-header__actions">{actions}</div> : null}
    </div>
  )
}

const DirectoryContext = createContext(null)
const BranchContext = createContext(null)

const Directory = forwardRef(({
  as: Root = 'nav', title = defaultTitle, actions, headerClassName, className = '', children,
  collapsible = true, scopeKey, revealKey, ...props
}, ref) => {
  const generatedId = useId()
  const directoryId = props.id ?? generatedId
  const groups = useRef(new Set())
  const [hasGroups, setHasGroups] = useState(false)
  const [closed, setClosed] = useState(() => new Set())
  const [current, setCurrent] = useState(null)
  const reveal = useRef(false)

  // 子目录可能来自递归组件或异步结果。只登记本目录实际挂载的分组。
  const register = useCallback((id) => {
    groups.current.add(id)
    if (groups.current.size === 1) setHasGroups(true)
    return () => {
      groups.current.delete(id)
      if (!groups.current.size) setHasGroups(false)
      setClosed((prev) => {
        if (!prev.has(id)) return prev
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    }
  }, [])
  const toggle = useCallback((id) => {
    setClosed((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }, [])
  useLayoutEffect(() => {
    setClosed((prev) => prev.size ? new Set() : prev)
  }, [scopeKey])
  // 仅在选中目标改变时打开它的祖先。手动收起当前组不能马上被选中态反向打开。
  useLayoutEffect(() => {
    if (!current?.element.hasAttribute('aria-current') || !current.element.closest('.erp-directory-branch[hidden]')) return
    reveal.current = true
    setClosed((prev) => new Set([...prev].filter((id) => !current.path.includes(id))))
  }, [current, revealKey])
  useLayoutEffect(() => {
    if (!reveal.current || current?.element.closest('.erp-directory-branch[hidden]')) return
    reveal.current = false
    current?.element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [closed, current])

  const context = useMemo(() => collapsible ? { register, toggle, closed, current, setCurrent } : null,
    [collapsible, register, toggle, closed, current])
  const all = collapsible && hasGroups && (
    <Button
      size="small"
      aria-controls={directoryId}
      onClick={() => {
        reveal.current = closed.size > 0
        setClosed(closed.size ? new Set() : new Set(groups.current))
      }}
    >
      {closed.size ? '全部展开' : '全部收起'}
    </Button>
  )
  return (
    <Root {...props} id={directoryId} ref={ref} className={`erp-directory ${className}`.trim()}>
      {title || actions || all ? (
        <DirectoryHeader className={headerClassName} actions={all ? <>{all}{actions}</> : actions}>{title}</DirectoryHeader>
      ) : null}
      <DirectoryContext.Provider value={context}>
        <BranchContext.Provider value={null}>{children}</BranchContext.Provider>
      </DirectoryContext.Provider>
    </Root>
  )
})
Directory.displayName = 'Directory'

export default Directory

export function DirectoryItem({ className = '', href, children, ...props }) {
  const Element = href ? 'a' : 'button'
  const branch = useContext(BranchContext)
  const element = useRef(null)
  const active = props['aria-current'] && props['aria-current'] !== 'false'
  useLayoutEffect(() => {
    if (!branch || !active) return
    const item = { element: element.current, path: branch.path }
    branch.setCurrent(item)
    return () => branch.setCurrent((prev) => prev === item ? null : prev)
  }, [active, branch])

  return (
    <Element
      {...props}
      ref={element}
      type={href ? undefined : 'button'}
      href={href}
      className={`erp-directory-item ${className}`.trim()}
    >
      {children}
    </Element>
  )
}

export function DirectoryGroup({
  as: Group = 'div', branchAs: Branch = 'div', className = '', label, itemProps,
  onSelect, children, ...props
}) {
  const { className: labelClass = '', ...labelProps } = itemProps ?? {}

  const directory = useContext(DirectoryContext)
  const parent = useContext(BranchContext)
  const id = useId()
  const register = directory?.register
  const setCurrent = directory?.setCurrent
  const branch = useMemo(() => setCurrent && ({
    path: [...(parent?.path ?? []), id], setCurrent,
  }), [parent, id, setCurrent])
  useLayoutEffect(() => register?.(id), [register, id])

  const collapsed = directory?.closed.has(id)
  const currentInside = collapsed && directory.current?.path.includes(id)
  const disclosure = directory && {
    type: 'button',
    'aria-controls': id,
    'aria-expanded': !collapsed,
    'aria-current': currentInside ? 'location' : undefined,
    onClick: () => directory.toggle(id),
  }
  const arrow = directory && <RightOutlined aria-hidden="true" rotate={collapsed ? 0 : 90} />
  const heading = onSelect ? (
    <DirectoryItem
      {...labelProps}
      className={`erp-directory-group__link ${labelClass}`.trim()}
      onClick={onSelect}
    >
      {label}
    </DirectoryItem>
  ) : directory ? (
    <button
      {...labelProps}
      {...disclosure}
      className={`erp-directory-item erp-directory-group__link ${labelClass}`.trim()}
    >
      {label}
      {arrow}
    </button>
  ) : (
    <div {...labelProps} className={`erp-directory-group__label ${labelClass}`.trim()}>{label}</div>
  )
  return (
    <Group {...props} className={`erp-directory-group ${className}`.trim()}>
      {onSelect && directory ? (
        <div className="erp-directory-group__row">
          {heading}
          <button
            {...disclosure}
            aria-label={`${collapsed ? '展开' : '收起'}${labelProps.title || labelProps['aria-label'] || '子目录'}`}
            className="erp-directory-item erp-directory-group__toggle"
          >
            {arrow}
          </button>
        </div>
      ) : heading}
      <Branch className="erp-directory-branch" id={id} hidden={collapsed}>
        <BranchContext.Provider value={branch}>{children}</BranchContext.Provider>
      </Branch>
    </Group>
  )
}
