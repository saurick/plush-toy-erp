import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Button, ConfigProvider, Dropdown, Splitter, theme } from 'antd'
import OverlayScopeProvider from '../../src/common/components/overlay/OverlayScopeProvider.jsx'
import SlidingSegmented from '../../src/common/components/navigation/SlidingSegmented'
import SlidingTabList from '../../src/common/components/navigation/SlidingTabList'
import Tabs from '../../src/common/components/navigation/SlidingTabs'
import DevTaskNav from '../../src/dev-workbench/components/DevTaskNav'
import { ERPThemeContext } from '../../src/common/theme/erpThemeContext'
import { BusinessDataTable, BusinessOperationPanel, BusinessPageLayout, SelectionActionBar } from '../../src/erp/components/business-list/BusinessListLayout'
import 'antd/dist/reset.css'
import '../../src/erp/styles/app.css'
import '../../src/erp/components/businessSplitWorkspace.css'
import '../../src/dev-workbench/styles/index.css'
import '../../src/erp/components/sales-orders/EngineeringMaterialRequest.css'

const options = ['逐项查看', '整张汇总表对照', '订单信息']

function Segment({ id, wrapper = '', className = '', ...props }) {
  return (
    <section
      id={id}
      className={wrapper}
      style={{ minWidth: 0, overflowX: 'auto' }}
    >
      <SlidingSegmented
        aria-label={id}
        className={className}
        options={options}
        {...props}
      />
    </section>
  )
}

function CustomTabs({ id, className, itemClass = '', disabledLast = false }) {
  const [value, setValue] = useState(0)
  return (
    <section id={id}>
      <SlidingTabList className={className} aria-label={id}>
        {options.map((label, index) => (
          <button
            key={label}
            type="button"
            role="tab"
            aria-selected={value === index}
            className={itemClass}
            disabled={disabledLast && index === 2}
            onClick={() => setValue(index)}
          >
            {label}
          </button>
        ))}
      </SlidingTabList>
    </section>
  )
}

function OptionTabs() {
  const [value, setValue] = useState(options[0])
  const [changes, setChanges] = useState(0)
  return (
    <section id="option-tabs">
      <SlidingTabList
        aria-label="受控内容导航"
        block
        value={value}
        options={options.map((label, index) => ({ value: label, label, disabled: index === 2 }))}
        onChange={(nextValue) => {
          setValue(nextValue)
          setChanges((count) => count + 1)
        }}
      />
      <output id="option-tab-changes">{changes}</output>
    </section>
  )
}

function ActionBarMountFixture() {
  const [generation, setGeneration] = useState(0)
  return (
    <section id="action-remount" style={{ width: 320, maxWidth: '100%' }}>
      <button
        id="remount-action-bar"
        type="button"
        onClick={() => setGeneration((value) => value + 1)}
      >
        重新挂载操作条
      </button>
      <div data-toolbar-surface="">
        <SelectionActionBar key={generation} embedded selectedCount={0}>
          {Array.from({ length: 6 }, (_, index) => (
            <Button key={index} size="small">
              操作 {index + 1}
            </Button>
          ))}
        </SelectionActionBar>
      </div>
    </section>
  )
}

const railTheme = { appearance: { listOperationLayout: 'side' } }

function LongActionMenuFixture({ pane, rail = false }) {
  const containerRef = React.useRef(null)
  const [command, setCommand] = useState('')
  const items = Array.from({ length: 30 }, (_, i) => ({ key: String(i), label: `关联记录 ${i + 1}` }))
  const actions = (
    <SelectionActionBar embedded selectedCount={1}>
      <Dropdown trigger={['click']} menu={{ items, onClick: ({ key }) => setCommand(items[Number(key)].label) }}>
        <Button data-business-action-placement="more">相关单据</Button>
      </Dropdown>
      {items.slice(1).map(({ key }, index) => (
        <Button
          key={key}
          data-business-action-placement="more"
          data-business-action-role={index < 12 ? 'action' : 'view'}
          onClick={() => setCommand(`操作 ${index + 2}`)}
        >
          {index === 1 ? '查看采购订单的材料明细与供应商确认交期及历次调整记录' : `操作 ${index + 2}`}
        </Button>
      ))}
    </SelectionActionBar>
  )
  if (rail) {
    return (
      <ERPThemeContext.Provider value={railTheme}>
        <main className="erp-admin-content" data-last-command={command} style={{ height: '100dvh' }}>
          <BusinessPageLayout>
            <BusinessOperationPanel>{actions}</BusinessOperationPanel>
            <BusinessDataTable rowKey="key" columns={[{ title: '单据', dataIndex: 'label' }]} dataSource={items} pagination={false} />
          </BusinessPageLayout>
        </main>
      </ERPThemeContext.Provider>
    )
  }
  const content = (
    <div style={{ minHeight: 1500, paddingTop: 640 }}>
      <section data-last-command={command} style={{ width: 320, maxWidth: '100%', marginInline: 'auto' }}>
        {actions}
      </section>
    </div>
  )
  if (!pane) return <main>{content}</main>
  return (
    <OverlayScopeProvider enabled visible containerRef={containerRef} scopeKey={pane}>
      <section ref={containerRef} data-erp-split-pane={pane} className={`erp-split-pane erp-split-pane--${pane}`}>
        {content}
      </section>
    </OverlayScopeProvider>
  )
}

