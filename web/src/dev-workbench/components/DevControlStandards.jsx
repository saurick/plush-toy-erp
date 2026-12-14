import React, { Suspense, cloneElement, useCallback, useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import { Button, ConfigProvider, Typography } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import { Link, useLocation, useNavigationType, useSearchParams, useSubmit } from 'react-router-dom'
import { MermaidDiagram } from '@/common/components/diagram/MermaidDiagram.jsx'
import Empty from '@/common/components/empty/AppEmpty.jsx'
import SlidingTabs from '@/common/components/navigation/SlidingTabs'
import SlidingSegmented from '@/common/components/navigation/SlidingSegmented'
import SlidingTabList from '@/common/components/navigation/SlidingTabList'
import WorkflowTaskStepNavigation, { workflowTaskStepPanelId } from '@/erp/components/workflow/WorkflowTaskStepNavigation.jsx'
import { getWorkflowTaskActionStepAvailability, WORKFLOW_TASK_ACTION_STEPS } from '@/erp/utils/workflowTaskActionFlow.mjs'
import { WORKFLOW_TASK_RECEIPT_OUTCOMES } from '@/erp/utils/workflowTaskReceipt.mjs'
import FilterChip from '@/common/components/navigation/FilterChip'
import FilterChipGroup from '@/common/components/navigation/FilterChipGroup.jsx'
import HorizontalScroll from '@/common/components/scroll/HorizontalScroll'
import MobileListSearch, { MobileListSearchHost } from '@/common/components/navigation/MobileListSearch'
import SearchMatch from '@/common/components/SearchMatch'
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
import OverlayScopeProvider from '@/common/components/overlay/OverlayScopeProvider.jsx'
import { BusinessOperationPanel, BusinessSearchInput } from '@/erp/components/business-list/BusinessListLayout.jsx'
import BusinessChainDesignPicker from './flow-state/BusinessChainDesignPicker.jsx'
import { buildDevDocsLocation } from '../pages/devDocsNavigation.mjs'
import { businessChainRoleHighlight } from '../config/devBusinessChainDesignView.mjs'
import { CONTROL_USAGE_LOCATIONS } from '../config/devControlUsageLocations.mjs'
import DevUIFeedbackExamples from './DevUIFeedbackExamples.jsx'
import DevSharedComponentGuide, {
  DATE_SAMPLE_KEYS, DevDateControlSelection, DevUIConsumerName, SHARED_COMPONENT_RULES,
} from './DevSharedComponentGuide.jsx'
import DevControlUsageTable from './DevControlUsageTable.jsx'
import Directory, { DirectoryGroup, DirectoryItem } from '@/common/components/navigation/Directory.jsx'
import DevUIDirectoryExample from './DevUIDirectoryExample.jsx'
import DevUIPaginationExample from './DevUIPaginationExample.jsx'
import DevUIMobileListContinuationExample from './DevUIMobileListContinuationExample.jsx'
import DevUIPageStateExamples from './DevUIPageStateExamples.jsx'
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
} from './DevUISingleControlExamples.jsx'
import DevSelectValueExample from './DevSelectValueExample.jsx'
import DevSupplementalHelpExample from './DevSupplementalHelpExample.jsx'
import {
  PROGRESS_SCOPE_OPTIONS,
  progressQueryFromURL,
} from '../../erp/utils/businessProgress.mjs'
import '../styles/dev-ui-controls.css'

