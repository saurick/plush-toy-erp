const part = (name) => `[data-sample-part~="${name}"]`
const named = (label) => `[aria-label="${label}"]`
const directoryToggle = (name) => `${named(name)} .erp-directory-header__actions > button[aria-controls]`
const option = (group, value) => `${named(group)} .erp-control-sample-option--${value}`
const label = (id) => `label[for="${id}"]`
const currentTab = '[role="tab"][aria-selected="true"]'
const field = (id) => `.erp-control-input-field:has(#${id})`
const editor = (id) => `${field(id)} :is(.ant-input-affix-wrapper, .ant-select-selector, .ant-picker)`
const clear = (id) => `${field(id)} :is(.ant-select-clear, .ant-input-clear-icon):not(.ant-input-clear-icon-hidden)`
const count = (id) => `${field(id)} .ant-input-data-count`
const at = (...anchors) => ({ anchors })
const preview = (example, ...anchors) => ({ example, anchors })
const inVariant = (variant, location) => ({ ...location, variant })
const dialog = (example, ...anchors) => ({ ...preview(example, ...anchors), dialog: true })
const picker = '[data-chain-picker-example]'
const activeToolbar = '.erp-dev-toolbar-example__page:not([hidden])'
const toolbarPart = (name) => `${activeToolbar} [data-toolbar-part="${name}"]`
const search = `.erp-search-input:has(${named('搜索样例材料')})`
const pagination = '[data-sample-part="pagination-list"] :is(.ant-pagination, .erp-app-pagination)'
const options = '.ant-select-dropdown:not(.ant-select-dropdown-hidden)'
const rangeTrigger = '.erp-filter-date-trigger'
const noteDemo = 'control-remark'
const inputDisabled = option('基础输入状态', 'disabled')
const sources = '.erp-source-import-picker-modal'
const sourceSearch = `${sources} .erp-source-import-picker__search`
const sourcePages = `${sources} .erp-source-import-picker__pagination :is(.ant-pagination-item-active, .ant-pagination-simple-pager)`
const sourceSelection = `${sources} .erp-source-import-picker__selection-items > :is(.ant-typography, .erp-source-import-picker__selection-tag)`
const form = '.erp-control-business-editor'
const columnHeaders = ':is(thead th[scope="col"], [role="columnheader"])'
const formFieldHeadings = ':is(thead th[scope="col"]:not(.erp-line-item-table__disclosure), [role="columnheader"], .erp-task-line-card:first-child .erp-task-line-card__label)'
const narrowFormFields = ':is(.erp-compact-field-table__row:first-of-type .erp-compact-field-table__fields, .erp-master-contact-list__row:first-of-type :is(.erp-contact-editor__name, .erp-contact-editor__title))'
const narrowFormFieldHeadings = `${form} ${narrowFormFields} .ant-form-item-label`
const phoneLoading = `${part('page-loading')} :is(.mobile-role-skeleton__row:first-child, .mobile-task-list-loading)`
// Mark the terminal's text so its closed warning stroke remains independently visible.
const terminalLabel = '[data-mermaid-node-id="closed"] > g.label'

const directory = named('文档目录')
const article = named('文档正文')
const directoryGrip = `${named('调整文档列表宽度')}, [data-split-layout="stack"] > ${directory}`
const records = named('采购记录示例')
// 详情收起或改为单条查阅时，先指出打开详情的记录入口。
const recordPart = (...selectors) => at(...selectors.map((selector) =>
  `${selector}, .erp-record-layout:not([data-preview]) ${records} > button:first-child`
))
const workspacePane = '.erp-feedback-workspace-pane'
const workspaceTitle = `${workspacePane} > strong`
const workspaceQuery = `${workspacePane} > .ant-input-affix-wrapper`
const workspaceStatus = `${workspacePane} > [role="status"]`

