import React from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { HelmetProvider } from 'react-helmet-async'
import { IDBFactory } from 'fake-indexeddb'
import { EmbeddedWorkCenter } from '../../erp/components/WorkCenterSecondaryTabs.jsx'
import { persistAuth, logout, getToken } from '../../common/auth/auth.js'
import { installAdminRpcMocks } from '../../../scripts/style-l1/adminRpcMocks.mjs'
import sampleImage from '../../../../scripts/qa/fixtures/plush-products/cloud_bear.jpg?inline'
import {
  ERP_DESIGN_PREVIEW_CHANNEL,
  ERP_DESIGN_PREVIEW_DOCUMENT,
  erpDesignMobileRole,
  isERPDesignPreviewDocument,
  normalizeERPDesignPath,
} from '../config/devERPDesignPreview.mjs'
import { isolateERPFrameHistory } from './frameHistory.mjs'
import { createPreviewTransport } from './offlineTransport.mjs'
import { readPreviewUnits } from './previewUnits.mjs'
import {
  createPreviewLogin,
  createPreviewProfile,
  installPreviewAuth,
} from './previewAccounts.mjs'
import {
  createPreviewBusinessState,
  installPreviewBusiness,
  makePreviewTasks,
} from './previewBusinessFixtures.mjs'
import 'antd/dist/reset.css'
import '../../tailwind.css'
import '../../erp/styles/app.css'

const {
  parent: host,
  location: { origin },
} = window
const rootElement = document.getElementById('root')
const loginPath = '/admin-login'

