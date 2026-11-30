import { useState } from 'react'
import { MenuOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { useLocation } from 'react-router-dom'
import Drawer from '@/common/components/drawer/AppDrawer'
import DevPageNav from './DevPageNav.jsx'
import '../styles/dev-testing-navigation.css'

export function useDevTestingMobileNavigation() {
  const { key } = useLocation()
  const [openedAt, setOpenedAt] = useState(null)
  const open = openedAt === key
  const close = () => setOpenedAt(null)

  return {
    menuTrigger: (
      <Button
        className="erp-dev-testing-mobile-menu-trigger"
        type="text"
        size="small"
        aria-label="打开工作台导航"
        aria-expanded={open}
        aria-haspopup="dialog"
        icon={<MenuOutlined aria-hidden="true" />}
        onClick={() => setOpenedAt(key)}
      />
    ),
    menuDrawer: (
      <Drawer open={open} title="开发页面导航" rootClassName="erp-dev-testing-mobile-menu" placement="left" width={300} onClose={close} destroyOnHidden>
        <DevPageNav onActiveRouteClick={close} onNavigate={close} />
      </Drawer>
    ),
  }
}