function ActionMenuWorkspace() {
  const mode = new URLSearchParams(window.location.search).get('actions')
  if (mode !== 'split') return <LongActionMenuFixture rail={mode === 'rail'} />
  return (
    <main className="erp-split-workspace" data-split-open="true" style={{ height: '100dvh', padding: '36px 60px' }}>
      <Splitter className="erp-split-panels">
        <Splitter.Panel defaultSize="32%"><LongActionMenuFixture pane="left" /></Splitter.Panel>
        <Splitter.Panel><LongActionMenuFixture pane="right" /></Splitter.Panel>
      </Splitter>
    </main>
  )
}

function Fixture() {
  const [value, setValue] = useState(options[0])
  const [journeyValue, setJourneyValue] = useState(options[0])
  const [visible, setVisible] = useState(true)
  const [dark, setDark] = useState(false)
  const [calls, setCalls] = useState(0)
  return (
    <ConfigProvider
      theme={{ algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm }}
    >
      <main
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          gap: 28,
          padding: 24,
          maxWidth: 1000,
          color: 'var(--erp-text, #17231c)',
        }}
      >
        <div>
          <button
            id="toggle-theme"
            type="button"
            onClick={() => {
              document.documentElement.dataset.erpTheme = dark
                ? 'light'
                : 'dark'
              document.body.style.background = dark ? '#fff' : '#111827'
              setDark(!dark)
            }}
          >
            切换主题
          </button>
          <button
            id="toggle-visible"
            type="button"
            onClick={() => setVisible(!visible)}
          >
            开关面板
          </button>
          <output id="change-count">{calls}</output>
        </div>
        <Segment id="unequal" onChange={() => setCalls((count) => count + 1)} />
        <Segment id="equal" block defaultValue={options[1]} />
        <Segment id="secondary" hierarchy="secondary" />
        <OptionTabs />
        <CustomTabs id="login" className="erp-login-methods erp-navigation-tabs" />
        <CustomTabs id="progress-detail" className="erp-progress-detail-tabs erp-navigation-tabs" />
        <Segment id="vertical" vertical />
        <Segment
          id="material"
          wrapper="erp-material-summary-modal--mobile"
          className="erp-material-view-switch"
          block
        />
        <Segment id="scope" wrapper="erp-task-board-scope-filter" />
        <Segment id="theme" className="erp-theme-toggle" />
        <Segment
          id="disabled"
          options={[
            options[0],
            { value: 'disabled', label: '不可选', disabled: true },
          ]}
        />
        <Segment
          id="controlled"
          value={options[0]}
          onChange={() => setCalls((count) => count + 1)}
        />
        {visible ? (
          <Segment id="conditional" defaultValue={options[1]} block />
        ) : null}
        <section id="dev-nav">
          <DevTaskNav
            ariaLabel="研发控制台"
            value={value}
            onChange={setValue}
            items={options.map((label) => ({
              label,
              value: label,
              description: '各项业务说明',
            }))}
          />
        </section>
        <section
          id="dev-journey"
          className="erp-dev-customer-workspace"
          style={{ minWidth: 0, width: '100%' }}
        >
          <DevTaskNav
            ariaLabel="客户配置步骤"
            value={journeyValue}
            onChange={setJourneyValue}
            className="erp-dev-customer-journey"
            level="primary"
            items={options.map((label) => ({
              label,
              value: label,
              description: '配置说明',
            }))}
          />
        </section>
        <CustomTabs
          id="workflow"
          className="erp-task-action-drawer__guide-steps"
          itemClass="erp-task-action-drawer__step"
          disabledLast
        />
        <div className="erp-work-instruction-annotation-modal">
          <CustomTabs
            id="images"
            className="erp-work-instruction-annotation-modal__image-tabs erp-navigation-tabs"
          />
        </div>
        <section id="ant-tabs">
          <Tabs
            items={options.map((label) => ({
              key: label,
              label,
              children: label,
            }))}
          />
        </section>
        <section id="card-tabs">
          <Tabs type="card" items={options.map((label) => ({ key: label, label, children: label }))} />
        </section>
        <section id="overflow-tabs" style={{ minWidth: 0 }}>
          <Tabs
            items={[
              '订单与产品明细',
              '生产执行与异常',
              '来源与协同任务',
              '库存与出货记录',
              '财务与结算记录',
            ].map((label) => ({
              key: label,
              label,
              children: label,
            }))}
          />
        </section>
        <ActionBarMountFixture />
      </main>
    </ConfigProvider>
  )
}

createRoot(document.getElementById('root')).render(
  new URLSearchParams(window.location.search).has('actions') ? <ActionMenuWorkspace /> : <Fixture />
)
