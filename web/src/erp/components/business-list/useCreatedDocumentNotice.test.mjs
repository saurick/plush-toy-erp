import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement as h } from 'react'
import { createReactTestHarness } from '../../../../scripts/test/reactRuntime.mjs'

test('回执保留原单，只有用户主动激活才进入目标，任务内和手机不打开来源单', async (t) => {
  const ui = await createReactTestHarness(t)
  const [{ default: useNotice }, { BusinessPageContext }, { MemoryRouter, useLocation }] = await Promise.all([
    import('./useCreatedDocumentNotice.jsx'), import('../../hooks/useBusinessPageContext.js'), import('react-router-dom'),
  ])
  const target = '/erp/warehouse/inbound'
  const data = { message: '登记成功', number: 'IN-31', to: `${target}?receipt_id=31`, label: '打开采购收货单' }
  const profile = { id: 7, effective_session: { pages: ['inbound'], actions: ['purchase.receipt.read'] } }
  let show
  let address
  function Probe({ source, canRead }) {
    const location = useLocation()
    address = location.pathname + location.search
    const [notice, publish] = useNotice(source, canRead)
    show = publish
    return notice
  }
  const render = ({ source = 3, canRead = true, adminProfile = profile, allowedMenuPaths = [target], taskBusiness, path = '/erp/orders' } = {}) =>
    ui.render(h(
      MemoryRouter,
      { key: path, initialEntries: [path], future: { v7_startTransition: true, v7_relativeSplatPath: true } },
      h(BusinessPageContext.Provider, { value: { adminProfile, allowedMenuPaths, taskBusiness } }, h(Probe, { source, canRead }))
    ))
  const open = () => [...ui.container.querySelectorAll('button')].find((button) => button.textContent === data.label)
  const publish = async () => {
    await ui.act(() => show(data))
    assert.match(ui.container.textContent, /登记成功.*IN-31/u)
  }
  await render()
  const earlier = show
  await publish()
  assert.equal(address, '/erp/orders')
  assert.ok(open())
  await render({ source: 4 })
  assert.equal(ui.container.textContent, '')
  await ui.act(() => show({ ...data, number: 'IN-39' }))
  await ui.act(() => earlier(data))
  assert.match(ui.container.textContent, /IN-39/u)
  assert.doesNotMatch(ui.container.textContent, /IN-31/u)
  await render()
  assert.equal(ui.container.textContent, '')
  await publish()
  await render({ adminProfile: { ...profile, id: 9 } })
  assert.equal(ui.container.textContent, '')
  for (const options of [
    { canRead: false },
    { allowedMenuPaths: [] },
    { adminProfile: { ...profile, effective_session: { ...profile.effective_session, pages: [] } } },
    { taskBusiness: { task: { id: 55 } } },
    { path: '/m/warehouse/tasks' },
  ]) {
    await render(options)
    await publish()
    assert.equal(open(), undefined)
  }
  await render()
  await publish()
  await ui.act(() => open().click())
  assert.equal(address, data.to)
})
