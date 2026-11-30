import React, { forwardRef } from 'react'
import './main-sidebar-shell.css'

const MainSidebarShell = forwardRef(({
  as: Sidebar = 'div',
  className = '',
  header,
  headerClassName = '',
  menuAs: Menu = 'div',
  menuProps = {},
  footer,
  footerClassName = '',
  children,
  ...props
}, ref) => {
  const { className: menuClassName = '', ...menuAttributes } = menuProps

  return (
    <Sidebar {...props} ref={ref} className={`erp-main-sidebar ${className}`.trim()}>
      <div className={`erp-main-sidebar__header ${headerClassName}`.trim()}>{header}</div>
      <Menu {...menuAttributes} className={`erp-main-sidebar__menu ${menuClassName}`.trim()}>
        {children}
      </Menu>
      <div className={`erp-main-sidebar__footer ${footerClassName}`.trim()}>{footer}</div>
    </Sidebar>
  )
})
MainSidebarShell.displayName = 'MainSidebarShell'

export default MainSidebarShell