// Each check names its own visible parts. A missing part must not select a generic container.
export const CONTROL_USAGE_LOCATIONS = {
  simulation: {
    模拟状态: at(part('simulation-controls')),
    播放流程: at(part('simulation-play')),
    办理与恢复: at(part('simulation-content')),
  },
  input: {
    字段名称: at(label('control-product-name')),
    占位与清空: preview('name-clear', editor('control-product-name'), clear('control-product-name'), part('name-placeholder')),
    错误与禁用: preview('name-error', editor('control-product-name'), part('input-error'), inputDisabled),
  },
  'text-area': {
    字段名称与长度: preview('note-length', label(noteDemo), count(noteDemo)),
    备注高度: preview('note-height', `#${noteDemo}`),
    清空与计数: preview('note-clear', clear(noteDemo), count(noteDemo)),
    只读或禁用: preview('note-disabled', `#${noteDemo}`, inputDisabled),
  },
  select: {
    字段名称: inVariant('basic', at(label('control-product-category'))),
    清空: inVariant('basic', preview('category-clear', clear('control-product-category'), named('基础输入结果'))),
    分组选择: inVariant('grouped', {
      ...preview('grouped-options', `${options} .ant-select-item-group`, `${options} .ant-select-item-option-disabled`),
      reveal: field('control-grouped-source'),
    }),
    关闭清空: inVariant('operation-parameter', at('.erp-control-currency-example .ant-select-selector', part('currency-required'))),
  },
  'chain-view-picker': {
    流程范围单选: dialog('chain-scope', '[data-picker="scope"] .erp-choice-popover__heading', '[data-picker="scope"] .erp-filter-chip[aria-pressed="true"]'),
    键盘操作: preview('chain-keyboard', `${picker} .erp-choice-popover__trigger[data-picker="scope"]`),
  },
  date: {
    只需要年月日: at(editor('control-date'), named('日期当前值')),
    字段用途: at(label('control-date')),
    禁用或校验失败: preview('date-error', editor('control-date'), part('date-error'), option('日期输入状态', 'disabled')),
  },
  'inherited-date': {
    整单与未指定行: at(`${part('delivery-header')} .ant-picker`, `${part('delivery-inherited')} :is(button, .ant-picker)`),
    单独修改: at(`${part('delivery-override')} :is(button, .ant-picker)`),
    清空行交期: at(`${part('delivery-override')} :is(button, .ant-picker)`),
  },
  'date-time': {
    需要精确截止时间: at(editor('control-deadline'), named('截止时间当前值')),
    字段用途和精度: at(label('control-deadline'), editor('control-deadline')),
    快捷截止: preview('deadline-quick', `:is(${named('快捷截止')} button, ${part('deadline-result')})`),
  },
  'filter-select': {
    筛选名称与候选: {
      ...preview('assignee-options', '.erp-control-input-field .erp-filter-field > legend', `${options} .ant-select-item-option`),
      reveal: '.erp-control-filter-select-example .erp-filter-field',
    },
    生效与清空: preview('assignee-clear', '.erp-control-library-stage .ant-select-clear', named('筛选当前结果')),
    候选搜索: { ...preview('assignee-search', '.erp-control-filter-select-example .ant-select'), focus: 'input[aria-label="办理人"]' },
  },
  'search-input': {
    搜索范围: preview('search-scope', search),
    提交与清空: preview('search-submit', `${search} :is(.erp-search-submit, .ant-input-clear-icon)`, named('材料搜索结果')),
    补充范围提示: preview('search-hint', '.ant-popover:not(.ant-popover-hidden) .ant-popover-inner-content > div[id]'),
  },
  'date-range': {
    按日期口径缩小结果: preview('range-manual', '.erp-filter-date-feedback', '.erp-filter-date-actions .ant-btn-primary'),
    日期口径与条件: preview('range-applied', rangeTrigger, named('日期范围当前值')),
    口径切换与快捷范围: preview('range-presets', `${named('日期类型')} .erp-filter-chip`, `${named('快捷期间')} .erp-filter-chip`),
  },
  'filter-chip': {
    条件名称与选中状态: preview('chip-selected', part('counted-filter'), named('筛选按钮状态')),
    数量与补充说明: at(`${part('counted-filter')} .erp-filter-chip__count`, part('counted-filter-help')),
    禁用: at(part('disabled-filter')),
  },
  'filter-chip-group': {
    固定选项与当前条件: at(named('库存批次状态样例')),
    组名和数量: at(part('batch-filter-label'), `${named('库存批次状态样例')} .erp-filter-chip__count`),
    恢复不限: preview('batch-clear', `${named('库存批次状态样例')} button:first-child`, part('batch-filter-result')),
  },
  table: {
    列与行标识: inVariant('selection', at(`${part('table-surface')} ${columnHeaders}`, part('example-row-id'))),
    布局与读取反馈: inVariant('selection', preview('table-loading', part('table-surface'), part('table-loading'))),
    '排序、选行与分页': inVariant('selection', preview('table-actions', '.ant-table-column-sorters', '.ant-table-thead .ant-checkbox', ':is(.ant-pagination-item-active, .ant-pagination-simple-pager)', named('表格已选记录'))),
    行列标题: inVariant('read', at(`${named('材料对照示例')} th`)),
    完整查阅: inVariant('read', at(named('材料对照示例'))),
    交叉核对: inVariant('matrix', at(`${named('场景核对示例')} th`)),
    逐格查阅: inVariant('matrix', at(`${named('场景核对示例')} button`)),
    复制单项: inVariant('copy', at(`${part('copy-table')} tr[data-row-key="2"] .erp-business-copy-field`)),
    复制整组: inVariant('copy', at(`${part('copy-table')} ${named('复制收货信息')}`)),
    保留选中行: inVariant('copy', at(`${part('copy-table')} .ant-table-row-selected .ant-radio`, named('当前选中出货单'))),
  },
  pagination: {
    '当前页、总数与读取': preview('pagination-ready', part('pager-summary'), pagination),
    页码与记录范围: preview('pagination-placement', pagination, part('pager-summary')),
    'pagination-adjacent': preview('pagination-adjacent', named('示例上下页')),
    每页条数: preview('pagination-size', `${named('每页示例条数')} .ant-select-selector`),
    加载与失败: preview('pagination-error', named('分页读取状态'), part('pager-error')),
  },
  'mobile-menu-item': {
    整行点击: at(part('menu-action')),
    菜单摘要: at(part('menu-summary')),
    异常提示: at(part('menu-warning')),
  },
  'mobile-subpage': {
    进入与返回: at(part('mobile-subpage')),
  },
  'mobile-picker': {
    当前选择: at(`${part('mobile-picker')} button`),
  },
  'business-card': {
    整卡选择: at(part('card-task')),
    手机内边距: at(part('card-order')),
    独立操作: at(`${part('card-task')} .erp-task-identity__association-open`),
    底部信息: at(part('card-footer')),
  },
  'mobile-list-continuation': {
    点击追加: at('.erp-mobile-list-continuation'),
    读取与重试: at('.erp-control-mobile-list-failure-toggle'),
  },
  directory: {
    目录条目: at(`${named('目录导航样例')} [aria-current="location"]`),
    层级与归类: inVariant('nested', at(part('directory-prepare'))),
    组件内辅助按钮: inVariant('nested', at(directoryToggle('目录导航样例'))),
    章节定位: inVariant('nested', preview('directory-submit', '[data-directory-example-chapter="submit"]', part('directory-submit-content'))),
  },
  'diagram-viewer': {
    图表名称与方向: at('.erp-diagram-view-controls__heading', '[data-diagram-layout-action="toggle"]'),
    默认适应全图: at('[data-diagram-zoom-action="fit-all"]', '[data-diagram-layout-action="toggle"]'),
    交互图与详细样式: {
      ...at('[data-mermaid-detailed="true"] [data-mermaid-node-id="review"]', 'g.edgeLabel:has(> [data-id="approved"])'),
      reveal: '.erp-markdown-mermaid__canvas',
    },
    连线图例: at('.erp-connections__legend'),
    异常用色与线型: at('g.edgeLabel[data-flow-wire-role="condition"]', terminalLabel),
    选中与键盘焦点: at('[data-mermaid-node-id]:not(.diagramBranchTerminal)', terminalLabel),
    查看细节: at('[data-diagram-zoom-action="fit"]', '[data-diagram-zoom-action="zoom-in"]', '[data-diagram-fullscreen-action="open"]'),
    '导出 SVG': at('[data-diagram-export-action="svg"]'),
  },
  tabs: {
    页签与内容对应: preview('tabs-content', '[role="tab"][aria-selected="true"]', '[role="tabpanel"]:not([hidden])'),
    选中指示与键盘: at(currentTab),
    禁用页签: at('.ant-tabs-tab-disabled'),
  },
  'tab-list': {
    详情首层: at(named('订单进度样例')),
    正文层级: at(part('order-content')),
    切回原单: at(part('order-identity'), `${named('订单进度样例')} ${currentTab}`),
    当前项与切换回调: at(`${named('进度视图样例')} [aria-selected="true"]`, part('controlled-tab-content')),
    选中指示与键盘: at(`${named('进度视图样例')} ${currentTab}`),
    单行主导航: at(named('进度视图样例'), '.erp-dev-view-switch__topic'),
  },
  'task-steps': {
    页签与正文对应: at(`${named('任务处理步骤')} ${currentTab}`, '[role="tabpanel"]:not([hidden])'),
    原位置顶回执: at('[data-part="task-receipt"]'),
  },
  segmented: {
    互斥选项与当前值: at(named('登录工作入口样例')),
    选择反馈: preview('entry-feedback', `${named('登录工作入口样例')} .ant-segmented-item-selected`, part('entry-feedback')),
    禁用选项: at(`${named('登录工作入口样例')} .ant-segmented-item-disabled`),
  },
  'source-picker': {
    来源与确认: dialog('source-confirm', `${sources} .erp-source-import-picker__title`, `${sources} ${named('添加到演示结果')}`),
    搜索与分页: dialog('source-search', sourceSearch, sourcePages, sourceSelection),
    大量远程资料: dialog('source-many', sourceSearch, sourcePages),
    停用材料: dialog('source-disabled', `${sources} .erp-source-import-picker__reason`),
    加载与失败: dialog('source-error', `${sources} [data-empty-state="error"]`),
    关闭与清空: dialog('source-close', `${sources} .erp-source-import-picker__footer-actions > button:nth-last-child(2)`),
    清空已添加材料: preview('source-clear-result', part('source-clear')),
    供应商候选: {
      ...preview('supplier-search', `${options} .ant-select-item-option`),
      reveal: part('supplier-select'),
      focus: '#demo-source-supplier',
    },
    清空供应商: preview('supplier-clear', `${part('supplier-select')} .ant-select-clear`, part('supplier-result')),
  },
  help: {
    帮助对象与正文: preview('help-body', `${part('field-help')} .erp-business-help-label`, `.ant-popover-inner:has(${part('field-help-text')})`),
    打开与收起: preview('help-toggle', `${part('field-help')} button`, part('field-help-close')),
    流程顺序: preview('help-flow', `${part('route-help')} button`, '.erp-supplemental-help-popover .ant-popover-inner:has(.erp-business-page-help__flow)'),
    计算口径: preview('help-formula', `${part('formula-help')} button`, '.erp-supplemental-help-popover .ant-popover-inner:has(.erp-business-help-explanation)'),
    效果示意: preview('help-density', `${part('density-help')} button`, '.erp-appearance-help-popover:not(.ant-popover-hidden) .ant-popover-inner'),
    操作卡数据来源: at(part('lineage-bar')),
    来源与空状态: at(part('lineage-empty')),
    来源单据: at(part('source-link'), part('source-text')),
    页面帮助与警告: at(part('help-warning')),
  },
  actions: {
    动作名称: at(part('action-save'), part('action-refresh'), part('action-cancel')),
    主次优先级: at(part('action-save'), part('action-refresh')),
    操作区按钮: at(part('action-save'), part('action-refresh'), part('action-cancel')),
    组件内辅助按钮: at(directoryToggle('按钮用法示例')),
    加载与禁用: at(part('action-disabled'), part('action-loading')),
  },
  'app-empty': {
    空态说明: preview('empty-reason', `.ant-select${named('空提示状态')} .ant-select-selector`, '[data-empty-state="error"]'),
    列表规格: preview('empty-list', `${part('empty-list')} [data-empty-state]`),
    恢复或新建: preview('empty-recover', `${part('empty-list')} [data-empty-state] button`),
    表单与下拉: preview('empty-select', `.ant-select${named('空提示样例材料')}`, `${options} [data-empty-state]`),
  },
  counts: {
    统计范围与口径: preview('count-scope', part('count-entry'), named('待我处理样例')),
    数字显示: preview('count-large', part('count-entry'), option('数字提醒状态', 'large'), option('数字提醒状态', 'zero')),
    风险色: at(part('count-risk')),
    读取中或失败: preview('count-error', part('count-entry'), part('count-retry'), option('数字提醒状态', 'loading')),
  },
  feedback: {
    操作结果: preview('feedback-result', part('feedback-result')),
    即时结果: at('[data-feedback-part="message"]'),
    复制成功: at('[data-feedback-part="copy"]'),
    可恢复错误: preview('feedback-error', part('feedback-error')),
  },
  'attachment-upload': {
    模拟状态: at(part('simulation-controls')),
    选择文件: at('.business-attachment-panel__dropzone:not([hidden]), .business-attachment-panel__summary'),
    排队与进度: at([
      `.business-attachment-panel:not(:has(.business-attachment-panel__row)) ${part('upload-add')}`,
      '.business-attachment-panel__footer-actions > .ant-btn-primary',
      '.business-attachment-panel__summary',
      '.business-attachment-panel__row .business-attachment-panel__phase',
    ].join(', ')),
    失败重试: at(`${part('upload-mode')}, ${part('simulation-controls')} .erp-filter-chip[aria-pressed="true"]`),
  },
  'product-image-preview': {
    打开入口: at(part('product-image-preview-trigger')),
    产品与图片切换: dialog('product-image-switch', `${named('切换产品')} button`, `${named('切换当前产品图片')} button`),
    缩放与关闭: dialog('product-image-zoom', `${named('图片缩放')} button`, named('关闭图片预览')),
  },
  'product-attachment-thumbnail': {
    缩略图读取: at(`${part('product-attachment-thumbnail')} .erp-business-image-thumbnail`),
    打开与返回: at(`${part('product-attachment-thumbnail')} button[aria-haspopup="dialog"] > img`),
  },
  'business-image-placeholder': {
    图片状态: at(part('image-placeholder-states')),
  },
  'danger-confirm': {
    对象与后果: dialog('danger-consequence', `.ant-modal-confirm-title:has(${part('danger-title')})`, `.ant-modal-confirm-content:has(${part('danger-description')})`),
    取消与焦点: dialog('danger-cancel', `button:has(${part('danger-cancel')})`),
    动作结果: preview('danger-result', part('danger-result'), part('danger-trigger')),
  },
  'business-form': {
    整页编辑: inVariant('form', preview('form-editor', `${form} [data-form-section="基本信息"]`, `${form} .erp-business-form-page__footer`)),
    草稿明细: inVariant('form', preview('form-lines', part('form-add-line'), part('form-line-actions'))),
    明细补充区: inVariant('adaptive-details', preview('adaptive-details', ':is(.erp-line-item-table__more, .erp-task-line-card .erp-line-item-details):has(.erp-line-item-details__fields[data-field-layout="adaptive"])')),
    多列明细: inVariant('wide-lines', preview('wide-lines', '.erp-select-value-example__more', `.erp-select-value-example :is(thead th:last-child, .erp-task-line-card__field:has(${named('第 1 行备注')}) .erp-task-line-card__label)`)),
    明细表头: inVariant('form', preview('form-headers', `${form} ${formFieldHeadings}, ${narrowFormFieldHeadings}`, named('明细表结构'))),
    行操作: inVariant('form', preview('form-line-actions', part('form-line-actions'))),
    备注: inVariant('form', {
      ...preview('form-note', `${form} [data-form-section="备注"] .ant-input-textarea-affix-wrapper`),
      focus: `${form} [data-form-section="备注"] textarea`,
    }),
    失败与离开: inVariant('form', preview('form-failure', `${form} ${part('form-save-simulation')}`, `${form} ${part('form-save')}`, `${form} ${part('form-failure')}`)),
  },
  'split-divider': {
    目录与正文: at(directory, article),
    当前篇目: at(`${directory} [aria-pressed="true"]`, `${article} > h3`),
    初始栏宽: at(directory, article),
    拖动与取消: at(directoryGrip),
    键盘与复位: at(directoryGrip),
    宽度记忆: at(directory),
    窄栏排列: at(`${directory} > strong`, `${article} > h3`),
    并排条件: at(`${directory} > strong`, `${article} > h3`),
    等宽与间距: at(directory, article),
    目录选择: at(`${directory} [aria-pressed="true"]`),
    正文对照: at(article),
    窄栏顺序: at(directory, article),
    记录入口: at(records),
    单号与详情: recordPart('.erp-record-preview__body'),
    逐条核对: recordPart('[data-record-controls] [aria-live]', named('上一条'), named('下一条')),
    详情宽度: recordPart(named('调整记录详情宽度')),
    关闭与返回: recordPart(named('关闭详情')),
    单条查阅: at(`${records} > button:first-child`),
    独立页面: at(workspaceTitle),
    分栏搜索: at(workspaceQuery),
    当前单号: at(workspaceStatus),
    无匹配与清空: at(workspaceQuery, workspaceStatus),
    工作区比例: at(workspaceTitle, '.erp-feedback-workspace-example .ant-splitter-bar-dragger'),
    窄窗与收起: at(workspaceTitle),
  },
  'workbench-layout': {
    组合选择: at(part('composition-mode')),
    打开时机: at(part('composition-note')),
    增长与返回: at(part('composition-result'), part('composition-mode')),
    页头: at('.erp-workbench-layout-example [data-demo-workbench-area="title"]'),
    操作区: at('.erp-workbench-layout-example [data-demo-workbench-area="operations"]'),
    内容区: at('.erp-workbench-layout-example [data-demo-workbench-area="content"]'),
  },
  'business-toolbar': {
    入口层级: preview('toolbar-entry', `${named('采购对照查询视角')} ${currentTab}`, `${named('生产对照办理入口')} ${currentTab}`),
    内容分类: preview('toolbar-categories', `${named('采购对照查询视角')} ${currentTab}`, `${toolbarPart('content')} .erp-dev-toolbar-example__classification`),
    同范围展示: preview('toolbar-view', toolbarPart('view')),
    '查询、工具与主动作': preview('toolbar-actions', toolbarPart('query'), toolbarPart('tools'), toolbarPart('primary'), toolbarPart('record')),
    主表分区: preview('toolbar-actions', `${activeToolbar} .erp-business-page-header-card`, `${activeToolbar} .erp-business-operation-panel`, `${activeToolbar} .erp-business-data-table-card`),
    分组换行: preview('toolbar-actions', `${activeToolbar} [data-toolbar-group="quick"]`, toolbarPart('query'), toolbarPart('tools')),
    'toolbar-record': preview('toolbar-record', `${activeToolbar} .erp-business-selection-action-bar`, `${activeToolbar} .erp-record-action-summary`),
    'toolbar-icons': preview('toolbar-icons', `${activeToolbar} .erp-business-selection-action-bar__compact-visible button:has(.anticon)`),
    'toolbar-width': preview('toolbar-width', `${activeToolbar} .erp-business-selection-action-bar__compact-more`, `${activeToolbar} button[aria-label*="操作说明"]`),
    分类或选项增长: preview('toolbar-growth', '.erp-dev-toolbar-example__scenario', part('toolbar-growth-result')),
  },
  'input-fields': {
    字段名称: at(label('control-product-name'), label('control-product-category')),
    占位提示: preview('name-placeholder', part('name-placeholder')),
    关键规则: at(part('input-key-rule')),
    补充帮助: preview('input-help', part('input-help'), `.ant-popover-inner:has(${part('input-help-content')})`),
    普通备注: preview('note-height', `#${noteDemo}`, count(noteDemo)),
    搜索与业务筛选: preview('input-search', part('input-search'), part('input-filter')),
    领域选择: preview('input-reference', part('input-reference')),
  },
  navigation: {
    切换结果: at(part('order-tab-result'), part('entry-feedback'), part('batch-filter-result')),
    页签: at(currentTab),
    分段选择: at(named('登录工作入口样例')),
    筛选: at(named('库存批次状态样例')),
  },
  empty: {
    页面状态: preview('page-states', `.ant-select${named('页面状态')} .ant-select-selector`, phoneLoading),
    'first-screen': preview('first-screen', part('receipt-review')),
    首次读取与切页: preview('page-loading', named('页面状态设备'), phoneLoading),
    同一查询刷新: preview('page-refresh', part('page-refresh'), `${part('page-visible-record')} > :first-child`),
    暂无记录或未命中: preview('page-empty', '[data-empty-state]', part('page-conditions')),
    读取失败: preview('page-error', '[data-empty-state="error"]'),
    场景规格: preview('page-specs', named('空提示位置'), `${part('empty-list')} [data-empty-state]`),
  },
}
