import React from 'react'
import { Button } from 'antd'
import './toolbarButton.css'

export const ToolbarButton = React.forwardRef(({ className = '', ...props }, ref) => (
  <Button ref={ref} className={['erp-business-toolbar-button', className].filter(Boolean).join(' ')} {...props} />
))