function memoryStorage() {
  const values = new Map()
  return {
    get length() {
      return values.size
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(String(key)) ?? null,
    setItem: (key, value) => values.set(String(key), String(value)),
    removeItem: (key) => values.delete(String(key)),
    clear: () => values.clear(),
  }
}

function send(message) {
  host.postMessage({ channel: ERP_DESIGN_PREVIEW_CHANNEL, ...message }, origin)
}

function locationPath(location) {
  return location.pathname + (location.search || '') + (location.hash || '')
}

function splitPath(path) {
  const { pathname, search, hash } = new URL(path, origin)
  return { pathname, search, hash }
}

function reportFailure(error) {
  console.error('ERP 演示加载失败', error)
  send({ type: 'failed' })
}

async function boot() {
  if (host === window) {
    rootElement.textContent = '请从控制台的设计与组件打开 ERP 演示。'
    return
  }
  Object.defineProperties(window, {
    localStorage: { value: memoryStorage(), configurable: true },
    sessionStorage: { value: memoryStorage(), configurable: true },
    indexedDB: { value: new IDBFactory(), configurable: true },
    open: { value: () => null, configurable: true },
  })
  window.__PLUSH_ERP_CUSTOMER_CONFIG__ = {
    customerKey: 'erp-design-preview',
    brand: { companyName: '毛绒玩具 ERP' },
  }
  const history = isolateERPFrameHistory()
  const root = createRoot(rootElement)
  const sms = { enabled: true, attempt: null }
  const business = createPreviewBusinessState()
  let tasks = makePreviewTasks()
  const createTransport = () =>
    createPreviewTransport(origin, () => window.location.href)
  let transport = createTransport()
  let account = ''
  let automatic = false
  let router
  let unsubscribe
  let mountCount = 0
  let queue = Promise.resolve()
  let openingPath = ''
  let loginFrom = ''
  let lastLoginPath = loginPath
  window.fetch = (...args) => transport.fetch(...args)

  const [{ default: App }, { AppAlertProvider }] = await Promise.all([
    import('../../App.jsx'),
    import('../../common/components/modal/AppAlertProvider.jsx'),
  ])

  async function prepare(key) {
    const profile = createPreviewProfile(key)
    const nextTransport = createTransport()
    const installedTasks = await installAdminRpcMocks(nextTransport.page, {
      adminProfileOverride: profile,
      effectiveSessionOverride: profile.effective_session,
      workflowTaskFixtures: tasks,
      loadProductImage: async () => ({ mime_type: 'image/jpeg', content_base64: sampleImage.split(',')[1] }),
      readUnits: (params, productionUnit) =>
        readPreviewUnits(profile, params, productionUnit),
    })
    await installPreviewBusiness(
      nextTransport.page,
      business,
      installedTasks,
      profile
    )
    await installPreviewAuth(nextTransport.page, {
      sms,
      onLogin: async (key) => {
        automatic = false
        return prepare(key)
      },
      onLogout: () => {
        account = ''
        automatic = false
      },
    })
    transport = nextTransport
    tasks = installedTasks
    account = key
    return createPreviewLogin(key, profile)
  }

  function mount(path, state) {
    unsubscribe?.()
    router?.dispose()
    if (path.startsWith('/legal/')) {
      history.reset(
        state.from,
        state.loginReturn ? { from: state.loginReturn } : undefined
      )
      window.history.pushState(
        { idx: 1, key: 'legal', usr: { from: state.from } },
        '',
        ERP_DESIGN_PREVIEW_DOCUMENT + path
      )
    } else {
      history.reset(path, state)
    }
    router = createBrowserRouter([{ path: '*', element: <App /> }], {
      basename: ERP_DESIGN_PREVIEW_DOCUMENT,
    })
    rootElement.dataset.erpPath = path
    unsubscribe = router.subscribe(({ location, historyAction }) => {
      const path = normalizeERPDesignPath(
        locationPath(location).slice(ERP_DESIGN_PREVIEW_DOCUMENT.length)
      )
      if (!path) return
      rootElement.dataset.erpPath = path
      const rawFrom = location.state?.from
      if (path.startsWith(loginPath)) {
        loginFrom = rawFrom?.pathname
          ? normalizeERPDesignPath(
              locationPath(rawFrom).replace(ERP_DESIGN_PREVIEW_DOCUMENT, '')
            )
          : ''
        lastLoginPath = path
      }
      const legal = path.startsWith('/legal/')
      const from = path.startsWith(loginPath) || legal ? loginFrom : ''
      if (openingPath === path) return
      send({
        type: 'location',
        path,
        from,
        legalFrom: legal ? lastLoginPath : '',
        replace: historyAction === 'REPLACE',
      })
    })
    root.render(
      <HelmetProvider key={++mountCount}>
        <AppAlertProvider>
          <EmbeddedWorkCenter.Provider value>
            <RouterProvider router={router} />
          </EmbeddedWorkCenter.Provider>
        </AppAlertProvider>
      </HelmetProvider>
    )
  }

  async function open({ path, from, legalFrom, reset, smsEnabled }) {
    const next = normalizeERPDesignPath(path)
    if (!next) return
    let remount = !router
    if (typeof smsEnabled === 'boolean' && sms.enabled !== smsEnabled) {
      sms.enabled = smsEnabled
      sms.attempt = null
      remount = true
    }
    if (reset) {
      logout()
      localStorage.removeItem('erp:last_entry_target')
      sms.attempt = null
      account = ''
      automatic = false
      remount = true
    }
    const role = erpDesignMobileRole(next)
    const desiredAccount =
      next.startsWith('/erp') || role === 'all' ? 'desktop' : role ? 'team' : ''
    if (
      desiredAccount &&
      (!getToken() || (automatic && account !== desiredAccount))
    ) {
      logout()
      persistAuth(await prepare(desiredAccount))
      automatic = true
      remount = true
    }
    const normalizedFrom = normalizeERPDesignPath(from)
    const returnLocation = normalizedFrom ? splitPath(normalizedFrom) : null
    const legal = next.startsWith('/legal/')
    const requestedLogin = normalizeERPDesignPath(legalFrom)
    const legalReturn = requestedLogin.startsWith(loginPath)
      ? requestedLogin
      : loginPath
    const state = legal
      ? { from: legalReturn, loginReturn: returnLocation }
      : returnLocation
        ? { from: returnLocation }
        : undefined
    const updateReturn =
      loginFrom !== normalizedFrom && (next.startsWith(loginPath) || legal)
    if (next.startsWith(loginPath) || legal) {
      loginFrom = normalizedFrom
      lastLoginPath = legal ? legalReturn : next
    }
    openingPath = next
    try {
      if (remount) mount(next, state)
      else if (next !== rootElement.dataset.erpPath || updateReturn) {
        await router.navigate(next, { state, replace: updateReturn })
      }
    } finally {
      openingPath = ''
    }
    send({ type: 'opened' })
  }

  function handleDocumentLink(event) {
    const anchor = event.target.closest?.('a[href]')
    if (event.defaultPrevented || !anchor) return
    const url = new URL(anchor.href)
    const next =
      url.origin === origin &&
      normalizeERPDesignPath(
        isERPDesignPreviewDocument(url.pathname)
          ? locationPath(url).slice(ERP_DESIGN_PREVIEW_DOCUMENT.length)
          : locationPath(url)
      )
    event.preventDefault()
    if (next) router.navigate(next).catch(reportFailure)
  }

  document.addEventListener('click', handleDocumentLink)
  document.addEventListener('auxclick', handleDocumentLink)
  window.navigation?.addEventListener('navigate', (event) => {
    const url = new URL(event.destination.url)
    if (url.origin === origin && isERPDesignPreviewDocument(url.pathname)) {
      return
    }
    if (!event.cancelable) return
    event.preventDefault()
    const next =
      url.origin === origin && normalizeERPDesignPath(locationPath(url))
    if (next) router.navigate(next).catch(reportFailure)
  })

  await prepare('unassigned')
  window.addEventListener('message', (event) => {
    if (
      event.source !== host ||
      event.origin !== origin ||
      event.data?.channel !== ERP_DESIGN_PREVIEW_CHANNEL
    ) {
      return
    }
    const { data } = event
    if (data.type === 'open') {
      queue = queue.then(() => open(data)).catch(reportFailure)
    }
    if (data.type === 'fail-task-read') {
      transport.failNext(
        'list_role_tasks',
        '演示任务读取失败，请重试',
        (params) => Number(params.limit) > 1
      )
    }
    if (data.type === 'fail-arrival-save') {
      transport.failNext(
        'create_purchase_receipt_from_purchase_order',
        '演示到货提交暂未确认，请重试'
      )
    }
  })
  send({ type: 'ready' })
}

boot().catch(reportFailure)