const DevUIBusinessExamples = lazyWithDynamicImportRetry(
  () => import('./DevUIBusinessExamples.jsx')
)
const DevSupplierSelectExample = lazyWithDynamicImportRetry(
  () => import('./DevUISourceExamples.jsx').then(({ SupplierSelectExample }) => ({ default: SupplierSelectExample }))
)
const DevSourcePickerExample = lazyWithDynamicImportRetry(
  () => import('./DevUISourceExamples.jsx')
)
const DevUIBusinessToolbarExample = lazyWithDynamicImportRetry(
  () => import('./DevUIBusinessToolbarExample.jsx')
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
const HISTORY_PAGE = getBusinessPagePresentation('history-records')

const COMPONENT_GUIDE = {
  key: 'components',
  title: '组件使用指南',
}

const COLUMN_SETTINGS_KEYWORDS = ['调整表格列', '调整列', '列设置', '列顺序', '显示和隐藏列']
const SEARCH_ALIASES = {
  'business-toolbar': COLUMN_SETTINGS_KEYWORDS.join(' '),
  'inherited-date': '行交期沿用整单 沿用整单交期',
  'source-picker': '单选供应商或批量选料',
  'text-area': '编辑备注后查阅规则',
  filters: '高亮命中词 手机列表搜索',
  'mobile-list-continuation': '手机续取 加载更多',
}
const DIRECT_COLUMN_USAGE = { example: 'toolbar-columns', anchors: [] }
const MERMAID_SAMPLE = `flowchart LR
  draft["填写申请"] --> review["审核资料"]
  review -->|通过| complete(["确认完成"])
  review rejected@-.->|"退回"| revise["补充资料"]
  review stopped@-.->|"终止"| closed(["本次申请结束"])
  revise --> review
  class rejected,stopped diagramWarningWire
  class revise diagramBranch
  class closed diagramBranchTerminal`

const MERMAID_SAMPLE_NODES = [
  { id: 'draft', label: '填写申请' },
  { id: 'review', label: '审核资料' },
  { id: 'complete', label: '确认完成', terminal: true },
  { id: 'revise', label: '补充资料' },
  { id: 'closed', label: '本次申请结束', terminal: true },
]

function MermaidSelectionSample() {
  const [selected, setSelected] = useState('complete')
  return (
    <MermaidDiagram
      chart={MERMAID_SAMPLE}
      label="示例审核流程"
      interactiveNodes={MERMAID_SAMPLE_NODES}
      selectedNodeId={selected}
      onNodeSelect={(id) => setSelected((current) => current === id ? null : id)}
    />
  )
}

const TOPICS = [
  {
    key: 'business-form-modal',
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
    consumer: { ...PURCHASE_PAGE, task: '选中采购单并打开局部办理弹窗，核对关闭与焦点恢复。' },
  },
  {
    key: 'app-modal',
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
    consumer: { ...PURCHASE_PAGE, task: '查看采购详情，核对业务弹窗的标题、尺寸和关闭。' },
  },
  {
    key: 'drawer',
    directoryGroup: 'overlays',
    title: '详情抽屉',
    component: 'AppDrawer',
    description: '从侧边打开记录摘要，退出后继续查看来源。',
    usageInSample: true,
    usageRules: [
      ['标题与上下文', 'required', '说明正在查看的对象，保留来源记录的上下文。', 'heading'],
      ['侧边展开', 'default', '共享组件处理滚动、遮罩和焦点，按 Esc 可关闭。', 'frame'],
      ['宽度与附加动作', 'optional', '按内容选择宽度，只呈现当前任务所需的动作。', 'body'],
    ],
    checks: ['打开采购摘要，核对标题和内容。', '按 Esc 关闭，核对焦点和来源状态。'],
    consumer: { title: '任务管理、质量门禁', task: '打开任务详情或「服务器 CI → 流程与原理」，核对关闭后保留当前页面和焦点。' },
  },
  {
    key: 'alert-dialog',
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
    directoryGroup: 'patterns',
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
    key: 'attachment-drawer',
    directoryGroup: 'patterns',
    title: '抽屉内查看附件',
    summary: '附件预览和逐层返回',
    description: '打开采购单摘要，在抽屉内预览附件，关闭后继续查看同一份摘要。',
    usageRules: [
      ['来源记录', 'required', '从当前记录详情打开附件，保留记录上下文。'],
      ['附件预览', 'conditional', '有可查看的附件且具备权限时打开预览。'],
      ['逐层返回', 'default', '关闭预览后保留抽屉，焦点归还给预览入口。'],
    ],
    checks: ['打开上下文抽屉，再打开附件预览。', '关闭预览，核对原摘要仍在。', '关闭抽屉，回到来源入口。'],
    componentRefs: ['AppDrawer', 'BusinessModal'],
    consumer: { ...PURCHASE_PAGE, task: '打开记录详情及其附件，核对逐层关闭和焦点恢复。' },
  },
  {
    key: 'danger-confirm',
    directoryGroup: 'patterns',
    title: '危险操作确认',
    summary: '作废草稿、默认取消和结果',
    description: '作废前先说明影响。用同一份演示草稿核对取消、确认和重复操作。',
    usageRules: [
      ['对象与后果', 'required', '明确要操作哪条记录以及确认后的影响。'],
      ['取消与焦点', 'default', '默认聚焦保留草稿的动作，取消后保持原状态。'],
      ['动作结果', 'conditional', '确认后执行。成功后展示实际结果，并阻止重复作废。'],
    ],
    checks: ['打开确认框，核对作废后果和默认焦点。', '取消后核对草稿仍在。', '确认后核对作废结果和入口禁用。'],
    componentRefs: ['App modal.confirm'],
    consumer: { ...PURCHASE_PAGE, task: '打开订单状态操作的确认框，核对后果和取消后的原记录状态。' },
  },
  {
    key: 'business-form',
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
    directoryGroup: 'overlays',
    title: '来源选择',
    component: 'SourceImportPickerModal',
    variants: [
      { value: 'materials', label: '批量选料', keywords: 'RemoteReferencePicker RemoteReferencePickerControl 从材料库添加 批量材料' },
      {
        value: 'supplier',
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
    key: 'product-image-preview',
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
    key: 'business-toolbar',
    directoryGroup: 'patterns',
    title: '业务工具栏组合',
    summary: '采购与生产对照、职责标注与增长场景',
    description: '先操作采购与生产的并排样例，比较查看角度与办理职责如何决定页签位置；再核对库存、采购、待办与历史的工具栏组合。',
    usageRules: [
      ['入口层级', 'required', '独立办理入口靠标题，同一业务的分类靠查询区。采购切换列表与跟进，生产按计划、执行、记录和处置办理。'],
      ['内容分类', 'conditional', '少量稳定分类用左侧下划线页签并保持挂载，较多分类按组点选。'],
      ['同范围展示', 'optional', '按任务提供明细与分布或列表与日历切换，保留原查询范围。'],
      ['查询、工具与主动作', 'optional', '按任务和权限组合搜索、筛选、列设置及记录动作。'],
      ['分类或选项增长', 'conditional', '分类增多时核对导航位置，数据选项增多时使用可搜索筛选。'],
    ],
    checks: [
      '对照采购与生产：切换全部页签、搜索并查看记录，核对导航位置、办理职责与各视图的搜索恢复。',
      '切换两种增长场景，按组选择分类或搜索第 30 个数据选项。关闭职责标注比较实际布局。',
      '往返四种业务，查看详情、翻页、调整列和导出；恢复示例后回到初始状态。',
    ],
    componentRefs: [
      'BusinessToolbarWorkspace', 'BusinessOperationPanel', 'BusinessDataTable',
      'BusinessViewSwitch', 'BusinessStatusFilter', 'ColumnOrderModal',
    ],
    ruleHeading: 'business-toolbar-composition',
    consumer: { ...PURCHASE_PAGE, task: '对照库存查询、采购订单、工作台和历史记录；此样例仅使用本地虚构数据，业务权限与提交由真实页面负责。' },
  },
  {
    key: 'table',
    directoryGroup: 'tables',
    title: '数据表格',
    component: 'AppTable',
    componentRefs: ['BusinessCopyField', 'BusinessCopyButton', 'ClipboardCopyButton'],
    variants: [
      { value: 'selection', label: '排序与选行' },
      {
        value: 'copy',
        label: '单项与整组复制',
        keywords: 'BusinessCopyField BusinessCopyButton ClipboardCopyButton 复制单号或收货信息 复制物流单号 复制收货信息 出货单',
        description: '复制一项物流单号，或一次复制同一单据的收货资料。',
        usageRules: [
          ['复制单项', 'default', '在字段旁复制物流单号。'],
          ['复制整组', 'optional', '经常一起使用的收货资料用一个动作复制；缺值时隐藏复制入口。'],
          ['保留选中行', 'required', '复制只作用于当前字段或资料，不改变列表选择。'],
        ],
        checks: ['保持第一行选中，复制第二行物流单号和收货信息。', '关闭复制提示，核对选中行不变；第三行缺值，没有复制入口。'],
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
    directoryGroup: 'tables',
    title: '分页',
    component: 'AppPagination',
    summary: '翻页、条数与读取恢复',
    description: '切换表格内分页、独立分页或仅上下页，核对当前记录、条数与读取状态。',
    usageRules: [
      ['当前页、总数与读取', 'required', '提供与已显示结果对应的页码和总数，并处理翻页。'],
      ['页码与记录范围', 'default', '表格内和独立分页共用翻页、范围文案与窄屏模式。'],
      ['仅上下页', 'conditional', '来源仅返回是否还有下一页时，显示本页条数和可用方向。可从基础资料的客户或供应商列表打开「管理付款方式」核对。'],
      ['每页条数', 'optional', '允许改变批次时显示条数选择。条数或查询范围变化后回到第一页。'],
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
    key: 'mobile-list-continuation',
    directoryGroup: 'tables',
    title: '手机长列表续读',
    component: 'MobileListContinuation',
    summary: '点击再显示、追加与同批重试',
    usageRules: [
      ['点击追加', 'required', '把「再显示」放在卡片末尾。每次点击追加一批，滚到末尾只显示入口。'],
      ['读取与重试', 'conditional', '续读失败保留已显示记录，尾部显示错误色、错误图标和重试按钮。'],
    ],
    checks: ['在手机样例里滚到列表末尾，再点「再显示 12 条」。', '勾选模拟失败，点击追加，核对原记录保留并重试。'],
    consumer: { title: '手机工作台', task: '打开业务汇总的销售订单汇总，滚到列表末尾核对「再显示」。' },
  },
  {
    key: 'inputs',
    directoryGroup: 'patterns',
    title: '基础输入',
    summary: '文本、备注、选择与项目主题',
    description: 'Button、Input 继承项目主题；下拉统一使用 AppSelect / FilterSelect，选中后保留用途，清空后恢复提示。',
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
    componentRefs: ['Input', 'BusinessTextArea', 'AppSelect', 'FilterSelect', 'Button'],
    consumer: { ...MATERIAL_PAGE, task: '打开新建或编辑，核对字段输入、选择、清空与禁用；取消返回。' },
  },
  {
    key: 'input',
    directoryGroup: 'inputs',
    title: '单行输入',
    component: 'Input',
    description: '录入名称，核对正常、禁用、校验错误和清空状态。',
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
    directoryGroup: 'feedback',
    title: '补充说明',
    component: 'SupplementalHelp',
    summary: '信息图标、悬停、键盘与点按',
    description: '直接操作统一说明气泡，比较短说明、效果示意与完整页面帮助。',
    usageRules: [
      ['帮助对象与正文', 'required', '字段含义、输入格式等单一信息用一句短说明，紧邻对应控件。'],
      ['打开与收起', 'default', '悬停或键盘聚焦查看，点击固定。再次点击、外部点击或 Esc 收起。'],
      ['流程顺序', 'optional', '需要判断先后时用短步骤。办理方式附在对应步骤。'],
      ['计算口径', 'conditional', '需要核对数值时展示口径或公式、来源和单位，必要时给出例子与适用边界。'],
      ['效果示意', 'optional', '有需要区别的选项或效果时，在同一气泡中对照。'],
      ['页面帮助与警告', 'conditional', '影响当前办理的条件和错误在字段或操作旁直接给出原因与下一步。完整页面帮助沿用独立入口。'],
    ],
    checks: [
      '悬停或 Tab 聚焦备注旁的 ⓘ，点击固定后再点一次收起。',
      '核对生产路线、库存口径和密度对照。在弹窗中打开说明，按 Esc 核对弹窗与草稿。',
      '打开页面帮助，核对完整内容；警告不随说明开关隐藏。',
    ],
    componentRefs: ['SupplementalHelp', 'BusinessHelpLabel', 'ERPAppearanceHelp'],
    ruleHeading: 'input-hints',
    consumer: { ...TASK_PAGE, task: '在任务详情查看进度或处理记录的范围说明，再核对字段说明、完整页面帮助和原有警告。' },
  },
  {
    key: 'select',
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
    consumer: { ...HISTORY_PAGE, task: '展开记录类型，核对基础资料与业务单据两类，以及清空和重新选择后的结果。' },
  },
  {
    key: 'filter-select',
    directoryGroup: 'filters',
    title: '筛选下拉',
    component: 'FilterSelect',
    description: '按姓名查找办理人，选中后只看该办理人的任务。',
    usageRules: [
      ['筛选名称与候选', 'required', '说明用途，调用方提供有效选项与查询空值。'],
      ['生效与清空', 'default', '选中后更新筛选条件，清空恢复不限。'],
      ['候选搜索', 'optional', '平铺的动态名单可按名称搜索。'],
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
    directoryGroup: 'inputs',
    title: '流程范围与岗位高亮',
    component: 'BusinessChainDesignPicker',
    summary: '分组选择，流程范围单选、岗位高亮多选',
    description: '流程范围点选即切换。岗位高亮可同时勾选采购和仓库，查看各自和共同参与的示例步骤。',
    usageRules: [
      ['流程范围单选', 'required', '画布保有一个当前范围，选择后更新按钮内容并收起面板。'],
      ['岗位多选', 'optional', '需要比较时可连续勾选岗位，共同参与步骤带「共同」标记。'],
      ['键盘操作', 'default', '单选用方向键和 Enter，多选用 Tab 和空格，Esc 关闭后回到入口。'],
    ],
    checks: [
      '打开流程范围，核对分组、当前勾选和尖角位置。',
      '选择另一项，核对面板收起和按钮当前值。',
      '勾选采购和仓库，核对各自与共同参与的步骤。再选「全链路视角」清除高亮。',
    ],
    componentRefs: ['BusinessChainDesignPicker'],
    ruleHeading: 'workbench-patterns',
    consumer: { title: '流程探索', task: '切换链路并选择高亮岗位，核对画布范围、节点高亮与数量。' },
  },
  {
    key: 'date',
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
    consumer: { ...TASK_PAGE, task: '设置跟进截止时间，核对快捷选项和实际保存值。' },
  },
  {
    key: 'date-range',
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
    directoryGroup: 'navigation',
    title: '目录导航',
    component: 'Directory',
    description: '点选条目定位正文。分级目录可以开合分支，一级目录直接平铺。',
    variants: [
      { value: 'nested', label: '分级目录', keywords: '分组 展开 收起 子项 章节' },
      {
        value: 'flat',
        label: '一级目录',
        keywords: '平级 无子项 详情目录 加工合同 回货进度',
        consumer: { ...getBusinessPagePresentation('processing-contracts'), task: '选择加工合同并打开详情，核对目录跳转和滚动高亮。用一条明细的采购订单核对短详情的目录。' },
      },
    ],
    usageRules: [
      ['目录条目', 'required', '点击内容条目直接打开对应内容，当前项保持高亮，键盘焦点独立可见。'],
      ['层级与归类', 'conditional', '较长目录按用途分组，按需开合有子项的分支。子项统一缩进并显示细竖线。'],
      ['章节定位', 'conditional', '从“本章开头”或小节定位正文。收起当前分支时保留正文并高亮所属主章。'],
    ],
    checks: ['切换一级目录，核对条目对齐，并点选条目定位正文。', '在分级目录点选小节，再收起所在分支，核对正文位置和主章高亮。'],
    componentRefs: ['DirectoryHeader', 'DirectoryItem', 'DirectoryGroup'],
    consumer: { title: '项目文档、版本发布', task: '在项目文档核对分支开合和章节定位。在版本发布的操作记录详情中核对一级目录跳转和滚动高亮。' },
  },
  {
    key: 'mermaid-diagram',
    directoryGroup: 'navigation',
    title: 'Mermaid 图表',
    component: 'MermaidDiagram',
    description: '用一张示例流程图查看办理顺序、分支和退回后的步骤。',
    usageRules: [
      ['图表名称与方向', 'required', '提供清楚的图表名称，在流程图源码中明确初始方向。'],
      ['默认适应全图', 'default', '首次按画布可用空间显示整张图。流程图切换布局后重新适应全图。'],
      ['交互图与详细样式', 'conditional', '可查看节点或关系的流程图默认采用详细样式。节点名称优先，已有对象类型和岗位可作为辅助文字，关系标签随图导出。短图解和打印图采用简洁样式。'],
      ['异常用色与线型', 'conditional', '用带动作文字的橙色虚线标记异常路径，异常终态用闭合的橙色轮廓。'],
      ['选中与键盘焦点', 'conditional', '点选节点查看贴形细环。用 Tab 移动焦点，按 Enter 或空格切换选中，焦点标记仍指向当前节点。'],
      ['查看细节', 'optional', '可适配宽度、缩放或全屏查看。退出全屏后重新适应全图，焦点回到全屏入口。'],
      ['导出 SVG', 'optional', '以当前布局和配色导出完整 SVG。'],
    ],
    checks: [
      '首次打开核对完整流程。切换横向与纵向布局，核对节点和连线。',
      '依次点「适配宽度」「放大」「重置 100%」，观察比例变化。',
      '进入全屏后按 Esc，核对适应全图和焦点恢复。',
      '导出 SVG，再打开文件核对整张图。',
    ],
    consumer: {
      title: '业务规则 · 状态流转',
      task: '悬停或聚焦工程材料申请的节点和连线，在画布下方查说明。',
    },
  },
  {
    key: 'tabs',
    directoryGroup: 'navigation',
    title: '内容页签',
    component: 'SlidingTabs',
    description: '在同一订单里切换产品明细和关联任务。',
    usageRules: [
      ['页签与内容对应', 'required', '为同一对象的内容提供明确名称，切换后仍可确认当前对象。'],
      ['选中指示与键盘', 'default', '显示当前页签，支持方向键切换。'],
      ['禁用页签', 'conditional', '内容暂不可用时禁用该入口。'],
    ],
    checks: ['用鼠标和键盘切换页签，核对关联内容。', '尝试禁用的页签。'],
    consumer: { ...PURCHASE_PAGE, task: '在订单详情切换内容，核对标题和当前订单。' },
  },
  {
    key: 'tab-list',
    directoryGroup: 'navigation',
    title: '受控页签条',
    component: 'SlidingTabList',
    description: '独立控制页签条和下方内容，核对选中指示与键盘切换。',
    usageRules: [
      ['当前项与切换回调', 'required', '父级管理当前页签，保持页签条挂载并更新下方内容。'],
      ['选中指示与键盘', 'default', '显示当前选中页签，支持左右方向键。'],
      ['二级页签', 'optional', '有独立子内容时，在所属区域内提供一组页签。'],
    ],
    checks: ['用左右方向键切换视图。', '切换二级页签，核对标题与内容。'],
    consumer: { ...TASK_PAGE, task: '在任务管理切换待我处理和任务查询，核对内容和选中指示。' },
  },
  {
    key: 'task-steps',
    directoryGroup: 'navigation',
    title: '任务处理三步',
    component: 'WorkflowTaskStepNavigation',
    description: '桌面任务抽屉和手机任务页共用步骤、锁定提示及键盘切换。',
    usageRules: [
      ['步骤与正文对应', 'required', '保持步骤条挂载，每个步骤对应自己的正文。'],
      ['回执开放条件', 'required', '只有实际提交反馈或已结束任务才能进入结果回执。'],
    ],
    checks: ['用方向键切换前两步。', '模拟取得办理结果后查看回执。'],
    consumer: { ...TASK_PAGE, task: '从任务管理打开待办，核对任务信息、办理和结果回执。' },
  },
  {
    key: 'segmented',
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
    directoryGroup: 'filters',
    title: '筛选按钮组',
    component: 'FilterChipGroup',
    description: '在同一组条件之间切换，观察范围和数量。',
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
    directoryGroup: 'patterns',
    title: '页签与视图',
    summary: '区分页签、分段与筛选',
    description: '先看点击后是换视图、选入口或展示方式，还是缩小结果。只有页签分一级、二级。',
    usageRules: [
      ['切换结果', 'required', '让用户清楚将要切换的是办理内容、展示方式还是当前结果范围。'],
      ['页签', 'conditional', '切换办理、内容或查询视图。一级靠标题，二级留在所属内容区，查询页签可与搜索同排。'],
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
    consumer: { ...TASK_PAGE, task: '在任务列表切换任务范围，打开一项任务，核对任务详情页签和返回后的位置。' },
  },
  {
    key: 'filter-popover',
    directoryGroup: 'patterns',
    title: '筛选浮层组合',
    description: '从筛选按钮打开条件面板，调整状态、从右上角清空并收起。',
    usageInSample: true,
    usageRules: [
      ['打开入口与面板名称', 'required', '带漏斗的「筛选」按钮打开面板，尖角指向该入口。', 'trigger'],
      ['清空与收起', 'default', '面板内提供清空与收起，关闭后焦点回到入口。', 'actions'],
      ['筛选条件', 'optional', '按业务提供需要集中调整的条件，调用方管理查询结果。', 'fields'],
    ],
    checks: ['打开筛选，核对尖角和条件。', '更改状态、清空后收起，核对焦点返回。'],
    componentRefs: ['AnchoredControlPopover', 'FilterPopoverPanel', 'FilterPopoverButton'],
    consumer: { ...TASK_PAGE, task: '打开电脑端总筛选，核对条件清空与收起。' },
  },
  {
    key: 'filters',
    directoryGroup: 'patterns',
    title: '筛选与搜索',
    summary: '缩小同一份结果',
    description: '点状态、提交关键词或改变范围，观察同一份虚构记录如何变化。',
    usageInSample: true,
    usageRules: [
      ['结果范围', 'required', '搜索和筛选缩小当前查询范围，保留正在生效的条件。', 'result'],
      ['常用条件', 'optional', '用快捷按钮呈现同组常用条件，有数量时随文字显示。', 'quick'],
      ['手机快捷项', 'conditional', '保留 32px 外观和至少 44px 可触区，窄屏同一行横向滚动。', 'mobile-quick'],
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
    directoryGroup: 'feedback',
    title: '按钮',
    component: 'Button',
    summary: '主次、禁用与执行反馈',
    description: '同一组突出一个主动作，文字、状态与反馈共同说明点击的结果。',
    usageRules: [
      ['动作名称', 'required', '明确点击后的动作，图标按钮也要有可访问名称。'],
      ['主次优先级', 'default', '一组只强调一个主要动作。刷新、返回等次要动作使用描边。'],
      ['辅助动作', 'optional', '低频辅助动作可用文字按钮，保留键盘焦点。'],
      ['加载与禁用', 'conditional', '执行期间或操作不可用时阻止触发。危险动作按专项规则确认。'],
    ],
    checks: [
      '用 Tab 定位保存，再按 Enter。',
      '点击刷新与取消：就地看到各自结果。',
      '禁用项不触发；加载项保留原按钮尺寸。',
    ],
    componentRefs: ['Button'],
    consumer: { ...PURCHASE_PAGE, task: '比较未选、已选和只读记录的操作入口；动作权限与状态由真实页面决定。' },
  },
  {
    key: 'app-empty',
    directoryGroup: 'feedback',
    title: '空提示',
    component: 'AppEmpty',
    description: '对照列表、表单和下拉候选中的空提示规格。',
    usageRules: [
      ['空态说明', 'required', '说明无内容的原因，区分暂无数据、筛选未命中和读取失败。'],
      ['列表规格', 'default', '列表使用居中布局说明当前结果。'],
      ['恢复或新建', 'optional', '存在可用动作时提供清空、重试或新建入口。'],
      ['表单与下拉', 'conditional', '表单使用左对齐行内规格，候选下拉使用紧凑规格并保留搜索。'],
    ],
    checks: ['切换表单、列表和下拉候选。', '对照暂无数据、筛选无结果和失败恢复。'],
    consumer: { ...MATERIAL_PAGE, task: '清空材料筛选，核对空提示和可执行动作。' },
  },
  {
    key: 'empty',
    directoryGroup: 'patterns',
    title: '页面状态',
    summary: '空提示规格、加载与恢复',
    description: '比较列表、表单和下拉的空提示，操作手机任务与电脑切页样例，核对读取、失败与权限反馈。',
    usageRules: [
      ['页面状态', 'required', '区分读取中、暂无记录、筛选未命中、读取失败和无权限。'],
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
    ],
    componentRefs: ['AppEmpty', 'AppTable', 'AppSelect', 'MobileTaskListContent', 'MobileTaskListSkeleton', 'WorkflowTaskCard', 'Loading', 'Alert'],
    consumer: { ...TASK_PAGE, task: '切换任务范围并刷新，核对内容区等待与恢复；手机组件另在岗位任务端核对。' },
  },
  {
    key: 'counts',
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
].map(({ componentRefs = [], ...topic }) => ({
  ...topic,
  componentRefs,
}))

const PRIMARY_COMPONENTS = new Map(
  TOPICS.filter(({ component }) => component).map((topic) => [topic.component.toLowerCase(), topic])
)
const DIRECTORY_GROUPS = [
  { key: 'inputs', label: '录入与选值' },
  { key: 'filters', label: '搜索与筛选' },
  { key: 'tables', label: '表格与分页' },
  { key: 'navigation', label: '导航与视图' },
  { key: 'overlays', label: '弹窗与抽屉' },
  { key: 'feedback', label: '操作与反馈' },
  { key: 'patterns', label: '组合样例' },
]

function findDirectoryEntries(query) {
  const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean)
  const exact = PRIMARY_COMPONENTS.get(words.join(''))
  if (exact) return [{ topic: exact }]

  const primary = words.map((word) => PRIMARY_COMPONENTS.get(word)).find(Boolean)
  return (primary ? [primary] : TOPICS).flatMap((topic) => {
    const related = topic.componentRefs
      .map((reference) => reference.split('/').at(-1))
      .filter((name) => !PRIMARY_COMPONENTS.has(name.toLowerCase()))
    const searchable = [
      topic.title, topic.component, topic.summary, topic.description, ...related, SEARCH_ALIASES[topic.key],
      topic.consumer?.title, topic.consumer?.task, ...topic.usageRules.flat(), ...topic.checks,
    ]
      .join(' ').toLowerCase()
    const variant = topic.variants?.find(({ label, keywords, description, consumer, checks }) => {
      const terms = [label, keywords, description, consumer?.title, consumer?.task, ...(checks ?? [])].join(' ').toLowerCase()
      return words.some((word) => terms.includes(word)) &&
        words.every((word) => searchable.includes(word) || terms.includes(word))
    })
    return variant || words.every((word) => searchable.includes(word))
      ? [{ topic, variant }]
      : []
  })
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

function CountExample({ usageExample }) {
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
      <SlidingSegmented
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

const NAVIGATION_ENTRY_OPTIONS = [
  { label: '电脑版', value: 'desktop' },
  { label: '手机版', value: 'mobile' },
]

const NAVIGATION_BATCH_FILTERS = [
  { label: '不限状态', value: 'all', count: 5 },
  { label: '可用', value: 'available', count: 3 },
  { label: '冻结', value: 'frozen', count: 2 },
]

function NavigationExample({ only, usageExample }) {
  const [entry, setEntry] = useState('desktop')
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
                    children: (
                      <p data-sample-part="order-tab-result">
                        当前：关联任务。订单身份仍在原位置。
                        <br />
                        核对包装样例 · 待处理
                      </p>
                    ),
                  },
                  { key: 'unavailable', label: '无权限', disabled: true },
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
                value={entry}
                onChange={setEntry}
                options={only === 'segmented' ? [...NAVIGATION_ENTRY_OPTIONS, { label: '专用终端（暂不可用）', value: 'unavailable', disabled: true }] : NAVIGATION_ENTRY_OPTIONS}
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

function ControlledTabListExample() {
  const [view, setView] = useState('orders')
  const [trackingView, setTrackingView] = useState('progress')
  return (
    <div className="erp-control-example-stack">
      <div>
        <h3>进度工作区，切换内容</h3>
        <SlidingTabList
          aria-label="进度视图样例"
          value={view}
          onChange={setView}
          options={[
            { label: '订单交付', value: 'orders' },
            { label: '生产执行', value: 'production' },
          ]}
        />
        <p role="status" data-sample-part="controlled-tab-content">
          当前查看：{view === 'orders' ? '订单交付' : '生产执行'}
        </p>
        <dl className="erp-control-example-values">
          {(view === 'orders'
            ? [
                ['订购', '120 件'],
                ['已交付', '80 件'],
                ['待交付', '40 件'],
              ]
            : [
                ['裁剪', '120 件'],
                ['车缝', '100 件'],
                ['充棉', '80 件'],
              ]
          ).map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div>
        <h3>同一工作下的第二层内容</h3>
        <SlidingTabList
          aria-label="二级导航样例"
          value={trackingView}
          onChange={setTrackingView}
          options={[
            { label: '流程进度', value: 'progress' },
            { label: '异常跟踪', value: 'exceptions' },
          ]}
        />
        <p>
          当前查看：{trackingView === 'progress' ? '流程进度' : '异常跟踪'}
          。 内容导航保留下划线：两种状态均使用 500 字重，2px
          主题线随当前位置连续移动。 手机页面左右保留 12px，层间留白
          4–8px，点击区域至少 44px；
          完整布局与“我的”岗位切换见手机版任务样例。
        </p>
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
const PICKER_EXAMPLE_STEPS = [
  { label: '核对采购订单', roles: ['purchase'] },
  { label: '交接到货', roles: ['purchase', 'warehouse'] },
  { label: '登记入库', roles: ['warehouse'] },
]
const PICKER_EXAMPLE_ROLE_GROUPS = [
  {
    key: 'present',
    label: '本图有节点',
    options: [
      { value: 'purchase', label: '采购' },
      { value: 'warehouse', label: '仓库' },
    ].map((option) => ({ ...option, count: PICKER_EXAMPLE_STEPS.filter(({ roles }) => roles.includes(option.value)).length })),
  },
  { key: 'absent', label: '本图暂无节点', options: [{ value: 'finance', label: '财务' }] },
]

function BusinessChainPickerExample({ usageExample, onDialogClose }) {
  const [scope, setScope] = useState('outsourcing_to_inventory')
  const [highlightedRoles, setHighlightedRoles] = useState([])
  const selectedRoles = PICKER_EXAMPLE_ROLE_GROUPS.flatMap(({ options }) => options).filter(({ value }) => highlightedRoles.includes(value))
  const opened = { 'chain-scope': 'scope', 'chain-role': 'role' }[usageExample]
  const onOpenChange = (next) => { if (opened && !next) onDialogClose?.() }

  return (
    <div className="erp-control-example-stack">
      <div className="erp-control-example-row erp-control-example-compact" data-chain-picker-example="">
        <BusinessChainDesignPicker kind="scope" value={scope} groups={PICKER_EXAMPLE_FLOW_GROUPS} onChange={setScope} open={opened ? opened === 'scope' : undefined} onOpenChange={onOpenChange} />
        <BusinessChainDesignPicker kind="role" value={highlightedRoles} groups={PICKER_EXAMPLE_ROLE_GROUPS} onChange={setHighlightedRoles} open={opened ? opened === 'role' : undefined} onOpenChange={onOpenChange} />
      </div>
      <div className="erp-control-table-scroll" data-sample-part="chain-role-steps">
        <table className="erp-control-table" data-table-lines="appearance" aria-label="岗位高亮示例步骤">
          <thead><tr><th>示例步骤</th><th>高亮岗位</th></tr></thead>
          <tbody>
            {PICKER_EXAMPLE_STEPS.map(({ label, roles }) => {
              const highlight = businessChainRoleHighlight(roles, selectedRoles)
              return <tr key={label}><td>{label}</td><td>{highlight ? <strong>{highlight.text}</strong> : '—'}</td></tr>
            })}
          </tbody>
        </table>
      </div>
    </div>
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
  }
}

function FiltersExample({ usageId, usageRules }) {
  const [device, setDevice] = useState('desktop')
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
  const changeDevice = (next) => {
    if (next === device) return
    if (!mobile) setSearchDraft(exampleRef.current?.querySelector('input[aria-label="演示搜索"]')?.value)
    setDevice(next)
  }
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
  const matching = matchRecords(mobile ? '' : keyword)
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
      <table aria-label="筛选结果" className="erp-control-table" data-table-lines="appearance">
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
      </table>
    </div>
  )
  const mobileControls = (
    <>
      <div className="erp-control-example-search">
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
      <DevControlUsageTable
        id={usageId}
        rows={usageRules}
        hint="点整行可定位并高亮样例部位"
        activeTarget={usagePart}
        dialogTargets={FILTER_DIALOG_PARTS}
        onLocate={locateUsage}
      />
    </div>
  )
}

function ActionsExample() {
  const [message, setMessage] = useState('选择一个动作，查看就地反馈。')
  return (
    <div className="erp-control-example-stack">
      <div className="erp-control-example-row erp-control-example-compact">
        <Button
          type="primary"
          data-sample-part="action-save"
          onClick={() => setMessage('演示反馈：已保存。没有写入业务数据。')}
        >
          保存
        </Button>
        <Button
          icon={<ReloadOutlined />}
          data-sample-part="action-refresh"
          onClick={() => setMessage('演示反馈：已刷新。')}
        >
          刷新
        </Button>
        <Button
          type="text"
          data-sample-part="action-cancel"
          onClick={() => setMessage('演示反馈：已取消当前操作。')}
        >
          取消
        </Button>
        <Button disabled data-sample-part="action-disabled">无可操作记录</Button>
        <Button loading data-sample-part="action-loading">保存中</Button>
      </div>
      <div className="erp-control-example-result" role="status">
        {message}
      </div>
      <div className="erp-control-action-legend erp-control-example-compact">
        <span>主动作：实心</span>
        <span>次动作：描边</span>
        <span>辅助动作：文字</span>
      </div>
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
const TABLE_DEMOS = {
  selection: <TableExample />,
  copy: <BusinessCopyExample />,
}

function SampleVariants({ variant, examples, usageExample, active, onDialogClose }) {
  const [visited, setVisited] = useState([variant])
  if (!visited.includes(variant)) setVisited([...visited, variant])
  return visited.map((key) => (
    <div key={key} hidden={key !== variant}>
      {cloneElement(examples[key], { usageExample: key === variant ? usageExample : undefined, active: active && key === variant, onDialogClose })}
    </div>
  ))
}

function TaskStepsExample() {
  const prefix = useId()
  const [step, setStep] = useState('context')
  const [receiptOutcome, setReceiptOutcome] = useState(null)
  return (
    <>
      <div className="erp-task-action-drawer__guide">
        <WorkflowTaskStepNavigation
          value={step}
          availability={getWorkflowTaskActionStepAvailability({ receiptOutcome })}
          onChange={setStep}
          panelPrefix={prefix}
        />
      </div>
      {Object.keys(WORKFLOW_TASK_ACTION_STEPS).map((key) => {
        const id = workflowTaskStepPanelId(prefix, key)
        return (
          <section key={key} hidden={key !== step} role="tabpanel" id={id} aria-labelledby={`${id}-tab`}>
            {key === 'context' ? <p>样例任务：核对采购资料</p> : null}
            {key === 'action' ? <Button onClick={() => setReceiptOutcome(WORKFLOW_TASK_RECEIPT_OUTCOMES.CONFIRMED)}>模拟取得办理结果</Button> : null}
            {key === 'confirm' && receiptOutcome ? <p>样例回执：已核对采购资料。</p> : null}
          </section>
        )
      })}
    </>
  )
}

const SAMPLE_COMPONENTS = {
  'business-form-modal': ({ usageId, usageRules }) => (
    <DevUIFeedbackExamples sample="editor" usageId={usageId} usageRules={usageRules} />
  ),
  'app-modal': ({ usageId, usageRules }) => <DevUIFeedbackExamples sample="standard" usageId={usageId} usageRules={usageRules} />,
  'business-modal': ({ usageId, usageRules, onEditorExample }) => (
    <DevUIFeedbackExamples sample="record" usageId={usageId} usageRules={usageRules} onEditorExample={onEditorExample} />
  ),
  drawer: ({ usageId, usageRules }) => <DevUIFeedbackExamples sample="drawer" usageId={usageId} usageRules={usageRules} />,
  'alert-dialog': ({ usageId, usageRules }) => <DevUIFeedbackExamples sample="alert" usageId={usageId} usageRules={usageRules} />,
  feedback: ({ usageExample }) => <DevUIFeedbackExamples sample="feedback" usageExample={usageExample} />,
  'attachment-drawer': ({ usageExample }) => <DevUIFeedbackExamples sample="attachment-drawer" usageExample={usageExample} />,
  'danger-confirm': ({ usageExample, onDialogClose }) => <DevUIFeedbackExamples sample="danger-confirm" usageExample={usageExample} onDialogClose={onDialogClose} />,
  'business-form': (props) => <SampleVariants {...props} examples={BUSINESS_FORM_DEMOS} />,
  'source-picker': (props) => <SampleVariants {...props} examples={SOURCE_PICKER_DEMOS} />,
  'product-image-preview': DevProductImagePreviewExample,
  'product-attachment-thumbnail': DevProductAttachmentThumbnailExample,
  'business-image-placeholder': DevBusinessImagePlaceholderExample,
  'business-toolbar': DevUIBusinessToolbarExample,
  table: (props) => <SampleVariants {...props} examples={TABLE_DEMOS} />,
  pagination: DevUIPaginationExample,
  'mobile-list-continuation': DevUIMobileListContinuationExample,
  inputs: BasicInputExample,
  input: ({ usageExample }) => <BasicInputExample field="name" usageExample={usageExample} />,
  'text-area': ({ usageExample }) => <BasicInputExample field="note" usageExample={usageExample} />,
  help: DevSupplementalHelpExample,
  select: ({ variant, usageExample }) => <SampleVariants variant={variant} examples={SELECT_DEMOS} usageExample={usageExample} />,
  'filter-select': FilterSelectExample,
  'search-input': SearchInputExample,
  'chain-view-picker': BusinessChainPickerExample,
  date: ({ usageExample }) => <DateInputExample field="date" usageExample={usageExample} />,
  'inherited-date': InheritedDeliveryExample,
  'date-time': ({ usageExample }) => <DateInputExample field="time" usageExample={usageExample} />,
  'date-range': ({ usageExample }) => <DateInputExample field="range" usageExample={usageExample} />,
  directory: DevUIDirectoryExample,
  'mermaid-diagram': () => <MermaidSelectionSample />,
  navigation: NavigationExample,
  tabs: ({ usageExample }) => <NavigationExample only="tabs" usageExample={usageExample} />,
  'tab-list': ControlledTabListExample,
  'task-steps': TaskStepsExample,
  segmented: ({ usageExample }) => <NavigationExample only="segmented" usageExample={usageExample} />,
  'filter-chip': CountedFilterExample,
  'filter-chip-group': ({ usageExample }) => <NavigationExample only="filter-chip-group" usageExample={usageExample} />,
  filters: FiltersExample,
  'filter-popover': FilterPopoverExample,
  actions: ActionsExample,
  'app-empty': DevUIEmptyExamples,
  empty: DevUIPageStateExamples,
  counts: CountExample,
}

function DirectoryEntry({ topic, variant, active, onClick }) {
  return (
    <DirectoryItem
      aria-current={active ? 'page' : undefined}
      data-control-entry={`directory:${topic.key}`}
      onClick={onClick}
    >
      <span>{topic.title}{variant ? ` · ${variant.label}` : ''}</span>
    </DirectoryItem>
  )
}

function withControlParams(search, values) {
  const next = new URLSearchParams(search)
  Object.entries(values).forEach(([key, value]) =>
    value ? next.set(key, value) : next.delete(key)
  )
  return next
}

function ControlSampleScope({ sampleRef, active, scopeKey, children }) {
  const { getPopupContainer } = useContext(ConfigProvider.ConfigContext)
  return (
    <OverlayScopeProvider
      enabled={false}
      visible={active}
      portalScoped
      inlinePopups
      portalContainer={getPopupContainer?.()}
      containerRef={sampleRef}
      scopeKey={scopeKey}
    >
      {children}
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
  return <Component {...props} active={active} usageExample={usageLocation?.example} />
}

export default function DevControlStandards({ active, revision }) {
  const [routeParams, setParams] = useSearchParams()
  const { pathname, key: routeKey } = useLocation()
  const submitSearch = useSubmit()
  const navigationType = useNavigationType()
  const previousParams = useRef(routeParams)
  if (active) previousParams.current = routeParams
  const params = previousParams.current
  const { accent, appearance, effectiveTheme } = useERPTheme()
  const [mode, setMode] = useState(effectiveTheme)
  const [locatedUsage, setLocatedUsage] = useState(null)
  const current = TOPICS.find((topic) => topic.key === params.get('control')) ?? COMPONENT_GUIDE
  const isGuide = current === COMPONENT_GUIDE
  const openUsage = !isGuide && params.get('controlSection') === 'usage'
  const variant = current.variants?.find(({ value }) => value === params.get('example')) ?? current.variants?.[0]
  const details = { ...current, ...variant }
  const Sample = SAMPLE_COMPONENTS[current.key]
  const query = params.get('controlq') || ''
  const matches = findDirectoryEntries(query)
  const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean)
  const guideRule = isGuide && params.get('controlRule')
  const guideMatches = words.length && !PRIMARY_COMPONENTS.has(words.join(''))
    ? SHARED_COMPONENT_RULES.filter(({ text }) => words.every((word) => text.includes(word)))
    : []
  const searchLanding = isGuide && query && !guideRule
  const groups = DIRECTORY_GROUPS.map((group) => ({
    ...group,
    entries: matches.filter(({ topic }) => topic.directoryGroup === group.key),
  })).filter(({ entries }) => entries.length)
  const libraryRef = useRef(null)
  const contentRef = useRef(null)
  const sampleRef = useRef(null)
  const groupsRef = useRef(null)
  const searchRef = useRef(null)
  const entryOrigin = useRef(null)
  const returning = useRef(false)
  const previousRoute = useRef({ key: routeKey, control: current.key })
  const headingId = useId()
  const usageId = useId()
  const focusUsage = useCallback(() => {
    const usage = document.getElementById(usageId)
    usage?.scrollIntoView({ block: 'start', inline: 'nearest' })
    usage?.focus({ preventScroll: true })
  }, [usageId])
  const update = (values) => {
    const next = withControlParams(window.location.search, values)
    if (Object.hasOwn(values, 'controlq')) {
      // Commit the URL and local results together before another directory action.
      submitSearch(next, { action: pathname, method: 'get', replace: Object.keys(values).length === 1, flushSync: true })
    } else {
      setParams(next)
    }
  }
  const rememberEntry = (trigger) => {
    entryOrigin.current = {
      key: trigger?.dataset.controlEntry,
      top: contentRef.current?.scrollTop,
      outerTop: libraryRef.current?.scrollTop,
      directoryTop: groupsRef.current?.scrollTop,
      guideRule,
      query,
    }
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
    const section = directColumns ? 'columns' : ''
    selectEntry(topic, match?.value, section, trigger)
  }
  const selectGuideRule = (rule, trigger) => {
    if (isGuide && !guideRule) rememberEntry(trigger)
    update({ control: COMPONENT_GUIDE.key, example: '', controlSection: '', controlRule: rule })
  }
  const openEntry = (values) => {
    update({ control: COMPONENT_GUIDE.key, example: '', controlSection: '', controlRule: '', ...values })
  }
  const openDirectoryGuide = () => {
    returning.current = true
    const origin = entryOrigin.current
    const sourceRule = !isGuide && origin?.query === query ? origin.guideRule : ''
    openEntry({ controlRule: sourceRule })
  }
  const activeUsage = locatedUsage?.control === current.key && locatedUsage?.revision === revision &&
    (!locatedUsage.variant || locatedUsage.variant === variant?.value) ? locatedUsage : null
  const columnsRequested = current.key === 'business-toolbar' && params.get('controlSection') === 'columns'
  const locationExamples = CONTROL_USAGE_LOCATIONS[current.key]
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
    const location = locationExamples[item]
    const { variant: nextVariant, anchors, example, focus, reveal } = location
    setLocatedUsage({ control: current.key, revision, item, anchors, example, focus, reveal, trigger, variant: nextVariant })
    if (nextVariant && variant?.value !== nextVariant) update({ example: nextVariant })
  }
  useLayoutEffect(() => {
    if (!openUsage && contentRef.current) {
      contentRef.current.scrollTop = 0
      libraryRef.current.scrollTop = 0
    }
  }, [current.key, openUsage])
  useLayoutEffect(() => {
    const groups = groupsRef.current
    if (!groups || !active) return
    const selected = groups.querySelector('[aria-current]')
    if (selected) selected.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    else groups.scrollTop = 0
  }, [active, current.key, query])
  useLayoutEffect(() => {
    if (!active) return
    const previousView = previousRoute.current
    const returnedByHistory = navigationType === 'POP' && previousView.key !== routeKey
    previousRoute.current = { key: routeKey, control: current.key }
    const returnedToEntry = returning.current
    returning.current = false
    if (!isGuide) return
    if (previousView.control !== current.key) setLocatedUsage(null)
    if (guideRule || (!returnedToEntry && !returnedByHistory)) return
    const previous = entryOrigin.current
    const origin = previous?.query === query ? previous : null
    if (origin?.top !== undefined) contentRef.current.scrollTop = origin.top
    if (origin?.outerTop !== undefined) libraryRef.current.scrollTop = origin.outerTop
    if (origin?.directoryTop !== undefined) groupsRef.current.scrollTop = origin.directoryTop
    const trigger = origin?.key && [...libraryRef.current.querySelectorAll('[data-control-entry]')]
      .find((entry) => entry.dataset.controlEntry === origin.key && entry.getClientRects().length)
    if (trigger) trigger.focus({ preventScroll: true })
    else searchRef.current?.focus({ preventScroll: true })
  }, [active, current.key, guideRule, isGuide, navigationType, query, routeKey])
  const isNavigation = current.key === 'navigation'
  const isBusinessForm = current.key === 'business-form'
  const stackedSample = isBusinessForm || current.key === 'business-toolbar'
  const headingDescription = isBusinessForm ? current.description : details.description
  const sampleVariant = variant && (
    <SlidingSegmented
      aria-label="样例变体"
      className={isBusinessForm ? undefined : 'erp-control-library-variants'}
      value={variant.value}
      options={current.variants}
      onChange={(value) => {
        setLocatedUsage(null)
        update({ example: value })
      }}
    />
  )
  const rules = !isGuide && !current.usageInSample && (
    <DevControlUsageTable
      id={usageId}
      rows={details.usageRules.map(([item, requirement, description]) => [item, requirement, description, item])}
      hint="点整行可定位并高亮样例部位"
      dialogTargets={Object.keys(locationExamples).filter((item) => locationExamples[item].dialog)}
      activeTarget={activeUsage?.item}
      onLocate={locateRule}
    >
      {isNavigation || current.key === 'business-toolbar' ? (
        <p>
          {isNavigation ? (
            <>
              <Link to={{ search: `?${withControlParams(params, { control: 'business-toolbar', example: '', controlSection: '', controlRule: '' })}` }}>库存工具栏样例</Link>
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
          <DevDateControlSelection topics={TOPICS} />
        </section>
      )}
    </DevControlUsageTable>
  )

  return (
    <section ref={libraryRef} className="erp-control-library" aria-label="组件设计">
      <div className="erp-control-library-toolbar">
        <SearchInput
          ref={searchRef}
          aria-label="搜索组件设计"
          placeholder="用途、组件名或真实使用页"
          searchHint="可搜索：组件代码名、使用任务、使用页或正式规则"
          value={query}
          allowClear
          onSearch={(value) => {
            if (value && value !== query) update({ controlq: value, control: 'components', controlRule: '', controlSection: '', example: '' })
            else update({ controlq: value })
            if (!value) searchRef.current?.focus({ preventScroll: true })
          }}
        />
      </div>
      <aside className="erp-control-library-directory">
        <Directory
          aria-label="组件设计目录"
          title={<Typography.Text strong>组件目录</Typography.Text>}
        >
          <div className="erp-directory-list">
            <DirectoryEntry
              topic={COMPONENT_GUIDE}
              active={isGuide && !guideRule}
              onClick={openDirectoryGuide}
            />
          </div>
          <div className="erp-directory-list erp-control-library-groups" ref={groupsRef}>
            {groups.map(({ key, label, entries }) => (
              <DirectoryGroup
                as="section"
                data-control-group={key}
                aria-label={label}
                key={key}
                label={<span>{label}</span>}
              >
                {entries.map(({ topic, variant: match }) => (
                  <DirectoryEntry
                    key={topic.key}
                    topic={topic}
                    variant={match}
                    active={current.key === topic.key}
                    onClick={(event) => selectMatch(topic, match, event.currentTarget)}
                  />
                ))}
              </DirectoryGroup>
            ))}
            {guideMatches.length > 0 && (
              <DirectoryGroup label="正式用法">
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
              </DirectoryGroup>
            )}
            {!matches.length && !guideMatches.length && (
              <div className="erp-control-library-no-results">
                <p>没有匹配的组件或样例</p>
                <Button onClick={() => {
                  update({ controlq: '' })
                  searchRef.current?.focus()
                }}
                >
                  清除搜索
                </Button>
              </div>
            )}
          </div>
        </Directory>
      </aside>
      <div className="erp-control-library-content" ref={contentRef}>
        <header className="erp-control-library-heading">
          <div>
            <h2 id={headingId}>{isGuide && query && !guideRule ? '组件搜索结果' : current.title}</h2>
            {current.component && (
              <code className="erp-control-library-component-name" lang="en">{current.component}</code>
            )}
            {isGuide && !query && !guideRule && <p>收录通用控件、ERP 共享组件和可复用的页面组合。</p>}
            {headingDescription && <p>{headingDescription}</p>}
          </div>
          <div className="erp-control-library-theme">
            {isBusinessForm ? sampleVariant : null}
            {!isGuide && (
              <>
                <span>样例外观</span>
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
        </header>
        {isGuide && (searchLanding ? (
          <p role="status">
            {matches.length || guideMatches.length
              ? `${matches.length} 个样例 · ${guideMatches.length} 条正式用法。`
              : '没有匹配的组件、样例或用法。'}
          </p>
        ) : (
          <DevSharedComponentGuide
            topics={TOPICS}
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
                    <strong>交互样例</strong>
                    <span>本地虚构数据 · 可反复操作</span>
                  </div>
                )}
                <ERPThemeScope
                  mode={mode}
                  accent={accent}
                  density={appearance.density}
                  workbench
                  className="erp-control-library-stage"
                >
                  {!isBusinessForm ? sampleVariant : null}
                  <ControlSampleScope sampleRef={sampleRef} active={active} scopeKey={`${current.key}:${revision}`}>
                    <Suspense fallback={<Loading title="正在加载组件示例" />}>
                      <ControlSample
                        key={`${current.key}:${revision}`}
                        Component={Sample}
                        active={active}
                        variant={variant?.value}
                        usageId={usageId}
                        usageRules={details.usageRules}
                        onEditorExample={() => update({ control: 'business-form-modal', example: '', controlSection: 'usage' })}
                        sampleRef={sampleRef}
                        usageLocation={activeUsage ?? (columnsRequested ? DIRECT_COLUMN_USAGE : undefined)}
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
                <h3>{isBusinessForm ? '操作核对' : `按这 ${details.checks.length} 步核对`}</h3>
                <ol>
                  {details.checks.map((check) => (
                    <li key={check}>{check}</li>
                  ))}
                </ol>
                <h3>真实页面核对</h3>
                <DevUIConsumerName consumer={details.consumer} />
                <p>{details.consumer.task}</p>
              </aside>
            </div>
            {current.key === 'business-toolbar' ? rules : null}
            <section className="erp-dev-reading-section erp-control-library-source">
              <h3>共享控件与尺寸</h3>
              {current.component || current.componentRefs.length ? (
                <p>{[...new Set([current.component, ...current.componentRefs].filter(Boolean))].join(' · ')}</p>
              ) : null}
              <p>
                桌面常规控件 32–38px；手机可触区至少
                44px。页面只安排位置，外观与动效沿用共享样式；样例不写业务数据或外观偏好。
              </p>
              {current.ruleHeading ? (
                <Link target="_blank" rel="noopener noreferrer" to={buildDevDocsLocation({ path: 'docs/design/ui-design/交互设计说明.md', headingId: current.ruleHeading })}>
                  查看本控件的使用规则
                </Link>
              ) : (
                <Link target="_blank" rel="noopener noreferrer" to={buildDevDocsLocation({ path: 'docs/engineering/前端实现与交互约定.md', headingId: '共享控件样式边界--shared-control-style-boundary' })}>
                  查看共享控件规范
                </Link>
              )}
            </section>
          </>
        )}
      </div>
    </section>
  )
}
