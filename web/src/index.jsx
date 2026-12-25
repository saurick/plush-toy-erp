// web/src/index.jsx
import React, { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { HelmetProvider } from 'react-helmet-async'
import 'antd/dist/reset.css'
import './tailwind.css'
import './erp/styles/app.css'
import App from './App'
import { AppAlertProvider } from '@/common/components/modal/AppAlertProvider'
import { redirectToCanonicalLocalDevHost } from '@/common/theme/localDevThemeOrigin.mjs'
import { startBrowserErrorReporting } from '@/common/runtime/browserErrors.js'
import { enableRpcUploadProgress } from '@/common/utils/rpcUpload.mjs'

// 只在开发环境 & 打开开关时启用 mock
const rpcMockEnabled =
  import.meta.env.DEV && import.meta.env.VITE_ENABLE_RPC_MOCK === 'true'

const redirectedLocalDevHost =
  import.meta.env.DEV && redirectToCanonicalLocalDevHost(window)

async function mountApplication() {
  if (redirectedLocalDevHost) return
  if (rpcMockEnabled) {
    const { setupJsonRpcMockServer } = await import('./mocks/jsonRpcMockServer')
    await setupJsonRpcMockServer()
  }
  if (!rpcMockEnabled) {
    // 原生上传不经过开发环境的 fetch 包装，仍沿用同一迁移恢复入口。
    const onUnavailable = import.meta.env.DEV
      ? (await import('./dev-workbench/config/devRuntimeRecovery.mjs')).activateDevRuntimeRecovery
      : undefined
    enableRpcUploadProgress(onUnavailable)
    startBrowserErrorReporting(window)
  }
  const rootElement = document.getElementById('root')
  if (!rootElement) {
    throw new Error('Root element #root not found')
  }

  const root = ReactDOM.createRoot(rootElement)
  const router = createBrowserRouter([{ path: '*', element: <App /> }], {
    basename: import.meta.env.BASE_URL,
  })

  const application = (
    <HelmetProvider>
      <AppAlertProvider>
        <RouterProvider router={router} />
      </AppAlertProvider>
    </HelmetProvider>
  )

  // Mock/Style L1 保留 StrictMode 双挂载探针；真实后端不应承受演练性 RPC 双发。
  root.render(
    rpcMockEnabled ? <StrictMode>{application}</StrictMode> : application
  )
}

mountApplication()
