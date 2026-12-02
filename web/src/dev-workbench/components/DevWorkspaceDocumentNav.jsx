import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import DevTaskNav from './DevTaskNav.jsx'
import { ENGINEERING_DOCUMENT_VIEWS, VISUALIZATION_DOCUMENT_VIEWS } from '../config/devWorkspaceDocumentViews.mjs'

export default function DevWorkspaceDocumentNav({ engineering = false, value }) {
  const navigate = useNavigate()
  const location = useLocation()
  const views = engineering ? ENGINEERING_DOCUMENT_VIEWS : VISUALIZATION_DOCUMENT_VIEWS
  const select = (key) => {
    if (key === value) return
    const target = views.find((item) => item.value === key)
    if (!target) return
    if (engineering && value !== 'skills' && key !== 'skills') {
      const params = new URLSearchParams(location.search)
      params.set('view', key)
      navigate({ pathname: location.pathname, search: params.toString() }, { state: location.state })
    } else {
      navigate(target.to)
    }
  }
  return <DevTaskNav compact ariaLabel={engineering ? '工程规范内容' : '可视化内容'} items={views} value={value} onChange={select} />
}
