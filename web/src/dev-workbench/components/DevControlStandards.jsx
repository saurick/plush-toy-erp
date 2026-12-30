import React, { Suspense, cloneElement, useCallback, useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import { Button, ConfigProvider, Typography } from 'antd'
import { DesktopOutlined, EyeOutlined, InfoCircleOutlined, KeyOutlined, ReloadOutlined } from '@ant-design/icons'
import { Link, useLocation, useSearchParams, useSubmit } from 'react-router-dom'
import usageIndex from 'virtual:plush-component-usage'
import { AppReadTable } from '@/common/components/table/AppReadTable.jsx'
import { designSourceSearch } from '../config/devUIDesignReading.mjs'
import { DevReferenceLink } from './DevReadingNavigation.jsx'
import { DiagramViewer } from '@/common/components/diagram/DiagramViewer.jsx'
import { FLOW_LABELS } from '@/common/components/diagram/diagramConnections.mjs'
import SplitLayout from '@/common/components/layout/SplitLayout.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SlidingTabs from '@/common/components/navigation/SlidingTabs'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import { PageTabContent, PageViewTabs } from '@/erp/components/PageTabHierarchy.jsx'
import WorkflowTaskStepNavigation, { workflowTaskStepPanelId } from '@/erp/components/workflow/WorkflowTaskStepNavigation.jsx'
import { MOBILE_STEP_KEYS, WORKFLOW_TASK_ACTION_STEPS } from '@/erp/utils/workflowTaskActionFlow.mjs'
import { WORKFLOW_TASK_RECEIPT_OUTCOMES } from '@/erp/utils/workflowTaskReceipt.mjs'
import FilterChip from '@/common/components/navigation/FilterChip'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import HorizontalScroll from '@/common/components/scroll/HorizontalScroll'
import MobileSubPage from '@/erp/mobile/components/MobileSubPage.jsx'
import MobilePicker from '@/common/components/navigation/MobilePicker.jsx'
import MobileMenuItem from '@/common/components/navigation/MobileMenuItem.jsx'
import MobileListSearch, { MobileListSearchHost } from '@/common/components/navigation/MobileListSearch'
import SearchMatch, { SearchMatchContext } from '@/common/components/SearchMatch'
import MobileFilterPopover from '@/erp/mobile/components/MobileFilterPopover.jsx'
import MobileFilterChoices from '@/erp/mobile/components/MobileFilterChoices.jsx'
import NavigationCountBadge from '@/common/components/navigation/NavigationCountBadge'
import FilterSelect from '@/common/components/select/FilterSelect.jsx'
import SearchInput from '@/common/components/SearchInput'
import { Loading } from '@/common/components/loading'
import { lazyWithDynamicImportRetry } from '@/common/utils/lazyImportRetry.mjs'
import { getBusinessPagePresentation } from '@/erp/config/businessUsabilityCatalog.mjs'
import { useERPTheme } from '@/common/theme/erpTheme'
import ERPThemeScope from '@/common/theme/ERPThemeScope'
import { ERPAppearanceIcon } from '@/common/components/theme/ERPThemeToggle.jsx'
import OverlayScopeProvider from '@/common/components/overlay/OverlayScopeProvider.jsx'
import { ToolbarButton } from '@/common/components/ToolbarButton.jsx'
import { BusinessOperationPanel, BusinessSearchInput } from '@/erp/components/business-list/BusinessListLayout.jsx'
import WorkbenchViewSwitch from './WorkbenchViewSwitch.jsx'
import AppPanel from '@/common/components/layout/AppPanel.jsx'
import { WorkbenchToolbar, WorkbenchFacts } from './WorkbenchPattern.jsx'
import BusinessChainDesignPicker from './flow-state/BusinessChainDesignPicker.jsx'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'
import DevSimulationControls from './DevSimulationControls.jsx'
import { businessCardStates, canPlaySimulation, hasSimulation, localSimulationChecks, simulationTopics } from '../config/devControlSimulation.mjs'
import { CONTROL_USAGE_LOCATIONS } from '../config/devControlUsageLocations.mjs'
import DevUIFeedbackExamples from './DevUIFeedbackExamples.jsx'
import DevSharedComponentGuide, {
  ControlDeviceLabel, DATE_SAMPLE_KEYS, DEVICE_LABELS, DevDateControlSelection, DevUIConsumerName, SHARED_COMPONENT_RULES,
} from './DevSharedComponentGuide.jsx'
import { appliesToControlDevice, controlCatalog, controlScope, controlSearchWords, matchControlText } from '../config/devControlSearch.mjs'
import { componentUsage, USAGE_LABELS } from '../config/devComponentUsage.mjs'
import { UsageButton, UsageDialog, UsageFilter, UsageLabel } from './DevComponentUsage.jsx'
import DevControlUsageTable from './DevControlUsageTable.jsx'
import Directory, { DirectoryGroup, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import DevUIDirectoryExample from './DevUIDirectoryExample.jsx'
import DevUIPaginationExample from './DevUIPaginationExample.jsx'
import DevUIMobileListContinuationExample from './DevUIMobileListContinuationExample.jsx'
import DevUIPageStateExamples, { BusinessCardExample } from './DevUIPageStateExamples.jsx'
import DevUIEmptyExamples from './DevUIEmptyExamples.jsx'
import {
  BasicInputExample,
  DateInputExample,
  GroupedSelectExample,
  InheritedDeliveryExample,
  SelectLongValueExample,
  SelectOperationParameterExample,
} from './DevUIInputExamples.jsx'
import {
  CountedFilterExample,
  BusinessCopyExample,
  FilterPopoverExample,
  FilterSelectExample,
  SearchInputExample,
  TableExample,
  ReadTableExample,
  MatrixTableExample,
} from './DevUISingleControlExamples.jsx'
import DevSelectValueExample from './DevSelectValueExample.jsx'
import DevSupplementalHelpExample from './DevSupplementalHelpExample.jsx'
import {
  PROGRESS_SCOPE_OPTIONS,
  progressQueryFromURL,
} from '../../erp/utils/businessProgress.mjs'
import '../styles/dev-ui-controls.css'

const DevUIStateExamples = lazyWithDynamicImportRetry(
  () => import('./DevUIStateExamples.jsx')
)
const DevUIBusinessExamples = lazyWithDynamicImportRetry(
  () => import('./DevUIBusinessExamples.jsx')
)
const DevSupplierSelectExample = lazyWithDynamicImportRetry(
  () => import('./DevUISourceExamples.jsx').then(({ SupplierSelectExample }) => ({ default: SupplierSelectExample }))
)
const DevSourcePickerExample = lazyWithDynamicImportRetry(
  () => import('./DevUISourceExamples.jsx')
)
const LayoutCompositionExample = lazyWithDynamicImportRetry(() => import('./DevLayoutCompositionExample.jsx'))
const SplitRecordExample = lazyWithDynamicImportRetry(
  () => import('./DevUIFeedbackGuide.jsx').then(({ RecordPreviewExample }) => ({ default: RecordPreviewExample }))
)
const SplitWorkspaceExample = lazyWithDynamicImportRetry(
  () => import('./DevUIFeedbackGuide.jsx').then(({ WorkspaceExample }) => ({ default: WorkspaceExample }))
)
const DevUIBusinessToolbarExample = lazyWithDynamicImportRetry(
  () => import('./DevUIBusinessToolbarExample.jsx')
)
const DevAttachmentUploadExample = lazyWithDynamicImportRetry(
  () => import('./DevAttachmentUploadExample.jsx')
)
const DevProductImagePreviewExample = lazyWithDynamicImportRetry(
  () => import('./DevProductImagePreviewExample.jsx')
)
const DevProductAttachmentThumbnailExample = lazyWithDynamicImportRetry(
  () => import('./DevProductImagePreviewExample.jsx').then(({ ProductAttachmentThumbnailExample }) => ({ default: ProductAttachmentThumbnailExample }))
)
const DevBusinessImagePlaceholderExample = lazyWithDynamicImportRetry(
  () => import('./DevProductImagePreviewExample.jsx').then(({ BusinessImagePlaceholderExample }) => ({ default: BusinessImagePlaceholderExample }))
)
const PURCHASE_PAGE = getBusinessPagePresentation('accessories-purchase')
const MATERIAL_PAGE = getBusinessPagePresentation('materials')
const TASK_PAGE = getBusinessPagePresentation('task-board')
const AUDIT_LOGS_PAGE = getBusinessPagePresentation('system-audit-logs')

const COMPONENT_GUIDE = {
  key: 'components',
  title: '组件使用指南',
}

const COLUMN_SETTINGS_KEYWORDS = ['调整表格列', '调整列', '列设置', '列顺序', '显示和隐藏列']
const LEGEND_RULES = [
  ['流程图、审批图、状态图、关系图、网络拓扑图', '有可见连线时，', '必须提供交互图例'],
  ['时序图、实体关系图、数据血缘图、系统架构图', '', '必须提供专用图例'],
  ['脑图、分层示意图、交互示例、编辑画布', '保留各自的交互方式'],
  ['无连线图、打印、静态导出', '无需选线图例'],
]
const LEGEND_ACTIONS = [
  '同一画布只放一处图例，按当前图形显示线型、节点符号和数量。架构与数据中的实体、字段、关系和消息可以直接点选查详情。',
  `共享图例必须按图源标注「${FLOW_LABELS.bpmn}」和「${FLOW_LABELS.lineage}」，只列本图适用的分类。状态转换、消息交互等按图种命名，单组也要显示标题。路径用实际线型和箭头，色块只标业务领域。`,
  '点线或按 ← → 选线，沿原路径加粗并突出标签和两端。图例可多选，按 Esc 恢复之前的选择。',
  '图例默认展开。画布和图例能并排时，拖动图例左缘调宽，双击恢复默认，拖动中按 Esc 取消。空间不足时图例移到图下。隐藏后画布适应全图，再展开保留栏宽与选线。',
]
const SAMPLE_MODES = [
  { value: 'basic', label: '基础样例' },
  { value: 'states', label: '状态模拟' },
]
const simulationTerms = (key) => [
  '状态模拟', '模拟状态',
  ...(canPlaySimulation(key) ? ['播放流程', '定格演示', '继续播放'] : []),
  ...(simulationTopics[key]?.states ?? []),
  ...(key === 'business-card' ? ['卡片内边距', ...Object.keys(businessCardStates)] : []),
  ...(key === 'task-steps' ? ['审批任务'] : []),
  ...(key === 'attachment-upload' ? ['播放进度', '待上传', '上传中', '处理中', '已上传', '部分失败', '待确认', '只读'] : []),
]

const SEARCH_ALIASES = {
  'attachment-upload': '参考图 模拟图片 工艺参考图 产品参考图 物料参考图 上传文件 添加附件 选择文件 拖入文件 拖放文件 拖拽文件 拖放上传 拖动上传 拖拽上传 上传图片 上传照片 批量上传 多文件上传 上传失败 重新上传 失败重试 上传队列 文件上载 upload file uploader',
  'product-image-preview': '产品参考图 大图 看大图 图片放大 图片缩放 翻看图片 图片浏览 相册',
  'date-range': '时间范围 日期区间 起止日期 开始日期 结束日期',
  'date-time': '时间选择器 日期时间选择器',
  date: '选日 日期选择器 日历',
  'search-input': '查找 检索 搜索栏 查询框 搜索输入框 SearchBox',
  'filter-select': '下拉筛选 筛选选择框 筛选选型 固定选项 分组单选 候选搜索',
  'app-empty': '空状态 暂无数据 无数据 空白提示',
  'app-modal': '对话框 弹出框 Dialog',
  tabs: '标签页 选项卡',
  pagination: '翻页 页码 每页数量',
  table: '列表 表头 列排序 表格排序 选中行 行选择',
  'diagram-viewer': [...LEGEND_RULES.flat(), ...LEGEND_ACTIONS, '左右键'].join(' '),
  drawer: '详情面板 侧边面板 SidePanelLayout 组合样例 分栏内查看附件',
  'split-divider': '拖动分栏 分栏拖动 拖拽分栏 分隔条 分割线 调整栏宽 双栏布局',
  'business-toolbar': ['业务工具栏组合', '组合样例', '同组按钮间距', '分组换行', '快捷筛选', ...COLUMN_SETTINGS_KEYWORDS].join(' '),
  'business-form': '组合样例',
  'workbench-layout': '组合样例 操作区分组 操作区内边距 分组换行 ToolbarGroups',
  'danger-confirm': '组合样例',
  feedback: '组合样例',
  empty: '组合样例',
  navigation: '组合样例',
  'filter-popover': '组合样例 筛选浮层组合',
  input: '组合样例 基础输入 产品名称 填写产品名称',
  select: '组合样例 基础输入 产品类别 选择产品类别 保存样例 下拉框 选择框 下拉菜单',
  'inherited-date': '行交期沿用整单 沿用整单交期',
  'source-picker': '单选供应商或批量选料',
  'text-area': '组合样例 基础输入 编辑备注后查阅规则 文本域 多行输入 备注框',
  filters: '组合样例 筛选与搜索 高亮命中词 手机列表搜索',
  'business-card': 'BusinessCard.Heading BusinessCard.Body BusinessCard.Footer 卡片 通用卡片 通用业务卡片 手机卡片 手机版卡片 移动端卡片 任务卡片 进度卡片 订单进度卡片 流程跟踪卡片 卡片列表',
  'mobile-list-continuation': '手机续取 加载更多',
}
const DIRECT_COLUMN_USAGE = { example: 'toolbar-columns', anchors: [] }
const MERMAID_SAMPLE = `flowchart LR
  draft["填写申请"] submit@--> review["审核资料<br/><span class='erp-mermaid-node-caption'>审核岗</span>"]
  review approved@-->|通过| complete(["确认完成"])
  review rejected@-.->|"退回"| revise["补充资料"]
  review stopped@-.->|"终止"| closed(["本次申请结束"])
  revise resubmit@--> review
  class resubmit diagramReturnWire
  class rejected,stopped diagramWarningWire
  class revise diagramBranch
  class closed diagramBranchTerminal`

const MERMAID_SAMPLE_NODES = [
  { id: 'draft', label: '填写申请' },
  { id: 'review', label: '审核资料 · 审核岗' },
  { id: 'complete', label: '确认完成', terminal: true },
  { id: 'revise', label: '补充资料' },
  { id: 'closed', label: '本次申请结束', terminal: true },
]

const sampleLegend = {
  scope: 'review',
  rememberWidth: false,
  nodes: MERMAID_SAMPLE_NODES.map((node) => ({ ...node, key: node.id, data: { 'graph-node': node.id } })),
  edges: [
    ['submit', 'draft', 'review', 'main', '送审'],
    ['approved', 'review', 'complete', 'main', '通过'],
    ['rejected', 'review', 'revise', 'exception', '退回'],
    ['stopped', 'review', 'closed', 'exception', '终止'],
    ['resubmit', 'revise', 'review', 'return', '重新提交'],
  ].map(([id, from, to, kind, label]) => ({
    id, key: id, from, to, kind, label,
  })),
}

function DiagramLegendUsage() {
  return (
    <div className="erp-control-legend-usage">
      <AppReadTable aria-label="图例适用规则">
        <thead>
          <tr><th scope="col">图形类型</th><th scope="col">图例要求</th></tr>
        </thead>
        <tbody>
          {LEGEND_RULES.map(([types, text, required]) => (
            <tr key={types}>
              <th scope="row">
                {types.split('、').map((type, index, all) => (
                  <span key={type}>{type}{index < all.length - 1 && '、'}</span>
                ))}
              </th>
              <td>{text}{required && <strong>{required}</strong>}</td>
            </tr>
          ))}
        </tbody>
      </AppReadTable>
      <strong>交互要求</strong>
      {LEGEND_ACTIONS.map((action) => <div key={action}>{action}</div>)}
    </div>
  )
}

function DiagramSelectionSample({ sampleTheme, simulating }) {
  const [selected, setSelected] = useState('complete')
  return (
    <>
      {simulating && (
        <DevSimulationControls
          options={[{ value: '', label: '未选节点' }, ...MERMAID_SAMPLE_NODES.map(({ id, label }) => ({ value: id, label }))]}
          value={selected ?? ''}
          onChange={(id) => setSelected(id || null)}
        />
      )}
      <DiagramViewer
        chart={MERMAID_SAMPLE}
        label="示例审核流程"
        themeMode={sampleTheme}
        connectionLegend={sampleLegend}
        interactiveNodes={sampleLegend.nodes}
        interactiveEdges={sampleLegend.edges}
        selectedNodeId={selected}
        onNodeSelect={(id) => setSelected((current) => current === id ? null : id)}
      />
    </>
  )
}

function withUsage(topic) {
  const variants = (options) => options?.map((variant) => ({
    ...variant,
    usage: componentUsage(usageIndex.entries, topic, variant),
  }))
  return {
    ...topic,
    componentRefs: topic.componentRefs ?? [],
    usage: componentUsage(usageIndex.entries, topic),
    variants: variants(topic.variants),
    desktopVariants: variants(topic.desktopVariants),
  }
}

const TOPICS = [
  {
    key: 'business-form-modal',
    device: 'desktop',
    directoryGroup: 'overlays',
    title: '业务编辑弹窗',
    component: 'BusinessFormModal',
    description: '编辑一份草稿，体验字段校验、保存失败、结果未知和关闭保护。',
    usageInSample: true,
    usageRules: [
      ['标题', 'required', '写清正在办理的动作和对象，保留单据上下文。', 'header'],
      ['编辑内容', 'required', '字段和必填校验由办理事项决定。', 'body'],
      ['保存与关闭', 'default', '提供保存和退出入口，关闭后归还焦点。', 'footer'],
      ['离开保护', 'conditional', '修改后未保存，取消时先确认。', 'cancel'],
      ['保存失败', 'conditional', '保留当前输入并说明原因，可以继续编辑或重试。', 'failure'],
      ['结果未知', 'conditional', '先查询本次结果，再决定是否提交。', 'unknown'],
    ],
    checks: [
      '在用法要求中点选一个部位，核对高亮及关闭后归还的焦点。',
      '空标题保存，核对字段错误。',
      '修改后关闭，取消确认后核对输入仍在。',
      '切换保存结果，试重试、查询结果和连续点击。',
    ],
    consumer: { ...PURCHASE_PAGE, task: '选中可登记到货的已批准采购单，点「登记到货」。关闭弹窗，核对焦点回到原入口。' },
  },
  {
    key: 'app-modal',
    device: 'shared',
    mobileConsumer: { title: '规则阅读', task: '打开隐私与使用规则提示，核对标题、阅读链接与关闭后的焦点。' },
    directoryGroup: 'overlays',
    title: '通用弹窗',
    component: 'AppModal',
    description: '在原页面上查看系统信息，体验弹窗标题、页脚和键盘关闭。',
    usageInSample: true,
    usageRules: [
      ['标题与内容', 'required', '标明当前任务，正文由调用方提供。系统信息和外观设置使用标准模式。', 'heading'],
      ['遮罩与焦点', 'default', '打开时聚焦弹窗，关闭后回到打开入口。', 'frame'],
      ['尺寸与页脚', 'optional', '按内容和任务选择尺寸与底部动作。', 'footer'],
    ],
    checks: ['打开标准弹窗，核对标题和页脚。', '按 Esc 关闭，核对焦点回到打开按钮。'],
    consumer: { title: '系统信息与外观设置', task: '从应用导航打开系统信息或外观设置，核对关闭后的焦点。' },
  },
  {
    key: 'business-modal',
    device: 'shared',
    mobileConsumer: { title: '手机我的', task: '点切换至电脑版或退出登录，核对确认内容和取消后的返回位置。' },
    directoryGroup: 'overlays',
    title: '业务弹窗',
    component: 'BusinessModal',
    description: '在原页面上打开业务详情或预览，体验共享尺寸和关闭入口。',
    usageInSample: true,
    usageRules: [
      ['业务标题与正文', 'required', '说明当前记录和任务，正文提供所需详情或预览。', 'heading'],
      ['业务尺寸', 'default', '按任务选择共享尺寸，关闭后可继续使用来源页面。', 'frame'],
      ['带草稿的编辑', 'conditional', '需要字段校验或离开保护时使用业务编辑弹窗。', 'editor'],
    ],
    checks: ['打开预览，核对正文、标题和关闭动作。', '关闭后重新打开，核对来源仍可操作。'],
    consumer: { ...PURCHASE_PAGE, task: '打开采购订单的收货进度，核对弹窗标题、内容与关闭。' },
  },
  {
    key: 'drawer',
    device: 'shared',
    mobileConsumer: { title: '手机任务管理', task: '打开关联任务，核对收起后仍在原任务。附件逐层返回在电脑端核对。' },
    directoryGroup: 'overlays',
    title: '详情分栏',
    component: 'AppPanel',
    componentRefs: ['BusinessModal'],
    description: '打开任务摘要，再查看附件。样例只展示文件名和逐层返回，文件留在本地。电脑端可拖动分隔条调宽。',
    usageInSample: true,
    usageRules: [
      ['标题与上下文', 'required', '说明正在查看的对象，保留来源记录的上下文。', 'heading'],
      ['侧边展开', 'default', '任务统一默认占右栏 48%，进度详情默认占 45%。点「展开宽屏」在原位查阅大表，点「恢复分栏」回到原宽度。左栏可切换任务，未保存时先确认。普通记录详情默认占 35%。拖动分隔条调宽，聚焦面板后按 Esc 返回。', 'frame'],
      ['宽度与附加动作', 'optional', '按内容选择宽度，只呈现当前任务所需的动作。', 'body'],
      ['附件预览', 'conditional', '有查看权限且文件可预览时，在当前任务中打开预览，保留任务摘要。', 'preview'],
      ['逐层返回', 'default', '关闭预览后继续查看任务，焦点回到预览入口。再次按 Esc 返回来源。', 'return'],
    ],
    checks: ['打开任务摘要，再打开附件预览。', '按 Esc 关闭预览，核对摘要仍在且焦点回到预览入口。', '再按 Esc，核对焦点回到来源入口。'],
    consumer: { ...TASK_PAGE, task: '打开有图片或 PDF 附件的任务，在有查看权限时点「任务附件」再点「预览」。依次关闭预览和附件列表，核对仍在原任务。' },
  },
  {
    key: 'alert-dialog',
    device: 'desktop',
    directoryGroup: 'feedback',
    title: '会话提示',
    component: 'AlertDialog',
    description: '演示桌面 ERP 登录状态失效时的提示。',
    usageInSample: true,
    usageRules: [
      ['提示名称与下一步', 'required', '说明当前会话状态，提供明确动作，例如重新登录。', 'heading'],
      ['关闭与焦点', 'default', '按 Esc 或点击遮罩可关闭，关闭后焦点回到入口。', 'frame'],
      ['补充说明', 'optional', '标题与动作不足以说明情况时提供正文。', 'message'],
      ['异步确认', 'conditional', '处理期间阻止重复点击，失败时保留提示和重试动作。', 'action'],
    ],
    checks: [
      '打开提示，核对标题和“重新登录”按钮的焦点。',
      '点击“重新登录”，核对样例关闭。',
      '分别按 Esc 和点击遮罩，核对提示关闭和焦点返回。',
    ],
    consumer: { title: '桌面 ERP 登录失效', task: '登录状态失效时，点击“重新登录”进入登录页。' },
  },
  {
    key: 'feedback',
    device: 'shared',
    mobileConsumer: { title: '手机我的', task: '调整显示设置，核对保存状态和失败后的重试入口。' },
    directoryGroup: 'feedback',
    title: '操作反馈',
    summary: '复制成功提示',
    description: '对照短提示（Toast）、可关闭的复制提示、持续通知和原处恢复。',
    usageRules: [
      ['操作结果', 'required', '用岗位语言说明实际结果和下一步。'],
      ['即时结果', 'default', '用短消息说明结果，保留当前操作焦点。'],
      ['复制成功', 'conditional', '每次复制单独显示一条提示，可点 × 关闭其中一条。'],
      ['可恢复错误', 'conditional', '在原处或持续通知中提供错误原因和恢复入口。'],
    ],
    checks: [
      '触发短提示，核对消失后仍能继续操作。',
      '连续点复制成功 Toast，核对叠放上限和单条关闭。',
      '触发持续通知或区域错误，试一次恢复。',
    ],
    componentRefs: ['message', 'notification', 'Alert'],
    consumer: { ...PURCHASE_PAGE, task: '查看采购操作结果，核对短消息和需要恢复的错误提示。' },
  },
  {
    key: 'danger-confirm',
    device: 'desktop',
    directoryGroup: 'feedback',
    title: '危险操作确认',
    summary: '作废草稿、默认取消和结果',
    description: '作废前先说明影响。用同一份演示草稿核对取消、确认和重复操作。',
    usageRules: [
      ['对象与后果', 'required', '明确要操作哪条记录以及确认后的影响。'],
      ['取消与焦点', 'default', '默认聚焦保留草稿的动作，取消后保持原状态。'],
      ['动作结果', 'conditional', '确认后执行。成功后展示实际结果，并阻止重复作废。'],
    ],
    checks: ['打开确认框，核对作废后果和默认焦点。', '取消后核对草稿仍在。', '确认后核对作废结果和入口禁用。'],
    componentRefs: ['useModal'],
    consumer: { ...PURCHASE_PAGE, task: '打开订单状态操作的确认框，核对后果和取消后的原记录状态。' },
  },
  {
    key: 'business-form',
    device: 'desktop',
    directoryGroup: 'patterns',
    title: '业务表单与明细',
    variants: [
      { value: 'form', label: '表单编辑' },
      {
        value: 'adaptive-details',
        label: '明细补充区',
        keywords: '字段宽度 自适应布局 长名称 窄栏 采购明细 出货明细',
        description: '在同一行组填写编码、名称、颜色和备注，核对长短字段的宽度和窄栏换行。',
        checks: [
          '编辑颜色与长材料名称，核对名称可换行、备注可连续输入。',
          '缩窄窗口，核对字段按录入顺序换行。',
          '清空主行材料名称后保存，核对定位到错误字段，补齐后再保存。',
        ],
        consumer: { ...PURCHASE_PAGE, task: '打开采购明细核对下单资料与产品来源。出货明细使用同一布局组织追溯、箱号、包装说明和备注。' },
      },
      {
        value: 'wide-lines',
        label: '多列明细',
        keywords: '长值与多列 横向滚动 BusinessLineItemsTable',
        description: '在窄区域内填写多列明细，核对锁定值、列宽和横向滚动。',
        checks: [
          '对照长短名称，展开候选核对编码等识别信息。',
          '搜索并选择仓库，再清空。核对批次同步清空。',
          '切换窄区域和增加 4 列，横向查看右侧字段，再恢复初始内容。',
        ],
        consumer: { ...getBusinessPagePresentation('shipments'), task: '打开出货编辑页，核对产品、SKU、仓库、批次与明细横向滚动。' },
      },
    ],
    summary: '整页编辑、校验与离开保护',
    description: '本地虚构数据',
    usageRules: [
      ['整页编辑', 'required', '保留输入、分区和返回上下文，局部专项动作使用业务编辑弹窗。'],
      ['草稿明细', 'conditional', '有明细时复用分组、增删与错误定位。来源、校验和保存由调用方负责。'],
      ['明细补充区', 'conditional', '按字段内容划分宽度，窄栏按顺序换行。部位、包装和来源等字段由业务模块提供。'],
      ['多列明细', 'conditional', '按任务分配最小列宽，列数增加时让明细区域横向滚动。'],
      ['明细表头', 'default', '普通明细、紧凑明细与联系人共用表头、必填标记和表框。'],
      ['行操作', 'optional', '按权限及业务状态提供复制或移除，沿用共享描边和危险色。'],
      ['备注', 'default', '至少两行起步并随文本增高。编辑时显示计数，查看时保留全文。'],
      ['失败与离开', 'conditional', '保存失败保留输入，修改后未保存时先确认离开。演示保存更新本地样例。'],
    ],
    checks: [
      '切换普通明细、紧凑字段明细和联系人，修改字段后切回，核对输入保留。复制联系人后，核对主联系人仍在原条目。',
      '添加第二条材料，在首行按回车移至下一行同一字段。多行说明用 Shift + 回车换行。大量明细的连续录入由「明细录入压测」自动化场景核对。',
      '在备注中输入多行再清空，核对高度和计数恢复。清空草稿名称后保存，查看错误定位。',
      '移除明细查看空态，再添加。修改后切换样例，分别核对继续编辑和放弃修改。',
      '在「模拟保存结果」中选「首次失败后重试」，点「保存」查看失败提示，再次保存后继续编辑。',
    ],
    componentRefs: [
      'BusinessFormPage', 'BusinessFormSection', 'BusinessLineItemsSection',
      'BusinessLineItemsTable', 'BusinessLineItemRow', 'BusinessLineTable', 'BusinessLineItemActionButton',
      'ContactFormList', 'BusinessTextArea', 'DateInput',
    ],
    consumer: { ...PURCHASE_PAGE, task: '打开新建或编辑，核对整页表单、材料明细与返回列表；浏览验证无需保存真实单据。' },
  },
  {
    key: 'source-picker',
    device: 'desktop',
    directoryGroup: 'overlays',
    title: '来源选择',
    component: 'SourceImportPickerModal',
    variants: [
      { value: 'materials', label: '批量选料', keywords: 'RemoteReferencePicker RemoteReferencePickerControl 从材料库添加 批量材料' },
      {
        value: 'supplier',
        component: 'RemoteReferenceSelect',
        label: '单选供应商',
        keywords: 'RemoteReferenceSelect RemoteReferenceSelectControl 采购供应商',
        description: '在采购草稿中搜索供应商，选中一项即回填当前资料，清空后可重新选择。',
        usageRules: [
          ['供应商候选', 'required', '按编号或名称查找，选中即填入表单。'],
          ['清空供应商', 'default', '主动清空后保留空值；材料清单的临时选项独立管理。'],
        ],
        checks: ['按名称或编号查找供应商，选中后核对当前值。', '清空供应商，切到批量选料核对其已确认材料。'],
        consumer: { ...PURCHASE_PAGE, task: '新建或编辑采购订单，搜索、更换并清空供应商，在提交前核对字段。' },
      },
    ],
    summary: '搜索、跨页多选与关闭恢复',
    description: '使用正式来源选择弹窗操作本地材料清单，核对搜索、跨页选择、停用限制、空态和读取恢复。',
    usageRules: [
      ['来源与确认', 'required', '明确选择范围和何时应用。字段映射、去重及业务写入由调用方负责。'],
      ['搜索与分页', 'default', '共用搜索和分页，翻页时保留选择。'],
      ['大量远程资料', 'conditional', '使用 RemoteReferencePicker 或 RemoteReferenceSelect，沿用读取、分页、取消及权限。'],
      ['停用材料', 'conditional', '停用记录保留名称及不可选择原因。'],
      ['加载与失败', 'conditional', '读取期间禁用确认。失败后说明原因，保留已经读取的清单并允许重读。'],
      ['关闭与清空', 'default', '取消保留已确认结果，重开清理临时选择。'],
      ['清空已添加材料', 'optional', '在来源弹窗外清空已确认的演示结果。'],
    ],
    checks: [
      '选择第一页和第二页的材料，核对已选汇总；停用材料不可选。',
      '输入关键词后搜索，再清空筛选；取消后重新打开，确认临时选择已清空。',
      '加载时确认不可用；空列表或读取失败时重新加载，再确认并清空结果。',
    ],
    componentRefs: [
      'SourceImportPickerModal', 'BusinessModal', 'SearchInput', 'AppTable', 'AppPagination',
      'RemoteReferencePicker', 'RemoteReferenceSelect', 'RemoteReferencePickerControl', 'RemoteReferenceSelectControl',
    ],
    consumer: { ...PURCHASE_PAGE, task: '进入编辑页的“从材料库添加”，核对远程搜索、跨页选择与清空；取消返回，不提交业务数据。' },
  },
  {
    key: 'attachment-upload',
    device: 'shared',
    directoryGroup: 'inputs',
    title: '附件上传',
    component: 'BusinessAttachmentPanel',
    componentRefs: ['BusinessAttachmentPanelView', 'BusinessAttachmentModalButton'],
    description: '预览或下载工艺、产品和物料参考图。切换八种附件状态，播放传输和等待回执的过程，也可以用本地文件试传。',
    usageRules: [
      ['模拟状态', 'default', '选「上传中」停在第二份文件的 60%，选「处理中」查看等待回执的画面。「只读」可查看和下载。'],
      ['选择文件', 'required', '在「无附件」中加入两份示例文件，或选择、拖入本地文件。'],
      ['排队与进度', 'default', '在「状态模拟」里点「播放流程」逐个上传，可中途定格。传输结束后等回执，已确认的文件才计入成功数。'],
      ['失败重试', 'conditional', '「部分失败」可直接重试失败项。「待确认」先重新核对，避免重复上传。手动试传可选首个文件失败一次。'],
    ],
    checks: ['进入「状态模拟」，选「上传中」并继续播放，核对排队和服务端处理状态。', '分别试「部分失败」的重试和「待确认」的重新核对。', '切到「只读」核对预览与下载，再重置演示，确认列表清空。'],
    consumer: { ...getBusinessPagePresentation('material-bom'), task: '在有编辑权限的物料清单草稿里打开「备注与附件」。新建时随保存上传，已有草稿可选文件后上传。' },
    mobileConsumer: { title: '手机任务办理', task: '在允许上传的任务中打开「附件」，按权限选择文件、照片或拍照。' },
  },
  {
    key: 'product-image-preview',
    device: 'shared',
    mobileConsumer: { title: '手机业务汇总', task: '在业务汇总中点产品图片，关闭后继续查看当前记录。' },
    directoryGroup: 'overlays',
    title: '图片预览',
    component: 'BusinessImagePreview',
    summary: '看图、产品图集与方向键翻图',
    description: '打开产品大图，翻看同款的主图和辅图，也可以切换产品或放大看细节。',
    usageRules: [
      ['打开入口', 'required', '提供可以聚焦的入口。预览打开后显示当前图片和产品身份。'],
      ['产品与图片切换', 'default', '用产品条选款。按左右方向键或点底部箭头翻看当前产品的图片，首尾停住。'],
      ['缩放与关闭', 'default', '可放大、缩小或恢复适应屏幕。按 Esc 或点关闭后，焦点回到入口。'],
    ],
    checks: [
      '打开大图，按 → 查看辅图，再按 ← 返回主图。',
      '换到草莓小熊，核对单图状态。放大后点“适应屏幕”。',
      '按 Esc 关闭，核对焦点回到打开图片的按钮。',
    ],
    consumer: { ...getBusinessPagePresentation('sales-orders'), task: '在销售订单列表点击产品缩略图，核对当前产品、方向键翻图和关闭后的位置。' },
  },
  {
    key: 'product-attachment-thumbnail',
    device: 'shared',
    mobileConsumer: { title: '手机业务汇总', task: '核对业务汇总卡片中的产品缩略图与预览。' },
    directoryGroup: 'overlays',
    title: '产品附件缩略图',
    component: 'ProductAttachmentThumbnail',
    description: '查看产品附件的缩略图，点击缩略图打开大图。',
    usageRules: [
      ['缩略图读取', 'required', '按产品图片读取权限加载当前附件，并显示相应状态。'],
      ['打开与返回', 'default', '在需要看图的页面从缩略图打开预览，关闭后回到该缩略图。'],
    ],
    checks: ['点击口袋小象缩略图，查看大图。', '按 →、← 翻图，再按 Esc 返回缩略图。'],
    consumer: { ...getBusinessPagePresentation('sales-orders'), task: '查看销售订单列表中的产品缩略图，核对显示与预览入口。' },
  },
  {
    key: 'business-image-placeholder',
    device: 'shared',
    mobileConsumer: { title: '手机任务管理', task: '在没有产品图的任务卡片中核对占位状态。' },
    directoryGroup: 'feedback',
    title: '图片占位',
    component: 'BusinessImagePlaceholder',
    description: '并排查看暂无图、加载中、加载失败和无权限的显示状态。',
    usageRules: [
      ['图片状态', 'required', '根据实际状态显示对应提示，保持与缩略图占用相同的空间。'],
    ],
    checks: ['核对四种状态的文字提示和尺寸。'],
    consumer: { ...getBusinessPagePresentation('sales-orders'), task: '查看没有可用产品图片的记录，核对缩略图位置上的提示。' },
  },
  {
    key: 'split-divider',
    device: 'desktop',
    directoryGroup: 'navigation',
    title: '左右分栏',
    component: 'SplitDivider',
    summary: '固定并排或拖动分隔条，调整目录、详情和两个工作区的宽度',
    description: '目录和正文常显，默认阅读第一篇。记录详情等选中后打开，第二个独立页面由用户主动开启。',
    variants: [
      {
        value: 'docs',
        label: '可拖动分栏',
        keywords: '目录与正文 文档阅读 项目文档 文档目录 DevDocsLayout SplitLayout useSplitWidth 流程跟踪 建模工作台 步骤详情',
        consumer: { title: '文档与规范', task: '选中文档，拖动目录右缘。重新打开后核对目录宽度，再双击分隔条复位。' },
      },
      {
        value: 'fixed',
        label: '固定分栏',
        component: 'SplitLayout',
        componentRefs: [],
        keywords: '并排阅读 固定布局 无手柄',
        description: '两块内容需要的空间相近时，用等宽分栏。中间没有手柄，窗口变窄时自动换行。',
        usageRules: [
          ['并排条件', 'required', '两块内容各有标题，能分别阅读。卡片里的字段和指标用普通网格排列。'],
          ['等宽与间距', 'default', '用 SplitLayout 放两个直接子项，平分扣除间距后的宽度。中间只留空隙，不加手柄或键盘停靠点。'],
          ['目录选择', 'required', '一次只选一篇。换项时保留目录位置，选中标记和正文标题一起更新。'],
          ['正文对照', 'required', '正文先显示所选标题，再显示本节内容。换项直接替换正文，避免在旧内容下追加。'],
          ['窄栏顺序', 'conditional', '放不下两列各 260px 和中间间距时，目录在上、正文在下。放宽后恢复等宽，保留当前选择。'],
        ],
        checks: [
          '选「架构边界」，核对正文显示「业务与系统职责」。',
          '聚焦「实施手册」后按 Tab，确认焦点不会停在两栏之间。',
          '缩窄再放宽窗口，核对排列顺序和选中的文档。',
        ],
        consumer: null,
      },
      {
        value: 'records',
        label: '列表与详情',
        component: 'RecordDetailLayout',
        componentRefs: ['SplitDivider', 'useSplitWidth'],
        keywords: 'RecordDetailLayout 点选查阅 按需分栏 点击后打开 审计 操作审计日志 生产记录',
        description: '先显示完整列表。点一笔采购记录或按 Enter、空格，才打开详情。连续换行时复用同一栏。',
        usageRules: [
          ['记录入口', 'required', '初次进入不预选首行、不占详情宽度。点记录或键盘确认后查看，复制、链接及拖选文字不打开详情。'],
          ['单号与详情', 'required', '右栏的单号、状态和说明跟随选中行。筛选或翻页后，移出结果的记录不能留在右栏。'],
          ['逐条核对', 'default', '用上一条、下一条或在记录上按 ↑ ↓ 切换。序号按当前页顺序更新，到首尾时停用相应按钮。'],
          ['详情宽度', 'default', '右栏初始占可用宽度的 35%，至少留 350px。向左拖动详情左缘可加宽，列表和当前记录保持不变。'],
          ['关闭与返回', 'required', '并排时点关闭或在分栏内按 Esc 收起详情，焦点回到原记录，保留列表位置。'],
          ['单条查阅', 'conditional', '两栏放不下时，从记录打开单条详情。样例在当前区域查看详情。'],
        ],
        checks: [
          '选 CG-018，再按 ↓ 切到 CG-019，核对右栏显示「已取消」和规格调整原因。',
          '点「下一条」到末条，确认不能继续向下。按 Esc 关闭，检查焦点回到 CG-020。',
          '缩窄窗口，点一条记录打开详情，关闭后继续选另一条。',
        ],
        consumer: { ...AUDIT_LOGS_PAGE, task: '连续选择两条记录，再筛选或翻页。核对旧详情退出，窄栏仍能打开单条详情。' },
      },
      {
        value: 'workspace',
        label: '页头分栏',
        component: 'WorkspaceSplitter',
        componentRefs: ['useWorkspaceWidth', 'BusinessSplitWorkspace'],
        keywords: 'WorkspaceSplitter useWorkspaceWidth BusinessSplitWorkspace 双工作区 双页对照',
        description: '需要同时查两张单据时，从页头打开第二个页面。样例演示分栏后的查询、选单和调宽，可分别操作采购订单与收货记录。',
        usageRules: [
          ['独立页面', 'required', '正式页面用 BusinessSplitWorkspace，两栏各有标题和查询条件。若右侧跟随左侧选中行，改用「列表与详情」。'],
          ['分栏搜索', 'required', '按单号或材料搜索，只更新输入所在栏的结果并清掉该栏旧选择。另一栏保留查询和当前单号。'],
          ['当前单号', 'required', '每栏单独选一条，栏底显示对应单号。同名材料也要核对两边的单号，不自动配对。'],
          ['无匹配与清空', 'conditional', '查不到时在本栏提示清除搜索条件。清空后恢复候选，重新选单，另一栏仍可操作。'],
          ['工作区比例', 'default', '并排时各占 50%。拖动中线可把左栏调到 32%～68%，← → 每次调 1 个百分点。双击或按 Enter 平分，拖动中按 Esc 撤销。'],
          ['窄窗与收起', 'conditional', '窄窗一次看一页，切换保留各页查询与选择。收起再展开保留附加页草稿。'],
        ],
        checks: [
          '左栏搜「填充棉」并选 CG-020，核对右栏仍选中 SH-102。',
          '右栏搜「无此单」，清空后选 SH-103，检查左栏仍显示 CG-020。',
          '聚焦中线，按 ← 再按 Enter，核对两边恢复等宽且选单不变。',
        ],
        consumer: { ...PURCHASE_PAGE, task: '从页头分栏打开收货入库，分别搜索。左右互换、收起再展开，核对两页各自的查询和选择。' },
      },
    ],
    usageRules: [
      ['目录与正文', 'required', '普通双栏用 SplitLayout 开启 resizable。目录负责选择，正文显示当前篇目。已有专用窄屏入口的文档阅读可直接复用 SplitDivider。'],
      ['当前篇目', 'required', '目录只标记当前项，正文标题与它一致。换篇时更新正文，调宽时保留选中的篇目。'],
      ['初始栏宽', 'default', '扣除分隔条后，目录占 25%，正文占 75%。用 initialRatio 调整比例，先满足两侧最小可读宽度。'],
      ['拖动与取消', 'required', '拖动短竖条时两栏同步变化，松手保留宽度。拖动中按 Esc 回到本次拖动前的位置。'],
      ['键盘与复位', 'required', '分隔条要说明调节对象。聚焦后按 ← → 每次移动 20px，Home 和 End 调到最窄和最宽，Enter 或双击恢复默认。'],
      ['宽度记忆', 'conditional', '正式页面按用途分别保存宽度。外侧组件目录会记住调整，样例内的目录只在本次演示中保留。'],
      ['窄栏排列', 'conditional', '样例内容区宽度不超过 600px 或两侧没有调节余量时，隐藏手柄，先显示目录再显示正文。放宽后恢复原宽度。'],
    ],
    checks: [
      '选「架构边界」，向右拖动短竖条后松手，核对正文仍是「业务与系统职责」。',
      '再次拖动，松手前按 Esc，核对恢复上次宽度。聚焦分隔条，按 → 微调，再按 Enter 复位。',
      '缩窄窗口至目录与正文上下排列，再放宽，核对选中项和正文标题一致。',
    ],
    componentRefs: ['SplitLayout', 'useSplitWidth'],
    ruleHeading: '2-根据任务选择容器',
    consumer: { title: '文档与规范、操作审计日志', task: '在项目文档拖动目录右侧的分隔条。在审计列表选中记录，拖动详情左缘，再从页头打开第二个页面。' },
  },
  {
    key: 'workbench-layout',
    device: 'desktop',
    directoryGroup: 'patterns',
    title: '控制台页面布局',
    component: 'WorkbenchSurface',
    summary: '页面布局硬约束、单一主内容区、图表组合与分栏时机',
    variants: [
      { value: 'areas', label: '页面分区' },
      {
        value: 'composition',
        label: '内容组合',
        keywords: '内容增长 表格与图形 图表联动 流程查证 独立清单 双表对照 同类分组 独立双栏 按需分栏 点击后打开',
        description: '先判断两块内容要不要一起看，再决定什么时候开第二栏。选择组合，用模拟数据核对增长和窄屏下的变化。',
        usageRules: [
          ['组合选择', 'required', '独立长表或复杂图形按页签或目录切换。同口径数据用一张分组表。摘要和有固定上限的短表可以上下排。'],
          ['打开时机', 'required', '目录和必要对照可常显。记录详情等点选或键盘确认，独立工作区等主动打开。只在明确定位时直达有效记录。'],
          ['增长与返回', 'required', '图表按同一范围联动，明细独立分页。两边核对时按同一对象对齐。窄栏切换或合并，切回保留选择与各页进度。'],
        ],
        checks: ['选择 80 笔，翻页并切换清单，模拟读取失败再重试。', '在列表聚焦但先不打开，确认没有空栏。再打开并关闭。', '缩窄后查看流程明细，放宽后核对原来的节点。'],
        consumer: { title: '版本与发布、安全与恢复', task: '查看候选资格的两组证据，切换安全核验的流程和恢复路径。' },
      },
    ],
    description: '点选生产步骤，观察当前操作和办理结果同步更新。浅色使用白底，暗色随主题切换。',
    usageRules: [
      ['页头', 'required', '单排页头高 48px。纯文字标题和 45px 一级页签在左，右侧放 GitLab、全局搜索和当前视图刷新。'],
      ['操作区', 'conditional', '二级视图、检索筛选、办理和输出按用途分组。同一筛选只出现一次，计数跟随选项。禁止正文筛选卡片。操作区从边框内沿算起，上下各留 6px，左右各留 12px。紧凑画布同样留白，内层分组不再缩进。同排组间用短竖线，桌面控件高 36px，窄屏按组换行。同组查阅按钮整体靠右，彼此相隔 8px。纯阅读和无操作空态可省略。'],
      ['内容区', 'required', '每个任务视图只有一个主内容区，分栏、内部页签和弹窗逐层检查。独立图形、数据表和配置在所属区域切换，每次只展示当前任务。按数据增长后核对，不能把第二项放在下方或无关的并排栏。主图的步骤详情点选后在同区打开。未标记的同级工作区同样违规。图例、缩放、分页和行操作留在对象旁。'],
    ],
    checks: ['直接点选生产步骤，对照下方输入与结果。', '打开各步输入和结果，关闭后核对当前选择。', '缩窄再放宽，核对当前步骤和查阅按钮之间的竖线随换行消失和恢复。', '切换外观，核对三块背景和间距。'],
    componentRefs: ['DevPageHeader', 'WorkbenchToolbar', 'ToolbarGroups', 'WorkbenchObject', 'WorkbenchSection'],
    ruleHeading: 'workbench-patterns',
    consumer: { title: '建模工作台、规则与事实', task: '点选阶段和编号查看动作，按条件选择分支去向。' },
  },
  {
    key: 'business-toolbar',
    device: 'desktop',
    directoryGroup: 'patterns',
    title: '业务工具栏',
    summary: '采购与生产对照、职责标注与增长场景',
    description: '先操作采购与生产的并排样例，比较查看角度与办理职责如何决定页签位置；再核对库存、采购、待办与历史的工具栏组合。',
    usageRules: [
      ['入口层级', 'required', '采购与委外按岗位权限从侧栏分别进入。生产管理以生产订单和生产执行与异常为主导航。'],
      ['内容分类', 'conditional', '每页最多一排下划线主导航。主导航下的视图切换使用带框页签或分段控件。合同类型、状态等字段条件走筛选区。'],
      ['同范围展示', 'optional', '按任务提供明细与分布或列表与日历切换，保留原查询范围。'],
      ['查询、工具与主动作', 'optional', '按任务和权限组合搜索、筛选、列设置及记录动作。同组按钮间距默认 8px，紧凑工具栏留 6–8px。剩余宽度留在组外。'],
      ['主表分区', 'required', '标题、操作、表格各用独立底色。查询、选中说明、记录操作、提示和汇总放在操作区。查询栏与当前操作栏各自上下留 6px、左右留 12px，嵌入的操作行不重复留白。表格区从表头开始，只保留表格和分页。'],
      ['分组换行', 'required', '工具按可见内容占宽，与搜索同行时最后一个按钮对齐右侧内容边缘。缩窄时优先把快捷筛选整组下移，保持数据来源和表格工具相邻。工具另排时从左开始。放宽后恢复原布局和输入。'],
      ['记录操作', 'required', '按权限固定分组与顺序，切换记录仅更新可用性和禁用原因。整栏最多直显 10 项，任务协作 1、业务办理 4、查看与关联 3、打印与输出 2、单据处理 2。其他操作和超限项放入更多操作。', 'toolbar-record'],
      ['动作图标', 'required', '主栏和更多操作都用左侧线性图标配文字。同一动作沿用同一图标，禁用时图文一起置灰，分类标题只显示文字。', 'toolbar-icons'],
      ['宽度与计数', 'required', '放不下时继续按优先级收纳。质检判定两项一起移动。更多操作显示收纳数量，操作说明列出全部授权动作。', 'toolbar-width'],
      ['分类或选项增长', 'conditional', '分类增多时核对导航位置。能分组浏览就直接点选，需要按名称查找时提供搜索。'],
    ],
    checks: [
      '对照采购与生产：切换全部页签、搜索并查看记录，核对导航位置、办理职责与各视图的搜索恢复。',
      '在采购订单中切换「订单列表」和「采购明细」，缩窄再放宽。核对新建按钮显隐后，同排按钮仍紧邻，隐藏项不留空位。',
      '切换两种增长场景，按组选择分类或搜索第 30 个数据选项。关闭职责标注比较实际布局。',
      '往返四种业务，查看详情、翻页、调整列和导出；恢复示例后回到初始状态。',
    ],
    componentRefs: [
      'BusinessToolbarWorkspace', 'BusinessOperationPanel', 'ToolbarGroups', 'BusinessDataTable', 'SelectionActionBar',
      'RecordActionGuide', 'BusinessActionTooltip',
      'BusinessViewSwitch', 'BusinessStatusFilter', 'ColumnOrderModal',
    ],
    ruleHeading: 'business-toolbar-composition',
    consumer: { ...PURCHASE_PAGE, task: '对照库存查询、采购订单、任务管理和历史记录；此样例仅使用本地虚构数据，业务权限与提交由真实页面负责。' },
  },
  {
    key: 'table',
    device: 'desktop',
    directoryGroup: 'tables',
    title: '数据表格',
    component: 'AppTable',
    componentRefs: ['AppReadTable', 'AppMatrixTable', 'BusinessCopyField', 'BusinessCopyButton', 'ClipboardCopyButton', 'BusinessRowItemCards'],
    variants: [
      { value: 'selection', label: '排序与选行' },
      {
        value: 'read',
        component: 'AppReadTable',
        label: '只读表',
        keywords: 'AppReadTable 证据表 对照表 只读明细',
        description: '对照单据和记录中的材料，按行查阅同一项资料。',
        usageRules: [
          ['行列标题', 'required', '列名说明对照的内容，行名标明当前对象。长名称折行显示。'],
          ['完整查阅', 'default', '短表连续展示。长清单需要翻页时使用共用分页。'],
        ],
        checks: ['核对材料与编码的对应关系，切换密度后再核对行列。'],
        consumer: { title: '版本与发布', task: '在发布状态摘要中核对各项记录，切换外观后确认信息完整。' },
      },
      {
        value: 'matrix',
        component: 'AppMatrixTable',
        label: '矩阵表',
        keywords: 'AppMatrixTable 权限矩阵 验收矩阵 逐格查证',
        description: '沿行找业务环节，沿列找场景，点选交叉处查阅依据。',
        usageRules: [
          ['交叉核对', 'required', '保留行列标题，用文字区分各格状态。'],
          ['逐格查阅', 'optional', '逐格打开对应的证据，键盘操作与点按一致。'],
        ],
        checks: ['点选不同场景，再用键盘选择，核对下方依据与当前单元格一致。'],
        consumer: { title: '用例与覆盖', task: '打开验收要求，在逐链验收矩阵中核对单个场景的执行依据。关闭后回到原格。' },
      },
      {
        value: 'copy',
        component: 'BusinessCopyField',
        label: '单项与整组复制',
        keywords: 'BusinessCopyField BusinessCopyButton ClipboardCopyButton BusinessRowItemCards 明细卡片 复制单号或收货信息 复制物流单号 复制收货信息 出货单',
        description: '复制一项物流单号，或一次复制同一单据的收货资料。',
        usageRules: [
          ['复制单项', 'default', '在字段旁复制物流单号。'],
          ['复制整组', 'optional', '经常一起使用的收货资料用一个动作复制；缺值时隐藏复制入口。'],
          ['保留选中行', 'required', '复制只作用于当前字段或资料，不改变列表选择。'],
        ],
        checks: ['保持第一行选中，复制第二行物流单号和收货信息。', '核对选中行不变。选中第三行，核对表格和明细卡片均不显示缺失物流单号的复制入口。'],
        consumer: { ...getBusinessPagePresentation('shipments'), task: '选中一份出货单，再复制另一行的物流单号与整组收货信息，核对被选中的记录不变。' },
      },
    ],
    description: '用共享表格查看样例材料，操作排序和行选择。',
    usageRules: [
      ['列与行标识', 'required', '调用方提供列定义和稳定的行标识。'],
      ['布局与读取反馈', 'default', '共用列对齐、滚动和空态样式，等待时显示读取状态。'],
      ['排序、选行与分页', 'optional', '按任务接入，调用方管理查询、选中记录和读取结果。'],
    ],
    checks: ['按编码排序，核对行次序。', '勾选一行，再切换排序并核对选择。'],
    consumer: { ...MATERIAL_PAGE, task: '在材料列表核对表头排序和当前行选择。' },
  },
  {
    key: 'pagination',
    device: 'desktop',
    directoryGroup: 'tables',
    title: '分页',
    component: 'AppPagination',
    summary: '翻页、条数与读取恢复',
    description: '切换表格内分页、独立分页或仅上下页，核对当前记录、条数与读取状态。',
    usageRules: [
      ['当前页、总数与读取', 'required', '提供与已显示结果对应的页码和总数，并处理翻页。'],
      ['页码与记录范围', 'default', '表格内和独立分页共用翻页、范围文案与窄屏模式。'],
      ['仅上下页', 'conditional', '来源仅返回是否还有下一页时，显示本页条数和可用方向。可从基础资料的客户或供应商列表打开「管理付款方式」核对。', 'pagination-adjacent'],
      ['每页条数', 'required', '桌面完整分页列表必须提供条数选择，只有一页记录也保留。修改条数或查询条件回到第一页。弹窗内的完整查询同样适用，辅助明细和固定批次可省略。'],
      ['加载与失败', 'conditional', '等待时避免重复读取。失败保留上次结果和页码，提供重试入口。'],
    ],
    checks: [
      '翻到第二页，再修改每页条数，核对首项与范围回到第一页。',
      '切换表格内与独立分页，再试单页、空列表和恢复初始内容。',
      '切换加载中与加载失败，核对禁用、内容保留和重试恢复。',
    ],
    componentRefs: ['AppTable', 'AppPagination'],
    consumer: { ...MATERIAL_PAGE, task: '操作主列表的页码、每页条数和筛选，核对记录范围与读取恢复。' },
  },
  {
    key: 'mobile-menu-item',
    device: 'mobile',
    directoryGroup: 'navigation',
    title: '手机菜单行',
    component: 'MobileMenuItem',
    summary: '普通入口、当前值与异常提示',
    description: '点图标、文字或右侧箭头，行下方会显示刚点击的菜单。样例不跳转，也不修改账号设置。',
    usageRules: [
      ['整行点击', 'required', '「修改密码」只显示操作名称，整行和箭头指向同一个入口。'],
      ['菜单摘要', 'conditional', '「登录设备」右侧显示当前登录数量，便于进入前核对。'],
      ['异常提示', 'conditional', '「显示设置」保存失败时，右侧改为重试提醒，保留原入口。'],
    ],
    checks: ['分别点「修改密码」的文字和箭头，核对反馈是否一致。', '对照「登录设备」的数量和「显示设置」的失败提醒。'],
    consumer: { title: '手机我的', task: '查看登录设备数量和显示设置摘要。点「显示设置」进入二级页面。' },
  },
  {
    key: 'mobile-subpage',
    device: 'mobile',
    directoryGroup: 'navigation',
    title: '手机二级页面',
    component: 'MobileSubPage',
    summary: '从菜单进入详情，返回原入口',
    description: '从“关于系统”进入二级页，查看版本信息，再用页头返回键或 Esc 回到菜单。',
    usageRules: [
      ['进入与返回', 'required', '进入后保留标题和返回键，隐藏主导航。返回时恢复原入口焦点。'],
    ],
    checks: ['打开关于系统，核对标题和版本。', '点左上角返回，核对菜单焦点。'],
    consumer: { title: '手机我的', task: '打开显示设置、修改密码或关于系统，返回后核对原位置。' },
  },
  {
    key: 'mobile-picker',
    device: 'mobile',
    directoryGroup: 'navigation',
    title: '手机底部单选',
    component: 'MobilePicker',
    componentRefs: ['MobileMenuItem', 'MobileBottomSheet'],
    summary: '单选回填与下拉关闭',
    description: '底部弹层标出当前项，点选后收起。下拉横线或标题可取消，滚动列表不会关闭。',
    usageRules: [
      ['当前选择', 'required', '菜单右侧保留当前值。打开面板后勾选同一项，关闭时保留原选择。'],
    ],
    checks: ['选择仓库，核对菜单摘要。', '重开后轻拉横线看回弹，再下拉关闭或按 Esc，核对岗位仍为仓库。'],
    consumer: { title: '手机我的', task: '超级管理员在“任务查看范围”中切换岗位。' },
  },
  {
    key: 'business-card',
    device: 'shared',
    directoryGroup: 'patterns',
    title: '业务卡片',
    component: 'BusinessCard',
    ruleHeading: 'business-card',
    summary: '手机任务、进度、流转和汇总卡片的留白与操作',
    description: '基础样例可选择卡片、查看物料清单。状态模拟可对照手机卡片的内边距、展开操作和横向铺满效果。',
    usageRules: [
      ['整卡选择', 'required', '用标题和状态区分记录。点击卡片或用键盘确认时，只选择当前记录。'],
      ['手机内边距', 'required', '普通卡片上下 8px，紧凑卡片上下 6px，左右均为 10px。展开和收起共用外框，末尾按钮无需补边距。'],
      ['独立操作', 'conditional', '图片、关联清单和底部操作各自响应，不能同时打开卡片。'],
      ['底部信息', 'conditional', '按业务显示责任、时间或当前环节。内容较长时允许换行，无内容时不留空行。'],
    ],
    checks: ['先选订单进度，再点「共 2 种物料」。关闭清单后，确认订单仍选中，焦点回到物料数量。'],
    consumer: { ...TASK_PAGE, task: '切换到待办日历，点有任务的一天，再从下方卡片打开任务。' },
    mobileConsumer: { title: '手机业务卡片', task: '对照待办、进度和流程跟踪，再展开销售订单汇总，核对附件按钮到卡片底边的留白。' },
  },
  {
    key: 'mobile-list-continuation',
    device: 'mobile',
    directoryGroup: 'tables',
    title: '手机长列表续读',
    component: 'MobileListContinuation',
    summary: '点击再显示、追加与同批重试',
    usageRules: [
      ['点击追加', 'required', '把「再显示」放在卡片末尾。每次点击追加一批，滚到末尾只显示入口。'],
      ['读取与重试', 'conditional', '续读失败保留已显示记录，尾部显示错误色、错误图标和重试按钮。'],
    ],
    checks: ['在手机样例里滚到列表末尾，再点「再显示 12 条」。', '勾选模拟失败，点击追加，核对原记录保留并重试。'],
    consumer: { title: '手机业务汇总', task: '打开业务汇总的销售订单汇总，滚到列表末尾核对「再显示」。' },
  },
  {
    key: 'input',
    device: 'shared',
    mobileConsumer: { title: '手机我的', task: '打开修改密码，核对输入、校验和提交中的禁用状态。' },
    directoryGroup: 'inputs',
    title: '单行输入',
    component: 'Input',
    description: '录入名称，核对正常、禁用、校验错误和清空状态。',
    desktopVariants: [
      { value: 'single', label: '单个字段' },
      {
        value: 'fields',
        label: '多字段录入',
        keywords: '产品类别 产品状态 搜索产品样例',
        usageLocationKey: 'input-fields',
        description: '录入产品类别用表单下拉。查询产品状态直接点选，选「不限」恢复全部。',
        usageRules: [
          ['字段名称', 'required', '显示字段用途。可编辑值支持清空，必填由表单校验。'],
          ['占位提示', 'optional', '需要示例或操作提示时使用短文案，按实际宽度呈现。'],
          ['关键规则', 'conditional', '金额计算、留空含义和提交条件写在所属字段或明细区，填写后仍可查看。'],
          ['补充帮助', 'optional', '需要额外解释时通过 BusinessHelpLabel 原处查看。'],
          ['普通备注', 'default', '两行起步并随内容增高，编辑时显示计数，清空恢复初始高度。'],
          ['搜索与业务筛选', 'conditional', '共用搜索与筛选。聚焦查看搜索范围，提交或失焦后收起，清空取消条件。'],
          ['领域选择', 'conditional', '使用正式领域选择器承接读取、搜索和来源快照。'],
        ],
        checks: ['修改名称和类别，核对当前结果；输入多行备注，观察字数和高度。', '清空内容，再恢复初始值。', '切换禁用与错误，核对值保留、计数和状态外观。'],
        consumer: { ...MATERIAL_PAGE, task: '打开新建或编辑，核对字段输入、选择、清空与禁用；取消返回。' },
      },
    ],
    usageRules: [
      ['字段名称', 'required', '用可见标签标明名称、编码等填写对象。'],
      ['占位与清空', 'optional', '按需提供短示例和清空入口。必填由所属表单决定。'],
      ['错误与禁用', 'conditional', '校验错误在字段旁提示，禁用时保留可读的当前值。'],
    ],
    checks: ['编辑后清空输入。', '切换禁用或错误，核对文字和焦点。'],
    consumer: { ...MATERIAL_PAGE, task: '打开材料编辑，核对名称输入、清空和校验。' },
  },
  {
    key: 'text-area',
    device: 'shared',
    mobileConsumer: { title: '手机任务办理', task: '在工程材料申请审批任务中填写审批意见或退回原因，核对多行输入、字数和清空。' },
    directoryGroup: 'inputs',
    title: '多行文本',
    component: 'BusinessTextArea',
    description: '输入多行备注，观察自动增高、清空和字数限制。',
    usageRules: [
      ['字段名称与长度', 'required', '显示字段用途，文本上限沿用该业务字段的规则。'],
      ['备注高度', 'default', '至少两行起步并随内容增高，清空后恢复初始高度。'],
      ['清空与计数', 'optional', '按编辑场景提供清空和字数查看。'],
      ['只读或禁用', 'conditional', '保留全文，隐藏编辑计数。'],
    ],
    checks: ['粘贴多行，核对增高和计数。', '清空后核对初始高度，禁用时核对全文。'],
    consumer: { ...PURCHASE_PAGE, task: '编辑采购备注，核对长文本、字数和清空。' },
  },
  {
    key: 'help',
    device: 'desktop',
    directoryGroup: 'feedback',
    title: '补充说明',
    component: 'SupplementalHelp',
    summary: '信息图标、悬停、键盘与点按',
    description: '核对字段说明、数据来源按钮、空表指引与来源单号。',
    usageRules: [
      ['帮助对象与正文', 'required', '字段含义、输入格式等单一信息用一句短说明，紧邻对应控件。'],
      ['打开与收起', 'default', '悬停或键盘聚焦查看，点击固定。再次点击、外部点击或 Esc 收起。'],
      ['流程顺序', 'optional', '需要判断先后时用短步骤。办理方式附在对应步骤。'],
      ['计算口径', 'conditional', '需要核对数值时展示口径或公式、来源和单位，必要时给出例子与适用边界。'],
      ['效果示意', 'optional', '有需要区别的选项或效果时，在同一气泡中对照。'],
      ['操作卡数据来源', 'conditional', '点筛选旁的「数据来源」查看本视图的上游、汇总条件和相关业务，默认关闭。'],
      ['来源与空状态', 'conditional', '采购明细和加工明细由上游单据汇集。无数据时提示来源，有筛选时允许清空筛选。'],
      ['来源单据', 'conditional', '单据类型紧跟单号展示。电脑上有权查看时，单号以主色链接打开原单。无权时保留纯文本。'],
      ['页面帮助与警告', 'conditional', '影响当前办理的条件和错误在字段或操作旁直接给出原因与下一步。字段旁的 ⓘ 只解释当前字段。'],
    ],
    checks: [
      '悬停或 Tab 聚焦备注旁的 ⓘ，点击固定后再点一次收起。',
      '核对生产路线、库存口径和密度对照。在弹窗中打开说明，按 Esc 核对弹窗与草稿。',
      '点击「数据来源」核对上游和相关业务，按 Esc 返回原按钮。模拟应付与对账筛选无结果，清空筛选后核对空状态溯源引导。',
      '对照同一采购单的可点击单号和无权纯文本，打开示例原单后关闭返回。',
      '核对警告不随说明开关隐藏。',
    ],
    componentRefs: [
      'SupplementalHelp', 'BusinessHelpLabel', 'ERPAppearanceHelp',
      'useBusinessLineage', 'BusinessLineageEmptyState',
      'BusinessSourceDocument',
    ],
    ruleHeading: 'input-hints',
    consumer: { ...TASK_PAGE, task: '在任务详情查看进度或处理记录的范围说明，再核对字段说明、列表来源和原有警告。' },
  },
  {
    key: 'select',
    device: 'shared',
    mobileConsumer: { title: '手机岗位入口', task: '多岗位账号在任务区顶部搜索岗位并切换，核对当前选择。' },
    directoryGroup: 'inputs',
    title: '下拉选择',
    component: 'AppSelect',
    description: '对照普通输入、分组选值、长名称和始终需要有效值的操作参数。',
    variants: [
      { value: 'basic', label: '基础选择', keywords: '普通下拉 清空 禁用' },
      {
        value: 'grouped',
        label: '分组下拉',
        keywords: '分组选项 单选 多选 分类标题',
        checks: ['区分分类标题、缩进选项和勾选。', '点击分类或禁用项，再用方向键选择。', '核对清空和重新选择。'],
      },
      {
        value: 'long-value',
        label: '长名称',
        keywords: '长值 长文本 完整值 窄区域',
        checks: ['在窄区域核对名称完整换行和候选编码。', '改选短名称，核对高度恢复。', '清空后核对用途提示。'],
      },
      {
        value: 'operation-parameter',
        label: '操作参数',
        keywords: '统计币种 不可清空 allowClear',
        checks: ['切换统计币种，核对字段用途可读且始终保有一个有效值。'],
      },
    ],
    usageRules: [
      ['字段名称', 'required', '选中后仍清楚这个下拉框在选什么。'],
      ['清空', 'default', '有值时提供清空入口。必填字段可在编辑时暂时清空，保存时由表单校验。'],
      ['分组选择', 'conditional', '有稳定分类时按组点选。分类标题和禁用项不可选。'],
      ['关闭清空', 'conditional', <>仅用于始终需要有效值的操作参数，设置 <code>{'allowClear={false}'}</code>。</>],
    ],
    checks: ['清空后点保存样例，再重新选值并保存。', '切换禁用或错误，核对原值和提示仍可读。'],
    consumer: { ...AUDIT_LOGS_PAGE, task: '选择操作来源，核对业务单据的类型选项及切换来源后的结果。' },
  },
  {
    key: 'filter-select',
    ruleHeading: 'filter-choice',
    device: 'desktop',
    directoryGroup: 'filters',
    title: '筛选下拉',
    component: 'FilterSelect',
    summary: '筛选选型 · 按钮组、分组浮层与搜索下拉',
    description: '对照三个独立示例。状态直接点选，业务链路分组浏览，办理人按姓名查找。像审批流程这样有固定分组的目录，可在单选浮层内搜索名称或技术键。多个条件需要连续调整时用「筛选浮层」。',
    usageRules: [
      ['筛选名称与候选', 'required', '说明用途，调用方提供有效选项与查询空值。'],
      ['生效与清空', 'default', '选中后更新筛选条件，清空恢复不限。'],
      ['候选搜索', 'optional', '人员、客户、物料等常按名称或编码查找，即使当前候选很少也保留搜索。固定选项能分组看全时直接点选。'],
    ],
    checks: [
      '在“办理人”输入“王”，候选只显示王小禾。',
      '选择王小禾，结果缩小到 2 条任务。',
      '点击下拉框右侧的 ×，恢复“不限 · 4 条任务”。',
    ],
    consumer: { ...TASK_PAGE, task: '打开“待我处理”的筛选面板，按姓名查找并选中办理人，再清空核对结果。' },
  },
  {
    key: 'search-input',
    device: 'shared',
    mobileConsumer: { title: '手机业务汇总', task: '在业务汇总中提交关键词，清空后核对结果范围。' },
    directoryGroup: 'filters',
    title: '搜索框',
    component: 'SearchInput',
    description: '用材料名称或编码查询，对照提交前的草稿和提交后的结果。',
    usageRules: [
      ['搜索范围', 'required', '用可见名称或提示说明可以查询的对象。'],
      ['提交与清空', 'default', '按 Enter 或点击搜索提交，清空后撤销该条件。'],
      ['补充范围提示', 'optional', '搜索对象较多时在聚焦时展示完整范围，提交或失焦后收起。'],
    ],
    checks: ['输入关键词，对照提交前后的结果。', '搜索不存在的材料，再清除条件。'],
    consumer: { ...MATERIAL_PAGE, task: '按名称或编码查材料，核对提示范围和清空后的列表。' },
  },
  {
    key: 'chain-view-picker',
    device: 'desktop',
    directoryGroup: 'inputs',
    title: '流程范围选择',
    component: 'BusinessChainDesignPicker',
    summary: '按业务分组选择一条链路',
    description: '选择业务全流程地图或一条链路，按钮显示当前范围。',
    usageRules: [
      ['流程范围单选', 'required', '流程探索、接口与数据、窄屏链路用例共用分组面板。点选后收起并回显，切换链路保留仍可用的图形视图。'],
      ['键盘操作', 'default', '用方向键移动，Enter 选中，Esc 关闭后回到入口。'],
    ],
    checks: [
      '打开流程范围，核对分组、当前勾选和尖角位置。',
      '选择另一项，核对面板收起和按钮当前值。',
    ],
    componentRefs: ['BusinessChainDesignPicker'],
    ruleHeading: 'workbench-patterns',
    consumer: { title: '流程探索', task: '切换流程范围，核对链路名称和画布内容。' },
  },
  {
    key: 'date',
    device: 'desktop',
    directoryGroup: 'inputs',
    title: '日期输入',
    component: 'DateInput',
    description: '在日历中选日期或清空日期，核对输入和当前值。',
    usageRules: [
      ['只需要年月日', 'default', '选中即写入日期，清空恢复未设置。'],
      ['字段用途', 'required', '显示日期所对应的业务字段，例如采购交期。'],
      ['禁用或校验失败', 'conditional', '禁用时保留已选日期，校验失败在字段旁说明原因。'],
    ],
    checks: ['选一个日期，核对当前值。', '清空，再试错误和禁用状态。'],
    consumer: { title: '采购订单、需求变更、财务口径', task: '编辑采购交期、需求变更的收到日期或生效日期，或操作财务口径日期示例，核对选日和清空。' },
  },
  {
    key: 'inherited-date',
    device: 'desktop',
    directoryGroup: 'inputs',
    title: '整单与行交期',
    component: 'InheritedDateInput',
    componentRefs: ['DateInput'],
    description: '有些行跟随整单交期，其余行保留各自的交期。',
    usageRules: [
      ['整单与未指定行', 'required', '未指定交期的行随整单交期变化。'],
      ['单独修改', 'optional', '为单行选择日期后，整单交期变化不改写该行。'],
      ['清空行交期', 'default', '清空单独日期后，重新沿用当前整单交期。'],
    ],
    checks: ['更改整单交期，核对第 1 行随动、第 2 行保留原日期。', '单独修改第 1 行，再清空，核对恢复继承。'],
    consumer: { ...PURCHASE_PAGE, task: '新建或编辑采购、销售或委外订单，核对整单、独立行交期与清空结果。' },
  },
  {
    key: 'date-time',
    device: 'desktop',
    directoryGroup: 'inputs',
    title: '日期时间',
    component: 'DateTimeInput',
    description: '设置跟进截止时间，精确到分钟，也可使用常用截止选项。',
    usageRules: [
      ['需要精确截止时间', 'default', '选择时分或使用快捷截止，立即写入当前值。'],
      ['字段用途和精度', 'required', '显示所选业务时间的用途，按分钟填写。'],
      ['快捷截止', 'optional', '由业务提供常用截止时间，选择后立即回填。'],
    ],
    checks: ['用快捷截止设置时间。', '按 Esc 关闭后核对焦点，并清空当前值。'],
    consumer: { ...PURCHASE_PAGE, task: '有创建权限时选中未结束的采购订单，从「任务协作」打开「新建跟进任务」，在「截止时间」核对快捷选项和回填值。' },
  },
  {
    key: 'date-range',
    device: 'desktop',
    directoryGroup: 'filters',
    title: '日期范围筛选',
    component: 'DateRangeFilter',
    description: '按下单或交货日期筛选，核对日期范围生效与倒置校验。',
    usageRules: [
      ['按日期口径缩小结果', 'default', '快捷范围立即生效。输入开始日期、结束日期或两者后点应用，起止倒置时显示提示。'],
      ['日期口径与条件', 'required', '显示所用业务日期和已应用的范围。'],
      ['口径切换与快捷范围', 'optional', '有多个业务日期时提供口径选择，常用范围可配快捷项。'],
    ],
    checks: ['切换交货日期，设置起止日并应用。', '查看倒置范围，再清空或重置。'],
    consumer: { title: '采购订单、需求变更', task: '从采购订单的筛选面板选日期类型，或在需求变更工具栏直接按更新日期筛选，核对取消、应用和清除。' },
  },
  {
    key: 'directory',
    device: 'desktop',
    directoryGroup: 'navigation',
    title: '目录导航',
    component: 'Directory',
    description: '点选条目定位正文。分级目录可以开合分支，一级目录直接平铺。',
    variants: [
      { value: 'nested', label: '分级目录', keywords: '分组 层级 子项 章节' },
      {
        value: 'flat',
        label: '一级目录',
        keywords: '平级 无子项 详情目录 加工合同 回货进度',
        consumer: { ...getBusinessPagePresentation('processing-contracts'), task: '打开加工合同或质检详情，核对宽栏左侧目录、窄栏顶部目录及滚动高亮。应收详情仅有单据信息时，直接显示标题和正文。' },
      },
    ],
    usageRules: [
      ['目录条目', 'required', '点击内容条目直接打开对应内容，当前项保持高亮，键盘焦点独立可见。'],
      ['层级与归类', 'conditional', '多级导航按用途分组，默认全部展开。点组名或独立箭头只切换当前分组。'],
      ['组件内辅助按钮', 'conditional', '分级目录由 Directory 在标题右侧提供「全部收起」「全部展开」，只作用于当前目录。一级目录不显示。'],
      ['章节定位', 'conditional', '点主章标题或小节直接定位正文，目录高亮当前阅读位置。'],
    ],
    checks: ['切换一级目录，核对条目对齐，并点选条目定位正文。', '在分级目录选中小节，收起再展开，核对正文位置和当前项。'],
    componentRefs: ['DirectoryHeader', 'DirectoryItem', 'DirectoryGroup'],
    consumer: { title: '项目文档、版本发布', task: '在项目文档核对分支开合和章节定位。在版本发布的操作记录详情中核对一级目录跳转和滚动高亮。' },
  },
  {
    key: 'diagram-viewer',
    device: 'desktop',
    directoryGroup: 'navigation',
    title: '图形查看器',
    component: 'DiagramViewer',
    description: '查看流程图、关系图和场景路线。用 Mermaid 审核流程示例核对分支和退回后的步骤。',
    usageRules: [
      ['图表名称与方向', 'required', '使用与用途匹配的已登记记法。图名、图例、实际图源和导出保持一致，标明流程图的初始方向。'],
      ['默认适应全图', 'default', '首次选中「适应全图」。在全图模式下，图例、详情或分栏改变画布空间时重新适配。同一上级下的独立事项按可用宽度分列，文档正文中的结构图随栏宽换行。需要看清细节时，点比例右侧的「放大」加号逐级放大，点「适应全图」返回。'],
      ['交互图与详细样式', 'conditional', '可查看节点或关系的流程图默认采用详细样式。节点名称优先，已有对象类型和岗位可作为辅助文字，关系标签随图导出。短图解和打印图采用简洁样式。'],
      ['异常用色与线型', 'conditional', 'BPMN 的办理、退回和恢复都用实线实心箭头，写明出口条件。数据关联用点线开放箭头。状态图用实线开放箭头，血缘图按来源区分供给、引用和纠正。颜色只辅助判断。'],
      ['选中与键盘焦点', 'conditional', '点选节点查看贴形细环，原图保持当前比例和位置。展开或收起分支时，操作节点留在原位。用 Tab 移动焦点，按 Enter 或空格切换选中，焦点标记仍指向当前节点。'],
      ['连线图例', 'conditional', <DiagramLegendUsage key="legend" />],
      ['查看细节', 'required', '工具栏先显示图名与记法，再依次显示方向、适应全图、适配宽度、缩小、比例、放大、重置、图例、导出和全屏。图例区默认展开，在画布右侧可调宽，空间不足时移到下方。查看器自动绑定本图唯一的图例区与开关，页面只提供图例内容。高亮时可「隐藏图例」，关闭后可「显示图例」。方向固定时保留按钮并说明原因。独立图形进入浏览器原生全屏，受限时提示重试。分栏帮助图只在本栏展开。退出全屏时焦点回到全屏入口，文档结构图恢复进入前的缩放和位置。'],
      ['导出 SVG', 'required', '以当前布局和配色导出完整 SVG。链路图在同一位置选择导出格式。'],
    ],
    checks: [
      '首次打开核对完整流程。切换横向与纵向布局，核对节点和连线。',
      '同时勾选异常分支和恢复与回接，拖动图例左缘，核对高亮保持。聚焦异常分支后按 ← 或 → 切换同类连线。点退回连线后用同一组键遍历全图，按 Esc 恢复多选。在图例下方核对无向关联。',
      '依次点「适配宽度」「放大」「重置 100%」，观察比例变化。在建模工作台打开生产执行的阶段路线，缩窄窗口后放大，确认能在画布内滚到查货包装。',
      '在委外发料到回货应付的节点明细中选择业务泳道，连续点「放大」，从委外订单滚到已过账委外应付。选中末节点后返回全图，再放大应看到该节点。',
      '悬停后点击全屏，确认提示收起，当前图形工作区进入浏览器全屏。流程探索的节点应从原位置平滑移动，开启减少动态效果时直接到位。用退出按钮和 Esc 分别返回，核对取景和焦点。',
      '导出 SVG，再打开文件核对整张图。',
    ],
    consumer: {
      title: '业务规则 · 状态流转',
      task: '悬停或聚焦工程材料申请的节点和连线，在画布下方查说明。',
    },
  },
  {
    key: 'tabs',
    device: 'desktop',
    directoryGroup: 'navigation',
    title: '内容页签',
    component: 'SlidingTabs',
    description: '在同一订单里切换产品明细和关联任务。',
    usageRules: [
      ['页签与内容对应', 'required', '同一对象的页签用明确的内容名称。相邻按钮间隔 8px，切换长短内容时保持原位。'],
      ['选中指示与键盘', 'default', '显示当前页签，支持方向键切换。'],
      ['禁用页签', 'conditional', '内容暂不可用时禁用该入口。'],
    ],
    checks: ['用鼠标和键盘切换页签，核对关联内容。', '尝试禁用的页签。'],
    consumer: { ...getBusinessPagePresentation('inbound'), task: '同时有退货和调整查看权限时，选中采购入库单，从「相关单据」打开「退货与调整记录」。切换「采购退货」和「入库调整」，核对入库单号不变。' },
  },
  {
    key: 'tab-list',
    device: 'shared',
    mobileConsumer: { title: '手机进度', task: '切换进度视图，核对选中指示和对应内容。' },
    directoryGroup: 'navigation',
    title: '受控页签条',
    component: 'SlidingTabList',
    description: '控制台用 WorkbenchViewSwitch 切换专题。ERP 详情用 PageViewTabs，根据所在面板自动选择页签外观。',
    variants: [
      { value: 'workbench', label: '控制台专题', componentRefs: ['WorkbenchViewSwitch'] },
      {
        value: 'erp-detail',
        label: 'ERP 详情',
        component: 'PageViewTabs',
        componentRefs: ['PageTabContent'],
        keywords: 'PageTabContent 分栏 交付进度 详情页签 二级页签',
        description: '在同一张订单里切换追溯、任务和流程。关联生产单有自己的二级页签。',
        usageRules: [
          ['详情首层', 'required', '用 PageViewTabs 显示详情导航。面板独立计算层级，首排由共享组件画选中线。'],
          ['正文层级', 'required', '正文与页签并列时，用 PageTabContent 传递上方实际显示的层级。关联生产单自动使用带框页签，页面不传 boxed，也不另画底线。'],
          ['切回原单', 'required', '切换任务或流程时保留订单身份。回到业务追溯，恢复上次查看的生产单内容。'],
        ],
        checks: ['在业务追溯里选「领料」，核对已领数量。', '切到「本单任务」再切回，核对订单号、领料选中态和数量。'],
        consumer: { ...getBusinessPagePresentation('business-dashboard'), task: '打开有生产单的订单，进入「生产与委外」并展开关联生产单。核对两层页签，展开宽屏再恢复分栏。' },
      },
    ],
    usageRules: [
      ['当前项与切换回调', 'required', '父级管理选中项，保持页签条挂载。电脑和手机的相邻按钮统一间隔 8px。加载、空态或正文变短时，页签和公共操作保持原位。'],
      ['选中指示与键盘', 'default', '显示当前选中页签，支持左右方向键。'],
      ['单行主导航', 'required', '来源页和详情面板各自最多一排下划线主导航。二级视图由共享组件显示带框页签或分段控件，不额外画底线，也不叠加第三层。能点现有页签回到同一内容时，正文不另放返回或回查按钮。'],
    ],
    checks: ['用左右方向键切换视图，核对焦点和选中项。', '在生产执行选择异常跟踪，再切回订单交付。两边各自记住选项，页签保持原位。'],
    consumer: { ...TASK_PAGE, task: '在任务管理切换待我处理和任务查询，核对内容和选中指示。打开任务，向下滚动一小段，往返切换处理记录与任务详情，核对页签位置不变。' },
  },
  {
    key: 'task-steps',
    device: 'shared',
    mobileConsumer: { title: '手机任务管理', task: '打开一项待办，在任务详情核对资料、办理操作和置顶回执。' },
    directoryGroup: 'navigation',
    title: '任务详情页签',
    component: 'WorkflowTaskStepNavigation',
    description: '任务详情、同单关联、处理记录固定同序。独立事项在同单关联页提示无关联单据流程。',
    usageRules: [
      ['页签与正文对应', 'required', '保持页签条挂载，切换时保留办理草稿。'],
      ['原位置顶回执', 'required', '只根据实际提交反馈或已结束任务展示办理结果。'],
    ],
    checks: ['用方向键切换页签。', '模拟取得办理结果后查看回执。'],
    consumer: { ...TASK_PAGE, task: '从任务管理打开待办，查看任务详情、同单关联与处理记录。' },
  },
  {
    key: 'segmented',
    device: 'shared',
    mobileConsumer: { title: '手机业务汇总', task: '切换待办与业务汇总，核对当前视图。' },
    directoryGroup: 'navigation',
    title: '分段选择',
    component: 'SlidingSegmented',
    description: '在同一任务内切换电脑版和手机版入口。',
    usageRules: [
      ['互斥选项与当前值', 'required', '为同一任务提供少量可比较的工作方式，保留当前选择。'],
      ['选择反馈', 'default', '同时显示选项和当前高亮，点击立即切换。'],
      ['禁用选项', 'conditional', '某个方式暂不可用时保留该项的状态反馈。'],
    ],
    checks: ['切换工作入口，核对当前选择。'],
    consumer: { title: '登录', task: '切换进入电脑版或手机版，核对当前选项。' },
  },
  {
    key: 'filter-chip',
    device: 'shared',
    mobileConsumer: { title: '手机任务管理', task: '点待办快捷筛选，核对选中状态、数量和任务列表。' },
    directoryGroup: 'filters',
    title: '筛选按钮',
    component: 'FilterChip',
    description: '用一个带数量的快捷条件筛选记录。',
    usageRules: [
      ['条件名称与选中状态', 'required', '按钮文字和选中状态共同说明当前结果范围。'],
      ['数量与补充说明', 'optional', '有可核对的条数时显示数量，需要解释时附说明入口。'],
      ['禁用', 'conditional', '条件不可用时阻止触发，保持当前状态可读。'],
    ],
    checks: ['选中后再次点击，核对条件恢复。', '尝试禁用按钮。'],
    consumer: { ...TASK_PAGE, task: '点击快捷条件，核对选中状态和结果范围。' },
  },
  {
    key: 'filter-chip-group',
    ruleHeading: 'filter-choice',
    device: 'shared',
    mobileConsumer: { title: '手机任务管理', task: '打开筛选，切换条件并检查同组互斥选择。' },
    directoryGroup: 'filters',
    title: '筛选按钮组',
    component: 'FilterChipGroup',
    description: '高频且能看全的固定选项直接点选。空间紧凑时在单选浮层中展示同一组条件。',
    usageRules: [
      ['固定选项与当前条件', 'required', '提供同组条件、当前值和切换逻辑，同组一次只选一项。'],
      ['组名和数量', 'optional', '用途需要说明时给出组名，有相应条数时显示计数。'],
      ['恢复不限', 'conditional', '可以撤销筛选时使用 allowClear，并用 emptyValue 对齐查询空值。'],
    ],
    checks: ['选择一种状态，核对结果范围与数量。', '切回不限，核对全量结果。'],
    consumer: { ...TASK_PAGE, task: '按状态调整列表范围，核对当前高亮和数量。' },
  },
  {
    key: 'navigation',
    device: 'shared',
    mobileConsumer: { title: '手机任务管理', task: '切换任务状态、展示方式与筛选条件，核对各自影响的内容。' },
    directoryGroup: 'navigation',
    title: '页签与视图',
    summary: '区分页签、分段与筛选',
    description: '同屏对照三个独立场景。页签切换内容，分段选择切换入口或展示方式，筛选按钮缩小结果范围。',
    usageRules: [
      ['切换结果', 'required', '让用户清楚将要切换的是办理内容、展示方式还是当前结果范围。'],
      ['页签', 'conditional', '主页签靠标题，切换时保持一排。详情页签属于所选对象，放在该对象的内容区。'],
      ['分段选择', 'optional', '同一任务有不同的工作入口或展示方式时使用共享圆角底轨。'],
      ['筛选', 'optional', '用独立按钮缩小当前结果。有条数时显示数量，需要说明范围时显示组名。'],
    ],
    checks: [
      '切到关联任务：订单身份保持不变。',
      '点手机版和冻结：一个换工作入口，一个只缩小批次结果。',
      '用方向键和快速反向切换，核对禁用项与减少动态效果。',
    ],
    componentRefs: ['SlidingTabs', 'SlidingSegmented', 'FilterChipGroup'],
    ruleHeading: 'business-toolbar-composition',
    consumer: { title: '任务管理、登录', task: '在任务管理切换「待我处理」和「任务查询」，用快捷条件缩小结果。登录页的分段选择用于切换工作方式。' },
  },
  {
    key: 'filter-popover',
    ruleHeading: 'filter-choice',
    device: 'desktop',
    directoryGroup: 'filters',
    title: '筛选浮层',
    description: '多项条件集中调整，选择后保持打开。单独切换链路等必选范围时，用分组单选浮层，点选即收起。',
    usageInSample: true,
    usageRules: [
      ['打开入口与面板名称', 'required', '带漏斗的「筛选」按钮打开面板，尖角指向该入口。', 'trigger'],
      ['清空与收起', 'default', '面板内提供清空与收起，关闭后焦点回到入口。', 'actions'],
      ['筛选条件', 'optional', '按业务提供需要集中调整的条件，调用方管理查询结果。', 'fields'],
    ],
    checks: ['打开筛选，核对尖角和条件。', '更改状态、清空后收起，核对焦点返回。'],
    componentRefs: ['BusinessFilterPopover', 'AnchoredControlPopover', 'FilterPopoverPanel', 'FilterPopoverButton'],
    consumer: { ...TASK_PAGE, task: '打开电脑端总筛选，核对条件清空与收起。' },
  },
  {
    key: 'filters',
    ruleHeading: 'filter-choice',
    device: 'shared',
    mobileConsumer: { title: '手机任务管理', task: '打开顶栏搜索，组合快捷项和筛选条件，返回后核对浏览位置。' },
    directoryGroup: 'filters',
    title: '搜索与筛选联动',
    summary: '缩小同一份结果',
    description: '点状态、提交关键词或改变范围，观察同一份虚构记录如何变化。',
    usageInSample: true,
    usageRules: [
      ['结果范围', 'required', '搜索和筛选缩小当前查询范围，保留正在生效的条件。', 'result'],
      ['常用条件', 'optional', '用快捷按钮呈现同组常用条件，有数量时随文字显示。', 'quick'],
      ['手机快捷项', 'conditional', '进度、业务汇总和任务管理共用操作行。按钮外框高 36px，点按范围高 44px。数量紧跟名称，窄屏横向滑动快捷项，右侧工具保持固定。', 'mobile-quick'],
      ['主搜索', 'optional', '手机点右上角放大镜进入顶栏。在同一行选择快捷筛选或打开漏斗，窄屏先露出选中项。提交后显示结果和命中词，取消或浏览器返回恢复浏览位置。', 'search'],
      ['次级条件', 'conditional', '集中在「筛选」浮层。条件即时生效，可连续调整后收起。', 'secondary'],
      ['面板清空', 'default', '清除面板里可重置的条件。关键词由搜索框单独清除。', 'clear'],
    ],
    checks: [
      '选择逾期：结果与数量一起变化。',
      '输入期间结果不变；提交不存在的关键词后，出现无结果与清除入口。',
      '打开总筛选，核对尖角指向。电脑上调整记录范围及负责人，从面板右上角清空，再收起。',
    ],
    componentRefs: ['AnchoredControlPopover', 'FilterPopoverPanel', 'BusinessOperationPanel', 'FilterSelect', 'FilterChip', 'BusinessSearchInput', 'SearchInput', 'SearchMatch', 'HorizontalScroll', 'MobileListSearch', 'MobileListSearchHost', 'MobileFilterPopover', 'MobileFilterChoices'],
    consumer: { ...TASK_PAGE, task: '组合任务范围与关键词，再清空和返回，核对当前条件及结果。' },
  },
  {
    key: 'actions',
    device: 'shared',
    mobileConsumer: { title: '手机任务办理', task: '检查底部主要动作及提交时的禁用反馈。' },
    directoryGroup: 'feedback',
    title: '按钮',
    component: 'Button',
    summary: '操作区按钮、组件内辅助按钮与执行反馈',
    description: '同组独立操作保持等高。只控制组件内部内容的辅助按钮，由该组件提供。',
    usageRules: [
      ['动作名称', 'required', '明确点击后的动作，图标按钮也要有可访问名称。'],
      ['主次优先级', 'default', '一组只强调一个主要动作。刷新、返回等次要动作使用描边。'],
      ['操作区按钮', 'required', '保存、刷新、取消等独立操作使用默认尺寸的 ToolbarButton。空间不足时换行，保持按钮等高。'],
      ['组件内辅助按钮', 'conditional', '分级目录自带紧凑型「全部收起」「全部展开」。页面操作区不用小号按钮，表格查阅点整行，正文引用保留真实链接。'],
      ['加载与禁用', 'conditional', '执行期间或操作不可用时阻止触发。危险动作按专项规则确认。'],
    ],
    checks: [
      '用 Tab 定位保存，再按 Enter。',
      '点击刷新与取消，核对各自的反馈。禁用和加载时按钮保持原尺寸。',
      '点击示例中的「全部收起」，确认组件目录不受影响。',
    ],
    componentRefs: ['Button', 'ToolbarButton', 'Directory'],
    consumer: { ...PURCHASE_PAGE, task: '比较未选、已选和只读记录的操作入口；动作权限与状态由真实页面决定。' },
  },
  {
    key: 'app-empty',
    device: 'shared',
    mobileConsumer: { title: '手机任务管理', task: '输入未命中的关键词，核对空提示并清除搜索。' },
    directoryGroup: 'feedback',
    title: '空提示',
    component: 'AppEmpty',
    componentRefs: ['BusinessLineItemsFooter', 'BusinessLineItemsHeader', 'BusinessLineItemsAddButton'],
    description: '对照列表、表单和下拉候选中的空提示规格。',
    usageRules: [
      ['空态说明', 'required', '说明无内容的原因，区分暂无数据、筛选未命中和读取失败。'],
      ['列表规格', 'default', '列表使用居中布局说明当前结果。'],
      ['恢复或新建', 'optional', '存在可用动作时提供清空、重试或新建入口。'],
      ['表单与下拉', 'conditional', '表单使用左对齐行内规格，候选下拉使用紧凑规格并保留搜索。'],
    ],
    checks: ['切换表单、列表和下拉候选。', '对照暂无数据、筛选无结果和失败恢复。', '添加或移除订货明细，核对底部已录入条数。切到加载中，查看添加按钮的禁用原因。'],
    consumer: { ...MATERIAL_PAGE, task: '清空材料筛选，核对空提示和可执行动作。' },
  },
  {
    key: 'empty',
    device: 'shared',
    mobileConsumer: { title: '手机任务管理', task: '核对任务卡片首次加载、刷新、失败重试和空结果。' },
    directoryGroup: 'feedback',
    title: '页面状态',
    summary: '空提示规格、加载与恢复',
    description: '比较列表、表单和下拉的空提示，操作手机任务与电脑切页样例，核对读取、失败与权限反馈。',
    usageRules: [
      ['页面状态', 'required', '区分读取中、暂无记录、筛选未命中、读取失败和无权限。'],
      ['首屏可发现性', 'required', '长表之前给出影响判断的来源、阻断和同级内容入口。独立批次各自标明时间与适用范围。', 'first-screen'],
      ['首次读取与切页', 'conditional', '手机首次读取用卡片骨架，栏目或桌面切页在内容区等待，保留导航和筛选。'],
      ['同一查询刷新', 'default', '保留当前内容、选择和滚动，失败时说明结果尚未更新。'],
      ['暂无记录或未命中', 'conditional', '使用中性空态，保留查询范围，按实际能力提供清除或新建。'],
      ['读取失败', 'conditional', '保留查询上下文并提供重试。'],
      ['场景规格', 'conditional', '列表居中，表单行内左对齐，候选下拉紧凑排布并保留搜索。'],
    ],
    checks: [
      '切换首次加载、栏目读取和刷新，完成读取后比较卡片与页签的位置。',
      '选择一张卡片后刷新并模拟失败；核对选择保留、重试和清除条件。',
      '选择电脑切页，在等待期间点击另一导航；手机样例可切换宽度和外观。',
      '在矮屏用长列表和有异常的数据打开页面，不滚动先找操作和同级入口，再检查定位、键盘焦点和返回。',
    ],
    componentRefs: ['AppEmpty', 'AppTable', 'AppSelect', 'MobileTaskListContent', 'MobileTaskListSkeleton', 'BusinessCard', 'Loading', 'Alert'],
    consumer: { ...TASK_PAGE, task: '切换任务范围并刷新，核对内容区等待与恢复；手机组件另在岗位任务端核对。' },
  },
  {
    key: 'counts',
    device: 'desktop',
    directoryGroup: 'feedback',
    title: '数字提醒',
    component: 'NavigationCountBadge',
    summary: '有待办才提示，点开范围一致',
    description: '菜单数字帮助发现待办；办理后更新，打开页面不会清零。',
    usageRules: [
      ['统计范围与口径', 'required', '数字与打开后的清单范围一致，未结束任务按责任范围去重计数。'],
      ['数字显示', 'default', '普通提醒用低强调数字。零隐藏，大数量缩写为 99+，悬停与读屏可查看完整数字。'],
      ['风险色', 'optional', '有明确风险含义的异常入口可以使用风险色。'],
      ['读取中或失败', 'conditional', '用等待或待更新标识说明状态，失败保留上次数量并标记。'],
    ],
    checks: [
      '打开任务管理样例：清单与数字一致，浏览不清零。',
      '办理一项：清单和数字一起减少，归零后隐藏。',
      '切换大数量、读取中和失败，核对显示及重试。',
    ],
    componentRefs: ['NavigationCountBadge'],
    consumer: { ...TASK_PAGE, task: '比较侧栏任务数字与实际清单范围，不能用演示数字判断真实待办。' },
  },
].map(withUsage)

const NAVIGATION_ENTRY_OPTIONS = [
  { label: '电脑版', value: 'desktop' },
  { label: '手机版', value: 'mobile' },
]

const DEVICE_OPTIONS = [
  { label: '全部', value: 'all' },
  ...NAVIGATION_ENTRY_OPTIONS,
]

const PRIMARY_COMPONENTS = new Map(
  TOPICS.filter(({ component }) => component).map(({ component, key }) => [component.toLowerCase(), key])
)
const DIRECTORY_GROUPS = [
  { key: 'inputs', label: '录入与选值' },
  { key: 'filters', label: '搜索与筛选' },
  { key: 'tables', label: '表格与分页' },
  { key: 'navigation', label: '导航与视图' },
  { key: 'overlays', label: '弹窗与详情分栏' },
  { key: 'feedback', label: '操作与反馈' },
  { key: 'patterns', label: '页面布局与组合' },
]

const SEARCH_CONFIG = {
  primary: PRIMARY_COMPONENTS,
  aliases: Object.fromEntries(TOPICS.map(({ key }) => [
    key, [SEARCH_ALIASES[key], ...(hasSimulation(key) ? simulationTerms(key) : [])].filter(Boolean).join(' '),
  ])),
  groups: DIRECTORY_GROUPS,
  entries: usageIndex.entries,
  sampleLabels: usageIndex.sampleLabels,
}

const RECORDS = [
  {
    number: 'SO-DEMO-01',
    product: '布偶熊',
    owner: '小林',
    risk: 'overdue',
    scope: 'active',
  },
  {
    number: 'SO-DEMO-02',
    product: '兔子挂件',
    owner: '小陈',
    risk: 'due',
    scope: 'active',
  },
  {
    number: 'SO-DEMO-03',
    product: '抱枕',
    owner: '小林',
    risk: 'blocked',
    scope: 'active',
  },
  {
    number: 'SO-DEMO-04',
    product: '布偶熊礼盒',
    owner: '小陈',
    risk: 'normal',
    scope: 'ended',
  },
]
const RISK_LABELS = {
  overdue: '已逾期',
  due: '7天内到期',
  blocked: '任务受阻',
  normal: '已结束',
}

function CountExample({ usageExample, simulating }) {
  const Choices = simulating ? DevSimulationControls : SlidingSegmented
  const [count, setCount] = useState(3)
  const [state, setState] = useState('ready')
  const [opened, setOpened] = useState(false)
  useLayoutEffect(() => {
    if (usageExample === 'count-scope') {
      setState('ready')
      setCount(3)
      setOpened(true)
    }
    if (usageExample === 'count-large') {
      setState('large')
      setCount(128)
    }
    if (usageExample === 'count-error') setState('error')
  }, [usageExample])
  return (
    <div className="erp-control-example-stack">
      <Choices
        aria-label="数字提醒状态"
        value={state}
        onChange={(value) => {
          setState(value)
          setCount(value === 'large' ? 128 : value === 'zero' ? 0 : 3)
        }}
        options={[
          { label: '3 项', value: 'ready' },
          { label: '零项', value: 'zero', className: 'erp-control-sample-option--zero' },
          { label: '大数量', value: 'large', className: 'erp-control-sample-option--large' },
          { label: '读取中', value: 'loading', className: 'erp-control-sample-option--loading' },
          { label: '失败', value: 'error' },
        ]}
      />
      <Button className="erp-control-count-entry" data-sample-part="count-entry" onClick={() => setOpened(true)}>
        任务管理
        <NavigationCountBadge count={state === 'loading' ? null : count} loading={state === 'loading'} error={state === 'error'} />
      </Button>
      {state === 'error' && <Button data-sample-part="count-retry" onClick={() => setState('ready')}>重新读取数量</Button>}
      {opened && (
        <div className="erp-control-count-list" aria-label="待我处理样例">
          <h3>待我处理 · {state === 'loading' ? '读取中' : `${count} 项${state === 'error' ? '（待更新）' : ''}`}</h3>
          {state !== 'loading' && count > 0 ? (
            <>
              <ol>
                {['核对样品尺寸', '确认面料到货', '处理包装阻塞'].slice(0, count).map((label) => <li key={label}>{label}</li>)}
              </ol>
              {count > 3 && <p>其余 {count - 3} 项 · 数量不受当前展示条数限制</p>}
              <Button disabled={state === 'error'} onClick={() => setCount((value) => value - 1)}>办理一项</Button>
            </>
          ) : state !== 'loading' ? <Empty description="当前没有待办" /> : <p>等待读取结果，不展示零项。</p>}
        </div>
      )}
      <div className="erp-control-count-comparison">
        <span>普通待办 <NavigationCountBadge count={3} /></span>
        <span data-sample-part="count-risk">明确风险 <NavigationCountBadge count={3} risk label="风险任务" /></span>
      </div>
    </div>
  )
}

const NAVIGATION_BATCH_FILTERS = [
  { label: '不限状态', value: 'all', count: 5 },
  { label: '可用', value: 'available', count: 3 },
  { label: '冻结', value: 'frozen', count: 2 },
]

function NavigationExample({ only, usageExample, sampleDevice, simulating }) {
  const [restricted, setRestricted] = useState(false)
  const [entry, setEntry] = useState(sampleDevice === 'mobile' ? 'mobile' : 'desktop')
  const [batchFilter, setBatchFilter] = useState('all')
  const canClear = usageExample === 'batch-clear'
  useLayoutEffect(() => {
    if (usageExample === 'entry-feedback') setEntry('mobile')
    if (usageExample === 'batch-clear') setBatchFilter('available')
  }, [usageExample])
  const currentBatchFilter = NAVIGATION_BATCH_FILTERS.find(
    ({ value }) => value === batchFilter
  )
  return (
    <div className="erp-control-example-stack">
      {simulating && (
        <DevSimulationControls
          options={['正常', '受限']}
          value={restricted ? '受限' : '正常'}
          onChange={(next) => setRestricted(next === '受限')}
        />
      )}
      <section aria-label={only ? undefined : '三类控件对照'}>
        {!only && <h3>三类控件对照</h3>}
        <div
          className={only ? undefined : 'erp-control-navigation-comparison'}
        >
          {(!only || only === 'tabs') && (
            <div>
              <h4>页签 · 切换订单内容</h4>
              <div className="erp-control-example-context">
                订单 SO-DEMO · 同一张订单
              </div>
              <SlidingTabs
                aria-label="订单详情样例"
                key={restricted ? 'restricted' : 'available'}
                items={[
                  {
                    key: 'products',
                    label: '产品明细',
                    children: (
                      <dl className="erp-control-example-values" data-sample-part="order-tab-result">
                        <div>
                          <dt>产品</dt>
                          <dd>布偶熊</dd>
                        </div>
                        <div>
                          <dt>规格</dt>
                          <dd>20 cm</dd>
                        </div>
                        <div>
                          <dt>数量</dt>
                          <dd>120 件</dd>
                        </div>
                      </dl>
                    ),
                  },
                  {
                    key: 'tasks',
                    label: '关联任务',
                    disabled: restricted,
                    children: (
                      <p data-sample-part="order-tab-result">
                        当前：关联任务。订单身份仍在原位置。
                        <br />
                        核对包装样例 · 待处理
                      </p>
                    ),
                  },
                  ...(!simulating ? [{ key: 'unavailable', label: '无权限', disabled: true }] : []),
                ]}
              />
            </div>
          )}
          {(!only || only === 'segmented') && (
            <div>
              <h4>分段选择 · 选工作入口</h4>
              <div className="erp-control-example-context">
                登录页 · 选择进入哪个界面
              </div>
              <SlidingSegmented
                aria-label="登录工作入口样例"
                disabled={restricted}
                value={entry}
                onChange={setEntry}
                options={!simulating && only === 'segmented' ? [...NAVIGATION_ENTRY_OPTIONS, { label: '专用终端（暂不可用）', value: 'unavailable', disabled: true }] : NAVIGATION_ENTRY_OPTIONS}
              />
              <p role="status" data-sample-part="entry-feedback">
                示例入口：{entry === 'desktop' ? '电脑版' : '手机版'}
              </p>
            </div>
          )}
          {(!only || only === 'filter-chip-group') && (
            <div>
              <h4>筛选 · 缩小批次结果</h4>
              <div className="erp-control-example-context" data-sample-part="batch-filter-label">
                库存批次 · 同一类记录
              </div>
              <FilterChipGroup
                aria-label="库存批次状态样例"
                disabled={restricted}
                value={batchFilter}
                onChange={setBatchFilter}
                options={NAVIGATION_BATCH_FILTERS}
                allowClear={canClear}
                emptyValue="all"
              />
              <p role="status" data-sample-part="batch-filter-result">
                库存批次：{currentBatchFilter.label}，共{' '}
                {currentBatchFilter.count} 条（示例）
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

const progressViews = [
  {
    value: 'orders',
    label: '订单交付',
    topics: [
      { value: 'delivery', label: '交付数量', rows: [['订购', '120 件'], ['已交付', '80 件'], ['待交付', '40 件']] },
      { value: 'dates', label: '交期跟踪', rows: [['按期交付', '80 件'], ['本周到期', '30 件'], ['下周到期', '10 件']] },
    ],
  },
  {
    value: 'production',
    label: '生产执行',
    topics: [
      { value: 'progress', label: '工序进度', rows: [['裁剪', '120 件'], ['车缝', '100 件'], ['充棉', '80 件']] },
      { value: 'exceptions', label: '异常跟踪', rows: [['待复核', '3 件'], ['返工中', '2 件'], ['已处理', '5 件']] },
    ],
  },
]

function OrderDetailTabsExample() {
  const id = useId()
  const [view, setView] = useState('trace')
  const [section, setSection] = useState('progress')
  const options = (prefix, labels) => Object.entries(labels).map(([value, label]) => ({
    value, label, tabId: `${prefix}-${value}`, panelId: `${prefix}-panel`,
  }))
  const production = `${id}-production`
  return (
    <div className="erp-control-example-stack">
      <div>
        <h3 data-sample-part="order-identity">销售订单 SO-DEMO-01</h3>
        <PageViewTabs
          aria-label="订单进度样例"
          options={options(id, { trace: '业务追溯', tasks: '本单任务', flow: '本单流程' })}
          value={view}
          onChange={setView}
        />
      </div>
      <PageTabContent active>
        <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${view}`} data-sample-part="order-content">
          {view === 'trace' && (
            <>
              <h3>关联生产单 MO-DEMO-01</h3>
              <PageViewTabs
                aria-label="关联生产单样例"
                options={options(production, { progress: '进度', materials: '领料' })}
                value={section}
                onChange={setSection}
              >
                <div role="tabpanel" id={`${production}-panel`} aria-labelledby={`${production}-${section}`}>
                  <p>{section === 'progress' ? '计划生产 120 只，已完工 80 只。' : '短毛绒面料需领 60 米，已领 40 米。'}</p>
                </div>
              </PageViewTabs>
            </>
          )}
          {view === 'tasks' && <p>仓库待办 · 补发短毛绒面料 20 米。</p>}
          {view === 'flow' && <p>订单已确认，生产单已下达，正在领料。</p>}
        </div>
      </PageTabContent>
    </div>
  )
}

function ControlledTabListExample({ simulating, variant }) {
  const [locked, setLocked] = useState(false)
  const [view, setView] = useState('orders')
  const [choices, setChoices] = useState({})
  const current = progressViews.find((item) => item.value === view)
  const topic = current.topics.find((item) => item.value === choices[view]) || current.topics[0]
  if (variant === 'erp-detail') return <OrderDetailTabsExample />
  return (
    <div className="erp-control-example-stack">
      {simulating && (
        <DevSimulationControls options={['正常', '锁定']} value={locked ? '锁定' : '正常'} onChange={(next) => setLocked(next === '锁定')} />
      )}
      <div>
        <h3>一排主页签，按需选择内容</h3>
        <WorkbenchViewSwitch
          aria-label="进度视图样例"
          disabled={locked}
          value={view}
          onChange={setView}
          options={progressViews}
          topic={{
            label: '进度内容',
            value: topic.value,
            options: current.topics.map(({ value, label }) => ({ value, label })),
            onChange: (value) => setChoices((previous) => ({ ...previous, [view]: value })),
          }}
        />
        <p role="status" data-sample-part="controlled-tab-content">当前查看：{current.label}</p>
        <dl className="erp-control-example-values" aria-label={topic.label}>
          {topic.rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}

function demoRiskAvailable(risk, scope) {
  const due = risk === 'due' ? 'due_soon' : risk
  const query = progressQueryFromURL(new URLSearchParams({
    scope,
    due_status: risk === 'blocked' ? 'all' : due,
    blocked_only: String(risk === 'blocked'),
  }))
  return risk === 'blocked' ? query.blocked_only : query.due_status === due
}

const PICKER_EXAMPLE_FLOW_GROUPS = [
  { key: 'sales', label: '销售、生产与出货', options: [{ value: 'sales_to_production', label: '销售受理到生产准备' }] },
  {
    key: 'purchase',
    label: '采购、委外与库存',
    options: [
      { value: 'purchase_to_inventory', label: '采购下单到入库应付' },
      { value: 'outsourcing_to_inventory', label: '委外发料到回货应付' },
    ],
  },
]
function MobileMenuItemExample({ simulating }) {
  const [state, setState] = useState('保存失败')
  const [clicked, setClicked] = useState('')
  const failed = state === '保存失败'
  const rows = [
    { part: 'menu-action', label: '修改密码', icon: <KeyOutlined aria-hidden="true" /> },
    { part: 'menu-summary', label: '登录设备', icon: <DesktopOutlined aria-hidden="true" />, summary: '2 个登录' },
    {
      part: 'menu-warning',
      label: '显示设置',
      icon: <ERPAppearanceIcon />,
      summary: failed ? '保存失败，需重试' : '浅色 · 藕紫',
      warning: failed,
    },
  ]
  return (
    <div className="erp-mobile-controls erp-control-phone-page" data-sample-part="mobile-menu-item">
      {simulating && (
        <DevSimulationControls
          value={state}
          options={['正常', '保存失败']}
          onChange={(next) => { setState(next); setClicked('') }}
        />
      )}
      <div className="erp-control-phone-row mobile-mine-actions">
        {rows.map(({ part, label, icon, summary, warning }) => (
          <MobileMenuItem
            key={part}
            data-sample-part={part}
            label={label}
            icon={icon}
            summary={summary}
            warning={warning}
            onClick={() => setClicked(label)}
          />
        ))}
      </div>
      <div className="erp-control-menu-feedback" role="status">{clicked && `已点击「${clicked}」`}</div>
    </div>
  )
}

function MobilePickerExample({ simulating }) {
  const [open, setOpen] = useState(false)
  const title = '任务查看范围'
  const choices = ['全部岗位', '业务', '仓库']
  const [choice, setChoice] = useState(choices[0])
  return (
    <div className="erp-mobile-controls erp-control-phone-row" data-sample-part="mobile-picker">
      {simulating && (
        <DevSimulationControls
          value={open ? '选择中' : choice === choices[0] ? '默认' : '已选择'}
          options={['默认', '选择中', '已选择']}
          onChange={(next) => {
            setOpen(next === '选择中')
            if (next !== '选择中') setChoice(choices[next === '默认' ? 0 : 1])
          }}
        />
      )}
      <MobileMenuItem
        icon={<EyeOutlined aria-hidden="true" />}
        label={title}
        summary={choice}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(event) => {
          // WebKit 点击按钮时不一定移动焦点，弹层需记住真正的返回位置。
          event.currentTarget.focus({ preventScroll: true })
          setOpen(true)
        }}
      />
      <MobilePicker
        open={open}
        title={title}
        options={choices.map((label) => ({ label, value: label }))}
        value={choice}
        onChange={(value) => { setChoice(value); setOpen(false) }}
        onClose={() => setOpen(false)}
      />
    </div>
  )
}

function MobileSubPageExample({ active, simulating }) {
  const [open, setOpen] = useState(false)
  const menu = useRef(null)
  const returning = useRef(false)
  const close = useCallback(() => {
    returning.current = true
    setOpen(false)
  }, [])
  useLayoutEffect(() => {
    if (open || !returning.current) return
    returning.current = false
    menu.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [open])
  return (
    <div className="erp-control-phone-page erp-mobile-controls" data-sample-part="mobile-subpage">
      {simulating && (
        <DevSimulationControls
          value={open ? '二级页面' : '菜单'}
          options={['菜单', '二级页面']}
          onChange={(next) => next === '菜单' ? close() : setOpen(true)}
        />
      )}
      <div ref={menu} className="erp-control-phone-row" hidden={open}>
        <MobileMenuItem icon={<InfoCircleOutlined aria-hidden="true" />} label="关于系统" onClick={() => setOpen(true)} />
      </div>
      {open && active && (
        <MobileSubPage title="关于系统" backLabel="返回我的" onBack={close}>
          <div className="mobile-detail-section">
            <h2>系统版本</h2>
            <p>演示版本 · 仅供查看</p>
          </div>
        </MobileSubPage>
      )}
    </div>
  )
}

const readingExamples = [
  ['产品与路线', '当前产品形态', '从业务地图了解订单、采购、生产与交付之间的关系。'],
  ['架构边界', '业务与系统职责', '核对一笔操作时，分别查看任务记录、业务单据和处理结果。'],
  ['实施手册', '按岗位阅读', '选择岗位，查阅日常操作步骤和需要核对的单据。'],
]

function SplitDirectoryExample({ fixed = false, simulating }) {
  const id = useId()
  const [selected, select] = useState(readingExamples[0])
  const [layout, setLayout] = useState('可拖动分栏')
  const adjustable = simulating ? layout === '可拖动分栏' : !fixed
  return (
    <>
      {simulating && (
        <DevSimulationControls options={['可拖动分栏', '固定分栏']} value={layout} onChange={setLayout} />
      )}
      <SplitLayout
        className="erp-control-split-reader"
        {...(adjustable && {
          resizable: true,
          label: '调整文档列表宽度',
          controls: id,
          max: 420,
          minOther: 228,
        })}
      >
        <div className="erp-control-split-directory" id={id} role="group" aria-label="文档目录">
          <strong>文档目录</strong>
          {readingExamples.map((doc) => (
            <Button key={doc[0]} type={selected === doc ? 'primary' : 'default'} aria-pressed={selected === doc} onClick={() => select(doc)}>
              {doc[0]}
            </Button>
          ))}
        </div>
        <article aria-label="文档正文">
          <h3>{selected[0]}</h3>
          <strong>{selected[1]}</strong>
          <p>{selected[2]}</p>
        </article>
      </SplitLayout>
    </>
  )
}

function WorkbenchLayoutExample({ simulating }) {
  const [step, setStep] = useState(0)
  const [panel, setPanel] = useState(null)
  const steps = ['创建生产订单草稿', '核对生产用料', '下达生产订单']
  const fields = {
    各步输入: ['已确认的销售订单', '生产订单草稿', '已核对的用料清单'],
    各步结果: ['生产订单草稿', '已核对的用料清单', '生产任务'],
  }
  return (
    <>
      {simulating && (
        <DevSimulationControls options={steps.map((label, value) => ({ label, value }))} value={step} onChange={setStep} />
      )}
      <div className="erp-workbench-layout-example">
        <div className="erp-workbench-surface" data-demo-workbench-area="title">
          <WorkbenchToolbar>
            <strong>建模工作台</strong>
          </WorkbenchToolbar>
        </div>
        <WorkbenchToolbar
          className="erp-workbench-surface"
          data-demo-workbench-area="operations"
          data-toolbar-surface=""
          tools={Object.keys(fields).map((label) => (
            <ToolbarButton key={label} aria-haspopup="dialog" onClick={() => setPanel(label)}>{label}</ToolbarButton>
          ))}
        >
          <strong>当前操作</strong><span aria-live="polite">{steps[step]}</span>
        </WorkbenchToolbar>
        <AppPanel title={panel} open={Boolean(panel)} onClose={() => setPanel(null)}>
          {panel && <WorkbenchFacts layout="rows" items={steps.map((label, i) => ({ label, value: fields[panel][i] }))} />}
        </AppPanel>
        <div className="erp-workbench-surface" data-demo-workbench-area="content">
          <ol className="erp-workbench-layout-example__steps" aria-label="生产步骤">
            {steps.map((name, index) => (
              <li key={name}><Button aria-pressed={index === step} type={index === step ? 'primary' : 'default'} onClick={() => setStep(index)}>{index + 1} · {name}</Button></li>
            ))}
          </ol>
          <WorkbenchFacts
            layout="rows"
            items={[
              { label: '步骤', value: steps[step] },
              { label: '输入', value: fields.各步输入[step] },
              { label: '结果', value: fields.各步结果[step] },
            ]}
          />
        </div>
      </div>
    </>
  )
}

function FilterChoiceComparison(props) {
  const [status, setStatus] = useState('')
  const [chain, setChain] = useState('purchase_to_inventory')
  return (
    <section className="erp-control-navigation-comparison" aria-label="筛选选型对照">
      <div>
        <h4>固定状态 · 直接点选</h4>
        <FilterChipGroup
          aria-label="任务状态"
          allowClear
          options={[{ value: 'pending', label: '待办' }, { value: 'done', label: '已办' }]}
          value={status}
          onChange={setStatus}
        />
      </div>
      <div>
        <h4>固定分组 · 选完收起</h4>
        <BusinessChainDesignPicker kind="chain" groups={PICKER_EXAMPLE_FLOW_GROUPS} value={chain} onChange={setChain} />
      </div>
      <div>
        <h4>查找名单 · 输入姓名</h4>
        <FilterSelectExample {...props} />
      </div>
    </section>
  )
}

function BusinessChainPickerExample({ usageExample, onDialogClose, simulating }) {
  const [scope, setScope] = useState('outsourcing_to_inventory')
  const opened = usageExample === 'chain-scope'
  return (
    <>
      {simulating && (
        <DevSimulationControls
          options={[{ value: 'all', label: '业务全流程地图' }, ...PICKER_EXAMPLE_FLOW_GROUPS.flatMap((group) => group.options)]}
          value={scope}
          onChange={setScope}
        />
      )}
      <div className="erp-control-example-row erp-control-example-compact" data-chain-picker-example="">
        <BusinessChainDesignPicker
          kind="scope"
          value={scope}
          groups={PICKER_EXAMPLE_FLOW_GROUPS}
          onChange={setScope}
          open={opened || undefined}
          onOpenChange={(next) => { if (opened && !next) onDialogClose?.() }}
        />
      </div>
    </>
  )
}

const FILTER_EXAMPLE_OWNERS = [...new Set(RECORDS.map(({ owner }) => owner))].map((owner) => ({ label: owner, value: owner }))

const FILTER_USAGE_ANCHORS = {
  result: '[data-filter-example-result]',
  quick: '[aria-label="演示风险筛选"]',
  'mobile-quick': '[aria-label="演示风险筛选"] .erp-filter-chip[aria-pressed="true"]',
  search: '.erp-business-operation-panel__search, .erp-mobile-list-search-trigger',
  secondary: '.erp-business-operation-panel__filter .erp-anchored-control-trigger',
  clear: '.erp-business-operation-panel__filter .erp-anchored-control-trigger',
}
const FILTER_DIALOG_PARTS = ['secondary', 'clear']
const FILTER_PANEL_TARGETS = {
  secondary: ['.erp-business-filter-popover .erp-filter-popover-panel__fields :is(.erp-filter-chip, .ant-select-selector)'],
  clear: ['.erp-business-filter-popover .erp-filter-popover-panel [aria-label="清空筛选"]'],
}

function markSampleUsage(target, reveal = true) {
  target.setAttribute('data-sample-usage-highlight', '')
  if (reveal) target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  return () => target.removeAttribute('data-sample-usage-highlight')
}

function watchSampleUsage(roots, anchors, { reveal = true, focus } = {}) {
  const highlighted = new Map()
  let revealed = !reveal
  let focused = false
  let pendingFormTarget
  let frame
  const focusTarget = () => {
    if (focused || !focus) return
    const input = roots.map((root) => root.querySelector(focus))
      .find((element) => element?.getClientRects().length)
    if (input) {
      focused = true
      input.focus({ preventScroll: true })
    }
  }
  const revealWhenReady = (target) => {
    const body = target.closest('.erp-control-business-editor .erp-business-form-page__body')
    if (!body) {
      revealed = true
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      return
    }
    if (pendingFormTarget === target) return
    cancelAnimationFrame(frame)
    pendingFormTarget = target
    // Opening the editor can reflow its line items into cards before their field positions settle.
    let previous
    const checkLayout = () => {
      if (!target.getClientRects().length) {
        pendingFormTarget = null
        return
      }
      const bounds = target.getBoundingClientRect()
      const position = `${body.clientWidth}:${body.scrollHeight}:${bounds.top - body.getBoundingClientRect().top + body.scrollTop}:${bounds.height}`
      if (position !== previous) {
        previous = position
        frame = requestAnimationFrame(checkLayout)
        return
      }
      pendingFormTarget = null
      target.scrollIntoView({ block: 'center', inline: 'nearest' })
      revealed = true
      focusTarget()
    }
    frame = requestAnimationFrame(checkLayout)
  }
  const sync = () => {
    const targets = new Set(anchors.flatMap((selector) => roots
      .flatMap((root) => [...root.querySelectorAll(selector)])
      .filter((element) => {
        if (!element.getClientRects().length) return false
        const { visibility, clipPath } = getComputedStyle(element)
        return visibility !== 'hidden' && clipPath !== 'inset(50%)'
      })))
    highlighted.forEach((clear, element) => {
      if (!targets.has(element)) {
        clear()
        highlighted.delete(element)
      }
    })
    for (const target of targets) {
      if (!highlighted.has(target)) highlighted.set(target, markSampleUsage(target, false))
    }
    if (!revealed && targets.size) revealWhenReady(targets.values().next().value)
    if (!pendingFormTarget) focusTarget()
  }
  sync()
  const observer = new MutationObserver(sync)
  roots.forEach((root) => observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'hidden', 'aria-hidden', 'aria-selected', 'aria-pressed', 'data-empty-state', 'data-sample-part'],
  }))
  return () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
    highlighted.forEach((clear) => clear())
    // An invisible sticky mirror can clone a marked header before the next observer callback.
    // It does not belong to the next rule, even if scrolling makes the mirror visible later.
    for (const root of roots) {
      root.querySelectorAll('[data-table-sticky-header] [data-sample-usage-highlight]')
        .forEach((element) => element.removeAttribute('data-sample-usage-highlight'))
    }
  }
}

function FiltersExample({ usageId, usageRules, sampleDevice, simulating }) {
  const [device, setDevice] = useState(sampleDevice === 'mobile' ? 'mobile' : 'desktop')
  const [risk, setRisk] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [searchDraft, setSearchDraft] = useState()
  const [searchTarget, setSearchTarget] = useState(null)
  const [scope, setScope] = useState('active')
  const [open, setOpen] = useState(false)
  const [searchFiltersOpen, setSearchFiltersOpen] = useState(false)
  const [owner, setOwner] = useState('')
  const [usagePart, setUsagePart] = useState(null)
  const exampleRef = useRef(null)
  const panelRuleRef = useRef(null)
  const mobile = device === 'mobile'
  const pointsToPanel = FILTER_DIALOG_PARTS.includes(usagePart)
  const activeMobileQuick = usagePart === 'mobile-quick' ? risk : null
  useLayoutEffect(() => {
    if (!usagePart) return
    const anchor = exampleRef.current?.querySelector(FILTER_USAGE_ANCHORS[usagePart])
    if (!anchor) return
    if (!pointsToPanel) return markSampleUsage(anchor)
    if (!open) return
    const stage = exampleRef.current.closest('.erp-control-library-stage')
    anchor.scrollIntoView({ block: 'center', inline: 'nearest' })
    if (stage) return watchSampleUsage([stage], FILTER_PANEL_TARGETS[usagePart], { reveal: false })
  }, [usagePart, pointsToPanel, open, activeMobileQuick])
  useLayoutEffect(() => {
    const rule = panelRuleRef.current
    if (!rule) return
    const trigger = exampleRef.current?.querySelector(FILTER_USAGE_ANCHORS.secondary)
    if (!open) {
      panelRuleRef.current = null
      if (document.activeElement === trigger || document.activeElement === document.body) {
        rule.focus({ preventScroll: true })
      }
    } else if (pointsToPanel) {
      const panelId = trigger?.getAttribute('aria-controls')
      const panel = panelId && document.getElementById(panelId)
      const target = panel?.getClientRects().length ? panel : trigger
      target?.focus({ preventScroll: true })
    }
  }, [open, pointsToPanel, usagePart])
  const changeDevice = useCallback((next) => {
    if (next === device) return
    if (!mobile) setSearchDraft(exampleRef.current?.querySelector('input[aria-label="演示搜索"]')?.value)
    setDevice(next)
  }, [device, mobile])
  const previousDevice = useRef(sampleDevice)
  useLayoutEffect(() => {
    if (previousDevice.current === sampleDevice) return
    previousDevice.current = sampleDevice
    panelRuleRef.current = null
    setOpen(false)
    setSearchFiltersOpen(false)
    setUsagePart(null)
    changeDevice(sampleDevice === 'mobile' ? 'mobile' : 'desktop')
  }, [sampleDevice, changeDevice])
  const changeOpen = (next) => {
    setOpen(next)
    if (next && pointsToPanel) setUsagePart(null)
  }
  const locateUsage = (part, rule) => {
    const needsPanel = FILTER_DIALOG_PARTS.includes(part)
    if (!needsPanel && part === usagePart) {
      setUsagePart(null)
      return
    }
    setUsagePart(part)
    panelRuleRef.current = needsPanel ? rule : null
    if (needsPanel) changeDevice('desktop')
    if (part === 'mobile-quick') changeDevice('mobile')
    setOpen(needsPanel)
  }
  const changeScope = (nextScope) => {
    setScope(nextScope)
    if (!demoRiskAvailable(risk, nextScope)) setRisk('all')
  }
  const resetFilters = () => {
    changeScope('active')
    setEmptyBatch(false)
    if (!mobile) setOwner('')
  }
  const matchRecords = (query, selectedScope = scope) => RECORDS.filter(
    (row) =>
      (selectedScope === 'all' || row.scope === selectedScope) &&
      (mobile || !owner || row.owner === owner) &&
      `${row.number} ${row.product} ${row.owner}`
        .toLowerCase()
        .includes(query.trim().toLowerCase())
  )
  const [emptyBatch, setEmptyBatch] = useState(false)
  const matching = emptyBatch && risk === 'overdue' ? [] : matchRecords(mobile ? '' : keyword)
  const visibleRows = (records, selectedRisk = risk) => records.filter((row) => selectedRisk === 'all' || row.risk === selectedRisk)
  const rows = visibleRows(matching)
  const scopeLabel = (value) => PROGRESS_SCOPE_OPTIONS.find((option) => option.value === value)?.label
  const riskChoices = (selectedScope, selectedRisk, onChange, records) =>
    ['all', 'overdue', 'due', 'blocked'].map((key) => (
      <FilterChip
        key={key}
        selected={selectedRisk === key}
        disabled={!demoRiskAvailable(key, selectedScope)}
        count={records && (key === 'all' ? records.length : records.filter((row) => row.risk === key).length)}
        onClick={() => { if (selectedRisk !== key) onChange(key) }}
      >
        {key === 'all' ? scopeLabel(selectedScope) : RISK_LABELS[key]}
      </FilterChip>
    ))
  const FilterRow = mobile ? HorizontalScroll : 'div'
  const quickFilters = (
    <FilterRow
      key="filters"
      className={mobile ? 'erp-control-example-row' : 'erp-control-example-row erp-control-example-compact'}
      role="group"
      aria-label="演示风险筛选"
    >
      {riskChoices(scope, risk, setRisk, matching)}
      <FilterChip disabled>暂不可用</FilterChip>
    </FilterRow>
  )
  const mobileScopeFilter = (selectedScope, open, onOpenChange, onScopeChange) => (
    <MobileFilterPopover
      compact
      contextLabel="演示"
      title="演示筛选"
      open={open}
      onOpenChange={onOpenChange}
      count={selectedScope === 'active' ? 0 : 1}
      onReset={() => onScopeChange('active')}
    >
      <MobileFilterChoices
        label="演示记录范围"
        value={selectedScope}
        onChange={onScopeChange}
        options={PROGRESS_SCOPE_OPTIONS}
      />
    </MobileFilterPopover>
  )
  const renderTable = (records) => (
    <div className="erp-control-table-scroll">
      <AppReadTable aria-label="筛选结果" className="erp-control-table">
        <thead>
          <tr>
            <th>单号</th>
            <th>产品</th>
            <th>负责人</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>
          {records.map((row) => (
            <tr key={row.number}>
              <td><SearchMatch>{row.number}</SearchMatch></td>
              <td><SearchMatch>{row.product}</SearchMatch></td>
              <td><SearchMatch>{row.owner}</SearchMatch></td>
              <td>{RISK_LABELS[row.risk]}</td>
            </tr>
          ))}
        </tbody>
      </AppReadTable>
    </div>
  )
  const mobileControls = (
    <>
      <div className="erp-control-example-search erp-mobile-action-row">
        {quickFilters}
        {mobileScopeFilter(scope, open, changeOpen, changeScope)}
        <div ref={setSearchTarget} className="erp-mobile-list-search-slot" />
      </div>
      <MobileListSearch
        triggerContainer={searchTarget}
        aria-label="演示搜索"
        placeholder="单号、产品、负责人"
        searchHint="可搜索：单号、产品、负责人"
        browseFilters={{ scope, risk }}
        scope={(filters) => [scopeLabel(filters.scope), filters.risk !== 'all' && RISK_LABELS[filters.risk]].filter(Boolean).join(' · ')}
        renderShortcuts={(filters, onChange) => riskChoices(filters.scope, filters.risk, (risk) => onChange({ risk }))}
        renderFilters={(filters, onChange) => mobileScopeFilter(filters.scope, searchFiltersOpen, setSearchFiltersOpen, (scope) => onChange({
          scope,
          risk: demoRiskAvailable(filters.risk, scope) ? filters.risk : 'all',
        }))}
        onOpen={() => {
          setOpen(false)
          setSearchFiltersOpen(false)
        }}
        loadPage={({ keyword: query, filters }) => {
          const items = visibleRows(matchRecords(query, filters.scope), filters.risk)
          return { items, total: items.length }
        }}
        renderPage={({ items }) => renderTable(items)}
      />
    </>
  )
  return (
    <div
      className="erp-control-example-stack erp-control-filter-example"
      ref={exampleRef}
    >
      {simulating && (
        <DevSimulationControls
          options={['默认范围', '已筛选', '无结果']}
          value={!rows.length ? '无结果' : scope === 'active' && risk === 'all' && (mobile || (!owner && !keyword)) ? '默认范围' : '已筛选'}
          onChange={(next) => {
            setKeyword('')
            setSearchDraft('')
            setOwner('')
            setRisk(next === '默认范围' ? 'all' : 'overdue')
            setScope('active')
            setEmptyBatch(next === '无结果')
          }}
        />
      )}
      <SlidingSegmented
        aria-label="筛选样例设备"
        value={device}
        onChange={(next) => {
          panelRuleRef.current = null
          changeDevice(next)
          setOpen(false)
          setUsagePart(null)
        }}
        options={[
          { label: '电脑', value: 'desktop' },
          { label: '手机', value: 'mobile' },
        ]}
      />
      {mobile ? (
        <MobileListSearchHost className="erp-control-filter-preview erp-mobile-controls erp-control-filter-preview--mobile">
          {mobileControls}
          {rows.length ? renderTable(rows) : <Empty description="没有符合条件的记录" />}
        </MobileListSearchHost>
      ) : (
        <div className="erp-control-filter-preview">
          <BusinessOperationPanel
            showSelection={false}
            filtersOpen={open}
            onFiltersOpenChange={changeOpen}
            activeFilterCount={Number(scope !== 'active') + Number(Boolean(owner))}
            onClearFilters={resetFilters}
            filters={[
              <BusinessSearchInput key="search" aria-label="演示搜索" placeholder="单号、产品、负责人" value={keyword} initialDraft={searchDraft} onSearch={setKeyword} />,
              <FilterChipGroup key="scope" label="演示记录范围" value={scope} options={PROGRESS_SCOPE_OPTIONS} onChange={changeScope} />,
              <FilterSelect key="owner" label="演示负责人" value={owner} options={FILTER_EXAMPLE_OWNERS} onChange={setOwner} showSearch />,
            ]}
          />
          {quickFilters}
        </div>
      )}
      <p role="status" data-filter-example-result="">
        样例结果：{rows.length} 条 · 搜索：{(mobile ? '' : keyword) || '未输入'} · 范围：
        {{ active: '在执行', all: '全部记录', ended: '已结束' }[scope]}
      </p>
      {!mobile && (rows.length ? renderTable(rows) : (
        <Empty description="没有符合条件的记录">
          <Button
            onClick={() => {
              setKeyword('')
              setRisk('all')
              resetFilters()
            }}
          >
            清除条件
          </Button>
        </Empty>
      ))}
      {usageRules && (
        <DevControlUsageTable
          id={usageId}
          rows={usageRules}
          hint="点整行可定位并高亮样例部位"
          activeTarget={usagePart}
          dialogTargets={FILTER_DIALOG_PARTS}
          onLocate={locateUsage}
        />
      )}
    </div>
  )
}

function ActionsExample({ simulating }) {
  const [state, setState] = useState('正常')
  const [message, setMessage] = useState('选择一个动作，查看就地反馈。')
  return (
    <div className="erp-control-example-stack">
      {simulating && (
        <DevSimulationControls
          options={['正常', '禁用', '保存中']}
          value={state}
          onChange={(next) => {
            setState(next)
            setMessage({ 正常: '可以保存当前记录。', 禁用: '请选择可编辑的记录。', 保存中: '正在保存，请勿重复提交。' }[next])
          }}
        />
      )}
      <div className="erp-control-example-row erp-control-example-compact">
        <ToolbarButton
          type="primary"
          disabled={state === '禁用'}
          loading={state === '保存中'}
          data-sample-part="action-save"
          onClick={() => setMessage('演示反馈：已保存。没有写入业务数据。')}
        >
          保存
        </ToolbarButton>
        <ToolbarButton
          icon={<ReloadOutlined />}
          data-sample-part="action-refresh"
          onClick={() => setMessage('演示反馈：已刷新。')}
        >
          刷新
        </ToolbarButton>
        <ToolbarButton
          data-sample-part="action-cancel"
          onClick={() => setMessage('演示反馈：已取消当前操作。')}
        >
          取消
        </ToolbarButton>
        {!simulating && <ToolbarButton disabled data-sample-part="action-disabled">无可操作记录</ToolbarButton>}
        {!simulating && <ToolbarButton loading data-sample-part="action-loading">保存中</ToolbarButton>}
      </div>
      <div className="erp-control-example-result" role="status">
        {message}
      </div>
      {!simulating && (
        <Directory as="section" aria-label="按钮用法示例" title={<strong>按钮用法</strong>}>
          <DirectoryGroup label="操作区">
            桌面操作区的按钮高 36px。保存用实心，刷新、取消用描边。
          </DirectoryGroup>
          <DirectoryGroup label="组件内部">
            目录右上角的辅助按钮在桌面高 28px，只收放这两组说明。
          </DirectoryGroup>
        </Directory>
      )}
    </div>
  )
}

const SELECT_DEMOS = {
  basic: <BasicInputExample field="select" />,
  grouped: <GroupedSelectExample />,
  'long-value': <SelectLongValueExample />,
  'operation-parameter': <SelectOperationParameterExample />,
}

const BUSINESS_FORM_DEMOS = {
  form: <DevUIBusinessExamples discardOnLeave />,
  'adaptive-details': <DevUIBusinessExamples discardOnLeave adaptiveDetails />,
  'wide-lines': <DevSelectValueExample />,
}
const SOURCE_PICKER_DEMOS = {
  materials: <DevSourcePickerExample />,
  supplier: <DevSupplierSelectExample />,
}
const SPLIT_DEMOS = {
  docs: <SplitDirectoryExample />,
  fixed: <SplitDirectoryExample fixed />,
  records: <SplitRecordExample />,
  workspace: <SplitWorkspaceExample />,
}
const TABLE_DEMOS = {
  selection: <TableExample />,
  read: <ReadTableExample />,
  matrix: <MatrixTableExample />,
  copy: <BusinessCopyExample />,
}

function SampleVariants({ variant, examples, usageExample, active, onDialogClose, simulating }) {
  const [visited, setVisited] = useState([variant])
  if (!visited.includes(variant)) setVisited([...visited, variant])
  return visited.map((key) => (
    <div key={key} hidden={key !== variant}>
      {cloneElement(examples[key], { simulating, usageExample: key === variant ? usageExample : undefined, active: active && key === variant, onDialogClose })}
    </div>
  ))
}

function TaskStepsExample({ sampleDevice }) {
  const mobile = sampleDevice === 'mobile'
  const prefix = useId()
  const [step, setStep] = useState('context')
  const [receiptOutcome, setReceiptOutcome] = useState(null)
  return (
    <>
      <div className={mobile ? undefined : 'erp-task-action-drawer__guide'}>
        <WorkflowTaskStepNavigation
          mobileStepKeys={mobile ? MOBILE_STEP_KEYS : undefined}
          value={step}
          onChange={setStep}
          panelPrefix={prefix}
        />
      </div>
      <p data-part="task-receipt" role="status" hidden={step !== 'context'}>{receiptOutcome ? '样例回执 · 已核对采购资料' : '办理后在此查看结果'}</p>
      {Object.keys(WORKFLOW_TASK_ACTION_STEPS).map((key) => {
        const id = workflowTaskStepPanelId(prefix, key)
        return (
          <section key={key} hidden={key !== step} role="tabpanel" id={id} aria-labelledby={`${id}-tab`}>
            {key === 'context' ? <p>样例任务：核对采购资料</p> : null}
            {key === 'context' && !receiptOutcome ? <Button onClick={() => setReceiptOutcome(WORKFLOW_TASK_RECEIPT_OUTCOMES.CONFIRMED)}>模拟取得办理结果</Button> : null}
            {key === 'related' && <p>同单采购收货任务</p>}
            {key === 'history' && <p>{receiptOutcome ? '核对已完成' : '尚未办理'}</p>}
          </section>
        )
      })}
    </>
  )
}

const SAMPLE_COMPONENTS = {
  'business-form-modal': ({ usageId, usageRules, simulating }) => (
    <DevUIFeedbackExamples simulating={simulating} sample="editor" usageId={usageId} usageRules={usageRules} />
  ),
  'app-modal': ({ usageId, usageRules, simulating }) => <DevUIFeedbackExamples simulating={simulating} sample="standard" usageId={usageId} usageRules={usageRules} />,
  'business-modal': ({ usageId, usageRules, onEditorExample, simulating }) => (
    <DevUIFeedbackExamples simulating={simulating} sample="record" usageId={usageId} usageRules={usageRules} onEditorExample={onEditorExample} />
  ),
  drawer: ({ usageId, usageRules, simulating }) => <DevUIFeedbackExamples simulating={simulating} sample="drawer" usageId={usageId} usageRules={usageRules} />,
  'alert-dialog': ({ usageId, usageRules, simulating }) => <DevUIFeedbackExamples simulating={simulating} sample="alert" usageId={usageId} usageRules={usageRules} />,
  feedback: ({ usageExample, simulating }) => <DevUIFeedbackExamples simulating={simulating} sample="feedback" usageExample={usageExample} />,
  'danger-confirm': ({ usageExample, onDialogClose, simulating }) => <DevUIFeedbackExamples simulating={simulating} sample="danger-confirm" usageExample={usageExample} onDialogClose={onDialogClose} />,
  'business-form': (props) => <SampleVariants {...props} examples={BUSINESS_FORM_DEMOS} />,
  'source-picker': (props) => <SampleVariants {...props} examples={SOURCE_PICKER_DEMOS} />,
  'attachment-upload': DevAttachmentUploadExample,
  'product-image-preview': DevProductImagePreviewExample,
  'product-attachment-thumbnail': DevProductAttachmentThumbnailExample,
  'business-image-placeholder': DevBusinessImagePlaceholderExample,
  'split-divider': (props) => <SampleVariants {...props} examples={SPLIT_DEMOS} />,
  'workbench-layout': ({ variant, active, simulating }) => variant === 'composition' ? <LayoutCompositionExample active={active} /> : <WorkbenchLayoutExample simulating={simulating} />,
  'business-toolbar': DevUIBusinessToolbarExample,
  table: (props) => <SampleVariants {...props} examples={TABLE_DEMOS} />,
  pagination: DevUIPaginationExample,
  'mobile-menu-item': MobileMenuItemExample,
  'mobile-subpage': MobileSubPageExample,
  'mobile-picker': MobilePickerExample,
  'business-card': BusinessCardExample,
  'mobile-list-continuation': DevUIMobileListContinuationExample,
  input: ({ variant, usageExample, simulating }) => (
    <BasicInputExample simulating={simulating} field={variant === 'fields' ? undefined : 'name'} usageExample={usageExample} />
  ),
  'text-area': ({ usageExample, simulating }) => <BasicInputExample simulating={simulating} field="note" usageExample={usageExample} />,
  help: DevSupplementalHelpExample,
  select: ({ variant, usageExample, simulating }) => <SampleVariants variant={variant} simulating={simulating} examples={SELECT_DEMOS} usageExample={usageExample} />,
  'filter-select': FilterChoiceComparison,
  'search-input': SearchInputExample,
  'chain-view-picker': BusinessChainPickerExample,
  date: ({ usageExample, simulating }) => <DateInputExample simulating={simulating} field="date" usageExample={usageExample} />,
  'inherited-date': InheritedDeliveryExample,
  'date-time': ({ usageExample, simulating }) => <DateInputExample simulating={simulating} field="time" usageExample={usageExample} />,
  'date-range': ({ usageExample, simulating }) => <DateInputExample simulating={simulating} field="range" usageExample={usageExample} />,
  directory: DevUIDirectoryExample,
  'diagram-viewer': DiagramSelectionSample,
  navigation: NavigationExample,
  tabs: ({ usageExample, simulating }) => <NavigationExample simulating={simulating} only="tabs" usageExample={usageExample} />,
  'tab-list': ControlledTabListExample,
  'task-steps': TaskStepsExample,
  segmented: (props) => <NavigationExample only="segmented" {...props} />,
  'filter-chip': CountedFilterExample,
  'filter-chip-group': ({ usageExample, simulating }) => <NavigationExample simulating={simulating} only="filter-chip-group" usageExample={usageExample} />,
  filters: FiltersExample,
  'filter-popover': FilterPopoverExample,
  actions: ActionsExample,
  'app-empty': DevUIEmptyExamples,
  empty: DevUIPageStateExamples,
  counts: CountExample,
}

// 规范内使用与组件样例相同的演示，完整用法和变体留在样例页。
export function DesignRuleSample({ control, active }) {
  const Sample = SAMPLE_COMPONENTS[control]
  const topic = TOPICS.find((entry) => entry.key === control)
  return (
    <section aria-label={topic.title} className="erp-design-rule-sample">
      <Sample active={active} variant={topic.variants?.[0]?.value} />
    </section>
  )
}

function entryLabel(topic, variant) {
  return variant ? `${topic.title} · ${variant.label}` : topic.title
}

function DirectoryEntry({ topic, variant, usageVariant, active, onClick }) {
  const label = entryLabel(topic, variant)
  const status = topic !== COMPONENT_GUIDE && (usageVariant ?? variant ?? topic).usage.status
  return (
    <DirectoryItem
      aria-current={active ? 'page' : undefined}
      data-control-entry={`directory:${topic.key}`}
      aria-label={label}
      aria-description={[DEVICE_LABELS[topic.device], status && USAGE_LABELS[status]].filter(Boolean).join(' ')}
      onClick={onClick}
    >
      <span>{label}</span>
      <UsageLabel status={status} />
      {topic.device && <ControlDeviceLabel device={topic.device} />}
    </DirectoryItem>
  )
}

function ControlDirectoryGroup({ groupKey, label, count, children }) {
  return (
    <DirectoryGroup
      as="section"
      aria-label={label}
      data-control-group={groupKey}
      itemProps={{
        'aria-label': label,
        'aria-description': `${count} 项`,
      }}
      label={(
        <>
          <span>{label}</span>
          <span className="erp-control-match-count">{count}</span>
        </>
      )}
    >
      {children}
    </DirectoryGroup>
  )
}

function ControlSearchResults({ groups, rules, query, onSample, onRule, unused, onUnused, status }) {
  const count = groups.reduce((total, group) => total + group.entries.length, 0)
  const summary = [
    status && USAGE_LABELS[status],
    `${count} 个样例`,
    !status && `${rules.length} 条正式用法`,
    unused.length > 0 && `${unused.length} 个未收录组件`,
  ].filter(Boolean).join(' · ')
  return (
    <div className="erp-control-search-results">
      <p role="status">
        {status || count || rules.length || unused.length ? `${summary}。` : '没有匹配的组件、样例或用法。'}
        {['组合样例', '基础输入'].includes(query.trim()) && ' 基础输入已并入单行输入、多行文本和下拉选择。'}
      </p>
      {status && !count && !unused.length && (
        <Empty
          description={status === 'unused' && !query ? '当前没有未引用组件' : '当前筛选下没有匹配项'}
          detail={status === 'unused' ? '检查包含未登记样例的 JSX 文件，测试引用不计入。' : '试试清除筛选，或在「引用检查」中换一个状态。'}
        />
      )}
      {unused.length > 0 && (
        <section>
          <h3>未引用组件</h3>
          <p>以下组件没有登记样例。查看定义位置后，请再核对是否有动态调用。</p>
          <div className="erp-control-search-grid">
            {unused.map((item) => (
              <DirectoryItem key={`${item.file}#${item.name}`} className="erp-directory-item--stacked" onClick={(event) => onUnused(item, event.currentTarget)}>
                <strong>{item.name}</strong>
                <span>{item.file}</span>
              </DirectoryItem>
            ))}
          </div>
        </section>
      )}
      {groups.map(({ key, label, entries }) => (
        <section key={key}>
          <h3>{label}</h3>
          <div className="erp-control-search-grid">
            {entries.map(({ topic, variant, hit }) => {
              const title = entryLabel(topic, variant)
              return (
                <DirectoryItem
                  key={topic.key}
                  className="erp-directory-item--stacked"
                  data-control-entry={`result:${topic.key}`}
                  aria-label={`查看样例：${title}`}
                  onClick={(event) => onSample(topic, variant, event.currentTarget)}
                >
                  <span className="erp-control-search-heading">
                    <strong>{title}</strong>
                    <UsageLabel status={(variant ?? topic).usage.status} />
                    <ControlDeviceLabel device={topic.device} />
                  </span>
                  <span><SearchMatch>{variant?.description || topic.summary || topic.description}</SearchMatch></span>
                  {hit && !title.includes(hit) && hit !== (variant?.description || topic.summary || topic.description) && (
                    <span className="erp-control-search-hit">匹配内容 · <SearchMatch>{hit}</SearchMatch></span>
                  )}
                </DirectoryItem>
              )
            })}
          </div>
        </section>
      ))}
      {rules.length > 0 && (
        <section>
          <h3>正式用法</h3>
          {rules.map((rule) => (
            <DirectoryItem
              key={rule.key}
              className="erp-directory-item--stacked"
              data-control-entry={`result-rule:${rule.key}`}
              aria-label={`查看用法：${rule.title}`}
              onClick={(event) => onRule(rule.key, event.currentTarget)}
            >
              <strong>{rule.title}</strong>
              <span><SearchMatch>{rule.detail}</SearchMatch></span>
              {rule.hit && !rule.detail.includes(rule.hit) && !rule.title.includes(rule.hit) && (
                <span className="erp-control-search-hit">匹配内容 · <SearchMatch>{rule.hit}</SearchMatch></span>
              )}
            </DirectoryItem>
          ))}
        </section>
      )}
    </div>
  )
}

function withControlParams(search, values) {
  const next = new URLSearchParams(search)
  Object.entries(values).forEach(([key, value]) =>
    value ? next.set(key, value) : next.delete(key)
  )
  return next
}

function ControlSampleScope({ sampleRef, active, scopeKey, embedded, children }) {
  const { getPopupContainer } = useContext(ConfigProvider.ConfigContext)
  const backgroundRef = useRef(null)
  return (
    <OverlayScopeProvider
      embedded={embedded}
      visible={active}
      portalScoped
      inlinePopups
      portalContainer={embedded ? undefined : getPopupContainer?.()}
      containerRef={embedded ? backgroundRef : sampleRef}
      scopeKey={scopeKey}
    >
      {embedded ? <div ref={backgroundRef}>{children}</div> : children}
    </OverlayScopeProvider>
  )
}

function ControlSample({ Component, active, onReady, sampleRef, usageLocation, ...props }) {
  const { getPopupContainer } = useContext(ConfigProvider.ConfigContext)
  useLayoutEffect(() => {
    onReady?.()
  }, [onReady])
  useLayoutEffect(() => {
    const stage = sampleRef.current
    if (!active || !usageLocation || !stage) return
    const portal = getPopupContainer?.()
    const roots = portal && portal !== document.body && !stage.contains(portal) ? [stage, portal] : [stage]
    const trigger = usageLocation.reveal && stage.querySelector(usageLocation.reveal)
    trigger?.scrollIntoView({ block: 'center', inline: 'nearest' })
    return watchSampleUsage(roots, usageLocation.anchors, { reveal: !trigger, focus: usageLocation.focus })
  }, [active, getPopupContainer, sampleRef, usageLocation, props.variant])
  const sample = <Component {...props} active={active} usageExample={usageLocation?.example} usageTrigger={usageLocation?.trigger} />
  return props.simulating && !props.topic
    ? <div className="erp-sim-local" data-sample-part="simulation-content">{sample}</div>
    : sample
}

export default function DevControlStandards({ active, revision, onReset }) {
  const [routeParams, setParams] = useSearchParams()
  const location = useLocation()
  const { pathname, key: routeKey } = location
  const submitSearch = useSubmit()
  const previousParams = useRef(routeParams)
  if (active) previousParams.current = routeParams
  const params = previousParams.current
  const { accent, appearance, effectiveTheme } = useERPTheme()
  const [mode, setMode] = useState(effectiveTheme)
  const [locatedUsage, setLocatedUsage] = useState(null)
  const device = DEVICE_OPTIONS.find((item) => item.value === params.get('controlDevice'))?.value ?? 'all'
  const query = params.get('controlq') || ''
  const { topics, matches, scopeFilter, scopeOptions, usageFilter, usageOptions } = controlCatalog(TOPICS, SEARCH_CONFIG, {
    device, query, scope: params.get('controlScope'), usage: params.get('controlUse'),
  })
  const directoryScope = `${device}:${scopeFilter}:${usageFilter}:${query}`
  const requested = params.get('control')
  const current = topics.find((topic) => topic.key === requested) ?? COMPONENT_GUIDE
  const incompatible = current === COMPONENT_GUIDE && requested && requested !== COMPONENT_GUIDE.key
  useLayoutEffect(() => {
    if (!active || !incompatible) return
    setParams(withControlParams(params, { control: COMPONENT_GUIDE.key, example: '', controlSection: '', controlRule: '' }), { replace: true })
  }, [active, incompatible, params, setParams])
  const isGuide = current === COMPONENT_GUIDE
  const openUsage = !isGuide && params.get('controlSection') === 'usage'
  const [simulationRevision, setSimulationRevision] = useState(0)
  const simulation = hasSimulation(current.key)
  const workflow = simulationTopics[current.key]
  const attachment = current.key === 'attachment-upload'
  const simulating = Boolean(simulation && params.get('controlSection') === 'states')
  const variant = simulating ? undefined : current.variants?.find(({ value }) => value === params.get('example')) ?? current.variants?.[0]
  const checks = workflow?.checks ?? [localSimulationChecks[current.key]]
  const details = simulating && !attachment ? {
    ...current,
    checks,
    usageLocationKey: 'simulation',
    description: workflow ? '切换模拟状态，或播放后定格查看。只使用本地示例，不写入业务数据。' : current.description,
    usageRules: [
      ['模拟状态', 'default', workflow ? '手动操作会停止播放，切换业务页签保留本次输入。' : '选择要观察的状态，点「重置演示」恢复初始内容。'],
      ...(workflow ? [['播放流程', 'optional', '按顺序演示常见操作和恢复，可定格、继续或重置演示。']] : []),
      ['办理与恢复', 'required', checks.join('')],
    ],
  } : { ...current, ...variant }
  const consumer = device === 'mobile' ? current.consumer : details.consumer
  const Sample = simulating && workflow ? DevUIStateExamples : SAMPLE_COMPONENTS[current.key]
  const embeddedSheet = current.key === 'mobile-picker'
  const stageClass = [
    'erp-control-library-stage',
    device === 'mobile' && current.device === 'shared' && 'erp-mobile-controls erp-control-library-stage--mobile',
    embeddedSheet && 'erp-control-library-stage--sheet',
  ].filter(Boolean).join(' ')
  const deviceVariant = ['empty', 'navigation', 'segmented'].includes(current.key) ? device : ''
  const usage = isGuide ? null : details.usage
  const [inspection, setInspection] = useState(null)
  const inspectionKey = `${routeKey}:${current.key}:${variant?.value || ''}:${revision}`
  useLayoutEffect(() => {
    if (!inspection || (active && inspection.key === inspectionKey)) return
    setInspection(null)
    if (!active) return
    // Directory 在布局阶段展开当前项的祖先。等它完成后再归还焦点，避免聚焦隐藏项。
    const previousFocus = document.activeElement
    const target = libraryRef.current?.querySelector('[data-control-entry][aria-current]')
    queueMicrotask(() => {
      if (document.activeElement !== previousFocus && document.activeElement !== document.body) return
      if (target?.hasAttribute('aria-current') && target.getClientRects().length) {
        target.focus({ preventScroll: true })
      }
    })
  }, [active, inspection, inspectionKey])
  const showUsage = (data, trigger) => {
    trigger.focus({ preventScroll: true })
    setInspection({ ...data, key: inspectionKey, title: data.title ?? entryLabel(current, variant), trigger })
  }
  const showUnused = ({ file, name }, trigger) => showUsage({
    title: name, names: [name], definitions: [file], count: 0, missing: [], files: [],
  }, trigger)
  const words = controlSearchWords(query)
  const guideRule = isGuide && params.get('controlRule')
  const unused = usageFilter === 'unused' || (device === 'all' && !scopeFilter && !usageFilter)
    ? usageIndex.unused.filter(({ file, name }) => words.every((word) => `未引用组件 ${name} ${file}`.toLowerCase().includes(word)))
    : []
  const guideMatches = !usageFilter && words.length && !PRIMARY_COMPONENTS.has(words.join(''))
    ? SHARED_COMPONENT_RULES.flatMap((rule) => {
        const hit = matchControlText(words, rule.fields)
        return hit ? [{ ...rule, hit }] : []
      })
    : []
  const searchLanding = isGuide && (query || usageFilter) && !guideRule
  const groups = DIRECTORY_GROUPS.map((group) => ({
    ...group,
    entries: matches.filter(({ topic }) => topic.directoryGroup === group.key),
  })).filter(({ entries }) => entries.length)
  const directoryId = useId()
  const libraryRef = useRef(null)
  const contentRef = useRef(null)
  const sampleRef = useRef(null)
  const groupsRef = useRef(null)
  const searchRef = useRef(null)
  const scopeRef = useRef(null)
  const usageFilterRef = useRef(null)
  const entryOrigin = useRef(null)
  const returning = useRef(false)
  const previousRoute = useRef({ key: routeKey, control: current.key, simulating })
  const headingId = useId()
  const usageId = useId()
  const focusUsage = useCallback(() => {
    const usage = document.getElementById(usageId)
    usage?.scrollIntoView({ block: 'start', inline: 'nearest' })
    usage?.focus({ preventScroll: true })
  }, [usageId])
  const update = (values) => {
    const next = withControlParams(designSourceSearch(location), values)
    if (Object.hasOwn(values, 'controlq')) {
      // Commit the URL and local results together before another directory action.
      submitSearch(next, { action: pathname, method: 'get', replace: Object.keys(values).length === 1, flushSync: true })
    } else {
      setParams(next)
    }
  }
  const rememberEntry = (trigger) => {
    entryOrigin.current = {
      routeKey,
      directoryScope,
      entry: trigger.dataset.controlEntry,
      top: contentRef.current?.scrollTop,
      outerTop: libraryRef.current?.scrollTop,
      directoryTop: groupsRef.current?.scrollTop,
      guideRule,
    }
  }
  const selectDevice = (next) => {
    if (next === device) return
    setLocatedUsage(null)
    const keep = isGuide || appliesToControlDevice(current, next)
    update({
      controlDevice: next === 'all' ? '' : next,
      controlScope: '',
      ...(next === 'mobile' && current.desktopVariants ? { example: '' } : {}),
      ...(!keep ? { control: COMPONENT_GUIDE.key, example: '', controlSection: '', controlRule: '' } : {}),
    })
  }
  const selectEntry = (topic, example, section, trigger) => {
    setLocatedUsage(null)
    if (isGuide) rememberEntry(trigger)
    update({ control: topic.key, example, controlSection: section, controlRule: '' })
  }
  const selectMatch = (topic, match, trigger) => {
    const task = query.replace(/\s+/gu, '')
    const directColumns = topic.key === 'business-toolbar' &&
      COLUMN_SETTINGS_KEYWORDS.some((keyword) => task.includes(keyword))
    const stateMatch = hasSimulation(topic.key) && simulationTerms(topic.key).some((term) => task.includes(term))
    const section = directColumns ? 'columns' : stateMatch ? 'states' : ''
    selectEntry(topic, match?.value, section, trigger)
  }
  // 关联样例可能跨端，打开目标时要解除不适用的设备和筛选条件。
  const relatedSample = (key, section = '') => {
    const target = TOPICS.find((topic) => topic.key === key)
    const changeDevice = !appliesToControlDevice(target, device)
    return {
      control: key,
      controlSection: section,
      example: '',
      controlRule: '',
      ...(changeDevice ? { controlDevice: '' } : {}),
      ...(changeDevice || (scopeFilter && controlScope(target) !== scopeFilter) ? { controlScope: '' } : {}),
      ...(usageFilter && target.usage.status !== usageFilter ? { controlUse: '' } : {}),
    }
  }
  const switchSimulation = (key) => {
    setLocatedUsage(null)
    update(relatedSample(key, 'states'))
  }
  const selectGuideRule = (rule, trigger) => {
    if (isGuide && !guideRule) rememberEntry(trigger)
    update({ control: COMPONENT_GUIDE.key, example: '', controlSection: '', controlRule: rule })
  }
  const openEntry = (values) => {
    update({ control: COMPONENT_GUIDE.key, example: '', controlSection: '', controlRule: '', ...values })
  }
  const selectScope = (value) => {
    const next = value === scopeFilter ? '' : value
    if (next && !isGuide && controlScope(current) !== next) openEntry({ controlScope: next })
    else update({ controlScope: next })
  }
  const openDirectoryGuide = () => {
    if (isGuide && !guideRule) return
    returning.current = true
    const origin = entryOrigin.current
    const sourceRule = !isGuide && origin?.directoryScope === directoryScope ? origin.guideRule : ''
    openEntry({ controlRule: sourceRule })
  }
  const activeUsage = locatedUsage?.control === current.key && locatedUsage?.revision === revision &&
    (!locatedUsage.variant || locatedUsage.variant === variant?.value) ? locatedUsage : null
  const columnsRequested = current.key === 'business-toolbar' && params.get('controlSection') === 'columns'
  const locationKey = details.usageLocationKey ?? current.key
  const locationExamples = CONTROL_USAGE_LOCATIONS[locationKey]
  const clearUsage = useCallback(() => setLocatedUsage(null), [])
  const closeUsage = () => {
    if (activeUsage) {
      setLocatedUsage((current) => current === activeUsage ? null : current)
      const { trigger, focus } = activeUsage
      const focused = document.activeElement
      if (active && focus && trigger?.isConnected &&
        (focused === document.body || focused?.matches(focus))) trigger.focus({ preventScroll: true })
    }
    if (active && columnsRequested) update({ controlSection: '' })
  }
  const locateRule = (item, trigger) => {
    if (activeUsage?.item === item) {
      setLocatedUsage(null)
      return
    }
    if (attachment && item === '模拟状态' && !simulating) update({ controlSection: 'states' })
    const location = locationExamples[item]
    if (!location?.anchors?.length) {
      setLocatedUsage({ control: current.key, revision, item, missing: true })
      return
    }
    const { variant: nextVariant = variant?.value, anchors, example, focus, reveal } = location
    setLocatedUsage({ control: current.key, revision, item, anchors, example, focus, reveal, trigger, variant: nextVariant })
    if (nextVariant && variant?.value !== nextVariant) update({ example: nextVariant })
  }
  useLayoutEffect(() => {
    if (!guideRule && !openUsage && contentRef.current) {
      contentRef.current.scrollTop = 0
      libraryRef.current.scrollTop = 0
    }
  }, [current.key, openUsage, directoryScope, guideRule])
  useLayoutEffect(() => {
    const groups = groupsRef.current
    if (!groups || !active) return
    // 模式切换在样例上方。定位整个内容面板，保留标题和切回基础样例的入口。
    const returningToBasic = previousRoute.current.simulating && previousRoute.current.control === current.key
    if ((simulating || returningToBasic) && !openUsage && contentRef.current) {
      contentRef.current.scrollTop = 0
      contentRef.current.scrollIntoView({ block: 'start', inline: 'nearest' })
      return
    }
    const selected = groups.querySelector('[aria-current]')
    if (!selected) {
      groups.scrollTop = 0
      return
    }
    // 容得下整组时同时露出用途和条目，窄栏优先定位当前项。
    const group = selected.closest('[data-control-group]')
    const target = group && group.offsetHeight <= groups.clientHeight ? group : selected
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active, current.key, guideRule, directoryScope, simulating, openUsage])
  useLayoutEffect(() => {
    if (!active) return
    const previousView = previousRoute.current
    previousRoute.current = { key: routeKey, control: current.key, simulating }
    const returnedToEntry = returning.current
    returning.current = false
    if (!isGuide) return
    if (previousView.control !== current.key) setLocatedUsage(null)
    const origin = entryOrigin.current
    if (guideRule || previousView.key === routeKey || origin?.directoryScope !== directoryScope) return
    // 控制台指定了 Routes 的 location，普通筛选也会报告 POP。只认原历史条目或主动返回指南。
    if (!returnedToEntry && origin.routeKey !== routeKey) return
    if (origin.top !== undefined) contentRef.current.scrollTop = origin.top
    if (origin.outerTop !== undefined) libraryRef.current.scrollTop = origin.outerTop
    if (origin.directoryTop !== undefined) groupsRef.current.scrollTop = origin.directoryTop
    const trigger = [...libraryRef.current.querySelectorAll('[data-control-entry]')]
      .find((entry) => entry.dataset.controlEntry === origin.entry && entry.getClientRects().length)
    trigger?.focus({ preventScroll: true })
  }, [active, current.key, directoryScope, guideRule, isGuide, routeKey, simulating])
  const guideTopics = device === 'mobile'
    ? [...topics.filter((topic) => topic.device === 'mobile'), ...topics.filter((topic) => topic.device === 'shared')]
    : topics
  const isNavigation = !simulating && current.key === 'navigation'
  const isBusinessForm = !simulating && current.key === 'business-form'
  const stackedSample = simulating || isBusinessForm || variant?.value === 'composition' || ['business-toolbar', 'split-divider', 'drawer', 'attachment-upload'].includes(current.key)
  const headingDescription = isBusinessForm ? current.description : details.description
  const sampleVariant = variant && (
    <SlidingSegmented
      aria-label="样例变体"
      className={isBusinessForm ? undefined : 'erp-control-library-variants'}
      value={variant.value}
      options={current.variants}
      onChange={(value) => {
        setLocatedUsage(null)
        const target = current.variants.find((item) => item.value === value)
        update({ example: value, ...(usageFilter && target.usage.status !== usageFilter ? { controlUse: '' } : {}) })
      }}
    />
  )
  const rules = !isGuide && (simulating || !current.usageInSample) && (
    <DevControlUsageTable
      id={usageId}
      title={current.key === 'split-divider' && variant ? `用法要求 · ${variant.label}` : '用法要求'}
      label="用法要求"
      locationKey={locationKey}
      rows={details.usageRules.map(([item, requirement, description, target = item]) => [item, requirement, description, target])}
      hint="点整行可定位并高亮样例部位"
      dialogTargets={Object.keys(locationExamples).filter((item) => locationExamples[item].dialog)}
      activeTarget={activeUsage?.item}
      onLocate={locateRule}
    >
      {activeUsage?.missing && <p role="alert">此检查项缺少样例定位，请核对用法配置。</p>}
      {isNavigation || current.key === 'business-toolbar' ? (
        <p>
          {isNavigation ? (
            <>
              <Link to={{ search: `?${withControlParams(params, relatedSample('business-toolbar'))}` }}>库存工具栏样例</Link>
              {' · '}
              <Link to="/__dev/ui-design?page=login">登录页样例</Link>
              {' · '}
            </>
          ) : null}
          <Link to="/__dev/ui-design?view=specification&read=reference#business-toolbar-composition">
            页签层级与上下间距规范
          </Link>
        </p>
      ) : null}
      {DATE_SAMPLE_KEYS.has(current.key) && (
        <section key={current.key} className="erp-dev-reading-section">
          <h3>日期控件选用</h3>
          <DevDateControlSelection topics={topics} />
        </section>
      )}
    </DevControlUsageTable>
  )

  const panes = (
    <SplitLayout
      className="erp-control-library-panes"
      resizable
      label="调整组件目录宽度"
      controls={directoryId}
      storageKey="plush_dev_control_directory_width"
      initialRatio={0.25}
      min={200}
      max={420}
      minOther={520}
      stackAt={760}
    >
      <aside id={directoryId} className="erp-control-library-directory">
        <Directory
          aria-label="组件设计目录"
          title={<Typography.Text strong>组件目录</Typography.Text>}
          scopeKey={directoryScope}
        >
          <div className="erp-directory-list">
            <DirectoryEntry
              topic={COMPONENT_GUIDE}
              active={isGuide && !guideRule}
              onClick={openDirectoryGuide}
            />
          </div>
          <div className="erp-directory-list erp-control-library-groups" ref={groupsRef}>
            {unused.length > 0 && (
              <ControlDirectoryGroup label="未引用组件" count={unused.length} groupKey="unused">
                {unused.map((item) => (
                  <DirectoryItem
                    key={`${item.file}#${item.name}`}
                    title={item.file}
                    onClick={(event) => showUnused(item, event.currentTarget)}
                  >
                    <span>{item.name}</span>
                    <UsageLabel status="unused" />
                  </DirectoryItem>
                ))}
              </ControlDirectoryGroup>
            )}
            {groups.map(({ key, label, entries }) => (
              <ControlDirectoryGroup key={key} label={label} count={entries.length} groupKey={key}>
                {entries.map(({ topic, variant: match }) => (
                  <DirectoryEntry
                    key={topic.key}
                    topic={topic}
                    variant={match}
                    usageVariant={current.key === topic.key ? variant : match}
                    active={current.key === topic.key}
                    onClick={(event) => selectMatch(topic, match, event.currentTarget)}
                  />
                ))}
              </ControlDirectoryGroup>
            ))}
            {guideMatches.length > 0 && (
              <ControlDirectoryGroup label="正式用法" count={guideMatches.length} groupKey="rules">
                {guideMatches.map((rule) => (
                  <DirectoryItem
                    key={rule.key}
                    data-control-entry={`rule:${rule.key}`}
                    aria-current={guideRule === rule.key ? 'location' : undefined}
                    onClick={(event) => selectGuideRule(rule.key, event.currentTarget)}
                  >
                    <span>{rule.title}</span>
                  </DirectoryItem>
                ))}
              </ControlDirectoryGroup>
            )}
            {!matches.length && !guideMatches.length && !unused.length && (
              <div className="erp-control-library-no-results">
                <p>没有匹配的组件或样例</p>
                <Button onClick={() => {
                  const target = usageFilter ? usageFilterRef.current
                    : scopeFilter ? scopeRef.current.querySelector('[aria-pressed="true"]') : searchRef.current
                  update({ controlq: '', controlScope: '', controlUse: '', controlRule: '' })
                  target?.focus()
                }}
                >
                  {usageFilter || scopeFilter ? '清除筛选' : '清除搜索'}
                </Button>
              </div>
            )}
          </div>
        </Directory>
      </aside>
      <div className="erp-control-library-content" data-workbench-area="content" ref={contentRef}>
        <div className="erp-control-library-heading" data-editor={isBusinessForm || undefined}>
          <header className={isBusinessForm ? 'erp-control-editor-title' : undefined}>
            <div className="erp-control-heading-title">
              <h2 id={headingId}>{searchLanding ? '组件搜索结果' : current.title}</h2>
              {!isGuide && <ControlDeviceLabel device={current.device} />}
              {usage && <UsageLabel status={usage.status} />}
              {usage && <UsageButton usage={usage} onOpen={showUsage} />}
            </div>
            {details.component && (
              <code className="erp-control-library-component-name" lang="en">{details.component}</code>
            )}
            {isGuide && !searchLanding && !guideRule && <p>收录通用控件、ERP 共享组件和可复用的页面组合。</p>}
            {headingDescription && <p>{headingDescription}</p>}
          </header>
          <div className="erp-control-library-theme">
            {simulation && (
              <SlidingSegmented
                aria-label="样例模式"
                value={simulating ? 'states' : 'basic'}
                options={SAMPLE_MODES}
                onChange={(next) => {
                  setLocatedUsage(null)
                  update({ controlSection: next === 'states' ? 'states' : '' })
                }}
              />
            )}
            {isBusinessForm ? sampleVariant : null}
            {!isGuide && (
              <>
                {!isBusinessForm && <span>样例外观</span>}
                <SlidingSegmented
                  aria-label="组件样例主题"
                  value={mode}
                  onChange={setMode}
                  options={[
                    { label: '浅色', value: 'light' },
                    { label: '深色', value: 'dark' },
                  ]}
                />
              </>
            )}
          </div>
        </div>
        {isGuide && (searchLanding ? (
          <SearchMatchContext.Provider value={query.trim()}>
            <ControlSearchResults
              groups={groups}
              rules={guideMatches}
              query={query}
              onSample={selectMatch}
              onRule={selectGuideRule}
              status={usageFilter}
              unused={unused}
              onUnused={showUnused}
            />
          </SearchMatchContext.Provider>
        ) : (
          <DevSharedComponentGuide
            topics={guideTopics}
            labelledBy={headingId}
            rule={guideRule || undefined}
            onNavigate={rememberEntry}
          />
        ))}
        {!isGuide && (
          <>
            {isNavigation ? rules : null}
            <div
              className={`erp-control-library-layout${stackedSample ? ' erp-control-library-layout--stacked' : ''}`}
              data-usage-rules={rules && !isNavigation && !stackedSample ? '' : undefined}
            >
              <section
                className="erp-control-library-demo"
                aria-label="交互样例"
                ref={sampleRef}
              >
                {!isBusinessForm && (
                  <div className="erp-control-library-caption">
                    <strong>{simulating ? '组件样例' : '交互样例'}</strong>
                    <span>本地虚构数据 · 可反复操作</span>
                  </div>
                )}
                <ERPThemeScope
                  mode={mode}
                  accent={accent}
                  density={appearance.density}
                  workbench
                  className={stageClass}
                >
                  {!isBusinessForm ? sampleVariant : null}
                  <ControlSampleScope sampleRef={sampleRef} active={active} embedded={embeddedSheet} scopeKey={simulating && workflow ? 'states' : `${current.key}:${revision}`}>
                    <Suspense fallback={<Loading title="正在加载组件示例" />}>
                      <ControlSample
                        key={simulating ? `${workflow ? 'workflow' : current.key}:${simulationRevision}:${deviceVariant}` : `${current.key}:${revision}:${deviceVariant}`}
                        simulating={simulating}
                        {...(simulating && workflow ? { topic: current.key, onTopic: switchSimulation } : {})}
                        sampleDevice={device}
                        Component={Sample}
                        sampleTheme={mode}
                        active={active}
                        variant={simulating ? current.variants?.[0]?.value : variant?.value}
                        usageId={usageId}
                        usageRules={simulating ? undefined : details.usageRules}
                        onEditorExample={() => update(relatedSample('business-form-modal', 'usage'))}
                        sampleRef={sampleRef}
                        usageLocation={activeUsage?.missing ? undefined : activeUsage ?? (columnsRequested ? DIRECT_COLUMN_USAGE : undefined)}
                        onDialogClose={closeUsage}
                        onLocalLocate={clearUsage}
                        onReady={active && openUsage ? focusUsage : undefined}
                      />
                    </Suspense>
                  </ControlSampleScope>
                </ERPThemeScope>
              </section>
              {!isNavigation && current.key !== 'business-toolbar' ? rules : null}
              <aside className="erp-control-library-checks">
                {(!simulating || workflow || attachment) && (
                  <>
                    <h3>{isBusinessForm ? '操作核对' : `按这 ${details.checks.length} 步核对`}</h3>
                    <ol>
                      {details.checks.map((check) => (
                        <li key={check}>{check}</li>
                      ))}
                    </ol>
                  </>
                )}
                {usage.status === 'unused' || usage.status === 'demo' ? (
                  <p>{usage.status === 'unused' ? '尚未发现引用。' : '仅作演示，当前没有使用此样例的实际页面。'}</p>
                ) : consumer ? (
                  <>
                    <h3>真实页面核对</h3>
                    <DevUIConsumerName consumer={consumer} />
                    <p>{consumer.task}</p>
                  </>
                ) : null}
              </aside>
            </div>
            {current.key === 'business-toolbar' ? rules : null}
            <section className="erp-dev-reading-section erp-control-library-source">
              <h3>共享控件与尺寸</h3>
              {details.component || details.componentRefs.length ? (
                <p>{[...new Set([details.component, ...details.componentRefs].filter(Boolean))].join(' · ')}</p>
              ) : null}
              <p>
                桌面常规控件 32–38px；手机可触区至少
                44px。页面只安排位置，外观与动效沿用共享样式；样例不写业务数据或外观偏好。
              </p>
              {current.ruleHeading ? (
                <DevReferenceLink buttonType="default" to={buildDevDocsLocation({ path: 'docs/design/ui-design/交互设计说明.md', headingId: current.ruleHeading })}>
                  查看本控件的使用规则
                </DevReferenceLink>
              ) : (
                <DevReferenceLink buttonType="default" to={buildDevDocsLocation({ path: 'docs/engineering/前端实现与交互约定.md', headingId: '共享控件样式边界--shared-control-style-boundary' })}>
                  查看共享控件规范
                </DevReferenceLink>
              )}
            </section>
          </>
        )}
      </div>
    </SplitLayout>
  )

  return (
    <section ref={libraryRef} className="erp-control-library" aria-label="组件设计">
      <WorkbenchToolbar
        surface
        className="erp-control-library-toolbar"
        tools={(
          <>
            <UsageFilter
              triggerRef={usageFilterRef}
              value={usageFilter}
              options={usageOptions}
              onChange={(value) => openEntry({ controlUse: value })}
            />
            {onReset && <ToolbarButton icon={<ReloadOutlined aria-hidden="true" />} onClick={simulating ? () => setSimulationRevision((value) => value + 1) : onReset}>重置演示</ToolbarButton>}
          </>
        )}
      >
        <SearchInput
          ref={searchRef}
          aria-label="搜索组件设计"
          placeholder="用途、组件名、按钮或字段"
          searchHint="可搜索：组件代码名、按钮、字段、操作、使用页或正式规则"
          value={query}
          allowClear
          onSearch={(value) => {
            if (value && value !== query) update({ controlq: value, control: 'components', controlRule: '', controlSection: '', example: '' })
            else update({ controlq: value })
            if (!value) searchRef.current?.focus({ preventScroll: true })
          }}
        />
        <SlidingSegmented
          aria-label="样例适用端"
          options={DEVICE_OPTIONS}
          value={device}
          onChange={selectDevice}
        />
        <div ref={scopeRef} role="group" aria-label="样例适用范围" className="erp-filter-chip-group">
          {scopeOptions.map(({ value, label, count }) => (
            <FilterChip
              key={value}
              selected={scopeFilter === value}
              count={count}
              removable
              className="erp-filter-chip--reserve-clear"
              onClick={() => selectScope(value)}
            >
              {label}
            </FilterChip>
          ))}
        </div>
        {!searchLanding && <span className="erp-control-match-count" aria-live="polite">共 {matches.length} 个样例</span>}
      </WorkbenchToolbar>
      {panes}
      {active && inspection?.key === inspectionKey && (
        <UsageDialog
          usage={inspection}
          onClose={() => {
            setInspection(null)
            if (inspection.trigger.isConnected && inspection.trigger.getClientRects().length) inspection.trigger.focus({ preventScroll: true })
          }}
        />
      )}
    </section>
  )
}
