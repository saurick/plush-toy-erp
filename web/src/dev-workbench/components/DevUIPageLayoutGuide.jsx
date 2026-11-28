import React, { useEffect, useRef, useState } from 'react'
import { Button, Progress, Switch } from 'antd'
import { FilterOutlined, InfoCircleOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { Link, useLocation, useNavigationType } from 'react-router-dom'
import SearchInput from '@/common/components/SearchInput'
import SlidingTabs from '@/common/components/navigation/SlidingTabs'
import AppTable from '@/common/components/table/AppTable'
import { DEV_UI_DESIGN_ROUTE, DEV_VISUALIZATION_ROUTE } from '../config/devRoutes.mjs'
import { toolbarRows, toolbarViews } from '../config/devToolbarExample.mjs'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'
import DevUIDesignCallouts from './DevUIDesignCallouts.jsx'

const sample = (control) => `${DEV_UI_DESIGN_ROUTE}?page=controls&control=${control}`
const specification = (anchor) => `${DEV_UI_DESIGN_ROUTE}?view=specification&read=reference#${anchor}`
const toolbarRule = specification('business-toolbar-composition')

const AREAS = [
  {
    key: 'navigation',
    title: '侧栏与账号',
    description: '侧栏定位模块，当前采购模块保持选中。账号和外观设置固定在侧栏底部，换页也能在原位置找到。桌面侧栏展开为 206 px，收起为 64 px。',
    example: sample('directory'),
    exampleLabel: '目录导航样例',
    rule: specification('page-shell-dimensions'),
    ruleLabel: '侧栏、页头与间距',
  },
  {
    key: 'header',
    title: '页头与留白',
    description: '页名先交代正在看的对象，刷新紧跟本页。页面外围留 8 px，相邻区块间留 6 px，让条件和结果沿同一边缘排列。',
    example: sample('business-toolbar'),
    exampleLabel: '业务工具栏组合样例',
    rule: specification('page-shell-dimensions'),
    ruleLabel: '侧栏、页头与间距',
  },
  {
    key: 'tabs',
    title: '页签',
    description: '订单列表和采购跟进是同一批采购单的两种看法，所以页签放在查询区左侧。像生产订单和生产执行这样的独立办理入口，页签靠近模块标题。',
    example: sample('navigation'),
    exampleLabel: '页签与视图样例',
    rule: toolbarRule,
    ruleLabel: '页签层级与区域间距',
  },
  {
    key: 'filters',
    title: '搜索与筛选',
    description: '搜索和常用条件紧靠它们影响的结果。按单号或供应商找单可以直接输入，更多条件从旁边的筛选入口打开。',
    example: sample('filters'),
    exampleLabel: '筛选与搜索样例',
    rule: specification('desktop-filter-popovers'),
    ruleLabel: '桌面筛选浮层',
  },
  {
    key: 'actions',
    title: '整页操作',
    description: '新建采购订单属于当前页面，放在查询工具区的动作端。导出筛选结果、调整列作用于整张表，归入表格工具。',
    example: sample('actions'),
    exampleLabel: '主次按钮样例',
    rule: toolbarRule,
    ruleLabel: '工具栏与动作分工',
  },
  {
    key: 'record',
    title: '记录操作',
    description: '选中哪张采购单，就在表格上方显示它的单号和可用动作。把「编辑」「查看」放在单号旁，点之前就知道会影响哪笔记录。',
    example: sample('business-toolbar'),
    exampleLabel: '选中记录操作样例',
    rule: toolbarRule,
    ruleLabel: '当前记录操作区',
  },
  {
    key: 'table',
    title: '结果表格',
    description: '表格紧接查询和记录操作，占据主要阅读区域。按列比较单号、供应商和状态，选中行与上方操作栏指向同一笔记录。有多页结果时，分页跟在表格下面。',
    example: sample('table'),
    exampleLabel: '数据表格样例',
    rule: specification('list-table-width'),
    ruleLabel: '列表横向宽度',
  },
  {
    key: 'chart',
    title: '可视化',
    description: '想比较各状态各有几笔订单时，把数量图放在同一批明细旁或下方。只需逐笔查单时，保留表格即可。',
    example: `${DEV_VISUALIZATION_ROUTE}?type=charts&example=bars`,
    exampleLabel: '柱形图样例',
    rule: buildDevDocsLocation({ path: 'docs/engineering/可视化表达规范.md', headingId: 'visualization-choices' }),
    ruleLabel: '选择图或表的依据',
  },
  {
    key: 'help',
    title: '说明与反馈',
    description: '统计口径紧跟图表，字段说明靠近字段，阻塞原因和恢复动作靠近受影响的操作。次要帮助按需打开，读者可以边看说明边核对原对象。',
    example: sample('help'),
    exampleLabel: '补充说明样例',
    rule: specification('input-hints'),
    ruleLabel: '输入提示与帮助',
  },
]

const orders = toolbarRows('purchase', 'current').slice(0, 4)
const tabs = toolbarViews('purchase', 'current').map(({ value: key, label }) => ({ key, label }))
const columns = [
  { title: '采购单号', dataIndex: 'number' },
  { title: '供应商', dataIndex: 'scopeLabel' },
  { title: '状态', dataIndex: 'statusLabel' },
]
const counts = new Map()
for (const { statusLabel } of orders) counts.set(statusLabel, (counts.get(statusLabel) || 0) + 1)

export default function DevUIPageLayoutGuide({ active = true }) {
  const [collapsed, setCollapsed] = useState(false)
  const guide = useRef(null)
  const location = useLocation()
  const navigation = useNavigationType()
  const rememberLink = (event) => {
    const entry = window.history.state
    const reader = guide.current?.closest('.erp-design-document-content')
    if (reader && (entry?.key ?? 'default') === location.key) {
      window.history.replaceState({
        ...entry,
        layoutGuideReturn: { top: reader.scrollTop, link: event.currentTarget.dataset.layoutLink, collapsed },
      }, '')
    }
  }
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (!active || navigation !== 'POP' || location.hash || params.has('chapter') || params.get('read') === 'reference') return
    const entry = window.history.state
    const saved = (entry?.key ?? 'default') === location.key && entry?.layoutGuideReturn
    if (saved) {
      setCollapsed(saved.collapsed)
      // Restore after the reader has laid out the illustration in the current viewport.
      const frame = requestAnimationFrame(() => {
        const reader = guide.current?.closest('.erp-design-document-content')
        const link = guide.current?.querySelector(`[data-layout-link="${saved.link}"]`)
        if (!reader || !link) return
        reader.scrollTop = saved.top
        link.focus({ preventScroll: true })
        link.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      })
      return () => cancelAnimationFrame(frame)
    }
    if (params.has('point')) guide.current?.querySelector('[data-guide-explanation]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active, location, navigation])
  const areaLinks = (area) => (
    <div className="erp-design-layout-links">
      <Link to={area.example} data-layout-link="example" onClick={rememberLink}>{area.exampleLabel}</Link>
      <Link to={area.rule} data-layout-link="rule" onClick={rememberLink}>规范 · {area.ruleLabel}</Link>
    </div>
  )
  return (
    <div className="erp-design-layout-guide" ref={guide}>
      <label className="erp-design-guide-switch">
        <Switch checked={collapsed} onChange={setCollapsed} aria-label="收起示意侧栏" />
        收起示意侧栏
      </label>
      <DevUIDesignCallouts points={AREAS} selectWholeRegion renderLinks={areaLinks}>
        {(point) => (
          <figure className="erp-design-layout-figure" aria-label="采购订单整页位置图">
            <div className={`erp-design-layout${collapsed ? ' is-collapsed' : ''}`}>
              <div className="erp-design-layout-sidebar">
                {point('navigation', (
                  <div className="erp-design-layout-nav">
                    <strong>{collapsed ? '导航' : '业务导航'}</strong>
                    <span className="erp-design-layout-menu">{collapsed ? '销' : '销售管理'}</span>
                    <b className="erp-design-layout-menu">{collapsed ? '采' : '采购管理'}</b>
                    <span className="erp-design-layout-menu">{collapsed ? '仓' : '仓储管理'}</span>
                    <span className="erp-design-layout-account">{collapsed ? '账号' : '账号 · 外观设置'}</span>
                  </div>
                ))}
              </div>
              <div className="erp-design-layout-content">
                <div className="erp-design-layout-result">
                  {point('header', <div className="erp-design-layout-heading"><strong>采购订单</strong><ReloadOutlined aria-label="刷新" /></div>)}
                </div>
                <div className="erp-design-layout-toolbar">
                  {point('tabs', <div inert=""><SlidingTabs activeKey="orders" items={tabs} size="small" /></div>)}
                  {point('filters', (
                    <div className="erp-design-layout-controls" inert="">
                      <div className="erp-design-layout-search"><SearchInput placeholder="搜单号、材料、供应商" /></div>
                      <Button icon={<FilterOutlined />}>筛选</Button>
                    </div>
                  ))}
                  {point('actions', (
                    <div className="erp-design-layout-controls" inert="">
                      <Button>表格工具</Button>
                      <Button type="primary" icon={<PlusOutlined />}>新建采购订单</Button>
                    </div>
                  ))}
                </div>
                <div className="erp-design-layout-result">
                  {point('record', (
                    <div className="erp-design-layout-controls">
                      <strong>已选 {orders[0].number}</strong>
                      <span inert=""><Button>编辑</Button> <Button>查看</Button></span>
                    </div>
                  ))}
                  {point('table', (
                    <AppTable
                      size="small"
                      pagination={false}
                      rowKey="id"
                      columns={columns}
                      dataSource={orders}
                      rowClassName={(row) => row.id === orders[0].id ? 'ant-table-row-selected' : ''}
                    />
                  ))}
                </div>
                <div className="erp-design-layout-result">
                  {point('chart', (
                    <div className="erp-design-layout-chart">
                      <strong>按状态看订单数</strong>
                      {Array.from(counts, ([label, count]) => (
                        <div key={label}>
                          <span>{label}</span>
                          <Progress percent={count / orders.length * 100} showInfo={false} size="small" strokeColor="var(--erp-primary)" />
                          <span>{count} 笔</span>
                        </div>
                      ))}
                    </div>
                  ))}
                  {point('help', <p className="erp-design-layout-note"><InfoCircleOutlined /> 按上方明细的采购单计数，共 {orders.length} 笔。</p>)}
                </div>
              </div>
            </div>
            <figcaption>采购单与统计数量均为模拟数据。</figcaption>
          </figure>
        )}
      </DevUIDesignCallouts>
    </div>
  )
}
